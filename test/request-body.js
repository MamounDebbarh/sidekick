// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Shows exactly what would be sent to the model. A local dummy server receives it; nothing is forwarded, headers are ignored.
const http = require('http'); const { AnswerEngine } = require('../src/answers');
const srv = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
  if (q.method === 'POST' && /messages/.test(q.url)) { const j = JSON.parse(b); console.log(JSON.stringify({ model: j.model, thinking: j.thinking, effort: j.output_config, tools: j.tools?.length || 0, system: j.system, messages: j.messages }, null, 1)); process.exit(0); }
  r.writeHead(404); r.end('{}'); }); }).listen(0, '127.0.0.1', () => {
  const sdk = import('@anthropic-ai/claude-agent-sdk'); sdk.then(() => {
    const e = new AnswerEngine({ model: 'claude-haiku-5-5', context: { callType: 'qa', whoAmI: 'I am Alex.' } });
    e.extraEnv = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${srv.address().port}` }; e.start();
  }); });
setTimeout(() => { console.log('nothing received'); process.exit(1); }, 30000);
