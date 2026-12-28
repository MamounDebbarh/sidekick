// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Writes one French phone clip from the benchmark set as a quiet 16 kHz wav.
const fs = require('fs'); const path = require('path'); const { wav } = require('../bench/stt');
module.exports = (out) => {
  const d = path.join(__dirname, '../bench/audio/minds_fr-FR'); const refs = JSON.parse(fs.readFileSync(path.join(d, 'refs.json'), 'utf8'));
  const [f, ref] = refs.find(([, t]) => /quelles étaient les démarches/.test(t)); console.log('FR reference:', ref);
  const x = wav(path.join(d, f)); let max = 0; for (const v of x) max = Math.max(max, Math.abs(v));
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(v / max * 0.08 * 32767), 44 + i * 2)); fs.writeFileSync(out, b);
};
