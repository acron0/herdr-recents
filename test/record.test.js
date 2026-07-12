import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordEvent } from '../lib/record.js';
import { readLines } from '../lib/history.js';

const WS_LIST = JSON.stringify({
  result: {
    workspaces: [
      {
        workspace_id: 'w1',
        label: 'feature-x',
        focused: true,
        worktree: { checkout_path: '/wt/feature-x', is_linked_worktree: true, repo_name: 'backend', repo_root: '/repo', repo_key: '/repo/.git' },
      },
    ],
  },
});

// exec stub: workspace list -> WS_LIST; git branch -> feature-x
const execOk = (cmd, args) => {
  if (cmd === 'herdr' && args[0] === 'workspace') return { status: 0, stdout: WS_LIST, stderr: '' };
  if (cmd === 'git' && args.includes('--abbrev-ref')) return { status: 0, stdout: 'feature-x\n', stderr: '' };
  return { status: 0, stdout: '', stderr: '' };
};

test('recordEvent appends one normalized entry for the focused workspace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-rec-'));
  const rc = recordEvent({ env: { HERDR_PLUGIN_CONFIG_DIR: dir }, exec: execOk, now: () => 999 });
  assert.equal(rc, 0);
  const rows = readLines(dir).map((l) => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].checkout_path, '/wt/feature-x');
  assert.equal(rows[0].branch, 'feature-x');
  assert.equal(rows[0].ts, 999);
  assert.equal(rows[0].is_linked_worktree, true);
  rmSync(dir, { recursive: true, force: true });
});

test('recordEvent writes nothing and returns 0 with no config dir', () => {
  assert.equal(recordEvent({ env: {}, exec: execOk }), 0);
});

test('recordEvent writes nothing when the workspace list is empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-rec-'));
  const rc = recordEvent({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec: () => ({ status: 1, stdout: '', stderr: 'down' }),
    now: () => 1,
  });
  assert.equal(rc, 0);
  assert.deepEqual(readLines(dir), []);
  rmSync(dir, { recursive: true, force: true });
});

test('recordEvent never throws even if exec throws', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-rec-'));
  const rc = recordEvent({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec: () => { throw new Error('boom'); },
  });
  assert.equal(rc, 0);
  rmSync(dir, { recursive: true, force: true });
});
