// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Automatic answers against scripted calls, in real time, with the real speech worker and the real Claude login.
// node test/auto.js <data folder> <tune|check|all> [model] [key=value ...]     needs the voices (see README)
const { fork } = require('child_process'); const fs = require('fs'); const path = require('path');
const { AutoAnswer, DEFAULTS } = require('../src/auto'); const { AnswerEngine } = require('../src/answers');
const { CALLS, PROFILE } = require('./dialogues'); const { name } = require('./dialogue_parts');
const [, , D, set, model = 'claude-haiku-5-5', ...kv] = process.argv;
const options = {}; for (const x of kv) { const [k, v] = x.split('='); options[k] = Number(v); }
const o = { ...DEFAULTS, ...options }; const M = path.join(__dirname, '..', 'models');
const speech = fs.readdirSync(M).find((f) => /cohere/i.test(f)); const vad = fs.readdirSync(M).find((f) => /vad/i.test(f)); const turn = fs.readdirSync(M).find((f) => /smart-turn/i.test(f));
const load = (v, t) => { const b = fs.readFileSync(path.join(D, 'voices', name(v, t) + '.f32')); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(call) {
  const w = fork(path.join(__dirname, '..', 'src', 'stt-worker.js'), { serialization: 'advanced' });
  const events = []; const log = (type, x) => events.push({ type, t: Date.now(), ...x });
  await new Promise((ok, no) => { w.on('message', (m) => { if (m.type === 'ready') ok(); if (m.type === 'fatal') no(new Error(m.message)); }); w.send({ type: 'init', model: path.join(M, speech), vad: path.join(M, vad), options: { transcriptStyle: 'clean' } }); });
  w.send({ type: 'auto', on: true, model: path.join(M, turn), confidence: o.confidence, longPauseMs: o.longPauseMs });
  let ready; const isReady = new Promise((r) => { ready = r; });
  const auto = new AutoAnswer({ options, history: call.history, createEngine: () => { const e = new AnswerEngine({ model, auto: true, context: { callType: call.type, ...PROFILE, callFile: '' } }); e.on('ready', ready); return e; } });
  w.on('message', (m) => {
    if (m.type === 'final') { log('final', { ch: m.ch, text: m.text }); auto.line(m.ch === 'you' ? 'You' : 'Them', m.text, m.at); }
    if (m.type === 'turn') { log('turn', { stage: m.stage, text: m.text }); auto.turn(m); }
    if (m.type === 'resume') { log('resume'); auto.resume(); }
    if (m.ms > 400) log('slow', { text: `${Math.round(m.ms)} ms ${m.type} ${m.text.slice(0, 120)}` });
    if (m.type === 'warn') log('warn', { text: m.message });
  });
  const answers = [];
  auto.on('show', (a) => { answers.push({ ...a, t: Date.now() }); log('show', a); });
  auto.on('done', (a) => { const x = answers.find((y) => y.id === a.id); if (x) { x.text = a.text; x.doneAt = Date.now(); } });
  auto.on('skip', (s) => log('skip', s)); auto.on('trouble', (m) => log('trouble', { text: m }));
  await isReady; await sleep(500);
  // Both channels get audio all the time, as in the app. 96 ms blocks with low noise.
  let queue = []; let stop = false; const noise = () => { const b = new Float32Array(1536); for (let i = 0; i < 1536; i++) b[i] = (Math.random() - 0.5) * 0.0006; return b; };
  const pump = (async () => {
    let next = Date.now();
    while (!stop) {
      const you = noise(); const them = noise(); const job = queue[0];
      if (job) { const b = job.who === 'you' ? you : them; const n = Math.min(1536, job.pcm.length - job.pos); for (let i = 0; i < n; i++) b[i] += job.pcm[job.pos + i]; job.pos += n; if (job.pos >= job.pcm.length) { queue.shift(); job.done(Date.now() - (1536 - n) / 16); } }
      w.send({ type: 'pcm', ch: 'you', pcm: you }); w.send({ type: 'pcm', ch: 'them', pcm: them });
      next += 96; await sleep(Math.max(0, next - Date.now()));
    }
  })();
  const say = (who, pcm) => new Promise((done) => queue.push({ who, pcm, pos: 0, done }));
  const lines = [];
  for (const [who, expected, ...parts] of call.lines) {
    const l = { who, expected, text: parts.filter((p) => typeof p === 'string').join(' | '), start: Date.now(), end: 0 };
    for (const p of parts) { if (typeof p === 'number') await sleep(p); else l.end = await say(who, load(call[who], p)); }
    lines.push(l);
    // Them waits for the user, who needs time to read; between other lines a normal gap.
    await sleep(expected === 'answer' ? 4500 : who === 'them' ? 2200 : 700);
  }
  await sleep(1500); stop = true; await pump; auto.stop(); w.kill();
  for (const l of lines.filter((x) => x.who === 'them')) {
    const i = lines.indexOf(l); const until = lines[i + 1]?.who === 'them' ? lines[i + 1].start : (lines.slice(i + 1).find((x) => x.who === 'them')?.start ?? Infinity);
    l.answers = answers.filter((a) => a.t >= l.start && a.t < until);
    l.early = l.answers.some((a) => a.t < l.end); const good = l.answers.filter((a) => a.t >= l.end); l.firstMs = good.length ? good[0].t - l.end : null;
    l.fullMs = good.length && good[0].doneAt ? good[0].doneAt - l.end : null; l.answer = good.at(-1)?.text;
    l.result = l.expected === 'quiet' ? (l.answers.length ? 'FALSE' : 'ok') : l.early ? 'EARLY' : good.length ? 'ok' : 'MISS';
  }
  return { id: call.id, lang: call.lang, lines, events, stats: auto.stats };
}

(async () => {
  // Each call runs in two halves at the same time; the second half gets the first one as earlier lines.
  const calls = CALLS.filter((c) => set === 'all' || c.set === set || c.id === set).flatMap((c) => {
    let h = Math.floor(c.lines.length / 2); while (h < c.lines.length && !(c.lines[h - 1][0] === 'them' && c.lines[h][0] === 'you')) h++;
    if (h >= c.lines.length) h = c.lines.length; // no good place to cut
    const history = c.lines.slice(0, h).map(([who, , ...ps]) => ({ who: who === 'you' ? 'You' : 'Them', text: ps.filter((x) => typeof x === 'string').join(' ') }));
    return [{ ...c, lines: c.lines.slice(0, h), history: [] }, { ...c, lines: c.lines.slice(h), history }].filter((x) => x.lines.length);
  }); const out = [];
  await Promise.all(calls.map(async (c, i) => { await sleep(i * 700); out.push(await run(c)); }));
  const theirs = out.flatMap((r) => r.lines.filter((l) => l.who === 'them').map((l) => ({ ...l, id: r.id })));
  for (const l of theirs) if (l.result !== 'ok') console.log(`${l.result} ${l.id}: ${l.text.slice(0, 100)} -> ${(l.answers[0]?.text || '').slice(0, 80).replace(/\n/g, ' / ')}`);
  const need = theirs.filter((l) => l.expected === 'answer'); const quiet = theirs.filter((l) => l.expected === 'quiet'); const n = (k) => theirs.filter((l) => l.result === k).length;
  const pct = (xs, p) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]); };
  const f = need.map((l) => l.firstMs); const g = need.map((l) => l.fullMs); const sum = (k) => out.reduce((a, r) => a + r.stats[k], 0);
  console.log(`${model} ${set}: answered ${need.filter((l) => l.result === 'ok').length}/${need.length}, missed ${n('MISS')}, before the end ${n('EARLY')}, false ${n('FALSE')}/${quiet.length}`);
  console.log(`first words ms: median ${pct(f, 0.5)}, p90 ${pct(f, 0.9)}, max ${pct(f, 1)}; full answer: median ${pct(g, 0.5)}, p90 ${pct(g, 0.9)}`);
  console.log(`Claude checks ${sum('requests')} for ${theirs.length} turns (${sum('local')} stopped locally); tokens in ${sum('tokensIn')}, cached ${sum('tokensCached')}, out ${sum('tokensOut')}`);
  fs.writeFileSync(path.join(D, `result-${set}-${model}.json`), JSON.stringify(out, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
