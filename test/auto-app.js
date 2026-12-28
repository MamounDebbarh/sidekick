// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// The real app with scripted sound, without any audible sound, mouse move or normal key: automatic answers, manual priority, click-through.
// node test/auto-app.js <data folder>    needs the voices, as test/auto.js. Uses the keys F13 to F18 and the second screen if there is one.
const { launch, sleep, run, foreground, ELECTRON, ROOT } = require('./drive'); const path = require('path'); const fs = require('fs'); const os = require('os'); const koffi = require('koffi');
const { CALLS, PROFILE } = require('./dialogues'); const { name } = require('./dialogue_parts');
const D = process.argv[2]; const c = CALLS.find((x) => x.id === 'sales-en');
const pcm = (who, t) => { const b = fs.readFileSync(path.join(D, 'voices', name(c[who], t) + '.f32')); return Buffer.from(Int16Array.from(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), (v) => v * 32767).buffer).toString('base64'); };
const u = koffi.load('user32.dll'); const key = u.func('void __stdcall keybd_event(uint8_t, uint8_t, uint32_t, uintptr_t)');
const P = koffi.struct('PT', { x: 'int', y: 'int' }); const at = u.func('intptr_t __stdcall WindowFromPoint(PT)'); const root = u.func('intptr_t __stdcall GetAncestor(intptr_t, uint32_t)');
const press = async (n) => { key(0x7c + n - 13, 0, 0, 0); key(0x7c + n - 13, 0, 2, 0); await sleep(350); };
let app; let bad = 0; const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', what, extra); };
(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sidekick-'));
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ ...PROFILE, resumeName: 'test', bounds: { x: -900, y: 300, width: 560, height: 480 }, auto: { holdSeconds: 12 }, hotkeys: { answer: 'F13', next: 'F14', type: 'F15', toggle: 'F16', auto: 'F17', through: 'F18' } }));
  const fg = foreground(); const a = app = await launch({ home }); await a.until('!document.querySelector("#start").disabled', 40000);
  const T = (s) => a.js(`document.querySelector("${s}").textContent`); const shot = async (n) => { const s = await a.cdp('Page.captureScreenshot'); fs.writeFileSync(path.join(D, n), Buffer.from(s.result.data, 'base64')); };
  // Two silent streams; say() puts a clip into one of them.
  await a.js(`(()=>{const ctx=window.tc=new AudioContext({sampleRate:16000,sinkId:{type:'none'}});const d=window.td={you:ctx.createMediaStreamDestination(),them:ctx.createMediaStreamDestination()};
    navigator.mediaDevices.getUserMedia=async()=>d.you.stream;navigator.mediaDevices.getDisplayMedia=async()=>d.them.stream;
    window.say=(ch,b)=>new Promise(r=>{const i=new Int16Array(Uint8Array.from(atob(b),x=>x.charCodeAt(0)).buffer);const f=ctx.createBuffer(1,i.length,16000);f.getChannelData(0).set(Float32Array.from(i,v=>v/32767));const s=ctx.createBufferSource();s.buffer=f;s.connect(d[ch]);s.onended=()=>r(1);s.start()});return 1})()`);
  const say = (who, t) => a.js(`say("${who}","${pcm(who, t)}")`); const L = (n) => c.lines[n].slice(2);
  check('automatic answers are off at first', (await T('#autos .on')) === 'Off');
  await shot('setup.png'); await a.js('document.querySelector("#start").click()'); await a.until('!!audio && audio.streams.length===2'); await sleep(2500);
  await say('them', L(6)[0]); await sleep(3000); check('off: a question gives no answer', /Listening/.test(await T('#answer')), await T('#answer'));
  await press(17); check('hotkey turns it on', (await T('#auto')) === 'Auto on'); await sleep(3000);
  check('no answer to an old question', /Listening/.test(await T('#answer')));
  await say('you', L(7)[0]); await sleep(1500); await say('them', L(8)[0]); await sleep(2500); check('small talk: quiet', /Listening/.test(await T('#answer')));
  await say('them', L(9)[0]); await sleep(L(9)[1]); const early = !/Listening/.test(await T('#answer')); let t = Date.now(); await say('them', L(9)[2]); t = Date.now();
  await a.until('/^Auto/.test(document.querySelector("#autoline").textContent)', 8000); check('split question answered once, after its end', !early, `${Date.now() - t} ms`); await sleep(1500);
  console.log('     ', await T('#autoline'), '=>', (await T('#answer')).slice(0, 100)); await shot('auto.png');
  const first = await T('#answer'); await say('them', L(14)[0]); await sleep(1500); check('a new answer waits while the first is read', (await T('#answer')) === first && /New answer/.test(await T('#autoline')), await T('#autoline'));
  await shot('waiting.png'); await a.js('document.querySelector("#autoline").click()'); await sleep(400); check('a click shows it', (await T('#answer')) !== first && /^Auto/.test(await T('#autoline')), (await T('#answer')).slice(0, 80));
  await press(13); await a.until('/complete/.test(document.querySelector("#meta").textContent)', 15000); const manual = await T('#answer'); await sleep(4000);
  check('manual answer has priority and stays', (await T('#answer')) === manual && (await T('#autoline')) === '', manual.slice(0, 80));
  // The speech process and both Claude processes die: automatic answers come back alone.
  const kids = (await run('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${a.child.pid}' | % { "$($_.ProcessId)|$($_.Name)|$($_.CommandLine)" }`])).trim().split(/\r?\n/).map((l) => l.split('|')).filter((k) => /claude/i.test(k[1]) || /node\.mojom|utility-sub-type=node/i.test(k[2]));
  await a.js('S.sttReady=false;1'); for (const k of kids) process.kill(+k[0]); await a.until('S.sttReady===true', 20000); await sleep(4000);
  await say('you', L(15)[0]); await sleep(1500); await say('them', L(11)[0]); await a.until('/^Auto.*(long|nobody)/.test(document.querySelector("#autoline").textContent)', 15000).catch(() => {});
  check(`works again after ${kids.length} processes were killed`, kids.length === 3 && /^Auto.*(long|nobody)/.test(await T('#autoline')), await T('#autoline'));
  // Click-through
  const w = () => a.windows().find((x) => x.title === 'Sidekick'); const r = w().rect; const under = () => root(at({ x: (r.left + r.right) >> 1, y: (r.top + r.bottom) >> 1 }), 2); const mine = () => String(under()) === String(w().h);
  const isOn = () => a.js('document.body.className==="through"&&!document.querySelector("#through").hidden');
  check('normal: the mouse reaches Sidekick', mine()); await press(18);
  check('click-through on: the mouse goes below, banner visible', !mine() && await isOn(), await T('#through')); check('still hidden from capture', w().excluded); await shot('through.png');
  await press(18); check('hotkey ends it', mine() && !(await isOn()));
  await press(18); await press(16); await press(16); check('hide and show ends it', mine() && !(await isOn()) && w().excluded);
  await press(18); const env = process.env.SIDEKICK_HOME; process.env.SIDEKICK_HOME = home; await run(ELECTRON, [ROOT]).catch(() => {}); if (env === undefined) delete process.env.SIDEKICK_HOME; await sleep(800); check('a second start of Sidekick ends it', mine() && !(await isOn()));
  await press(18); await a.js('document.querySelector("#end").click()'); await a.until('!document.querySelector("#setup").hidden'); check('end of call ends it', mine() && !(await isOn()));
  check('focus never taken', foreground() !== w().h, foreground() === fg ? '(same window in front)' : '(the user changed the window)');
  const file = fs.readdirSync(path.join(home, 'calls'))[0]; const md = fs.readFileSync(path.join(home, 'calls', file), 'utf8'); check('saved in the call file', /automatic answer to/.test(md));
  if (a.logs.length) console.log('LOGS', a.logs); console.log(bad ? `${bad} BAD` : 'all ok'); a.child.kill(); await sleep(500); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); process.exit(bad ? 1 : 0);
})().catch(async (e) => { console.error(e.message); if (app) { console.error(await app.js('document.body.innerText').catch(() => ''), app.logs, app.stdout().slice(-500), app.stderr().slice(-500)); app.child.kill(); } process.exit(1); });
