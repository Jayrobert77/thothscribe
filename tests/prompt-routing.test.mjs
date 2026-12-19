import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectConstraints, enforceConstraints, instructionRules, isTechnical } from '../lib/prompt.js';
import { checkAnswer } from '../lib/selfcheck.js';
import { geminiFirst, geminiDeadlineMs, noteGeminiFailure, geminiInCooldown, resetGeminiCooldown, pickRoute } from '../lib/brain.js';
import { CHARACTER_PROMPT } from '../lib/persona.js';

const R2_Q = 'In one sentence, why is R2 useful for an AI agent?';
const BAD = 'R2 is a semantic vector database that remembers character names and plot points for your Codex.\n\n**Next step:** Add your first character to the Codex today.';

test('critique case: one-sentence constraint detected + enforced, boilerplate stripped', () => {
    assert.equal(detectConstraints(R2_Q).oneSentence, true);
    const out = enforceConstraints(BAD, R2_Q);
    assert.ok(!/next step/i.test(out));
    assert.equal((out.match(/[.!?]/g) || []).length, 1);
});

test('instruction rules: hierarchy, no next step, R2 grounded as object storage', () => {
    const r = instructionRules(R2_Q);
    assert.ok(r.includes('INSTRUCTION HIERARCHY'));
    assert.ok(r.includes('exactly ONE sentence'));
    assert.ok(r.includes('object storage'));
    assert.ok(r.includes('NOT a vector'));
    assert.ok(isTechnical(R2_Q));
});

test('persona carries hierarchy, no proactive next-step push on direct questions', () => {
    assert.ok(CHARACTER_PROMPT.startsWith('INSTRUCTION HIERARCHY'));
    assert.ok(CHARACTER_PROMPT.includes('object storage for files, not a vector database'));
    assert.ok(!CHARACTER_PROMPT.includes('anticipate the next useful step and prepare it'));
});

test('selfcheck flags + fixes constraint violation', () => {
    const c = checkAnswer(BAD, { mode: 'speak', message: R2_Q });
    assert.ok(c.issues.includes('constraint-violation'));
    assert.ok(!/next step/i.test(c.fixedText));
});

test('advice without constraints keeps its next step', () => {
    const advice = 'Price the annual plan first.\n\n**Next step:** draft the founding offer.';
    assert.equal(enforceConstraints(advice, 'How should I price my launch?'), advice);
});

test('word limit enforced', () => {
    const out = enforceConstraints('one two three four five six seven', 'Answer in 3 words: describe gold');
    assert.ok(out.split(/\s+/).length <= 3);
});

test('gemini 429 cooldown: skip until cooldown passes; structured modes skip Gemini', () => {
    resetGeminiCooldown();
    const route = { tier: 'deep' };
    assert.equal(geminiFirst({ mode: 'speak' }, route, 1000), true);
    noteGeminiFailure({ kind: 'quota_or_capacity' }, 1000);
    assert.equal(geminiInCooldown(2000), true);
    assert.equal(geminiFirst({ mode: 'speak' }, route, 2000), false);
    assert.equal(geminiFirst({ mode: 'speak' }, route, 1000 + 11 * 60 * 1000), true);
    resetGeminiCooldown();
    assert.equal(geminiFirst({ mode: 'organize_day' }, route), false);
    assert.equal(geminiFirst({ mode: 'agent' }, route), false);
});

test('deadlines tight for chat, longer for creation; factual temp low, tight tokens', () => {
    assert.equal(geminiDeadlineMs({ mode: 'speak' }, { tier: 'deep' }), 12000);
    assert.equal(geminiDeadlineMs({ mode: 'chapter' }, { tier: 'deep' }), 25000);
    const r = pickRoute({ mode: 'speak', message: R2_Q });
    assert.equal(r.temperature, 0.3);
    assert.equal(r.maxTokens, 160);
});

test('route: no forced next-step/offer lines; codex gated from technical', () => {
    const route = readFileSync(new URL('../app/api/generate/route.js', import.meta.url), 'utf8');
    assert.ok(!route.includes('End with one clear next step'));
    assert.ok(!route.includes('offer once to do it'));
    assert.ok(route.includes('projectRelevant'));
    assert.ok(route.includes('instructionRules(input.message)'));
    assert.ok(route.includes('noteGeminiFailure'));
});
