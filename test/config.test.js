import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../lib/config.js';

test('loadConfig returns defaults with no dir', () => {
  assert.deepEqual(loadConfig(undefined), { fzfLayout: 'down', maxEntries: 0 });
});

test('loadConfig returns defaults when config.json is missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-cfg-'));
  assert.deepEqual(loadConfig(dir), { fzfLayout: 'down', maxEntries: 0 });
  rmSync(dir, { recursive: true, force: true });
});

test('loadConfig merges user values over defaults', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-cfg-'));
  writeFileSync(join(dir, 'config.json'), '{"fzfLayout":"top","maxEntries":50}');
  assert.deepEqual(loadConfig(dir), { fzfLayout: 'top', maxEntries: 50 });
  rmSync(dir, { recursive: true, force: true });
});

test('loadConfig throws on invalid JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-cfg-'));
  writeFileSync(join(dir, 'config.json'), '{bad');
  assert.throws(() => loadConfig(dir), /invalid config\.json/);
  rmSync(dir, { recursive: true, force: true });
});
