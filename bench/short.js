// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Robustness on short live-style cuts, silence and noise. Agreement = the cut's words that appear in the reference, in order.
const { wav, norm, dist, sets } = require('./stt');
(async () => {
  const { TranscribeModel } = await import('transcribe-cpp');
  for (const [f, o] of [['parakeet-ultra-Q8_0', {}], ['cohere-transcribe-2.0-nano-Q8_0', { transcriptStyle: 'clean' }]]) {
    const m = await TranscribeModel.load(`models/${f}.gguf`, { backend: 'vulkan' });
    console.log(f, 'vocabulary:', m.supports('vocabulary'), 'context_prompt:', m.supports('context_prompt'));
    for (const [name, [, clips]] of Object.entries(sets())) for (const sec of [1.5, 3]) {
      let bad = 0, n = 0; const ex = [];
      for (const [p, ref] of clips.slice(0, 40)) {
        const pcm = wav(p); if (pcm.length < 16000 * (sec + 1)) continue;
        const h = norm((await m.transcribe(pcm.subarray(8000, 8000 + 16000 * sec), o)).text); const R = new Set(norm(ref));
        if (h.length < 2) continue; n++;
        if (h.filter((w) => R.has(w)).length / h.length < 0.4) { bad++; if (ex.length < 3) ex.push(h.join(' ')); }
      }
      console.log(` ${name} ${sec}s: mostly wrong ${bad}/${n}`, ex);
    }
    for (const [k, amp] of [['silence', 0], ['noise', 0.01]]) console.log(' ', k, JSON.stringify((await m.transcribe(Float32Array.from({ length: 32000 }, () => (Math.random() - 0.5) * amp), o)).text));
    m.dispose();
  }
  process.exit(0);
})();
