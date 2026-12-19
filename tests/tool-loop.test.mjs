import test from 'node:test'; import assert from 'node:assert/strict';
import { sanitizeToolCall, parseToolDecision, detectToolTask, buildToolLoopPrompt, runToolLoop, fallbackDecision, TOOL_NAMES } from '../lib/tool-loop.js';
import { detectAgentIntent } from '../lib/agent.js';
import { checkAnswer } from '../lib/selfcheck.js';

test('allowlist: real tools pass, delete/email/fetch/code rejected', () => {
  assert.deepEqual(sanitizeToolCall({ tool: 'web_search', args: { query: 'latest Thoth news' } }), { tool: 'web_search', args: { query: 'latest Thoth news' } });
  assert.equal(sanitizeToolCall({ tool: 'vault_delete', args: { key: 'x' } }), null);
  assert.equal(sanitizeToolCall({ tool: 'send_email', args: { to: 'a@b.co' } }), null);
  assert.equal(sanitizeToolCall({ tool: 'fetch_url', args: { url: 'https://x' } }), null);
  assert.equal(sanitizeToolCall({ tool: 'run_code', args: { code: '1' } }), null);
  assert.equal(sanitizeToolCall({ tool: 'web_search', args: {} }), null);
  assert.equal(sanitizeToolCall({ tool: 'vault_write', args: { name: 'evil.exe', content: 'hi' } }).args.name, 'evil.md');
  assert.ok(TOOL_NAMES.includes('self_check'));
});

test('parse decisions: tool, final+actions sanitized, fenced, junk', () => {
  assert.equal(parseToolDecision('{"tool":"calculator","args":{"expression":"2+2"}}').kind, 'tool');
  const fin = parseToolDecision('```json\n{"final":"Done.","actions":[{"type":"save_note","args":{"title":"N","details":"d"}},{"type":"delete_project","args":{}}]}\n```');
  assert.equal(fin.kind, 'final'); assert.equal(fin.actions.length, 1); assert.equal(fin.actions[0].type, 'save_note');
  assert.equal(parseToolDecision('no json here'), null);
  assert.equal(parseToolDecision('{"tool":"send_email","args":{}}'), null);
});

test('detectToolTask routes search/vault/calc, not plain create', () => {
  assert.equal(detectToolTask('Research the latest on sacred geometry and save a summary to my vault'), true);
  assert.equal(detectToolTask('List my vault files'), true);
  assert.equal(detectToolTask('Create a book project about a keeper and outline it'), false);
  assert.equal(detectAgentIntent('Research the latest on Tesla and save a summary to my vault'), true);
  assert.equal(detectAgentIntent('Create a book project about a keeper and outline it'), true);
});

test('prompt: tools, history, last-step rule, no-delete honesty', () => {
  const p = buildToolLoopPrompt({ task: 'do it', history: [{ kind: 'tool', tool: 'web_search', args: { query: 'x' }, ok: true, observation: '[1] Source' }], step: 6, maxSteps: 6 });
  assert.match(p, /web_search/); assert.match(p, /vault_write/); assert.match(p, /LAST step/);
  assert.match(p, /\[1\] Source/); assert.match(p, /no delete, email, post, pay/);
});

test('loop re-plans from observations: search -> calc -> final with citation', async () => {
  const seen = [];
  const decide = async ({ history, step }) => {
    seen.push(history.length);
    if (step === 1) return '{"tool":"web_search","args":{"query":"widget price"}}';
    if (step === 2) {
      assert.match(history[0].observation, /\$30/);
      return { kind: 'tool', tool: 'calculator', args: { expression: '30*3' } };
    }
    assert.match(history[1].observation, /90/);
    return { kind: 'final', reply: 'Three widgets cost $90 [1].', actions: [] };
  };
  const execute = async (tool) => tool === 'web_search'
    ? { ok: true, text: '[1] Widget — https://example.com\n    Price $30.' }
    : { ok: true, text: '30*3 = 90.' };
  const r = await runToolLoop({ task: 'price of 3 widgets?', decide, execute });
  assert.equal(r.stoppedReason, 'final'); assert.equal(r.steps, 3);
  assert.deepEqual(r.trace.map((t) => t.tool), ['web_search', 'calculator']);
  assert.match(r.reply, /\$90 \[1\]/);
});

test('loop recovers from tool failure instead of claiming success', async () => {
  const decide = async ({ history, step }) => step === 1
    ? { kind: 'tool', tool: 'vault_write', args: { name: 'n.md', content: 'hi' } }
    : { kind: 'final', reply: `I could not save it: ${history[0].observation}`, actions: [] };
  const execute = async () => ({ ok: false, text: 'Vault tools need the seeker signed in.' });
  const r = await runToolLoop({ task: 'save to vault', decide, execute });
  assert.match(r.reply, /signed in/); assert.equal(r.trace[0].ok, false);
});

test('loop: duplicate call skipped, invalid decision repaired once', async () => {
  let calls = 0;
  const decide = async ({ step }) => {
    if (step === 1) return 'not json';
    if (step === 2 || step === 3) return { kind: 'tool', tool: 'calculator', args: { expression: '2+2' } };
    return { kind: 'final', reply: 'Four.', actions: [] };
  };
  const execute = async () => { calls += 1; return { ok: true, text: '2+2 = 4.' }; };
  const r = await runToolLoop({ task: 'calc', decide, execute });
  assert.equal(calls, 1); assert.equal(r.reply, 'Four.');
  assert.match(r.trace[1].summary, /duplicate/);
});

test('loop: self-check failure sends final back for one re-plan', async () => {
  const decide = async ({ history, step }) => {
    if (step === 1) return { kind: 'final', reply: 'What do you mean?', actions: [] };
    assert.equal(history[0].kind, 'self_check');
    return { kind: 'final', reply: 'The answer is forty-two, plainly stated.', actions: [] };
  };
  const r = await runToolLoop({
    task: 'answer me', decide, execute: async () => ({ ok: true, text: '' }),
    checkFinal: (reply) => checkAnswer(reply, { mode: 'speak', message: 'answer me' })
  });
  assert.match(r.reply, /forty-two/); assert.equal(r.selfcheck.retried, true);
});

test('loop: step budget stops honestly with trace', async () => {
  let n = 0;
  const decide = async () => ({ kind: 'tool', tool: 'web_search', args: { query: `q${n += 1}` } });
  const r = await runToolLoop({ task: 'loop forever', decide, execute: async () => ({ ok: true, text: 'results' }), maxSteps: 3 });
  assert.equal(r.stoppedReason, 'step-budget'); assert.equal(r.reply, ''); assert.equal(r.trace.length, 3);
});

test('fallback driver: search -> vault_write -> final, brain-free', async () => {
  const task = 'Research the latest on sacred geometry and save a summary to my vault';
  const executed = [];
  const execute = async (tool, args) => {
    executed.push(tool);
    if (tool === 'web_search') return { ok: true, text: '[1] Geometry — https://example.com\n    Golden ratio notes.' };
    if (tool === 'vault_write') { assert.match(args.content, /Golden ratio/); return { ok: true, text: 'Saved "thoth-note.md" to the vault as a new version.' }; }
    return { ok: false, text: 'nope' };
  };
  const r = await runToolLoop({ task, decide: async ({ history }) => fallbackDecision(task, history), execute });
  assert.deepEqual(executed, ['web_search', 'vault_write']);
  assert.match(r.reply, /vault_write/);
});

test('fallback driver: calc exact, plain create returns null', async () => {
  const task = 'calculate 123*456+789';
  const r = await runToolLoop({
    task, decide: async ({ history }) => fallbackDecision(task, history),
    execute: async () => ({ ok: true, text: '123*456+789 = 56,877.' })
  });
  assert.match(r.reply, /56,877/);
  assert.equal(fallbackDecision('Create a book project about a keeper and outline it', []), null);
});
