import test from 'node:test'; import assert from 'node:assert/strict';
import {
  checkVaultUpload, formatBytes, formatVaultDate, vaultFileIcon,
  vaultKindLabel, visibleVaultFiles, vaultTotals, vaultErrorMessage,
  VAULT_ACCEPT
} from '../lib/vault-ui.js';

test('upload pre-check mirrors server guardrails, plain words', () => {
  assert.equal(checkVaultUpload({ name: 'My Book.pdf', size: 2048 }).ok, true);
  assert.equal(checkVaultUpload({ name: 'song.mp3', size: 10 * 1024 * 1024 }).ok, true);
  const big = checkVaultUpload({ name: 'movie.mp4', size: 50 * 1024 * 1024 });
  assert.equal(big.ok, false); assert.match(big.error, /not a type|10 MB/);
  const huge = checkVaultUpload({ name: 'book.pdf', size: 11 * 1024 * 1024 });
  assert.equal(huge.ok, false); assert.match(huge.error, /10 MB or smaller/);
  assert.match(huge.error, /Nothing was uploaded/);
  assert.equal(checkVaultUpload({ name: 'evil.exe', size: 10 }).ok, false);
  assert.equal(checkVaultUpload(null).ok, false);
  assert.match(VAULT_ACCEPT, /\.pdf/); assert.doesNotMatch(VAULT_ACCEPT, /\.exe/);
});

test('sizes and dates read plainly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.0 MB');
  assert.equal(formatBytes(undefined), 'size unknown');
  assert.match(formatVaultDate('2026-12-18T20:00:00Z'), /2026/);
  assert.equal(formatVaultDate(null), 'date unknown');
  assert.equal(formatVaultDate('not-a-date'), 'date unknown');
});

test('panel hides internal voice cache, newest first, totals match', () => {
  const files = [
    { key: 'users/x/files/a/old.pdf', name: 'old.pdf', kind: 'upload', size: 100, uploaded: '2026-12-01T00:00:00Z' },
    { key: 'users/x/voice/abc.mp3', name: 'voice.mp3', kind: 'voice', size: 999, uploaded: '2026-12-18T00:00:00Z' },
    { key: 'users/x/exports/book/v.md', name: 'book.md', kind: 'export', size: 200, uploaded: '2026-12-18T00:00:00Z' },
    null, { name: 'no-key.pdf' }
  ];
  const visible = visibleVaultFiles(files);
  assert.deepEqual(visible.map((f) => f.name), ['book.md', 'old.pdf']);
  assert.deepEqual(vaultTotals(files), { count: 2, bytes: 300 });
  assert.deepEqual(visibleVaultFiles(null), []);
});

test('icons and kind labels are plain', () => {
  assert.equal(vaultFileIcon({ name: 'cover.png' }), '🖼️');
  assert.equal(vaultFileIcon({ name: 'track.m4a' }), '🎵');
  assert.equal(vaultFileIcon({ name: 'mystery.xyz' }), '📄');
  assert.equal(vaultKindLabel({ kind: 'export' }), 'Thoth export');
  assert.equal(vaultKindLabel({ kind: 'upload' }), 'Uploaded by you');
});

test('errors are honest: sign-in, unavailable, never fake success', () => {
  assert.match(vaultErrorMessage(401), /Sign in/);
  assert.match(vaultErrorMessage(503), /not switched on/);
  assert.match(vaultErrorMessage(503), /nothing was saved/);
  assert.match(vaultErrorMessage(404), /already have been deleted/);
  assert.match(vaultErrorMessage(0), /Nothing was changed/);
  assert.equal(vaultErrorMessage(413, 'server words'), 'server words');
});
