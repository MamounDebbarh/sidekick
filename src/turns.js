// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Decides when the other person may have finished speaking. Works on the same 32 ms frames as the segmenter.
// onPause(audio, stage) is asked after a short and a normal silence; it answers with the probability that the turn is over.
// After a long silence the turn counts as over in any case.
const { FRAME_MS } = require('./segmenter');
const KEEP = 250; // the turn model looks at the last 8 s

class TurnTracker {
  constructor({ onPause, onEnd, onResume, confidence = 0.8, longPauseMs = 1400 }) {
    Object.assign(this, { onPause, onEnd, onResume, confidence });
    this.stages = [8, 18]; this.forced = Math.max(20, Math.round(longPauseMs / FRAME_MS));
    this.reset();
  }

  reset() { this.frames = []; this.silence = 0; this.voiced = 0; this.run = 0; this.fired = false; this.seq = 0; this.gap = true; }

  push(p, frame) {
    if (p > 0.5) {
      this.run++;
      if (this.run >= 3 && this.silence >= this.stages[0]) { // speech again after a pause (not a click)
        if (this.silence > 80) { this.frames = this.frames.slice(-10); this.voiced = 0; } // 2.5 s: a new turn
        this.silence = 0; this.seq++;
        const was = this.fired; this.fired = false; if (was) this.onResume();
      } else if (this.silence < this.stages[0]) this.silence = 0;
      this.voiced++;
    } else { this.run = 0; if (p < 0.35 || this.silence) this.silence++; }
    this.frames.push(frame); if (this.frames.length > KEEP) this.frames.shift();
    if (this.fired || this.voiced < 5) return;
    if (this.silence >= this.forced) this._fire('long');
    else if (this.run === 0 && this.stages.includes(this.silence)) this._ask(this.silence);
  }

  // The words show that the sentence is not finished: wait for the next check.
  defer() { this.fired = false; }

  async _ask(silence) {
    const seq = this.seq;
    const p = await this.onPause(this.frames.slice());
    if (seq !== this.seq || this.fired) return;
    if (p >= this.confidence) this._fire(silence === this.stages[0] ? 'short' : 'normal');
    else if (silence === this.stages[1]) this._fire('question'); // counts only if the words are a question
  }

  _fire(stage) { this.fired = true; this.onEnd(stage, this.silence * FRAME_MS); }
}
// A free check on the last words. It only delays the decision until the long pause.
const OPEN_END = new Set(('the a an is are was and or but if because which with my your our their of to from about whether '
  + 'le la les un une des du de et ou mais est sont que qui pour avec dans sur mon ma mes votre vos notre nos leur quand parce').split(' '));
function unfinished(text) {
  const t = text.trim(); if (/(,|;|:|-|–|—|…|\.\.\.)$/.test(t)) return true;
  if (/[?!]$/.test(t)) return false;
  const last = t.toLowerCase().replace(/[.]+$/, '').split(/[\s'’]+/).pop();
  return OPEN_END.has(last);
}
module.exports = { TurnTracker, unfinished };
