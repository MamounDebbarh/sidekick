// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Starts the real app with a separate data folder and drives it through the DevTools protocol.
const { spawn, execFile } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const koffi = require('koffi'); const ROOT = path.join(__dirname, '..'); const ELECTRON = path.join(ROOT, 'node_modules/electron/dist/electron.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const u = koffi.load('user32.dll');
const Rect = koffi.struct('RECT', { left: 'int', top: 'int', right: 'int', bottom: 'int' });
const cb = koffi.proto('bool __stdcall EnumProc(intptr_t, intptr_t)');
const f = {
  enum: u.func('bool __stdcall EnumWindows(EnumProc*, intptr_t)'), pid: u.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t, _Out_ uint32_t*)'),
  text: u.func('int __stdcall GetWindowTextW(intptr_t, _Out_ uint16_t*, int)'), vis: u.func('bool __stdcall IsWindowVisible(intptr_t)'),
  style: u.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t, int)'), aff: u.func('bool __stdcall GetWindowDisplayAffinity(intptr_t, _Out_ uint32_t*)'),
  rect: u.func('bool __stdcall GetWindowRect(intptr_t, _Out_ RECT*)'), fg: u.func('intptr_t __stdcall GetForegroundWindow()'),
  key: u.func('void __stdcall keybd_event(uint8_t, uint8_t, uint32_t, uintptr_t)'),
};
function windows(pids) {
  const out = [];
  const p = koffi.register((h) => {
    const id = [0]; f.pid(h, id);
    if (pids.includes(id[0]) && f.vis(h)) { const t = new Uint16Array(200); const n = f.text(h, t, 200); const a = [0]; f.aff(h, a); const r = {}; f.rect(h, r); const ex = Number(f.style(h, -20)); out.push({ h, title: String.fromCharCode(...t.subarray(0, n)), excluded: a[0] === 0x11, tool: !!(ex & 0x80), noActivate: !!(ex & 0x8000000), topmost: !!(ex & 8), appWindow: !!(ex & 0x40000), rect: r }); }
    return true;
  }, koffi.pointer(cb));
  f.enum(p, 0); koffi.unregister(p); return out;
}
function hotkey(digit) { for (const k of [0x11, 0x10, 0x30 + digit]) f.key(k, 0, 0, 0); for (const k of [0x30 + digit, 0x10, 0x11]) f.key(k, 0, 2, 0); }
async function launch({ args = [], home }) {
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(home, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ useApiKey: false, ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}) }));
  const port = 9300 + Math.floor(Math.random() * 500);
  const env = { ...process.env, SIDEKICK_HOME: home };
  const child = spawn(ELECTRON, [ROOT, `--remote-debugging-port=${port}`, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = ''; let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
  let page; for (let i = 0; i < 60 && !page; i++) { await sleep(250); page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.url.endsWith('index.html'))).catch(() => null); }
  if (!page) throw new Error('no page ' + err.slice(-800));
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let n = 0; const wait = new Map(); const logs = [];
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) wait.get(m.id)?.(m); else if (/exceptionThrown|consoleAPICalled/.test(m.method)) logs.push(JSON.stringify(m.params).slice(0, 400)); };
  const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await cdp('Runtime.enable');
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500)); return r.result.result.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return Date.now() - t; await sleep(50); } throw new Error('timeout: ' + expr); };
  return { child, cdp, js, until, logs, stderr: () => err, stdout: () => out, windows: () => windows([child.pid]) };
}
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, (e, o, s) => (e ? rej(new Error(s || e.message)) : res(o))));
const play = (wav) => run('powershell', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${wav}').PlaySync()`]);
module.exports = { launch, windows, hotkey, foreground: () => f.fg(), sleep, run, play, ELECTRON, ROOT };
