import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { AGENT_COUNCIL, agentById } from '../lib/agent-council.js';
const CHAMBERS = ['speak','scribe','codex','alchemist','geometer','inventor','herald'];
test('ten unique agents, valid chambers, black-trimmed images on disk', () => {
    assert.equal(AGENT_COUNCIL.length, 10);
    assert.equal(new Set(AGENT_COUNCIL.map(a=>a.id)).size, 10);
    for (const a of AGENT_COUNCIL) {
        assert.ok(CHAMBERS.includes(a.chamber), a.id);
        assert.ok(a.greeting.length > 20 && a.starter && a.role, a.id);
        assert.ok(a.beak.every(v=>v>=0&&v<=100), a.id);
        const f = new URL('../public'+a.image, import.meta.url);
        assert.ok(existsSync(f) && statSync(f).size > 20000, a.image);
    }
    assert.equal(agentById('scribe').chamber, 'scribe');
    assert.equal(agentById('nope'), null);
});
