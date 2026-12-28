// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// One warm Claude session per call, with an API key or with the Claude Code login on this PC.
const os = require('os');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { systemPrompt, requestText } = require('./prompt');

// The child must not inherit another Claude Code session's variables, and an
// API key in the environment must not silently replace the subscription login.
function cleanEnv(useApiKey, thinking) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^CLAUDE/i.test(k) && !/^CLAUDE_CONFIG_DIR$/i.test(k)) continue;
    if (/^ANTHROPIC/i.test(k) && !(useApiKey && /^ANTHROPIC_API_KEY$/i.test(k))) continue;
    env[k] = v;
  }
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';
  env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
  // Leaves out the folder, Windows version and similar. Check with: node test/request-body.js
  env.CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO = '1';
  env.CLAUDE_CODE_DISABLE_ATTACHMENTS = '1';
  // The SDK option alone still sends adaptive thinking for Haiku 5.5. Speed is the same in tests (bench/hard.js).
  if (!thinking) env.CLAUDE_CODE_DISABLE_THINKING = '1';
  return env;
}

// Without a key, Claude Code would use the saved Claude login instead. So a call must not start then.
const keyProblem = (useApiKey) => (useApiKey && !process.env.ANTHROPIC_API_KEY?.trim()
  ? 'No API key. Set the Windows variable ANTHROPIC_API_KEY to your Anthropic API key. Then quit Sidekick and start it again. See "Claude access" in README.md.'
  : '');

// Pushable async iterable: the SDK reads user messages from it.
function inbox() {
  const items = []; let wake = null; let closed = false;
  return {
    push(x) { items.push(x); if (wake) { wake(); wake = null; } },
    close() { closed = true; if (wake) { wake(); wake = null; } },
    async* [Symbol.asyncIterator]() {
      for (;;) {
        while (items.length) yield items.shift();
        if (closed) return;
        await new Promise((r) => { wake = r; });
      }
    },
  };
}

// Events: 'ready', 'delta' {id,text}, 'done' {id,text,firstMs,totalMs,cancelled}, 'error' {id,message}
class AnswerEngine extends EventEmitter {
  constructor({ model, effort = 'low', thinking = false, useApiKey = false, auto = false, context }) {
    super();
    Object.assign(this, { model, effort, thinking, useApiKey, auto, context });
    this.current = null; this.queued = null; this.stopped = false; this.isReady = false;
  }

  async start() {
    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    if (this.stopped) return;
    const cwd = path.join(os.tmpdir(), 'sidekick-empty');
    fs.mkdirSync(cwd, { recursive: true });
    this.isReady = false;
    this.box = inbox();
    this.q = query({
      prompt: this.box,
      options: {
        model: this.model,
        systemPrompt: systemPrompt(this.context, this.auto),
        tools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [],
        persistSession: false, includePartialMessages: true, cwd,
        thinking: this.thinking ? { type: 'adaptive' } : { type: 'disabled' },
        effort: this.effort,
        env: { ...cleanEnv(this.useApiKey, this.thinking), ...this.extraEnv },
        stderr: () => {},
      },
    });
    this.startedAt = performance.now();
    // First turn: opens the connection and fills the prompt cache before it is needed.
    this._send({ id: 0, warmup: true, text: 'The call is about to start. Reply with only: ok' });
    this._read(this.q);
  }

  _send(req) {
    req.sentAt = req.sentAt || performance.now();
    req.out = '';
    this.current = req;
    this.box.push({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: req.text } });
  }

  // A new request replaces the one in progress.
  ask({ id, kind, question, transcript, since }) {
    const req = { id, sentAt: since, text: requestText({ kind, question, transcript }) };
    if (this.carry) { req.text = `${this.carry}\n\n(That request was cancelled. Answer only the next one.)\n\n${req.text}`; this.carry = null; }
    if (!this.current && this.isReady) { this._send(req); return; }
    if (this.queued) {
      // Never sent: its transcript part must not be lost.
      req.text = `${this.queued.text}\n\n(That request was replaced by this one. Answer only this one.)\n\n${req.text}`;
      this.emit('done', { id: this.queued.id, text: '', cancelled: true });
    }
    this.queued = req;
    if (this.current && !this.current.warmup && !this.current.cancelled) { this.current.cancelled = true; this.q.interrupt().catch(() => {}); }
  }

  // Stops the request in progress. Its text stays in the session, so the next request can refer to it.
  cancel() {
    if (this.queued) { this.carry = this.queued.text; this.queued = null; }
    if (this.current && !this.current.warmup && !this.current.cancelled) { this.current.cancelled = true; this.q.interrupt().catch(() => {}); }
  }

  async _read(q) {
    let failure = 'The Claude session ended.';
    try {
      for await (const m of q) {
        const cur = this.current;
        if (m.type === 'stream_event' && cur && !m.parent_tool_use_id) {
          const e = m.event;
          if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') {
            if (!cur.firstMs) cur.firstMs = performance.now() - cur.sentAt;
            cur.out += e.delta.text;
            if (!cur.warmup && !cur.cancelled) this.emit('delta', { id: cur.id, text: e.delta.text });
          }
        } else if (m.type === 'result') {
          this.current = null;
          this._finish(cur, m);
          if (this.queued) { const r = this.queued; this.queued = null; this._send(r); }
        }
      }
    } catch (e) { failure = e.message || String(e); }
    if (this.stopped || q !== this.q) return;
    const lost = [this.current, this.queued].filter((r) => r && !r.warmup);
    this.current = null; this.queued = null; this.isReady = false;
    for (const r of lost) this.emit('error', { id: r.id, message: failure });
    this.emit('lost', failure); // the owner decides when to restart
  }

  _finish(cur, m) {
    if (!cur) return;
    const failed = m.is_error && !cur.cancelled;
    const message = failed ? (m.result || (m.errors || []).join('; ') || m.subtype) : null;
    if (cur.warmup) {
      if (failed) { this.emit('error', { id: null, message }); return; }
      this.isReady = true;
      this.emit('ready', { ms: performance.now() - this.startedAt });
      return;
    }
    if (failed) { this.emit('error', { id: cur.id, message }); return; }
    this.emit('done', {
      id: cur.id, text: cur.out, firstMs: cur.firstMs, cancelled: !!cur.cancelled,
      totalMs: performance.now() - cur.sentAt, usage: m.usage,
    });
  }

  stop() {
    this.stopped = true;
    try { this.box?.close(); this.q?.close(); } catch { /* already closed */ }
  }
}

module.exports = { AnswerEngine, keyProblem };
