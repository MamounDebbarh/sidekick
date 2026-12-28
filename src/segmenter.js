// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Turns a stream of 32 ms frames with speech probabilities into speech segments.
const PRE = 10;          // 320 ms kept from before the speech starts
const END = 18;          // 580 ms of silence ends a segment
const MIN_VOICED = 5;    // shorter sounds (clicks, coughs) are dropped
const MAX = 440;         // 14 s: then split at the quietest recent point
const LOOKBACK = 125;    // 4 s

class Segmenter {
  constructor(onSegment) { this.onSegment = onSegment; this.reset(); }

  reset() {
    this.pre = []; this.frames = []; this.probs = [];
    this.speaking = false; this.voiced = 0; this.silence = 0; this.run = 0; this.startedAt = 0;
  }

  push(p, frame) {
    if (!this.speaking) {
      this.pre.push(frame); if (this.pre.length > PRE) this.pre.shift();
      this.run = p > 0.5 ? this.run + 1 : 0;
      if (this.run >= 2) {
        this.speaking = true; this.frames = this.pre; this.pre = [];
        this.probs = this.frames.map(() => 0.5);
        this.voiced = this.run; this.silence = 0; this.run = 0;
        this.startedAt = Date.now() - this.frames.length * 32;
      }
      return;
    }
    this.frames.push(frame); this.probs.push(p);
    if (p < 0.35) this.silence++; else { this.silence = 0; if (p > 0.5) this.voiced++; }
    if (this.silence >= END) { this._emit(this.frames); this.reset(); } else if (this.frames.length >= MAX) this._split();
  }

  _emit(frames) { if (this.voiced >= MIN_VOICED) this.onSegment(frames, this.startedAt); }

  _split() {
    let at = this.frames.length - 1;
    for (let i = this.frames.length - LOOKBACK; i < this.frames.length; i++) if (this.probs[i] < this.probs[at]) at = i;
    this._emit(this.frames.slice(0, at + 1));
    this.startedAt += (at + 1) * 32;
    this.frames = this.frames.slice(at + 1); this.probs = this.probs.slice(at + 1);
    this.voiced = this.probs.filter((p) => p > 0.5).length;
  }

  // The user pressed a hotkey: hand over what was said so far and keep listening.
  cut() {
    if (!this.speaking || this.voiced < MIN_VOICED) return;
    this._emit(this.frames);
    this.startedAt = Date.now(); this.frames = []; this.probs = []; this.voiced = 0;
  }
}
module.exports = { Segmenter, FRAME_MS: 32 };
