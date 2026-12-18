import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswer, stripInvalidCitations, correctiveSuffix, betterAnswer } from '../lib/selfcheck.js';

test('good direct answer passes clean', () => {
    const r = checkAnswer('Price it at $49 to start. That anchors value while you gather reviews, then raise it after ten sales.', { mode: 'speak' });
    assert.equal(r.ok, true); assert.deepEqual(r.issues, []); assert.equal(r.retryable, false);
});

test('clarifying-question-only is caught and retryable', () => {
    const r = checkAnswer('What is your budget? And when do you want to launch?', { mode: 'speak' });
    assert.ok(r.issues.includes('clarifying-only')); assert.equal(r.retryable, true);
});

test('answer plus one follow-up question passes', () => {
    const r = checkAnswer('Start with the outline. Shall I draft chapter one next?', { mode: 'speak' });
    assert.equal(r.ok, true);
});

test('refusal-only caught; long helpful answer with sorry passes', () => {
    assert.ok(checkAnswer("I'm sorry, but I can't help with that.", { mode: 'speak' }).issues.includes('refusal-only'));
    const ok = checkAnswer('Sorry that launch slipped. Here is the recovery plan: relist Friday, email your list Saturday, and bundle the workbook free for a week to rebuild momentum.', { mode: 'speak' });
    assert.ok(!ok.issues.includes('refusal-only'));
});

test('invented citations stripped, valid ones kept', () => {
    assert.equal(stripInvalidCitations('Sales rose [1] and fell [7].', 2), 'Sales rose [1] and fell.');
    const r = checkAnswer('It happened in 2024 [3].', { mode: 'speak', sourceCount: 0 });
    assert.ok(r.issues.includes('invalid-citation')); assert.equal(r.fixedText, 'It happened in 2024.');
    assert.equal(r.retryable, false); // fixed silently, no Neuron spend
});

test('repetition loop and placeholder leak caught', () => {
    const loop = 'The golden ratio appears in the nautilus shell. '.repeat(3);
    assert.ok(checkAnswer(loop, { mode: 'speak' }).issues.includes('repetition-loop'));
    assert.ok(checkAnswer('Dear [insert name], welcome to the Codex.', { mode: 'speak' }).issues.includes('placeholder-leak'));
});

test('empty and truncated caught', () => {
    assert.deepEqual(checkAnswer('  ', { mode: 'speak' }).issues, ['empty']);
    assert.ok(checkAnswer('The plan works because the first step is to', { mode: 'speak' }).issues.includes('truncated'));
});

test('creative modes skip speak-only rules', () => {
    const r = checkAnswer('Where had the ibis gone? Why did the river sing?', { mode: 'chapter' });
    assert.ok(!r.issues.includes('clarifying-only'));
});

test('corrective suffix names the fix; betterAnswer keeps fewer issues', () => {
    assert.match(correctiveSuffix(['clarifying-only']), /Answer the seeker directly/);
    const a = checkAnswer('What do you mean?', { mode: 'speak' });
    const b = checkAnswer('It means start small and ship this week.', { mode: 'speak' });
    assert.equal(betterAnswer(a, b), b);
    assert.equal(betterAnswer(b, a), b);
});
