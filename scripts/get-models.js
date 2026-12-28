// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Downloads the speech models into models/. Skips files that are complete.
const fs = require('fs'); const path = require('path'); const { Readable } = require('stream'); const { pipeline } = require('stream/promises');
const H = 'https://huggingface.co/handy-computer';
const FILES = [
  ['silero-vad-v6.2-F32.gguf', `${H}/silero-vad-v6.2-gguf/resolve/main/silero-vad-v6.2-F32.gguf`, 1241056],
  ['smart-turn-v3.2-Q8_0.gguf', `${H}/smart-turn-v3.2-gguf/resolve/main/smart-turn-v3.2-Q8_0.gguf`, 10658336],
  ['cohere-transcribe-2.0-nano-Q8_0.gguf', `${H}/cohere-transcribe-2.0-nano-gguf/resolve/main/cohere-transcribe-2.0-nano-Q8_0.gguf`, 527797280],
  ['parakeet-ultra-Q8_0.gguf', `${H}/parakeet-ultra-gguf/resolve/main/parakeet-ultra-Q8_0.gguf`, 740363168],
];
(async () => {
  const dir = path.join(__dirname, '..', 'models'); fs.mkdirSync(dir, { recursive: true });
  for (const [name, url, size] of FILES) {
    const to = path.join(dir, name);
    if (fs.existsSync(to) && fs.statSync(to).size === size) continue;
    console.log(`Downloading ${name} (${Math.round(size / 1e6)} MB)...`);
    const r = await fetch(url); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(to + '.part'));
    if (fs.statSync(to + '.part').size !== size) throw new Error(`${name}: incomplete download`);
    fs.renameSync(to + '.part', to);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
