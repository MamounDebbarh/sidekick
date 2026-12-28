// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// A full test call on the real app: sound on both channels, real hotkeys, real answers.
const { launch, run, sleep, play, hotkey, foreground } = require('./drive'); const path = require('path'); const fs = require('fs'); const os = require('os');
const dir = path.join(__dirname, '../data/test'); fs.mkdirSync(dir, { recursive: true });
const say = (voice, name, vol, text) => run('powershell', ['-NoProfile', '-File', path.join(__dirname, 'say.ps1'), voice, path.join(dir, name), String(vol), text]);
(async () => {
  const YOU = 'Hello, thank you for your time today. I build internal tools for small companies.';
  const Q1 = 'We track all our deliveries in spreadsheets. Have you ever built something similar for a company like ours?';
  const Q2 = 'Okay. And what is the difference between a web hook and polling?';
  await Promise.all([say('Microsoft David Desktop', 'you.wav', 80, YOU), say('Microsoft Zira Desktop', 'q1.wav', 12, Q1), say('Microsoft Zira Desktop', 'q2.wav', 12, Q2)]);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sidekick-'));
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ callType: 'sales', whoAmI: 'I am Alex, a freelance web developer.', resume: 'Built a stock tool for a bakery chain with 40 shops. Order errors down 30%.', resumeName: 'test.md' }));
  const t0 = Date.now();
  const a = await launch({ home });
  // Only the microphone is replaced, by a file. "Them" is the real sound that Windows plays.
  const pcm = fs.readFileSync(path.join(dir, 'you.wav')).toString('base64');
  await a.js(`navigator.mediaDevices.getUserMedia=async()=>{const c=new AudioContext();const b=await c.decodeAudioData(Uint8Array.from(atob("${pcm}"),x=>x.charCodeAt(0)).buffer);const s=c.createBufferSource();s.buffer=b;const d=c.createMediaStreamDestination();s.connect(d);s.start(c.currentTime+1);return d.stream};1`);
  await a.until('!document.querySelector("#start").disabled'); console.log('ready to start after', Date.now() - t0, 'ms');
  console.log('output:', await a.js('document.querySelector("#out").textContent'));
  // Sampled all the time: does Sidekick itself ever take the keyboard before the user types?
  const own = a.windows()[0].h; let stolen = 0; let samples = 0; const watch = setInterval(() => { samples++; if (foreground() === own) stolen++; }, 25);
  await a.js('document.querySelector("#start").click()');
  await a.until('document.querySelector("#log .you:not(.partial)")!=null').catch(() => console.log('NO YOU TEXT'));
  const show = async () => console.log((await a.js('document.querySelector("#log").innerText')), '\n---');
  const notice = async () => { const n = await a.js('document.querySelector("#notice").hidden?"":document.querySelector("#notice").textContent'); if (n) console.log('NOTICE:', n); };
  await notice();
  const waitDone = async () => { await a.until('/complete/.test(document.querySelector("#meta").textContent)'); console.log('ANSWER', await a.js('document.querySelector("#answer").innerText'), '\n =>', await a.js('document.querySelector("#meta").textContent')); };
  for (const [wav, key] of [['q1.wav', 1], ['q2.wav', 1], [null, 2]]) {
    if (wav) { await play(path.join(dir, wav)); } hotkey(key);
    await a.until('document.querySelector("#meta").textContent===""', 3000).catch(() => {}); await waitDone(); await sleep(300);
  }
  if (process.argv.includes('fr')) { require('./clip')(path.join(dir, 'fr.wav')); await play(path.join(dir, 'fr.wav')); hotkey(1); await a.until('document.querySelector("#meta").textContent===""', 3000).catch(() => {}); await waitDone(); }
  await show(); await notice();
  clearInterval(watch); console.log('Sidekick had focus in', stolen, 'of', samples, 'samples'); const fg = foreground();
  const extra = a.windows().filter((w) => !w.excluded); console.log('unprotected windows:', extra.length);
  // Typing takes the keyboard, then gives it back.
  hotkey(3); await sleep(400); const typing = a.windows()[0]; console.log('typing: focused', foreground() === own, 'tool', typing.tool, 'excluded', typing.excluded, 'field', await a.js('document.activeElement.id'));
  await a.cdp('Input.insertText', { text: 'In one line: what is REST?' }); await a.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await a.until('document.querySelector("#meta").textContent===""', 3000).catch(() => {}); await waitDone();
  console.log('focus returned:', foreground() === fg);
  if (process.argv.includes('shot')) { const r = await a.cdp('Page.captureScreenshot'); fs.writeFileSync(path.join(dir, 'live.png'), Buffer.from(r.result.data, 'base64')); }
  await a.js('document.querySelector("#end").click()'); await a.until('!document.querySelector("#setup").hidden');
  if (process.argv.includes('shot')) { const r = await a.cdp('Page.captureScreenshot'); fs.writeFileSync(path.join(dir, 'setup.png'), Buffer.from(r.result.data, 'base64')); }
  const calls = path.join(home, 'calls'); console.log('FILE\n' + fs.readFileSync(path.join(calls, fs.readdirSync(calls)[0]), 'utf8'));
  if (a.logs.length) console.log('LOGS', a.logs); if (process.argv.includes('err')) console.log(a.stderr().slice(-1500));
  await a.js('document.querySelector("#quit").click()').catch(() => {}); await sleep(800); console.log('exited:', a.child.exitCode !== null);
  a.child.kill(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
