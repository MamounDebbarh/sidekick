// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Latency on ambiguous requests (cut-off or off-topic questions). Usage: node bench/hard.js <thinking|off>
const { AnswerEngine } = require('../src/answers');
const T = ["Them: Bonjour. Je déménage le mois prochain, et je me demande s'il faut prévenir mon assurance ou si c'est automatique.", 'Them: We track all our deliveries in spreadsheets. Have you ever built something', 'Them: Okay. And what is the difference between a web', "Them: Bonjour. Je déménage le mois prochain, et je me demande", 'Them: So the thing is, last year we, well, you know how it goes.', 'Them: And if it was you, which one would you'];
const on = process.argv[2] === 'thinking';
const e = new AnswerEngine({ model: 'claude-haiku-5-5', thinking: on, context: { callType: 'sales', whoAmI: 'I am Alex, a freelance web developer.', resume: 'Built a stock tool for a bakery chain with 40 shops. Order errors down 30%.' } }); let i = 0; const out = []; const txt = [];
const next = () => { if (i >= 12) { const s = (k) => out.map((x) => x[k]).sort((a, b) => a - b); const f = s(0); const t = s(1); console.log(`thinking ${on}: first median ${f[6]} max ${f[11]}, full median ${t[6]} max ${t[11]}`); console.log(txt.slice(0, 6).join('\n')); e.stop(); process.exit(0); } e.ask({ id: ++i, kind: 'answer', transcript: T[(i - 1) % 6] }); };
e.on('ready', next); e.on('done', (d) => { out.push([Math.round(d.firstMs), Math.round(d.totalMs)]); txt.push('  ' + d.text.replace(/\n+/g, ' | ').slice(0, 230)); next(); }); e.on('error', (x) => { console.log(x); process.exit(1); });
e.start();
