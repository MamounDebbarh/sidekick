// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Automatic answers: listens to the ends of turns, asks Claude if an answer is useful, and shows it at a good moment.
// Has its own Claude session, so the manual hotkeys are never slowed down.
// Events: 'show' {id, quote, text, firstMs}, 'delta' {id, text}, 'done' {id, text}, 'status' {state, ...}, 'skip' {reason, quote}, 'lost' message
const { EventEmitter } = require('events');

const DEFAULTS = {
  confidence: 0.8,         // 0 to 1: how sure the local model must be that the sentence is finished
  longPauseMs: 1400,       // after this silence the turn is over in any case
  minWords: 3,             // shorter remarks without a question mark are ignored
  holdSeconds: 6,          // an automatic answer stays at least this long
  holdManualSeconds: 10,   // an answer that you asked for stays at least this long
  checksPerMinute: 12,     // limit for the requests to Claude
  model: '',               // empty: the same model as the other answers
};

const FILLER = new Set(('ok okay yes yeah yep yup no nope hmm hm mm mmhmm mhm uh um uhhuh ah oh huh right sure great good nice cool perfect fine exactly absolutely alright well so and but thanks thank you very much i see got it '
  + 'oui ouais non euh heu hum ben bah bon bien très d accord voilà parfait super génial merci beaucoup exactement tout à fait ah oh ok alors donc et mais je vois ça marche c est').split(' '));
const words = (s) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}?]+/gu, ' ').trim().split(/\s+/).filter(Boolean);

// Free check before Claude is asked. Returns the reason to stay quiet, or null.
function trivial(text, minWords) {
  const w = words(text.replace(/\?/g, ' '));
  if (!w.length) return 'empty';
  if (w.every((x) => FILLER.has(x))) return 'filler';
  if (w.length < minWords && !text.includes('?')) return 'short';
  return null;
}

class AutoAnswer extends EventEmitter {
  // createEngine() gives an AnswerEngine in auto mode. canShow() is false while the user types; isActive() is false while the window is hidden.
  constructor({ createEngine, options = {}, history = [], canShow = () => true, isActive = () => true, now = () => Date.now() }) {
    super();
    Object.assign(this, { createEngine, canShow, isActive, now }); this.setOptions(options);
    this.lines = history.slice(); // [{who:'You'|'Them', text}]
    this.sent = 0;                   // lines that this Claude session knows
    this.judged = history.length;    // lines that need no more answers
    this.turnStart = history.length; // first line after the last words of You
    this.id = 0; this.checks = []; this.fails = 0;
    this.stats = { requests: 0, skipped: 0, local: 0, limited: 0, tokensIn: 0, tokensCached: 0, tokensOut: 0 };
    this.cur = null; this.waiting = null; this.deferred = null; this.snapshot = null;
    this.redo = false; this.replace = false; this.holdUntil = 0; this.manualUntil = 0; this.manualBusy = false;
    this._connect();
  }
  setOptions(options) { this.o = { ...DEFAULTS, ...options }; }

  _connect() {
    const e = this.engine = this.createEngine(); this.sent = 0; const live = () => this.engine === e;
    e.on('ready', () => { if (live()) this.fails = 0; });
    e.on('delta', (d) => { if (live()) this._delta(d); });
    e.on('done', (d) => { if (live()) this._done(d); });
    e.on('error', (x) => { if (live()) { this._drop(); this.emit('trouble', x.message); } });
    e.on('lost', () => { if (live()) this._reconnect(); });
    e.start().catch(() => { if (live()) this._reconnect(); });
  }
  _reconnect() {
    this.engine.stop(); this.engine = null; this._drop(); this.fails++;
    this.retry = setTimeout(() => this._connect(), Math.min(30000, 500 * 2 ** this.fails));
  }
  _drop() { this.cur = null; this.deferred = null; if (this.waiting && !this.waiting.finished) this.waiting = null; }

  // Every finished line of the call, both speakers.
  line(who, text, at) {
    const s = this.snapshot;
    if (s && who === 'Them' && s.at === at) { this.snapshot = null; if (!s.resumed) return; s.line.text = ''; } // these words came already with the turn
    this.lines.push({ who, text }); if (who === 'You') this.turnStart = this.lines.length;
  }

  // Them may have finished. text: words that are not yet a finished line.
  turn({ text, at, spokenEnd, stage }) {
    if (text) { const line = { who: 'Them', text }; this.lines.push(line); if (this.snapshot?.at === at) this.snapshot.line.text = ''; /* the longer text replaces it */ this.snapshot = { at, line, resumed: false }; }
    // An answer that is being written is never cut off by the next remark.
    if (this.cur && this.cur.decided === 'ANSWER' && !this.cur.finished) { this.deferred = { spokenEnd, stage }; return; }
    this._judge({ spokenEnd, stage });
  }

  _judge({ spokenEnd, stage }) {
    if (!this.engine || !this.isActive() || this.manualBusy || this.now() < this.manualUntil) return;
    const them = (from) => this.lines.slice(from).filter((l) => l.who === 'Them' && l.text).map((l) => l.text).join(' ');
    const fresh = them(this.judged); const { redo, replace } = this; this.redo = this.replace = false;
    if (!fresh && !redo) return;
    const why = redo ? null : trivial(fresh, this.o.minWords);
    if (why) { this.stats.local++; this.emit('skip', { reason: why, quote: fresh }); return; }
    const t = this.now(); this.checks = this.checks.filter((c) => t - c < 60000);
    if (this.checks.length >= this.o.checksPerMinute) { this.stats.limited++; this.emit('skip', { reason: 'limit', quote: fresh }); return; }
    this.checks.push(t); this.stats.requests++;
    const show = (ls) => ls.filter((l) => l.text).map((l) => `${l.who}: ${l.text}`).join('\n');
    const old = this.lines.slice(this.sent, Math.max(this.sent, this.judged));
    const transcript = (old.length || this.handled ? `${show(old)}\n(Everything before this line needs no answer from you. Newest lines:)\n` : '')
      + (show(this.lines.slice(Math.max(this.sent, this.judged))) || 'Them: (the same words as before, and now a longer silence)');
    const asked = this.lines.slice(0, this.turnStart).reverse().find((l) => l.who === 'You');
    const reply = this.engine.context?.callType === 'interview'
      ? '\n(If Them said something about the technical subject, that is the reply: ANSWER with the verdict, also when it is short or correct. SKIP if Them only asks for time or chats.)'
      : asked && /\?\s*$/.test(asked.text) ? '\n(Them is replying to a question from You.)' : '';
    this.sent = this.judged = this.lines.length; this.handled = false;
    this.cur = { id: `a${++this.id}`, raw: '', text: '', decided: null, shown: false, finished: false, spokenEnd, stage, replace, turnStart: this.turnStart, quote: (them(this.turnStart) || fresh).slice(-160) };
    this.engine.ask({ id: this.cur.id, kind: 'auto', transcript: transcript + reply, question: stage === 'long' ? 'Them has stopped speaking. SKIP or ANSWER? (SKIP if the last sentence is cut off.)' : 'SKIP, WAIT or ANSWER?' });
    this.emit('status', { state: 'checking' });
  }

  // Them continues. An answer that is not on the screen yet is dropped, and the whole turn is judged again at its end.
  resume() {
    if (this.snapshot) this.snapshot.resumed = true;
    if (this.deferred) { this.deferred = null; return; } // its words are judged with the next turn
    const c = this.waiting || this.cur;
    if (!c || c.turnStart !== this.turnStart) return; // the user spoke in between: this is a new turn
    if (c.shown) { if (this.now() - c.spokenEnd < 2500) this.replace = true; return; } // hardly read yet: the better answer may replace it at once
    if (c.finished && c.decided !== 'ANSWER') return;
    this.redo = true; this.replace = c.replace; this.waiting = null; clearTimeout(this.timer);
    this.cur = null; this.engine?.cancel(); this.emit('status', { state: 'listening' });
  }

  // A hotkey or a typed question always wins. Call it when all words up to now are in.
  manualStart() {
    this.manualBusy = true; this.manualUntil = this.now() + 2500; this.judged = this.lines.length; this.handled = true;
    this.redo = this.replace = false; this.waiting = null; this.deferred = null; clearTimeout(this.timer);
    if (this.cur) { if (!this.cur.finished) this.engine?.cancel(); this.cur = null; }
  }
  manualEnd(ok = true) { this.manualBusy = false; if (ok) this.holdUntil = this.now() + this.o.holdManualSeconds * 1000; }

  _delta({ id, text }) {
    const c = this.cur; if (!c || c.id !== id) return;
    c.raw += text;
    if (c.decided === null) {
      const m = /^\s*\**(SKIP|WAIT|ANSWER)\b\**[:.]?\s*/.exec(c.raw);
      if (m && c.raw.length > m[0].length) { c.decided = m[1]; text = c.raw.slice(m[0].length); } else if (!m && c.raw.trim().length > 12) c.decided = 'SKIP'; // no clear decision: stay quiet
    }
    if (c.decided !== 'ANSWER') return;
    c.text += text;
    if (c.shown) this.emit('delta', { id: c.id, text }); else this._offer(c);
  }

  _done({ id, cancelled, usage }) {
    if (usage) { this.stats.tokensIn += usage.input_tokens + (usage.cache_creation_input_tokens || 0); this.stats.tokensCached += usage.cache_read_input_tokens || 0; this.stats.tokensOut += usage.output_tokens; }
    const c = this.cur; if (!c || c.id !== id || cancelled) return;
    c.finished = true;
    if (c.decided !== 'ANSWER') {
      this.stats.skipped++; this.cur = null;
      this.emit('skip', { reason: /WAIT/.test(c.raw) ? 'unfinished' : 'claude', quote: c.quote }); this.emit('status', { state: 'listening' });
    } else if (c.shown) this.emit('done', { id: c.id, text: c.text, quote: c.quote });
    if (this.deferred) { const d = this.deferred; this.deferred = null; this._judge(d); }
  }

  // Shows the answer now, or later if the user still reads the one before it.
  _offer(c) {
    const t = this.now(); const wait = this.holdUntil - t;
    if (!this.manualBusy && (wait <= 0 || c.replace) && this.canShow() && this.isActive()) {
      clearTimeout(this.timer); this.waiting = null; c.shown = true; this.holdUntil = t + this.o.holdSeconds * 1000;
      this.emit('show', { id: c.id, quote: c.quote, text: c.text, firstMs: t - c.spokenEnd });
      if (c.finished) this.emit('done', { id: c.id, text: c.text, quote: c.quote });
      return;
    }
    if (this.waiting !== c) { this.waiting = c; c.offeredAt = t; this.emit('status', { state: 'waiting', quote: c.quote }); }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.waiting !== c) return;
      if (this.now() - c.offeredAt > 20000) { this.waiting = null; this.emit('status', { state: 'listening' }); return; } // too old to be useful
      this._offer(c);
    }, 250);
  }

  // The user clicked the notice about a waiting answer.
  showNow() { const c = this.waiting; if (c) { this.holdUntil = 0; this._offer(c); } }
  // The window was hidden: do not answer what was said in that time.
  forget() { this.judged = this.lines.length; this.handled = true; this.redo = this.replace = false; this.waiting = null; clearTimeout(this.timer); }

  stop() { clearTimeout(this.timer); clearTimeout(this.retry); const e = this.engine; this.engine = null; this.cur = this.waiting = null; e?.stop(); this.removeAllListeners(); }
}
module.exports = { AutoAnswer, DEFAULTS, trivial };
