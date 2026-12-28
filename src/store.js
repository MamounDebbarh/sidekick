// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// Everything personal lives in one local folder, outside the repo and outside Documents, which OneDrive can sync.
const fs = require('fs'); const os = require('os'); const path = require('path');
const { DEFAULTS: AUTO } = require('./auto');
const HOME = process.env.SIDEKICK_HOME || path.join(os.homedir(), 'Sidekick');
const CALLS = path.join(HOME, 'calls');
const DEFAULTS = {
  answerModel: 'claude-haiku-5-5',
  effort: 'low',
  thinking: false,
  useApiKey: true, // false: the Claude Code login of this PC, for personal use only
  speechModel: 'cohere-transcribe-2.0-nano-Q8_0.gguf',
  hotkeys: { answer: 'Control+Shift+1', next: 'Control+Shift+2', type: 'Control+Shift+3', toggle: 'Control+Shift+4', auto: 'Control+Shift+5', through: 'Control+Shift+6' },
  autoAnswer: false,
  auto: AUTO, // explained in src/auto.js and in the README
  opacity: 0.94,
  callType: 'sales',
  whoAmI: '', resumeName: '', resume: '',
  micLabel: '',
  bounds: null,
};
const FILE = path.join(HOME, 'settings.json');

function load() {
  fs.mkdirSync(CALLS, { recursive: true });
  let saved = {};
  if (fs.existsSync(FILE)) {
    try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '')); } catch {
      fs.copyFileSync(FILE, FILE + '.broken'); // keep it, do not lose the user's text
    }
  }
  const s = { ...DEFAULTS, ...saved, hotkeys: { ...DEFAULTS.hotkeys, ...saved.hotkeys }, auto: { ...AUTO, ...saved.auto } };
  // Sidekick always saves all settings, so a saved file without useApiKey is from a time when the login was the default.
  if ('callType' in saved && !('useApiKey' in saved)) s.useApiKey = false;
  return s;
}
function save(s) {
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(s, null, 2));
  fs.renameSync(FILE + '.tmp', FILE);
}

async function readDocument(file) {
  const ext = path.extname(file).toLowerCase(); let text;
  if (ext === '.pdf') {
    const { extractText } = await import('unpdf');
    text = (await extractText(new Uint8Array(fs.readFileSync(file)), { mergePages: true })).text;
  } else if (ext === '.docx') text = (await require('mammoth').extractRawText({ path: file })).value;
  else text = fs.readFileSync(file, 'utf8');
  text = text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('No text found in this file. A scanned PDF does not work.');
  if (text.length > 60000) throw new Error('This file is too long (more than 60,000 characters).');
  return text;
}

const two = (n) => String(n).padStart(2, '0');
const clock = (ms) => { const d = new Date(ms); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(':'); };

// Written line by line during the call, so a crash loses nothing.
class CallFile {
  constructor(label) {
    const d = new Date();
    this.path = path.join(CALLS, `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())} ${label.replace(/[^\w ]/g, '')}.md`);
    fs.writeFileSync(this.path, `# ${label} call, ${d.toLocaleString('en-GB')}\n\n`);
  }
  line(ch, at, text) { fs.appendFileSync(this.path, `**${ch}** (${clock(at)}): ${text}\n\n`); }
  answer(label, text) { fs.appendFileSync(this.path, `> *Sidekick, ${label} (${clock(Date.now())})*\n${text.trim().split('\n').map((l) => '> ' + l).join('\n')}\n\n`); }
}
module.exports = { HOME, CALLS, load, save, readDocument, CallFile };
