// Warm opening greeting (Jay 2026-12-20): hello + how are you +
// introduce himself; never "register so I can know your name", and
// never greet every visitor as Jay (the old cloned clip did).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openingGreeting, firstName, OPENING_HEADLINE, OPENING_INTRO } from '../lib/greeting.js';
import { restingAnswer } from '../lib/fallback.js';
import { CHARACTER_PROMPT } from '../lib/persona.js';

test('unknown visitor: hello, how are you, introduces himself, no register, no Jay', () => {
    const g = openingGreeting();
    assert.match(g, /^Hello\. How are you doing\? I'm Thoth, your personal agent/);
    assert.match(g, /What can I do for you today\?$/);
    assert.doesNotMatch(g, /register|sign up|Jay|Seeker|keeper of the Codex/i);
});

test('known name is used naturally; placeholders are not names', () => {
    assert.match(openingGreeting({ name: 'Jay Johnson' }), /^Hello, Jay\. How are you doing\?/);
    assert.equal(firstName('Seeker'), '');
    assert.equal(firstName('  '), '');
    assert.match(openingGreeting({ name: 'Seeker' }), /^Hello\. How/);
});

test('clean-screen copy is the warm hello + introduction', () => {
    assert.equal(OPENING_HEADLINE, 'Hello. How are you doing?');
    assert.match(OPENING_INTRO, /^I'm Thoth, your personal agent/);
    const page = readFileSync(new URL('../app/page.jsx', import.meta.url), 'utf8');
    assert.ok(page.includes('{OPENING_HEADLINE}'));
    assert.ok(page.includes('playOpeningGreeting(true)')); // auto-voice on load
    assert.ok(!page.includes('thoth-greeting.mp3')); // old "Welcome home, Jay" clip no longer opens
    assert.doesNotMatch(page, /must register|register.*know your name/i);
});

test('brain-resting greeting and name recall never demand registration', () => {
    const hi = restingAnswer({ message: 'Hello' });
    assert.match(hi, /^Hello\. How are you doing\? I'm Thoth/);
    assert.doesNotMatch(hi, /register/i);
    const named = restingAnswer({ message: 'Hello', seeker: { name: 'Jay' } });
    assert.match(named, /^Hello, Jay\. How are you doing\?/);
    const unknown = restingAnswer({ message: "What's my name?", history: [] });
    assert.match(unknown, /what should I call you/i);
    assert.match(unknown, /No need to register/i);
});

test('persona carries the warm-opening / no-register-for-name rule', () => {
    assert.match(CHARACTER_PROMPT, /Open warmly: hello, ask how they are doing, introduce yourself as Thoth/);
    assert.match(CHARACTER_PROMPT, /never tell them to register or sign up so you can know their name/);
});
