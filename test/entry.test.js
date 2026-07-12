import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveBranch, normalizeEntry } from '../lib/entry.js';

const okExec = (out) => () => ({ status: 0, stdout: out, stderr: '' });

test('deriveBranch returns the branch name', () => {
  assert.equal(deriveBranch('/repo', okExec('feature-x\n')), 'feature-x');
});

test('deriveBranch falls back to short SHA on detached HEAD', () => {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args.join(' '));
    return args.includes('--abbrev-ref')
      ? { status: 0, stdout: 'HEAD\n', stderr: '' }
      : { status: 0, stdout: 'a1b2c3d\n', stderr: '' };
  };
  assert.equal(deriveBranch('/repo', exec), 'a1b2c3d');
});

test('deriveBranch returns null when git fails', () => {
  assert.equal(deriveBranch('/repo', () => ({ status: 128, stdout: '', stderr: 'x' })), null);
  assert.equal(deriveBranch('', okExec('main')), null);
});

test('normalizeEntry maps a linked-worktree workspace record', () => {
  const ws = {
    workspace_id: 'w12',
    label: 'feature-customer-io',
    worktree: {
      checkout_path: '/wt/feature-customer-io',
      is_linked_worktree: true,
      repo_key: '/repo/.git',
      repo_name: 'backend',
      repo_root: '/repo',
    },
  };
  assert.deepEqual(normalizeEntry(ws, { branch: 'feature-customer-io', ts: 42, event: 'worktree.opened' }), {
    ts: 42,
    event: 'worktree.opened',
    workspace_id: 'w12',
    label: 'feature-customer-io',
    repo_name: 'backend',
    repo_root: '/repo',
    repo_key: '/repo/.git',
    checkout_path: '/wt/feature-customer-io',
    is_linked_worktree: true,
    branch: 'feature-customer-io',
  });
});

test('normalizeEntry marks plain repos and falls back to basename for name', () => {
  const ws = { workspace_id: 'wN', label: 'x', worktree: { checkout_path: '/Users/d/Projects/portal' } };
  const e = normalizeEntry(ws, { branch: 'main', ts: 1 });
  assert.equal(e.is_linked_worktree, false);
  assert.equal(e.repo_name, 'portal');
  assert.equal(e.event, null);
});
