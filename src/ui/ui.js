// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
const $ = (id) => document.getElementById(id);
const { invoke } = window.api;
let S; let live = false; let current = 0; let text = '';

// ---------- notices ----------
let noticeTimer; let exposed = false;
function notice(t, bad = false, ms = 8000) {
  if (exposed && !bad) return;
  clearTimeout(noticeTimer); $('notice').textContent = t || ''; $('notice').hidden = !t; $('notice').className = bad ? 'bad' : '';
  if (t && ms) noticeTimer = setTimeout(() => { $('notice').hidden = true; }, ms);
}

// ---------- setup ----------
const pretty = (k) => k.replace('Control', 'Ctrl');
const MODELS = { 'claude-haiku-5-5': 'Haiku 5.5 (fastest)', 'claude-sonnet-5-6': 'Sonnet 5.6 (better)' };
function group(id, items, chosen, onPick) {
  $(id).replaceChildren(...items.map(([value, label]) => {
    const b = document.createElement('button'); b.textContent = label; b.className = value === chosen ? 'on' : '';
    b.onclick = () => onPick(value); return b;
  }));
}
async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  const clean = (l) => l.replace(/^(Default|Communications) - /, '').replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/, '');
  return {
    mics: all.filter((d) => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId)).map((d) => ({ id: d.deviceId, label: clean(d.label) })),
    defMic: clean(all.find((d) => d.kind === 'audioinput' && d.deviceId === 'default')?.label || ''),
    out: clean(all.find((d) => d.kind === 'audiooutput' && d.deviceId === 'default')?.label || 'none'),
  };
}
async function render(state) {
  if (state) S = state;
  const s = S.settings; const set = async (p) => render(await invoke('set', p));
  if (document.activeElement !== $('who')) $('who').value = s.whoAmI;
  $('resume').textContent = s.resumeName || 'Choose file (PDF, Word, text)'; $('resume-x').hidden = !s.resumeName;
  $('ctx').textContent = S.contextName || 'Choose file (optional)'; $('ctx-x').hidden = !S.contextName;
  group('types', Object.entries(S.callTypes), s.callType, (callType) => set({ callType }));
  const models = { ...MODELS }; if (!models[s.answerModel]) models[s.answerModel] = s.answerModel;
  group('models', Object.entries(models), s.answerModel, (answerModel) => set({ answerModel }));
  group('autos', [[false, 'Off'], [true, 'Answer when Them asks']], s.autoAnswer, async (on) => render(await invoke('auto', on)));
  showAuto(s.autoAnswer); showThrough(S.through);
  const nice = (f) => (/nano/.test(f) ? 'Cohere Nano' : /parakeet-ultra/.test(f) ? 'Parakeet Ultra' : f.replace('.gguf', ''));
  group('speech', S.speechModels.map((f) => [f, nice(f)]), s.speechModel, (speechModel) => { S.sttReady = false; return set({ speechModel }); });
  const d = await devices();
  group('mics', [['', `Windows default (${d.defMic})`], ...d.mics.map((m) => [m.label, m.label])], s.micLabel, (micLabel) => set({ micLabel }));
  $('out').textContent = `Everything that plays on: ${d.out}`;
  $('start').disabled = !S.sttReady || !!S.keyProblem; $('start').textContent = S.keyProblem ? 'No API key' : S.sttReady ? 'Start call' : 'Loading speech model...';
  const h = s.hotkeys;
  $('keys').textContent = `${pretty(h.answer)} answer · ${pretty(h.next)} what to ask next · ${pretty(h.type)} type · ${pretty(h.toggle)} hide or show · ${pretty(h.auto)} automatic answers · ${pretty(h.through)} click-through`;
  if (S.failedKeys.length) notice(`Another program already uses: ${S.failedKeys.map(pretty).join(', ')}. Change them in settings.json.`, false, 0);
  if (S.keyProblem) notice(S.keyProblem, true, 0);
}
function showAuto(on) {
  S.settings.autoAnswer = on; $('auto').textContent = on ? 'Auto on' : 'Auto off'; $('auto').className = on ? 'on' : '';
  if (!on) autoLine('');
}
function showThrough(on) {
  document.body.className = on ? 'through' : ''; $('through').hidden = !on;
  $('through').textContent = `The mouse goes through this window. ${pretty(S.settings.hotkeys.through)} to stop.`;
}
// One line above the answer: which question it is for, or that a newer answer waits.
let shownLine = '';
function autoLine(t, isNew = false) { $('autoline').textContent = t; $('autoline').hidden = !t; $('autoline').className = isNew ? 'new' : 'dim'; if (!isNew) shownLine = t; }
$('autoline').onclick = () => invoke('showWaiting');
$('auto').onclick = async () => render(await invoke('auto', !S.settings.autoAnswer));
let whoTimer;
$('who').addEventListener('input', () => { clearTimeout(whoTimer); whoTimer = setTimeout(() => invoke('set', { whoAmI: $('who').value }), 400); });
// The window cannot take the keyboard by itself: ask for it on click, give it back after.
for (const el of [$('who'), $('q')]) {
  el.addEventListener('pointerdown', async () => { await invoke('typing', true); el.focus(); });
  el.addEventListener('blur', () => { if (document.activeElement === document.body) invoke('typing', false); });
}
window.addEventListener('blur', () => { document.activeElement?.blur(); invoke('typing', false); });
const guarded = (fn) => async () => { try { await fn(); } catch (e) { notice(e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, ''), true); } };
$('resume').onclick = guarded(async () => render(await invoke('pickResume')));
$('resume-x').onclick = guarded(async () => render(await invoke('clearResume')));
$('ctx').onclick = guarded(async () => render(await invoke('pickContext')));
$('ctx-x').onclick = guarded(async () => render(await invoke('clearContext')));
$('open').onclick = () => invoke('openCalls');
$('hide').onclick = () => invoke('hide');
$('quit').onclick = async () => { if (live) await stopAudio(); invoke('quit'); };

// ---------- sound ----------
let audio = null; let restartTimer; const seen = { you: 0, them: 0 }; const heard = { you: 0, them: 0 };
async function startAudio() {
  const a = audio = { streams: [] };
  // No output device: the capture then does not depend on the headphones staying connected.
  a.ctx = new AudioContext({ sampleRate: 16000, sinkId: { type: 'none' } });
  await a.ctx.audioWorklet.addModule('worklet.js');
  const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const add = (ch, stream) => {
    a.streams.push(stream);
    const node = new AudioWorkletNode(a.ctx, 'tap', { numberOfOutputs: 1 });
    a.ctx.createMediaStreamSource(stream).connect(node).connect(a.ctx.destination);
    node.port.onmessage = ({ data }) => {
      window.api.pcm(ch, data); seen[ch] = Date.now();
      let max = 0; for (const v of data) max = Math.max(max, Math.abs(v));
      if (max > 0.003) heard[ch] = Date.now();
      $('m-' + ch).style.setProperty('--v', Math.min(100, Math.round(Math.sqrt(max) * 110)) + '%');
    };
    stream.getAudioTracks()[0].onended = () => restartAudio(ch === 'you' ? 'The microphone stopped.' : 'The system sound stopped.');
  };
  const { mics } = await devices(); const want = S.settings.micLabel; const mic = mics.find((m) => m.label === want);
  if (want && !mic) notice(`Microphone "${want}" is not connected. The Windows default is used.`);
  const results = await Promise.allSettled([
    navigator.mediaDevices.getUserMedia({ audio: { ...raw, autoGainControl: true, noiseSuppression: true, ...(mic ? { deviceId: { exact: mic.id } } : {}) } }),
    navigator.mediaDevices.getDisplayMedia({ video: true, audio: raw }),
  ]);
  if (audio !== a) { for (const r of results) r.value?.getTracks().forEach((t) => t.stop()); return; }
  const [you, them] = results;
  if (you.value) add('you', you.value);
  if (them.value) { them.value.getVideoTracks().forEach((t) => t.stop()); if (them.value.getAudioTracks().length) add('them', them.value); else them.reason = new Error('no sound track'); }
  if (you.reason) notice(`No microphone: ${you.reason.message}`, true, 0);
  if (them.reason) notice(`No system sound: ${them.reason.message}`, true, 0);
  seen.you = seen.them = Date.now();
}
async function stopAudio() {
  const a = audio; audio = null; clearTimeout(restartTimer); if (!a) return;
  for (const s of a.streams) for (const t of s.getTracks()) { t.onended = null; t.stop(); }
  await a.ctx.close().catch(() => {});
}
function restartAudio(why) {
  if (!live) return;
  clearTimeout(restartTimer);
  restartTimer = setTimeout(async () => { await stopAudio(); if (live) { notice(`${why} Reconnected.`); startAudio().catch((e) => notice('Sound: ' + e.message, true, 0)); } }, 700);
}
let known = '';
navigator.mediaDevices.addEventListener('devicechange', async () => {
  const d = await devices(); const sig = `${d.out}|${S?.settings.micLabel || d.defMic}|${d.mics.some((m) => m.label === S?.settings.micLabel)}`;
  if (live && known && sig !== known) restartAudio('The sound device changed.');
  known = sig; if (!live && S) render();
});
setInterval(() => {
  if (!live || !audio) return;
  const dead = ['you', 'them'].find((c) => Date.now() - seen[c] > 4000);
  if (dead) { seen.you = seen.them = Date.now(); restartAudio(dead === 'you' ? 'No data from the microphone.' : 'No data from the system sound.'); }
}, 2000);
let quietTimer;
function watchQuiet(out) {
  clearTimeout(quietTimer); heard.them = heard.you = 0;
  quietTimer = setTimeout(() => {
    if (!live) return;
    if (!heard.them) notice(`No sound from Them yet. In Zoom, Meet or Teams, set the speaker to: ${out}.`, false, 20000);
    else if (!heard.you) notice('No sound from your microphone yet. Check the microphone choice.', false, 20000);
  }, 45000);
}

// ---------- call ----------
$('start').onclick = guarded(async () => {
  await invoke('set', { whoAmI: $('who').value });
  const r = await invoke('start'); live = true;
  $('setup').hidden = true; $('live').hidden = false; $('meters').hidden = false; $('auto').hidden = false; autoLine(''); $('end').hidden = false; $('quit').hidden = $('start').hidden = true;
  $('name').textContent = r.type; $('log').replaceChildren(); $('answer').innerHTML = ''; hint('Listening.'); $('meta').textContent = '';
  await startAudio(); watchQuiet((await devices()).out);
});
$('end').onclick = guarded(async () => {
  $('end').disabled = true;
  const r = await invoke('end'); live = false; await stopAudio();
  $('end').disabled = false;
  $('setup').hidden = false; $('live').hidden = true; $('meters').hidden = true; $('auto').hidden = true; $('end').hidden = true; $('quit').hidden = $('start').hidden = false; $('name').textContent = 'Sidekick';
  await render(await invoke('state')); if (r) notice(`Saved: ${r.file}`, false, 0);
});
$('b-answer').onclick = () => invoke('ask', { kind: 'answer' });
$('b-next').onclick = () => invoke('ask', { kind: 'next' });
$('q').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('q').blur(); } else if (e.key === 'Enter' && $('q').value.trim()) {
    invoke('ask', { kind: 'type', question: $('q').value.trim() }); $('q').value = ''; $('q').blur();
  }
});

function hint(t) { const p = document.createElement('p'); p.className = 'dim'; p.textContent = t; $('answer').replaceChildren(p); }
function paint() {
  $('answer').replaceChildren(...text.split('\n').filter((l) => l.trim()).map((l) => {
    const p = document.createElement('p'); const li = /^\s*[-*•]\s+/.test(l); if (li) { p.className = 'li'; l = '• ' + l.replace(/^\s*[-*•]\s+/, ''); }
    l.replace(/^#+\s*/, '').split('**').forEach((part, i) => { if (i % 2) { const b = document.createElement('b'); b.textContent = part; p.append(b); } else p.append(part); });
    return p;
  }));
}
const partials = {};
function line(m, partial) {
  const box = $('log'); let p = partials[m.ch];
  if (!p) { if (!m.text) return; p = partials[m.ch] = document.createElement('p'); p.innerHTML = '<b></b><span></span>'; p.firstChild.textContent = m.ch === 'you' ? 'You: ' : 'Them: '; box.append(p); }
  p.lastChild.textContent = m.text; p.className = `${m.ch}${partial ? ' partial' : ''}`;
  if (!partial) { if (!m.text) p.remove(); delete partials[m.ch]; }
  while (box.children.length > 200) box.firstChild.remove();
  box.scrollTop = box.scrollHeight;
}
window.api.on((m) => {
  if (m.type === 'partial') line(m, true);
  else if (m.type === 'final') line(m, false);
  else if (m.type === 'asked') { current = m.id; text = ''; autoLine(''); hint(m.kind === 'next' ? 'Finding a question...' : m.question ? m.question : 'Answering...'); $('meta').textContent = ''; }
  else if (m.type === 'autoShow') { current = m.id; text = m.text; paint(); $('answer').scrollTop = 0; autoLine(`Auto · "${m.quote}"`); $('meta').textContent = `First words ${(m.firstMs / 1000).toFixed(1)} s after Them stopped`; }
  else if (m.type === 'autoStatus') { if (m.state === 'waiting') autoLine(`New answer (click to show) · "${m.quote}"`, true); else if ($('autoline').className === 'new') autoLine(shownLine); }
  else if (m.type === 'autoState') { if (S) { showAuto(m.on); if (!live) render(); } }
  else if (m.type === 'through') { if (S) showThrough(m.on); }
  else if (m.type === 'delta' && m.id === current) { text += m.text; paint(); }
  else if (m.type === 'done' && m.id === current && !m.cancelled) $('meta').textContent = `First words ${(m.firstMs / 1000).toFixed(1)} s, complete ${(m.totalMs / 1000).toFixed(1)} s`;
  else if (m.type === 'askError' && (m.id === current || m.id == null)) notice(m.message, true, 15000);
  else if (m.type === 'claude' && m.error) notice(`Claude: ${m.error} Sidekick tries again.`, false);
  else if (m.type === 'warn') notice(m.text);
  else if (m.type === 'focusInput') $('q').focus();
  else if (m.type === 'speech') { if (S) { S.sttReady = m.ready; render(); } if (m.error) notice('The speech model did not load: ' + m.error, true, 0); }
  else if (m.type === 'exposed') { exposed = m.exposed; $('shield').className = m.exposed ? 'bad' : ''; if (m.exposed) notice('WARNING: this window is visible in screen shares.', true, 0); else notice(''); }
});
(async () => render(await invoke('state')))();
