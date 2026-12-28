// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Only the decision (answer or stay quiet), without audio: fast check after a change of the instructions.
// node test/auto-text.js <tune|check|all> [model] [repeats]
const { AutoAnswer } = require('../src/auto'); const { AnswerEngine } = require('../src/answers'); const { CALLS, PROFILE } = require('./dialogues');
const [, , set = 'tune', model = 'claude-haiku-5-5', repeats = '4'] = process.argv;
async function run(call, joined) { // joined: the words before a pause come together with the rest
  let clock = 1e6; const res = [];
  const auto = new AutoAnswer({ now: () => clock, options: { checksPerMinute: 1e9 }, createEngine: () => new AnswerEngine({ model, auto: true, context: { callType: call.type, ...PROFILE, callFile: '' } }) });
  await new Promise((r) => auto.engine.on('ready', r));
  for (const [who, expected, ...ps] of call.lines) {
    if (who === 'you') { auto.line('You', ps[0], 0); continue; }
    const texts = ps.filter((p) => typeof p === 'string');
    for (const [i, text] of texts.entries()) {
      const last = i === texts.length - 1; if (joined && !last) { auto.line('Them', text, 0); continue; } clock += 60000; const t = performance.now();
      const got = await new Promise((r) => {
        const end = (v) => { auto.removeAllListeners(); r(v); };
        auto.on('done', (d) => end(['ANSWER', d.text])); auto.on('skip', (s) => end([s.reason, ''])); auto.on('trouble', (m) => end(['error', m]));
        auto.line('Them', text, 0); auto.turn({ text: '', spokenEnd: clock, stage: texts.length > 1 ? 'long' : 'short' });
      });
      const ok = (got[0] === 'ANSWER') === (last && expected === 'answer');
      res.push({ ok, call: call.id, text, got: got[0], answer: got[1], ms: performance.now() - t });
    }
  }
  auto.stop(); return res;
}
(async () => {
  const jobs = []; for (let i = 0; i < Number(repeats); i++) jobs.push(...CALLS.filter((c) => set === 'all' || c.set === set || c.id === set).map((c) => [c, i % 2 === 1])); const all = [];
  await Promise.all(Array.from({ length: 8 }, async () => { while (jobs.length) all.push(...await run(...jobs.shift())); }));
  const bad = {}; for (const r of all.filter((x) => !x.ok)) { const k = `${r.call}: ${r.text.slice(0, 90)} -> ${r.got}`; bad[k] = (bad[k] || 0) + 1; }
  for (const [k, n] of Object.entries(bad)) console.log(`${n}x ${k}`);
  console.log(`${model}: ${all.filter((r) => r.ok).length}/${all.length} right`); process.exit(0);
})();
