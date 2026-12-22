import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswer } from '../lib/selfcheck.js';
import { buildConversationMemory } from '../lib/memory.js';
import { cacheKey, cacheGet, cacheSet, cacheClear } from '../lib/answer-cache.js';
import { runDeterministicEval } from '../lib/eval.js';
import { readFileSync } from 'node:fs';

test('truncated answer is retryable (live brisk regression)', () => {
  const r = checkAnswer('Tomorrow morning, begin with a 7 AM wake-up and start with a brisk', { mode:'speak', message:'Plan my morning in one sentence' });
  assert.ok(r.issues.includes('truncated')); assert.equal(r.retryable, true);
});
test('complete short answer not flagged truncated', () => {
  assert.equal(checkAnswer('Paris is the capital of France.', { mode:'speak', message:'Capital?' }).ok, true);
  assert.equal(checkAnswer('Use `npm test` to run it.', { mode:'speak', message:'How?' }).issues.includes('truncated'), false);
});
test('unclosed code fence is truncated', () => {
  assert.ok(checkAnswer('Here is code:\n```js\nconst x = 1;', { mode:'speak', message:'code' }).issues.includes('truncated'));
});
test('lean memory: irrelevant old facts gated out, relevant kept', () => {
  const filler = Array.from({length:18},(_,i)=>({role:'seeker',text:`Small talk number ${i} about the weather today.`}));
  const hist = [{role:'seeker',text:'The harbor festival happens every spring near the lighthouse.'}, ...filler];
  assert.ok(!buildConversationMemory(hist,'What is the capital of France?',{lean:true}).digest.includes('harbor'));
  assert.match(buildConversationMemory(hist,'When is the harbor festival?',{lean:true}).digest,/harbor/);
  assert.equal(buildConversationMemory(hist,'hi',{lean:true}).recent.length,4);
});
test('explicit remember survives relevance gate', () => {
  const filler = Array.from({length:18},(_,i)=>({role:'seeker',text:`Small talk number ${i} about the weather today.`}));
  const hist = [{role:'seeker',text:'Remember this: we decided the heroine is named Zara.'}, ...filler];
  assert.match(buildConversationMemory(hist,'What is the capital of France?').digest,/Zara/);
});
test('cache canonical key shares phrasings', () => {
  cacheClear();
  assert.equal(cacheKey('What is the capital of France?'), cacheKey('capital of France'));
  cacheSet('What is the capital of France?', 'Paris is the capital of France.');
  assert.equal(cacheGet('capital of France'), 'Paris is the capital of France.');
});
test('eval suite all pass incl regressions', () => {
  const r = runDeterministicEval(); assert.equal(r.pass, r.total, JSON.stringify(r.failures));
});
test('streamed Gemini path runs truncation retry (live dedicate-your-first regression)', () => {
  const route = readFileSync(new URL('../app/api/generate/route.js', import.meta.url), 'utf8');
  const streamBlock = route.slice(route.indexOf('full = await streamGemini'), route.indexOf('full = await streamGemini') + 1400);
  assert.match(streamBlock, /selfChecked\(input, full/);
  assert.match(streamBlock, /Math\.max\(route\.maxTokens, 1024\)/);
});
