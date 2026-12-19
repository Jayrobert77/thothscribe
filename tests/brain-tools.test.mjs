import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickRoute, complexityScore, sseDeltaText, chunkText, DEEP_MODEL, FAST_MODEL, BEAST_MODEL, geminiThinkingLevel, geminiGenerationConfig, geminiFirst, GEMINI_DEADLINE_MS, GEMINI_STREAM_FIRST_DELTA_MS } from '../lib/brain.js';
import { runTool, calc } from '../lib/tools.js';

test('simple greeting routes fast (saves Neurons)', () => {
    const r = pickRoute({ mode: 'speak', message: 'Hello Thoth' });
    assert.equal(r.tier, 'fast'); assert.equal(r.model, FAST_MODEL);
});

test('complex counsel routes deep', () => {
    const r = pickRoute({ mode: 'speak', message: 'How should I price and market my book launch strategy?' });
    assert.equal(r.tier, 'deep'); assert.equal(r.model, DEEP_MODEL);
});

test('hard code/math routes beast', () => {
    const r = pickRoute({ mode: 'speak', message: 'Debug this algorithm and calculate the probability step by step, then refactor the function for speed and explain the logic in detail please?' });
    assert.equal(r.tier, 'beast'); assert.equal(r.model, BEAST_MODEL);
});

test('structured modes always deep with low temperature', () => {
    for (const mode of ['agent', 'organize_day']) {
        const r = pickRoute({ mode, message: 'hi' });
        assert.equal(r.tier, 'deep'); assert.equal(r.temperature, 0.2);
    }
});

test('web results raise complexity (synthesis needs depth)', () => {
    assert.ok(complexityScore({ message: 'summarize', webResults: [{}] }) > complexityScore({ message: 'summarize' }));
});

test('SSE delta parsing: native, OpenAI-compat, reasoning hidden, junk safe', () => {
    assert.equal(sseDeltaText('{"response":"hi"}'), 'hi');
    assert.equal(sseDeltaText('{"choices":[{"delta":{"content":"yo"}}]}'), 'yo');
    assert.equal(sseDeltaText('{"choices":[{"delta":{"reasoning_content":"secret"}}]}'), '');
    assert.equal(sseDeltaText('[DONE]'), ''); assert.equal(sseDeltaText('not json'), '');
});

test('chunkText preserves full text', () => {
    const t = 'one two three four five six seven eight';
    assert.equal(chunkText(t).join(''), t);
});

test('calculator exact, safe parser rejects junk', () => {
    assert.equal(calc('2+3*4'), 14); assert.equal(calc('(2+3)^2'), 25);
    assert.equal(calc('process.exit()'), null); assert.equal(calc('1/0'), null);
});

test('tools: percent, tip split, conversion, date math', () => {
    assert.match(runTool('what is 15% of 240').text, /36/);
    assert.match(runTool('tip on $80 at 20% split 4').text, /\$24 each/);
    assert.match(runTool('convert 10 miles to km').text, /16\.09344/);
    assert.match(runTool('days between 2026-12-16 and 2026-12-25').text, /9 days/);
    assert.equal(runTool('tell me a story about a river'), null);
});

test('Gemini speed tune: LOW thinking by default, MEDIUM only for hard reasoning', () => {
    assert.equal(geminiThinkingLevel('low'), 'LOW');
    assert.equal(geminiThinkingLevel(), 'LOW');
    assert.equal(geminiThinkingLevel('medium'), 'MEDIUM');
    assert.equal(geminiThinkingLevel('low', { THOTH_GEMINI_THINKING: 'high' }), 'HIGH');
    assert.equal(geminiThinkingLevel('low', { THOTH_GEMINI_THINKING: 'minimal' }), 'LOW'); // unsupported on 3.8 Flash
    assert.deepEqual(geminiGenerationConfig(800, 'low'), { maxOutputTokens: 800, thinkingConfig: { thinkingLevel: 'LOW' } });
});

test('snappy fix: Gemini first for deep talk, never for agent plumbing or fast tier', () => {
    assert.equal(geminiFirst({ mode: 'speak' }, pickRoute({ mode: 'speak', message: 'How should I price and market my book launch strategy?' })), true);
    assert.equal(geminiFirst({ mode: 'agent' }, pickRoute({ mode: 'agent', message: 'Create a project and outline it' })), false);
    assert.equal(geminiFirst({ mode: 'speak' }, pickRoute({ mode: 'speak', message: 'Hello Thoth' })), false);
    assert.ok(GEMINI_DEADLINE_MS <= 20000 && GEMINI_STREAM_FIRST_DELTA_MS <= 15000);
});
