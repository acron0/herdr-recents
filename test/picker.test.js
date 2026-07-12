import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fzfArgs, select } from '../lib/picker.js';

test('fzfArgs hides the index column and sets the prompt', () => {
  const a = fzfArgs('down');
  assert.ok(a.includes('--delimiter') && a.includes('\t'));
  assert.ok(a.includes('--with-nth') && a.includes('2..'));
  assert.equal(a.includes('--layout=reverse'), false);
  const t = fzfArgs('top');
  assert.ok(t.includes('--layout=reverse'));
});

test('select returns null for an empty list without calling exec', async () => {
  let called = false;
  const r = await select([], { exec: () => { called = true; return { status: 0, stdout: '', stderr: '' }; } });
  assert.equal(r, null);
  assert.equal(called, false);
});

test('select returns the chosen raw line via fzf', async () => {
  const exec = (cmd) => {
    if (cmd === 'sh') return { status: 0, stdout: '', stderr: '' }; // command -v fzf
    return { status: 0, stdout: '1\tsecond\n', stderr: '' };        // fzf
  };
  assert.equal(await select(['0\tfirst', '1\tsecond'], { exec, layout: 'down' }), '1\tsecond');
});

test('select returns null when fzf is cancelled', async () => {
  const exec = (cmd) => (cmd === 'sh' ? { status: 0, stdout: '', stderr: '' } : { status: 130, stdout: '', stderr: '' });
  assert.equal(await select(['0\tx'], { exec }), null);
});
