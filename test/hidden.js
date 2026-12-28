// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Proves that a real screen capture does not contain the window, with an unprotected control.
const { launch, windows, run, sleep, ELECTRON, hotkey, foreground } = require('./drive'); const path = require('path'); const fs = require('fs'); const os = require('os');
(async () => {
  const dir = path.join(__dirname, '../data/test'); fs.mkdirSync(dir, { recursive: true });
  const before = foreground();
  const a = await launch({ home: fs.mkdtempSync(path.join(os.tmpdir(), 'sidekick-')) });
  await a.until('!!document.querySelector("#types button")'); await sleep(600);
  // Bright marker so that the result is easy to measure.
  await a.js('document.body.innerHTML=\'<div style="height:100vh"></div>\'; document.body.style.background="#ff00ff"; 1').catch(() => {});
  const w = a.windows(); console.log('windows:', w.map(({ h, ...x }) => JSON.stringify(x)).join('\n'));
  console.log('focus kept at start:', foreground() === before);
  const r = w.find((x) => x.title === 'Sidekick').rect; const box = [r.left, r.top, r.right - r.left, r.bottom - r.top].map(String);
  const cap = (name, mode) => run(ELECTRON, [path.join(__dirname, 'capture.js'), ...box, path.join(dir, name), mode || 'dxgi']);
  const gdi = (name) => run('powershell', ['-NoProfile', '-Command', `Add-Type -A System.Drawing;$b=New-Object Drawing.Bitmap ${box[2]},${box[3]};$g=[Drawing.Graphics]::FromImage($b);$g.CopyFromScreen(${box[0]},${box[1]},0,0,$b.Size);$b.Save('${path.join(dir, name)}')`]);
  const all = async (tag) => { await Promise.all([cap(`${tag}-dxgi.png`), cap(`${tag}-wgc.png`, 'wgc'), gdi(`${tag}-gdi.png`)]); };
  await all('protected');
  hotkey(4); await sleep(500); console.log('hidden by hotkey:', a.windows().length === 0);
  hotkey(4); await sleep(500); console.log('shown again, excluded:', a.windows().every((x) => x.excluded), 'focus kept:', foreground() === before);
  await all('reshown');
  hotkey(6); await sleep(500); console.log('click-through on, excluded:', a.windows().every((x) => x.excluded)); await all('through');
  a.child.kill();
  // Control: the same place, a normal window.
  fs.writeFileSync(path.join(dir, 'control.js'), `const {app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(os.tmpdir(), 'sidekick-ctl'))});app.whenReady().then(()=>{const w=new BrowserWindow({x:${box[0]},y:${box[1]},width:${box[2]},height:${box[3]},frame:false,focusable:false,alwaysOnTop:true,backgroundColor:'#ff00ff'});w.setAlwaysOnTop(true,'screen-saver');w.loadURL('data:text/html,<body style="background:%23f0f">')})`);
  const c = require('child_process').spawn(ELECTRON, [path.join(dir, 'control.js')], { stdio: 'ignore' }); for (let i = 0; i < 40 && !windows([c.pid]).length; i++) await sleep(250);
  await sleep(1000); console.log('control on screen:', windows([c.pid]).length > 0);
  await all('control'); c.kill();
  for (const n of ['protected', 'reshown', 'through', 'control']) for (const m of ['dxgi', 'wgc', 'gdi']) {
    const o = await run('powershell', ['-NoProfile', '-Command', `Add-Type -A System.Drawing;$b=New-Object Drawing.Bitmap '${path.join(dir, `${n}-${m}.png`)}';$k=0;$t=0;for($x=5;$x -lt $b.Width;$x+=20){for($y=5;$y -lt $b.Height;$y+=20){$p=$b.GetPixel($x,$y);$t++;if($p.R -gt 200 -and $p.G -lt 60 -and $p.B -gt 200){$k++}}};"$k/$t"`]);
    console.log(`${n} ${m}: window pixels ${o.trim()}`);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
