// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Hotkey pressed while the speaker is still talking: time for the last words, first token and full answer.
const { launch, sleep, play, hotkey, run } = require('./drive'); const path = require('path'); const fs = require('fs'); const os = require('os');
process.env.SIDEKICK_DEBUG = '1';
(async () => {
  const dir = path.join(__dirname, '../data/test'); require('./clip')(path.join(dir, 'fr.wav'));
  const a = await launch({ home: fs.mkdtempSync(path.join(os.tmpdir(), 'sidekick-')), stdout: true });
  await a.js('navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;1');
  await a.until('!document.querySelector("#start").disabled'); await a.js('document.querySelector("#start").click()'); await sleep(2500);
  for (const [w, cut] of [['q1.wav', 5200], ['fr.wav', 9000], ['q2.wav', 3300], ['fr.wav', 13500], ['q1.wav', 4500]]) {
    const p = play(path.join(dir, w)); await sleep(cut); hotkey(1); const t = performance.now();
    await a.until('document.querySelector("#meta").textContent===""', 3000).catch(() => {}); await a.until('/complete/.test(document.querySelector("#meta").textContent)');
    console.log(w, cut, await a.js('document.querySelector("#meta").textContent'), Math.round(performance.now() - t)); await p; await sleep(500);
  }
  console.log(a.stdout()); await a.js('document.querySelector("#end").click()'); await sleep(1500); a.child.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
