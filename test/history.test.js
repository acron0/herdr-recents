import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { historyPath, appendEntry, readLines, compact } from '../lib/history.js';

test('historyPath joins configDir with history.jsonl', () => {
  assert.equal(historyPath('/cfg'), join('/cfg', 'history.jsonl'));
});

test('append then read round-trips lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-hist-'));
  appendEntry(dir, { ts: 1, checkout_path: '/a' });
  appendEntry(dir, { ts: 2, checkout_path: '/b' });
  assert.deepEqual(readLines(dir).map((l) => JSON.parse(l).checkout_path), ['/a', '/b']);
  rmSync(dir, { recursive: true, force: true });
});

test('readLines returns [] when the file is absent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-hist-'));
  assert.deepEqual(readLines(dir), []);
  rmSync(dir, { recursive: true, force: true });
});

test('readLines propagates non-ENOENT read errors', () => {
  const fs = {
    readFileSync() {
      const e = new Error('denied');
      e.code = 'EACCES';
      throw e;
    },
  };
  assert.throws(() => readLines('/cfg', fs), /denied/);
});

test('compact dedups by checkout_path keeping the newest, sorted desc', () => {
  const lines = [
    JSON.stringify({ ts: 10, checkout_path: '/a', branch: 'old' }),
    JSON.stringify({ ts: 30, checkout_path: '/b' }),
    JSON.stringify({ ts: 20, checkout_path: '/a', branch: 'new' }),
  ];
  const out = compact(lines);
  assert.deepEqual(out.map((e) => e.checkout_path), ['/b', '/a']);
  assert.equal(out.find((e) => e.checkout_path === '/a').branch, 'new');
});

test('compact skips malformed lines', () => {
  const lines = [
    'not json',
    JSON.stringify({ ts: 5, checkout_path: '/a' }),
    JSON.stringify({ checkout_path: '/no-ts' }),
    JSON.stringify({ ts: 6 }),
  ];
  assert.deepEqual(compact(lines).map((e) => e.checkout_path), ['/a']);
});

test('compact applies maxEntries cap', () => {
  const lines = [1, 2, 3].map((n) => JSON.stringify({ ts: n, checkout_path: `/p${n}` }));
  assert.equal(compact(lines, { maxEntries: 2 }).length, 2);
  assert.equal(compact(lines, { maxEntries: 0 }).length, 3);
});
