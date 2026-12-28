// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Measures answer latency on the warm session. Fictional context only.
// Usage: node bench/answers.js [model] [thinking]
const { AnswerEngine } = require('../src/answers');
const model = process.argv[2] || 'claude-haiku-5-5';
const thinking = process.argv[3] === 'thinking';
const context = {
  callType: 'sales',
  whoAmI: 'I am Alex, a freelance web developer. I build internal tools for small companies.',
  resume: 'Alex Martin. 9 years in React, Node.js and PostgreSQL. Built a stock tool for a bakery chain: 40 shops, order errors down 30%. '.repeat(12),
  callFile: 'Client: a logistics company, 60 people. They track deliveries in spreadsheets.',
};
const asks = [
  ['answer', 'Them: So, have you done anything similar for a company like ours?'],
  ['answer', 'You: Yes, a stock tool.\nThem: And how would you move us off the spreadsheets without stopping the work?'],
  ['next', 'Them: We lose about a day a week to copying data between files.'],
  ['answer', "Them: D'accord. Et combien de temps faudrait-il pour une première version ?"],
  ['type', '', 'What is the difference between a webhook and polling?'],
  ['answer', 'Them: Can your tool work when the driver has no network?'],
  ['next', "Them: On a déjà essayé un logiciel, mais les chauffeurs ne l'utilisaient pas."],
  ['answer', 'Them: What happens if you get sick or leave, who maintains it?'],
];
const e = new AnswerEngine({ model, thinking, context });
const rows = []; let i = 0;
const next = () => {
  if (i >= asks.length) {
    const med = (k) => rows.map((r) => r[k]).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
    const max = (k) => Math.max(...rows.map((r) => r[k]));
    console.log(JSON.stringify({ model, thinking, n: rows.length, firstMedian: med('first'), firstMax: max('first'), fullMedian: med('full'), fullMax: max('full') }));
    e.stop(); process.exit(0);
  }
  const [kind, transcript, question] = asks[i++];
  e.ask({ id: i, kind, transcript, question });
};
e.on('ready', ({ ms }) => { console.log(`warm in ${Math.round(ms)} ms`); next(); });
e.on('done', (d) => {
  rows.push({ first: Math.round(d.firstMs), full: Math.round(d.totalMs) });
  console.log(`[${Math.round(d.firstMs)} / ${Math.round(d.totalMs)} ms, cache ${d.usage?.cache_read_input_tokens}, in ${d.usage?.input_tokens}, words ${d.text.split(/\s+/).length}] ${d.text.replace(/\n/g, ' | ')}`);
  next();
});
e.on('error', (x) => { console.log('ERROR', x); process.exit(1); });
e.on('lost', (x) => { console.log('LOST', x); process.exit(1); });
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 90000);
e.start();
