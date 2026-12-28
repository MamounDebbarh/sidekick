// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Speech to text in its own process. Two channels share one speech model.
// In:  {type:'init', model, vad, options} {type:'pcm', ch, pcm} {type:'flush', id} {type:'reset'}
//      {type:'auto', on, model, confidence, longPauseMs} watches when Them stops speaking
// Out: {type:'turn', text, at, stage, silenceMs, spokenEnd} Them may have finished; text is what 'final' did not send yet
//      {type:'resume'} Them continues after a 'turn'
//      {type:'ready', backend} {type:'partial'|'final', ch, text, at, ms} {type:'flushed', id} {type:'fatal', message}
const { Segmenter } = require('./segmenter');
const { TurnTracker, unfinished } = require('./turns');

const PARTIAL_MS = 700;
const port = process.parentPort; // Electron; the tests run this file with child_process.fork
const send = (m) => (port ? port.postMessage(m) : process.send(m));
let turnSession = null; let turnModel = null; let tracker = null; let autoJob = 0; let lastThem = '';
let asr; let options = {}; let chans = {};
const finals = []; const waiters = []; let busy = false;

function join(frames) {
  const out = new Float32Array(frames.length * 512);
  frames.forEach((f, i) => out.set(f, i * 512));
  return out;
}

async function pump() {
  if (busy || !asr) return;
  busy = true;
  try {
    for (;;) {
      let job = finals.shift();
      if (!job) {
        // Live preview of a segment still being spoken.
        const now = Date.now();
        const c = Object.values(chans).find((x) => x.seg.speaking && x.seg.voiced > 6 && now - x.lastPartial > PARTIAL_MS && x.seg.frames.length !== x.partialLen);
        if (!c) break;
        c.lastPartial = now; c.partialLen = c.seg.frames.length;
        job = { ch: c.name, frames: c.seg.frames.slice(), at: c.seg.startedAt, partial: true };
      }
      if (job.turn && !job.frames) { endTurn(job, ''); continue; }
      const t = performance.now();
      try {
        const r = await asr.transcribe(join(job.frames), options);
        const text = r.text.trim();
        if (job.turn) { endTurn(job, text); continue; }
        if (!job.partial && job.ch === 'them') lastThem = text;
        if (text || !job.partial) send({ type: job.partial ? 'partial' : 'final', ch: job.ch, text, at: job.at, ms: performance.now() - t });
      } catch (e) { send({ type: 'warn', message: 'Speech model: ' + e.message }); }
    }
  } finally { busy = false; }
  while (waiters.length) waiters.shift()();
}

async function init({ model, vad, options: o }) {
  const { TranscribeModel } = await import('transcribe-cpp');
  options = o || {};
  const vadModel = await TranscribeModel.load(vad, { backend: 'cpu' });
  for (const name of ['you', 'them']) {
    const c = { name, lastPartial: 0, partialLen: 0, chain: Promise.resolve(), vad: vadModel.createVadSession() };
    c.seg = new Segmenter((frames, at) => { finals.push({ ch: name, frames, at }); pump(); });
    chans[name] = c;
  }
  const m = await TranscribeModel.load(model, { backend: 'auto' });
  if (options.transcriptStyle && !m.supports('transcript_style')) delete options.transcriptStyle;
  await m.transcribe(new Float32Array(48000), options); // first run compiles the GPU code
  asr = m;
  send({ type: 'ready', backend: m.backend || '' });
  pump();
}

function onPcm(c, pcm) {
  c.chain = c.chain.then(async () => {
    const { probs } = await c.vad.streamFeed(pcm);
    probs.forEach((p, i) => {
      const frame = pcm.slice(i * 512, (i + 1) * 512);
      c.seg.push(p, frame); if (c.name === 'them') tracker?.push(p, frame);
    });
    if (c.seg.speaking) pump();
  }).catch((e) => send({ type: 'warn', message: 'Voice detection: ' + e.message }));
}

// The turn event goes through the same queue as the texts, so it never arrives before the words it is about.
function onTurnEnd(stage, silenceMs) {
  const seg = chans.them.seg; const open = seg.speaking && seg.voiced >= 5;
  const turn = { type: 'turn', text: '', at: open ? seg.startedAt : 0, stage, silenceMs, spokenEnd: Date.now() - silenceMs };
  finals.push({ turn, seq: tracker.seq, frames: open ? seg.frames.slice() : null, ch: 'them' }); pump();
}
function endTurn({ turn, seq }, text) {
  if (tracker?.seq !== seq) return; // Them already continued
  const words = text || lastThem;
  if (turn.stage === 'question' ? !words.endsWith('?') : turn.stage !== 'long' && unfinished(words)) tracker.defer(); else send({ ...turn, text });
}
async function setAuto({ on, model, confidence, longPauseMs }) {
  const job = ++autoJob; tracker = null; if (!on) return;
  if (!turnSession) {
    const { TranscribeModel } = await import('transcribe-cpp');
    turnModel = await TranscribeModel.load(model, { backend: 'cpu' }); turnSession = turnModel.createTurnSession();
  }
  if (job !== autoJob) return; // switched again while the model was loading
  tracker = new TurnTracker({
    confidence, longPauseMs, onEnd: onTurnEnd, onResume: () => send({ type: 'resume' }),
    onPause: async (frames) => { try { return (await turnSession.run(join(frames))).p; } catch { return 0; } }, // then the long pause decides
  });
}

async function flush(id) {
  await Promise.all(Object.values(chans).map((c) => c.chain.then(() => c.seg.cut())));
  if (busy || finals.length) await new Promise((r) => { waiters.push(r); pump(); });
  send({ type: 'flushed', id });
}

function onMessage(m) {
  if (m.type === 'init') init(m).catch((e) => send({ type: 'fatal', message: e.message }));
  else if (m.type === 'pcm' && chans[m.ch]) onPcm(chans[m.ch], m.pcm);
  else if (m.type === 'flush') flush(m.id);
  else if (m.type === 'reset') for (const c of Object.values(chans)) c.chain = c.chain.then(() => { c.vad.streamReset(); c.seg.reset(); if (c.name === 'them') tracker?.reset(); });
  else if (m.type === 'auto') setAuto(m).catch((e) => send({ type: 'warn', message: 'Automatic answers: ' + e.message }));
}
if (port) port.on('message', ({ data }) => onMessage(data)); else process.on('message', onMessage);
