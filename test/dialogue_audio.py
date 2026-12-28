# GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
# Makes the test voices (local model Kokoro, Apache 2.0). Usage: python -I dialogue_audio.py <parts.json> <outdir> <model.onnx> <voices.bin>
import json, sys, os, numpy as np
from kokoro_onnx import Kokoro
parts, out, model, voices = sys.argv[1:5]
k = Kokoro(model, voices); os.makedirs(out, exist_ok=True)
for name, voice, lang, text in json.load(open(parts, encoding='utf8')):
    p = os.path.join(out, name + '.f32')
    if os.path.exists(p): continue
    a, rate = k.create(text, voice=voice, lang={'fr': 'fr-fr'}.get(lang, 'en-gb' if voice[0] == 'b' else 'en-us'))
    loud = np.nonzero(np.abs(a) > 0.01)[0]
    a = a[max(0, loud[0] - 480): loud[-1] + 480]  # the timing starts at the real end of the speech
    t = np.arange(0, len(a) / rate, 1 / 16000)
    a = np.interp(t, np.arange(len(a)) / rate, a) * (0.25 / np.abs(a).max())
    a.astype('<f4').tofile(p)
print('ok')
