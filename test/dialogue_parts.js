// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Lists every spoken part with a stable name: node test/dialogue_parts.js > parts.json
const { createHash } = require('crypto'); const { CALLS } = require('./dialogues');
const name = (voice, text) => createHash('sha1').update(voice + text).digest('hex').slice(0, 16);
if (require.main === module) { const m = new Map(); for (const c of CALLS) for (const [who, , ...ps] of c.lines) for (const p of ps) if (typeof p === 'string') m.set(name(c[who], p), [name(c[who], p), c[who], c.lang, p]); console.log(JSON.stringify([...m.values()])); }
module.exports = { name };
