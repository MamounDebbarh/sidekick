// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Compares speech models on this PC: word error rate and time per clip.
// Usage: node bench/stt.js <model.gguf> [auto|hint|auto-clean|hint-clean] [vulkan|cpu] [clipsPerSet]
const fs = require('fs'); const path = require('path');
const A = path.join(__dirname, 'audio');
const [file, langMode = 'auto', backend = 'vulkan', nArg = '40'] = process.argv.slice(2);
const N = +nArg;

function ulaw(v) { v = ~v & 255; const m = (((v & 15) << 3) + 132) << ((v >> 4) & 7); return ((v & 128) ? 132 - m : m - 132) / 32768; }
function wav(p) {
  const b = fs.readFileSync(p); let o = 12; let fmt; let data;
  while (o + 8 <= b.length) {
    const id = b.toString('latin1', o, o + 4); const len = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(o + 8), ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    if (id === 'data') data = b.subarray(o + 8, Math.min(b.length, o + 8 + len));
    o += 8 + len + (len & 1);
  }
  const bytes = fmt.bits / 8; const n = Math.floor(data.length / bytes / fmt.ch); let x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const q = i * bytes * fmt.ch;
    x[i] = fmt.tag === 7 ? ulaw(data[q]) : fmt.bits === 16 ? data.readInt16LE(q) / 32768 : fmt.tag === 3 ? data.readFloatLE(q) : data.readInt32LE(q) / 2147483648;
  }
  if (fmt.rate === 8000) { // 2x windowed-sinc upsampling
    const y = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      y[2 * i] = x[i]; let s = 0;
      for (let k = -15; k <= 16; k++) { const j = i + k; if (j < 0 || j >= n) continue; const t = 0.5 - k; s += x[j] * Math.sin(Math.PI * t) / (Math.PI * t) * (0.5 + 0.5 * Math.cos(Math.PI * t / 17)); }
      y[2 * i + 1] = s;
    }
    x = y;
  } else if (fmt.rate !== 16000) throw new Error('rate ' + fmt.rate);
  return x;
}
const norm = (s) => s.toLowerCase().normalize('NFC').replace(/[’`]/g, "'").replace(/(\d)[ ,\u00a0\u202f](?=\d{3})/g, '$1').replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/'/g, ' ').split(/\s+/).filter(Boolean);
function dist(a, b) {
  let p = b.map((_, i) => i + 1); p.unshift(0);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c; }
  return p[b.length];
}
function sets() {
  const fleurs = (l) => {
    const d = path.join(A, 'fleurs_' + l); const have = new Map();
    for (const f of fs.readdirSync(d, { recursive: true })) if (f.endsWith('.wav')) have.set(path.basename(f), path.join(d, f));
    // The last file of the partial archive can be cut: drop it.
    have.delete([...have.keys()].sort((x, y) => fs.statSync(have.get(x)).mtimeMs - fs.statSync(have.get(y)).mtimeMs).pop());
    return fs.readFileSync(path.join(d, 'test.tsv'), 'utf8').split('\n').map((r) => r.split('\t')).filter((r) => have.has(r[1])).slice(0, N).map((r) => [have.get(r[1]), r[2]]);
  };
  const minds = (l) => JSON.parse(fs.readFileSync(path.join(A, 'minds_' + l, 'refs.json'), 'utf8')).slice(0, N).map(([f, t]) => [path.join(A, 'minds_' + l, f), t]);
  return { 'read speech EN': ['en', fleurs('en_us')], 'read speech FR': ['fr', fleurs('fr_fr')], 'phone calls EN': ['en', minds('en-US')], 'phone calls FR': ['fr', minds('fr-FR')] };
}
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
module.exports = { wav, norm, dist, sets, pct };

if (require.main === module) (async () => {
  const { TranscribeModel } = await import('transcribe-cpp');
  const t0 = performance.now();
  const m = await TranscribeModel.load(file, { backend });
  const loadMs = Math.round(performance.now() - t0);
  await m.transcribe(new Float32Array(16000 * 3), {}); // compile shaders
  const out = { model: path.basename(file), langMode, backend, loadMs }; const rows = [];
  for (const [name, [lang, clips]] of Object.entries(sets())) {
    let err = 0; let words = 0; let audio = 0; const ms = [];
    for (const [f, ref] of clips) {
      const pcm = wav(f); const t = performance.now();
      const r = await m.transcribe(pcm, { ...(langMode.includes('hint') ? { language: lang } : {}), ...(langMode.includes('clean') ? { transcriptStyle: 'clean' } : {}) });
      ms.push(performance.now() - t); audio += pcm.length / 16;
      const R = norm(ref); const H = norm(r.text); const d = dist(R, H); err += d; words += R.length;
      rows.push({ name, sec: +(pcm.length / 16000).toFixed(1), d, n: R.length, ref, hyp: r.text });
    }
    out[name] = { clips: clips.length, WER: +(100 * err / words).toFixed(1), medianMs: Math.round(pct(ms, 0.5)), p95Ms: Math.round(pct(ms, 0.95)), avgClipS: +(audio / clips.length / 1000).toFixed(1), xRealtime: Math.round(audio / ms.reduce((a, b) => a + b)) };
  }
  // Clips of fixed length: what the live app sees.
  const long = sets()['read speech EN'][1].map(([f]) => wav(f)).find((p) => p.length >= 16000 * 12) || new Float32Array(16000 * 12);
  out.byLengthMs = {};
  for (const s of [1, 2, 4, 8, 12]) { const t = []; for (let i = 0; i < 9; i++) { const a = performance.now(); await m.transcribe(long.subarray(0, 16000 * s), {}); t.push(performance.now() - a); } out.byLengthMs[s + 's'] = Math.round(pct(t, 0.5)); }
  console.log(JSON.stringify(out, null, 1));
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'out', `${path.basename(file)}.${langMode}.${backend}.json`), JSON.stringify({ out, rows }, null, 1));
  process.exit(0);
})();
