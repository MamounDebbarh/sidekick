# Sidekick (V0)

A private call assistant for one person, on a Windows 11 PC. It listens to a call, writes the text, and shows short answers in a small window. Screen shares do not show the window.

## Start

Install [Node.js](https://nodejs.org) 22 or later. You also need an Anthropic API key: see [Claude access](#claude-access). Set the key first. Then double-click `Sidekick.cmd` in this folder. The first start downloads about 1.3 GB of speech models.

1. Fill in "Who I am" and choose your resume. You do this once.
2. Choose the call type. Add a file about this call if you have one.
3. Look at the line "Them". It shows the Windows default speaker. **In Zoom, Meet or Teams, use that same speaker.** If not, Sidekick cannot hear the other person.
4. Click **Start call**. Click **End call** when you finish. The text is saved in `%USERPROFILE%\Sidekick\calls`.

Choose your files before you share your screen. The Windows "Open file" window is a normal window, and a screen share shows it.

Wear headphones. With speakers, your microphone also hears the other person.

## Hotkeys

| Keys | Action |
| --- | --- |
| Ctrl+Shift+1 | Answer the last question |
| Ctrl+Shift+2 | What should I ask next? |
| Ctrl+Shift+3 | Type a question (Enter sends, Esc cancels) |
| Ctrl+Shift+4 | Hide or show the window |
| Ctrl+Shift+5 | Automatic answers on or off |
| Ctrl+Shift+6 | Click-through on or off |

Drag the top bar to move the window. Drag an edge to change its size. There is no taskbar button. If you lose the window, start `Sidekick.cmd` again.

## Automatic answers

Sidekick can answer without a hotkey when the other person (Them) finishes a real question or objection. This is off at first. Turn it on with Ctrl+Shift+5, the "Auto" button, or the "Automatic" line before the call.

- It stays quiet on small talk, fillers, plain statements and your own speech. When it is not sure, it stays quiet. Then press Ctrl+Shift+1.
- If Them continues before the answer is on the screen, Sidekick drops the answer and judges the whole question again.
- An answer stays for at least 6 seconds. If a newer one is ready, a purple line tells you. Click it to see the new answer at once.
- The hotkeys always win. They stop the automatic answer in progress.
- Sales: questions, objections and worries. Training: questions, confusion and wrong statements. Mock interview: a verdict and a follow-up question after each reply. Q&A: questions only.

You can change these values under `"auto"` in `settings.json`:

| Value | Default | Effect |
| --- | --- | --- |
| `confidence` | 0.8 | Higher: waits longer when a sentence may continue. Lower: faster, but more half questions. |
| `longPauseMs` | 1400 | After this silence, the sentence counts as finished. Increase it if Them thinks slowly. |
| `minWords` | 3 | Shorter remarks without a question mark are ignored. |
| `holdSeconds` | 6 | An automatic answer stays at least this long. |
| `holdManualSeconds` | 10 | An answer that you asked for stays at least this long. |
| `checksPerMinute` | 12 | Limit for the requests to Claude. |
| `model` | empty | Another Claude model for automatic answers only. |

## Click-through

Press Ctrl+Shift+6. Your mouse then reaches the program below the window. A blue dashed border and a banner show that this is on. These actions end it:

- Press Ctrl+Shift+6 again.
- Press Ctrl+Shift+4 two times (hide and show).
- Start `Sidekick.cmd` again.

It also ends with the call, and if its hotkey stops working. Sidekick never starts in this mode.

## Test the screen share

Do this once before a real call, and again after a large Windows, Zoom or Teams update.

1. Start Sidekick and start a call in it.
2. Start a meeting in Zoom, Meet or Teams. Join it from your phone with a second account.
3. Share your **full screen**.
4. Look at the phone. You must not see the Sidekick window.
5. Press Ctrl+Shift+4 two times and look again.

The dot at the top left is green when Windows confirms that the window is hidden from capture. It is red if not. A phone camera that films your screen can always see the window.

## Settings

`%USERPROFILE%\Sidekick\settings.json`. Close Sidekick before you edit it. You can change the hotkeys, `answerModel`, `effort`, `opacity` and `speechModel`. To add a speech model, put a transcribe.cpp `.gguf` file in the `models` folder.

## What leaves this PC

- Sound: nothing. The speech model runs on this PC.
- When a call starts: "Who I am", the resume and the call file go to Claude, through Claude Code. If you use a Claude login, Claude Code also adds your login email and the date.
- When you ask: the new call text goes to Claude too.
- With automatic answers on: the call text goes to Claude each time Them stops speaking and the words are not only a filler. This uses a second Claude session.
- Claude has no tools and cannot open your files. The usage counts against your Claude plan or API key.

Rules about recording or writing down calls differ by country. Check yours.

## Claude access

Sidekick uses your own Anthropic API key by default. Do these steps:

1. Make a key in the [Claude Console](https://platform.claude.com/).
2. Set the Windows variable `ANTHROPIC_API_KEY` to your key.
3. Quit Sidekick and start it again.
4. Never put a key in this folder.

Without a key, Sidekick shows "No API key" and does not start a call.

**The API key route is not tested with a real key yet.** All tests with answers used the Claude Code login of the author.

For your personal use only, you can use the Claude Code login of your PC: set `"useApiKey": false` in `settings.json`. A settings file that an older version saved without this value keeps the login. Anthropic does not permit published apps to offer Claude.ai login to other people ([rules](https://code.claude.com/docs/en/legal-and-compliance)).

## Measured (28 December 2026)

Desktop PC with a Ryzen 7 5800X and an RTX 3060.

**Automatic answers**, scripted English and French calls with computer voices, last run of each set:

| Calls | Questions answered | Started before the end | False answers |
| --- | --- | --- | --- |
| Used to tune the feature (4 calls) | 15 of 15 | 0 | 0 of 19 |
| Kept apart (4 calls), Haiku 5.5 | 15 of 15 | 0 | 0 of 20 |
| Kept apart (4 calls), Sonnet 5.6 | 15 of 15 | 0 | 0 of 20 |
| Written after the last change of the instructions (3 calls), Haiku 5.5 | 7 of 8 | 0 | 0 of 10 |

- The first run of the calls that were kept apart gave 13 of 15: one miss, and one answer before the end. One instruction for mock interviews changed after that run.
- The remaining error: Them says "And how do I know..." and stops. This sounds like a full question. Sidekick then answers too early, or misses the question.
- From the end of speech to the first words: Haiku 1.1 to 1.2 s in the middle, 2.4 s worst. Sonnet 1.6 s in the middle, 2.6 s worst.
- Claude gets about one short request each time Them stops speaking.
- Real voices, accents, noise and people who speak at the same time are not tested. Expect more errors there.

**Answers**, from hotkey, through the Claude Code login:

| Model | First words, middle / worst | Full answer, middle / worst |
| --- | --- | --- |
| Haiku 5.5 (default) | 0.66 / 0.77 s | 1.1 / 1.3 s |
| Sonnet 5.6 | 0.66 / 1.0 s | 1.35 / 1.5 s |

In the full app, all tests: first words 0.5 to 2.2 s, full answer 0.8 to 2.7 s. Most full answers take 1.0 to 1.6 s. Speech to text is 0.05 to 0.15 s of that. A pause of up to 65 s between questions does not slow the next answer.

**Speech models**, automatic language, 110 read clips and 60 phone clips per language. WER is the share of wrong words. The phone reference texts have many errors, so use those rows only to compare the models.

| | Cohere Transcribe 2 Nano (default, "clean") | Parakeet Ultra |
| --- | --- | --- |
| WER read speech, English / French | 4.0% / 5.4% | 4.3% / 5.1% |
| WER phone calls, English / French | 26.5% / 29.4% | 29.3% / 29.1% |
| Middle time per clip, read, English / French | 84 / 103 ms | 108 / 124 ms |
| Time for 2 s / 8 s of sound | 29 / 69 ms | 39 / 90 ms |
| Size, licence | 528 MB, Apache 2.0 | 740 MB, CC BY 4.0 |

Accuracy is almost equal. Nano is the default because it is faster and smaller, and it leaves out "uh" and "euh".

## For developers

- Electron: it has a supported call for `WDA_EXCLUDEFROMCAPTURE`, captures system sound without a driver, and runs the speech engine (`transcribe-cpp`) and the Claude Agent SDK in one language.
- `src/main.js` window, hotkeys, call. `src/stt-worker.js` speech. `src/answers.js` Claude session. `src/turns.js` end of a sentence. `src/auto.js` automatic answers. `src/prompt.js` answer style. `src/ui` window content.
- Do not use `<select>`, `title=""` or `alert()` in the UI. They open separate windows that a capture can see.
- Tests start the real app with a separate data folder: `node test/hidden.js` (screen capture), `node test/call.js` (full call), `node test/latency.js`, `node test/recover.js`, `node test/request-body.js` (what is sent). They play quiet sound and press keys. `test/latency.js` needs the files that `test/call.js` makes.
- Automatic answers: `test/dialogues.js` has the scripted calls. `node test/auto-text.js tune` checks only the decisions (20 seconds). `node test/auto.js <data folder> check` plays the calls into the speech engine in real time, without audible sound (1 minute). `node test/auto-app.js <data folder>` uses the full app. The last two need the voices: `node test/dialogue_parts.js > parts.json`, then `test/dialogue_audio.py` with [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx).
- Benchmarks: `node bench/answers.js`, `node bench/stt.js models/<file>.gguf auto-clean`. The audio (Google FLEURS, PolyAI MInDS-14) is not in git.

## Licence

Sidekick is free software under the GNU General Public License, version 3 only (GPL-3.0). See `LICENSE`. The parts below have their own licences.

`LICENSE-EXCEPTION` gives an additional permission under section 7. Contributions carry the same permission.

## Third-party parts

This repo contains none of these files. `npm install`, `scripts/get-models.js` and the benchmarks use them.

| Part | Licence |
| --- | --- |
| [Cohere Transcribe 2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) (Cohere Labs), GGUF by handy-computer | Apache 2.0 |
| [Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra) (Moondream, from NVIDIA Parakeet), GGUF by handy-computer | CC BY 4.0 |
| [Silero VAD](https://huggingface.co/handy-computer/silero-vad-v6.2-gguf) | MIT |
| [Smart Turn v3.2](https://huggingface.co/pipecat-ai/smart-turn-v3) (Daily), GGUF by handy-computer | BSD 2-Clause |
| Electron, transcribe.cpp, koffi, unpdf | MIT |
| mammoth | BSD 2-Clause |
| [Claude Agent SDK](https://code.claude.com/docs/en/legal-and-compliance) | Proprietary, Anthropic terms |
| Benchmark audio: Google FLEURS, PolyAI MInDS-14 | CC BY 4.0 |
