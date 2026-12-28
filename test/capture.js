// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// A separate program that captures the screen as Meet or Zoom do. Saves only the given rectangle.
// Usage: electron test/capture.js x y w h out.png [wgc]
const { app, BrowserWindow, session, desktopCapturer, screen, ipcMain } = require('electron'); const fs = require('fs');
const a = process.argv.slice(process.argv.findIndex((x) => x.endsWith('capture.js')) + 1); const [x, y, w, h] = a.map(Number);
app.commandLine.appendSwitch(a[5] === 'wgc' ? 'enable-features' : 'disable-features', 'AllowWgcScreenCapturer,WebRtcAllowWgcScreenCapturer');
app.setPath('userData', require('path').join(require('os').tmpdir(), 'sidekick-cap-' + process.pid));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const src = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })).find((s) => s.display_id === String(screen.getPrimaryDisplay().id));
  session.defaultSession.setDisplayMediaRequestHandler((_r, cb) => cb({ video: src }));
  await win.loadFile(require('path').join(__dirname, 'blank.html'));
  const url = await win.webContents.executeJavaScript(`(async()=>{const s=await navigator.mediaDevices.getDisplayMedia({video:true});const v=document.createElement('video');v.srcObject=s;v.muted=true;await v.play();await new Promise(r=>setTimeout(r,700));const k=v.videoWidth/${screen.getPrimaryDisplay().bounds.width};const c=document.createElement('canvas');c.width=${w};c.height=${h};c.getContext('2d').drawImage(v,${x}*k,${y}*k,${w}*k,${h}*k,0,0,${w},${h});return c.toDataURL()})()`, true);
  fs.writeFileSync(a[4], Buffer.from(url.split(',')[1], 'base64')); app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
