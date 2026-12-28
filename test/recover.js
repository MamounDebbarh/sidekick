// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Kills the speech process and the Claude process during a call; both must come back. Also: real microphone, drag.
const { launch, sleep, hotkey, run, foreground } = require('./drive'); const path = require('path'); const fs = require('fs'); const os = require('os'); const koffi = require('koffi');
(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sidekick-')); const a = await launch({ home });
  await a.until('!document.querySelector("#start").disabled'); await a.until('document.querySelector("#out").textContent!==""'); console.log(await a.js('document.querySelector("#out").textContent'));
  await a.js('window.__n={you:0,them:0};1'); await a.js('document.querySelector("#start").click()'); await sleep(2500);
  console.log('sound blocks arriving:', await a.js('JSON.stringify(seen)==="{}"?"none":JSON.stringify({you:Date.now()-seen.you,them:Date.now()-seen.them,heardYou:heard.you>0})'));
  const kids = () => run('powershell', ['-NoProfile', '-Command', `$all=Get-CimInstance Win32_Process; $all | ? {$_.ParentProcessId -eq ${a.child.pid}} | % { "$($_.ProcessId)|$($_.Name)|$($_.CommandLine)" }`]).then((o) => o.trim().split(/\r?\n/).map((l) => l.split('|')));
  const ask = async (label) => { await a.js('document.querySelector("#meta").textContent="";document.querySelector("#q").value="";1'); await a.js('api.invoke("ask",{kind:"type",question:"Say one short fact about Paris."})'); await a.until('/complete/.test(document.querySelector("#meta").textContent)', 25000); console.log(label, await a.js('document.querySelector("#meta").textContent')); };
  console.log('state', await a.js('JSON.stringify({notice:document.querySelector("#notice").textContent,live,audio:!!audio,ctx:audio?.ctx?.state,streams:audio?.streams?.length})'), a.logs, a.stderr().slice(-300));
  await ask('answer before:');
  let k = await kids(); const claude = k.find((x) => /claude/i.test(x[1])); const speech = k.find((x) => /node\.mojom|utility-sub-type=node/i.test(x[2]));
  console.log('claude process', !!claude, 'speech process', !!speech);
  process.kill(+claude[0]); process.kill(+speech[0]); await sleep(300); const t = Date.now();
  await a.until('S.sttReady===true', 20000).catch((e) => console.log(e.message)); await sleep(2500);
  await ask('answer after both were killed:'); console.log('speech back:', await a.js('S.sttReady'), Date.now() - t, 'ms; notice:', await a.js('document.querySelector("#notice").textContent'));
  // Drag by the title bar with the real mouse, then put the mouse back.
  const u = koffi.load('user32.dll'); const P = koffi.struct('POINT', { x: 'int', y: 'int' }); const get = u.func('bool __stdcall GetCursorPos(_Out_ POINT*)'); const set = u.func('bool __stdcall SetCursorPos(int,int)'); const me = u.func('void __stdcall mouse_event(uint32_t,uint32_t,uint32_t,uint32_t,uintptr_t)');
  const p0 = {}; get(p0); const fg = foreground(); const r0 = a.windows()[0].rect; const x = r0.left + 200; const y = r0.top + 18;
  set(x, y); me(2, 0, 0, 0, 0); await sleep(80); for (let i = 1; i <= 8; i++) { set(x + i * 10, y + i * 5); await sleep(20); } me(4, 0, 0, 0, 0); await sleep(150); set(p0.x, p0.y);
  const r1 = a.windows()[0].rect; console.log('dragged by', r1.left - r0.left, r1.top - r0.top, 'focus kept:', foreground() === fg);
  await a.js('document.querySelector("#end").click()'); await a.until('!document.querySelector("#setup").hidden'); await sleep(400);
  const shot = await a.cdp('Page.captureScreenshot'); fs.writeFileSync(path.join(__dirname, '../data/test/setup.png'), Buffer.from(shot.result.data, 'base64'));
  // Document reading: a real PDF made by Chromium.
  const pdf = await a.cdp('Page.printToPDF'); if (pdf.result) { fs.writeFileSync(path.join(home, 'x.pdf'), Buffer.from(pdf.result.data, 'base64')); console.log('pdf text:', (await require('../src/store').readDocument(path.join(home, 'x.pdf'))).slice(0, 80)); } else console.log('pdf', pdf.error);
  if (a.logs.length) console.log('LOGS', a.logs); a.child.kill(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
