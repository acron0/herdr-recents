import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkspaceList, listWorkspaces } from '../lib/herdr.js';

const SAMPLE = JSON.stringify({
  id: 'cli:workspace:list',
  result: {
    type: 'workspace_list',
    workspaces: [
      { workspace_id: 'wN', label: 'a', focused: false, worktree: { checkout_path: '/a' } },
      { workspace_id: 'w1', label: 'b', focused: true, worktree: { checkout_path: '/b' } },
    ],
  },
});

test('parseWorkspaceList extracts the workspaces array', () => {
  assert.equal(parseWorkspaceList(SAMPLE).length, 2);
  assert.equal(parseWorkspaceList(SAMPLE)[1].workspace_id, 'w1');
});

test('parseWorkspaceList returns [] on junk', () => {
  assert.deepEqual(parseWorkspaceList('not json'), []);
  assert.deepEqual(parseWorkspaceList('{"result":{}}'), []);
});

test('listWorkspaces returns [] when the command fails', () => {
  assert.deepEqual(listWorkspaces(() => ({ status: 1, stdout: '', stderr: 'x' })), []);
});

test('listWorkspaces parses a successful call', () => {
  assert.equal(listWorkspaces(() => ({ status: 0, stdout: SAMPLE, stderr: '' })).length, 2);
});
