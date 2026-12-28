// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Latency after a pause. Usage: node bench/idle.js <pauseSeconds> <repeats>
const { AnswerEngine } = require('../src/answers');
const gap = +process.argv[2]; const reps = +process.argv[3]; const Q = ['What is a mutex?', 'What is CORS?', 'What is tail latency?', 'What is Docker?', 'What is idempotency?', 'What is a B-tree?'];
const e = new AnswerEngine({ model: 'claude-haiku-5-5', context: { callType: 'qa', whoAmI: 'I am Alex.' } }); let i = 0; const out = [];
const next = () => { if (i >= reps) { console.log(`pause ${gap} s: first/full ms`, out.join('  ')); e.stop(); process.exit(0); } setTimeout(() => e.ask({ id: ++i, kind: 'type', question: Q[i % Q.length] }), gap * 1000); };
e.on('ready', next); e.on('done', (d) => { out.push(`${Math.round(d.firstMs)}/${Math.round(d.totalMs)}`); next(); }); e.on('error', (x) => { console.log(x); process.exit(1); });
e.start();
