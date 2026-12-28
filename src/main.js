// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
const { app, BrowserWindow, ipcMain, globalShortcut, dialog, screen, session, utilityProcess, shell } = require('electron');
const path = require('path'); const fs = require('fs');
const store = require('./store'); const win32 = require('./win32');
const { AnswerEngine, keyProblem } = require('./answers'); const { AutoAnswer } = require('./auto'); const { CALL_TYPES } = require('./prompt');

const ROOT = path.join(__dirname, '..');
const MODELS = path.join(ROOT, 'models');
let settings; let win; let stt; let sttReady = false; let quitting = false;
let call = null;          // the call in progress
let callContext = null;   // optional file for the next call: { name, text }
let lastFocus = 0; let askId = 0; const flushes = new Map();

const emit = (m) => { if (win && !win.isDestroyed()) win.webContents.send('event', m); };
const warn = (text) => emit({ type: 'warn', text });

// ---------- window ----------
function createWindow() {
  const area = screen.getPrimaryDisplay().workArea; const width = 560; const height = 480;
  let b = settings.bounds;
  const visible = b && screen.getAllDisplays().some(({ workArea: a }) => b.x + 80 < a.x + a.width && b.x + b.width - 80 > a.x && b.y >= a.y - 5 && b.y + 40 < a.y + a.height);
  if (!visible) b = { x: area.x + Math.round((area.width - width) / 2), y: area.y + 6, width, height };
  win = new BrowserWindow({
    ...b, minWidth: 380, minHeight: 240, show: false, frame: false, title: 'Sidekick',
    type: 'toolbar',        // tool window: not in Alt-Tab
    skipTaskbar: true, alwaysOnTop: true, focusable: false, resizable: true,
    maximizable: false, minimizable: false, fullscreenable: false,
    backgroundColor: '#14161a', opacity: settings.opacity,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, backgroundThrottling: false, spellcheck: false },
  });
  win.setContentProtection(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('render-process-gone', () => { if (!quitting) { setThrough(false); win.reload(); } });
  let t; const remember = () => { clearTimeout(t); t = setTimeout(() => { if (win.isDestroyed()) return; settings.bounds = win.getBounds(); store.save(settings); }, 500); };
  win.on('move', remember); win.on('resize', remember);
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); quit(); } });
  win.once('ready-to-show', show);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  setInterval(checkHidden, 2000);
}
function show() {
  setThrough(false);
  win.setContentProtection(true);
  win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  setTimeout(checkHidden, 100);
}
// Reads the real Windows flag. If Windows dropped it, set it again; if that fails, get off the screen.
let exposed = false;
function checkHidden() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  if (through && !globalShortcut.isRegistered(settings.hotkeys.through)) setThrough(false);
  if (!win32.isExcludedFromCapture(win)) { win.setContentProtection(false); win.setContentProtection(true); }
  const bad = !win32.isExcludedFromCapture(win);
  if (bad && !exposed && call) win.hide();
  if (bad !== exposed) { exposed = bad; emit({ type: 'exposed', exposed }); }
}
function toggle() { if (win.isVisible()) { stopTyping(); setThrough(false); win.hide(); } else { call?.auto?.forget(); show(); } }

// Click-through: the mouse reaches the program below. Never saved, and only possible while its hotkey works.
// Also ends with: hide or show, end of the call, a second start of Sidekick, a reload of the window.
let through = false;
function setThrough(on) {
  if (on && !globalShortcut.isRegistered(settings.hotkeys.through)) { warn('Click-through needs its hotkey, but another program uses it. Change it in settings.json.'); return; }
  if (on === through || !win || win.isDestroyed()) return;
  if (on && !win.isVisible()) show();
  through = on; win.setIgnoreMouseEvents(on); emit({ type: 'through', on });
}

// The window takes the keyboard only while the user types in it.
function startTyping() {
  if (!win.isVisible()) show();
  if (!win.isFocused()) lastFocus = win32.foreground();
  win.setFocusable(true); win.setSkipTaskbar(true); win.focus(); win.webContents.focus();
}
function stopTyping() {
  if (!win.isFocusable()) return;
  const had = win.isFocused();
  win.setFocusable(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  if (had) { win32.focus(lastFocus); }
  lastFocus = 0;
}

// ---------- speech ----------
const speechModels = () => (fs.existsSync(MODELS) ? fs.readdirSync(MODELS).filter((f) => f.endsWith('.gguf') && !/vad|smart-turn/i.test(f)) : []);
function startSpeech() {
  sttReady = false;
  const available = speechModels();
  if (!available.includes(settings.speechModel) && available.length) settings.speechModel = available[0];
  const p = stt = utilityProcess.fork(path.join(__dirname, 'stt-worker.js'), [], { serviceName: 'Sidekick speech' });
  p.on('message', (m) => {
    if (p !== stt) return;
    if (m.type === 'ready') { sttReady = true; if (call?.auto) watchTurns(true); emit({ type: 'speech', ready: true, model: settings.speechModel }); } else if (m.type === 'partial') { if (call) emit(m); } else if (m.type === 'final') onFinal(m); else if (m.type === 'turn') call?.auto?.turn(m); else if (m.type === 'resume') call?.auto?.resume(); else if (m.type === 'flushed') { flushes.get(m.id)?.(); } else if (m.type === 'warn') { console.error(m.message); warn(m.message); } else if (m.type === 'fatal') { console.error(m.message); emit({ type: 'speech', ready: false, error: m.message }); }
  });
  p.on('exit', (code) => {
    if (quitting || p !== stt) return;
    sttReady = false; warn(`The speech engine stopped (${code}). It restarts now.`);
    setTimeout(startSpeech, 1500);
  });
  p.postMessage({ type: 'init', model: path.join(MODELS, settings.speechModel), vad: path.join(MODELS, 'silero-vad-v6.2-F32.gguf'), options: { transcriptStyle: 'clean' } });
}
function onFinal(m) {
  if (!call) return;
  emit(m);
  if (!m.text) return;
  const who = m.ch === 'you' ? 'You' : 'Them';
  call.lines.push(`${who}: ${m.text}`); call.auto?.line(who, m.text, m.at);
  try { call.file.line(who, m.at, m.text); } catch (e) { warn('Cannot save the transcript: ' + e.message); }
}
function flushSpeech(ms = 1500) {
  if (!sttReady) return Promise.resolve();
  const id = ++askId;
  return new Promise((res) => {
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); flushes.delete(id); res(); }
    flushes.set(id, done); stt.postMessage({ type: 'flush', id });
  });
}

// ---------- answers ----------
const KIND = { answer: 'answer', next: 'what to ask next', type: 'typed question' };
function startEngine(c) {
  const e = c.engine = new AnswerEngine({
    model: settings.answerModel, effort: settings.effort, thinking: settings.thinking, useApiKey: settings.useApiKey,
    context: { callType: c.type, whoAmI: settings.whoAmI, resume: settings.resume, callFile: c.context?.text },
  });
  c.sent = 0; // a new session knows nothing: it gets the whole transcript again
  emit({ type: 'claude', ready: false });
  const live = () => call === c && c.engine === e;
  e.on('ready', () => { if (live()) { c.fails = 0; emit({ type: 'claude', ready: true }); } });
  e.on('delta', (d) => { clearTimeout(c.watch); if (live()) emit({ type: 'delta', ...d }); });
  e.on('done', (d) => {
    if (!live()) return;
    if (!d.cancelled) { clearTimeout(c.watch); c.auto?.manualEnd(); }
    emit({ type: 'done', id: d.id, cancelled: d.cancelled, firstMs: d.firstMs, totalMs: d.totalMs });
    const ask = c.asks.get(d.id); c.asks.delete(d.id);
    if (d.text.trim() && !d.cancelled) try { c.file.answer(ask, d.text); } catch { /* the transcript warning covers a full disk */ }
  });
  e.on('error', ({ id, message }) => { if (live()) { clearTimeout(c.watch); c.auto?.manualEnd(false); emit({ type: 'askError', id, message }); } });
  e.on('lost', (why) => { if (live()) restartEngine(c, why); });
  e.start().catch((x) => { if (live()) restartEngine(c, x.message); });
}
function restartEngine(c, why) {
  c.auto?.manualEnd(false); c.engine.stop(); c.fails = (c.fails || 0) + 1;
  emit({ type: 'claude', ready: false, error: why });
  setTimeout(() => { if (call === c) startEngine(c); }, Math.min(15000, 500 * 2 ** c.fails));
}
async function ask(kind, question) {
  const since = performance.now(); const c = call;
  if (!c) { warn('Start a call first.'); return; }
  if (!win.isVisible()) show();
  const id = ++askId; c.asks.set(id, question ? `${KIND[kind]}: ${question}` : KIND[kind]);
  emit({ type: 'asked', id, kind, question }); c.auto?.manualStart();
  await flushSpeech();
  if (call !== c) return;
  c.auto?.manualStart(); // again: now with the last words
  if (process.env.SIDEKICK_DEBUG) console.log(`speech flush ${Math.round(performance.now() - since)} ms`);
  const transcript = c.lines.slice(c.sent).join('\n'); c.sent = c.lines.length;
  clearTimeout(c.watch);
  const e = c.engine;
  c.watch = setTimeout(() => {
    if (call !== c || c.engine !== e) return;
    emit({ type: 'askError', id, message: 'No answer after 15 seconds. Check the internet connection. Sidekick reconnects now; then ask again.' });
    restartEngine(c, 'no answer');
  }, 15000);
  e.ask({ id, kind, question, transcript, since });
}

// ---------- automatic answers ----------
const TURN_MODEL = path.join(MODELS, 'smart-turn-v3.2-Q8_0.gguf');
const watchTurns = (on) => { if (sttReady) stt?.postMessage({ type: 'auto', on, model: TURN_MODEL, confidence: settings.auto.confidence, longPauseMs: settings.auto.longPauseMs }); };
function startAuto(c) {
  const a = c.auto = new AutoAnswer({
    options: settings.auto,
    history: c.lines.map((l) => ({ who: l.startsWith('You: ') ? 'You' : 'Them', text: l.replace(/^(You|Them): /, '') })),
    canShow: () => !win.isFocusable(), isActive: () => win.isVisible(),
    createEngine: () => new AnswerEngine({
      model: settings.auto.model || settings.answerModel, effort: settings.effort, useApiKey: settings.useApiKey, auto: true,
      context: { callType: c.type, whoAmI: settings.whoAmI, resume: settings.resume, callFile: c.context?.text },
    }),
  });
  a.on('show', (m) => emit({ type: 'autoShow', id: m.id, quote: m.quote, text: m.text, firstMs: m.firstMs }));
  a.on('delta', (m) => emit({ type: 'delta', ...m }));
  a.on('done', (m) => { try { c.file.answer(`automatic answer to "${m.quote}"`, m.text); } catch { /* see onFinal */ } });
  a.on('status', (m) => emit({ type: 'autoStatus', ...m }));
  a.on('trouble', (m) => warn(`Automatic answers: ${m}`));
  watchTurns(true);
}
function stopAuto(c) { if (!c?.auto) return; watchTurns(false); c.auto.stop(); c.auto = null; }
function setAuto(on) {
  if (on && !fs.existsSync(TURN_MODEL)) { warn('Automatic answers need one more model. Close Sidekick and start Sidekick.cmd again to download it.'); on = false; }
  settings.autoAnswer = on; store.save(settings);
  if (call && on && !call.auto) startAuto(call); else if (!on) stopAuto(call);
  emit({ type: 'autoState', on });
}

// ---------- call ----------
function startCall() {
  const problem = keyProblem(settings.useApiKey);
  if (problem) throw new Error(problem);
  const type = CALL_TYPES[settings.callType] ? settings.callType : 'qa';
  call = { type, lines: [], sent: 0, asks: new Map(), context: callContext, file: new store.CallFile(CALL_TYPES[type].label) };
  stt?.postMessage({ type: 'reset' });
  startEngine(call);
  if (settings.autoAnswer) setAuto(true);
  stopTyping();
  return { type: CALL_TYPES[type].label };
}
async function endCall() {
  const c = call; if (!c) return null;
  stopAuto(c); setThrough(false);
  await flushSpeech(3000);
  call = null; callContext = null; clearTimeout(c.watch); c.engine.stop();
  return { file: c.file.path, lines: c.lines.length };
}
async function quit() {
  if (quitting) return;
  if (call) await endCall();
  quitting = true; globalShortcut.unregisterAll(); stt?.kill(); app.quit();
}

// ---------- requests from the window ----------
const publicState = () => ({
  settings: { whoAmI: settings.whoAmI, resumeName: settings.resumeName, callType: settings.callType, micLabel: settings.micLabel, answerModel: settings.answerModel, speechModel: settings.speechModel, hotkeys: settings.hotkeys, autoAnswer: settings.autoAnswer },
  callTypes: Object.fromEntries(Object.entries(CALL_TYPES).map(([k, v]) => [k, v.label])),
  speechModels: speechModels(), sttReady, contextName: callContext?.name || '', inCall: !!call, failedKeys, through, keyProblem: keyProblem(settings.useApiKey),
});
const EDITABLE = ['whoAmI', 'callType', 'micLabel', 'answerModel', 'speechModel'];
async function pick(title, extensions) {
  const r = await dialog.showOpenDialog({ title, properties: ['openFile'], filters: [{ name: 'Documents', extensions }] });
  if (r.canceled) return null;
  return { name: path.basename(r.filePaths[0]), text: await store.readDocument(r.filePaths[0]) };
}
const handlers = {
  state: publicState,
  set: (p) => {
    const old = settings.speechModel;
    for (const k of EDITABLE) if (k in p) settings[k] = p[k];
    store.save(settings);
    if (settings.speechModel !== old) { const o = stt; stt = null; o?.kill(); startSpeech(); }
    return publicState();
  },
  pickResume: async () => { const f = await pick('Choose your resume', ['pdf', 'docx', 'md', 'txt']); if (f) { settings.resume = f.text; settings.resumeName = f.name; store.save(settings); } return publicState(); },
  clearResume: () => { settings.resume = ''; settings.resumeName = ''; store.save(settings); return publicState(); },
  pickContext: async () => { const f = await pick('Choose the file about this call', ['md', 'txt', 'pdf', 'docx']); if (f) callContext = f; return publicState(); },
  clearContext: () => { callContext = null; return publicState(); },
  typing: (on) => (on ? startTyping() : stopTyping()),
  start: startCall, end: endCall, ask: ({ kind, question }) => { ask(kind, question); },
  auto: (on) => { setAuto(on); return publicState(); }, showWaiting: () => call?.auto?.showNow(),
  openCalls: () => shell.openPath(store.CALLS), hide: toggle, quit,
};

let failedKeys = [];
function registerKeys() {
  const actions = { auto: () => { if (!win.isVisible()) show(); setAuto(!settings.autoAnswer); }, through: () => setThrough(!through), answer: () => ask('answer'), next: () => ask('next'), toggle, type: () => { if (!call) { if (!win.isVisible()) show(); return; } startTyping(); emit({ type: 'focusInput' }); } };
  failedKeys = Object.entries(settings.hotkeys).filter(([k, key]) => { try { return !globalShortcut.register(key, actions[k]); } catch { return true; } }).map(([, key]) => key);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setPath('userData', path.join(store.HOME, 'app'));
  app.on('second-instance', () => win && show());
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    settings = store.load();
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_w, p, cb) => cb(p === 'media' || p === 'display-capture'));
    // "Them": the sound Windows plays. The picture is required by the API and is dropped at once.
    ses.setDisplayMediaRequestHandler((_r, cb) => cb({ video: win.webContents.mainFrame, audio: 'loopback' }));
    for (const [name, fn] of Object.entries(handlers)) ipcMain.handle(name, (_e, arg) => fn(arg));
    ipcMain.on('pcm', (_e, ch, pcm) => { if (call && sttReady) stt.postMessage({ type: 'pcm', ch, pcm }); });
    registerKeys(); createWindow(); startSpeech();
  });
}
