// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Sends 96 ms blocks of 16 kHz mono sound (3 x 512 samples).
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1536); this.n = 0; }
  process(inputs) {
    const chans = inputs[0]; const len = chans[0]?.length || 128;
    for (let i = 0; i < len; i++) {
      let s = 0; for (const c of chans) s += c[i];
      this.buf[this.n++] = chans.length ? s / chans.length : 0;
      if (this.n === 1536) { this.port.postMessage(this.buf.slice()); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('tap', Tap);
