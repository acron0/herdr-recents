import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContext, selectTargetWorkspace } from '../lib/select.js';

const WS = [
  { workspace_id: 'wN', focused: false, worktree: { checkout_path: '/a' } },
  { workspace_id: 'w1', focused: true, worktree: { checkout_path: '/b' } },
];

test('parseContext tolerates junk and empties', () => {
  assert.equal(parseContext(undefined), null);
  assert.equal(parseContext('nope'), null);
  assert.deepEqual(parseContext('{"workspace_id":"w1"}'), { workspace_id: 'w1' });
});

test('selectTargetWorkspace prefers context workspace_id', () => {
  assert.equal(selectTargetWorkspace(WS, { workspace_id: 'wN' }).workspace_id, 'wN');
});

test('selectTargetWorkspace matches context worktree checkout_path', () => {
  assert.equal(selectTargetWorkspace(WS, { worktree: { checkout_path: '/a' } }).workspace_id, 'wN');
});

test('selectTargetWorkspace matches nested ctx.workspace.workspace_id', () => {
  assert.equal(selectTargetWorkspace(WS, { workspace: { workspace_id: 'wN' } }).workspace_id, 'wN');
});

test('selectTargetWorkspace matches ctx.worktree.path (path alias)', () => {
  assert.equal(selectTargetWorkspace(WS, { worktree: { path: '/a' } }).workspace_id, 'wN');
});

test('selectTargetWorkspace matches top-level ctx.checkout_path', () => {
  assert.equal(selectTargetWorkspace(WS, { checkout_path: '/a' }).workspace_id, 'wN');
});

test('selectTargetWorkspace falls back to the focused workspace', () => {
  assert.equal(selectTargetWorkspace(WS, null).workspace_id, 'w1');
  assert.equal(selectTargetWorkspace(WS, { workspace_id: 'missing' }).workspace_id, 'w1');
});

test('selectTargetWorkspace returns null when nothing matches and none focused', () => {
  const none = [{ workspace_id: 'wN', focused: false, worktree: { checkout_path: '/a' } }];
  assert.equal(selectTargetWorkspace(none, null), null);
  assert.equal(selectTargetWorkspace([], null), null);
});
