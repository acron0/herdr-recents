import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReopenArgs } from '../lib/reopen.js';

const base = { checkout_path: '/wt/x', repo_root: '/repo', label: 'x', is_linked_worktree: true };

test('gone when the path no longer exists', () => {
  const out = buildReopenArgs(base, { pathExists: () => false });
  assert.equal(out.kind, 'gone');
});

test('focus when currently open', () => {
  const out = buildReopenArgs(base, { openByPath: new Map([['/wt/x', 'w9']]), pathExists: () => true });
  assert.deepEqual(out, { kind: 'focus', argv: ['workspace', 'focus', 'w9'] });
});

test('worktree-open when a closed linked worktree', () => {
  const out = buildReopenArgs(base, { pathExists: () => true });
  assert.deepEqual(out, {
    kind: 'worktree-open',
    argv: ['worktree', 'open', '--cwd', '/repo', '--path', '/wt/x', '--focus'],
  });
});

test('create when a closed plain repo, with label', () => {
  const plain = { checkout_path: '/repo/portal', repo_root: '/repo/portal', label: 'portal', is_linked_worktree: false };
  const out = buildReopenArgs(plain, { pathExists: () => true });
  assert.deepEqual(out, {
    kind: 'create',
    argv: ['workspace', 'create', '--cwd', '/repo/portal', '--focus', '--label', 'portal'],
  });
});

test('create omits --label when there is none', () => {
  const plain = { checkout_path: '/repo/x', is_linked_worktree: false };
  const out = buildReopenArgs(plain, { pathExists: () => true });
  assert.deepEqual(out.argv, ['workspace', 'create', '--cwd', '/repo/x', '--focus']);
});
