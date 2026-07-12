import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPickerArgs, normalizePlacement, swapDirectionFor, parsePaneId, readPlacement } from '../lib/pane.js';

test('openPickerArgs defaults to a full-screen overlay', () => {
  assert.deepEqual(openPickerArgs('tdi.recents'), [
    'plugin', 'pane', 'open', '--plugin', 'tdi.recents', '--entrypoint', 'picker', '--placement', 'overlay', '--focus',
  ]);
});

test('openPickerArgs falls back to the default plugin id', () => {
  assert.equal(openPickerArgs()[4], 'tdi.recents');
});

test('openPickerArgs maps each placement to herdr flags', () => {
  const tail = (p) => openPickerArgs('id', p).slice(7);
  assert.deepEqual(tail('overlay'), ['--placement', 'overlay', '--focus']);
  assert.deepEqual(tail('right'), ['--placement', 'split', '--direction', 'right', '--focus']);
  assert.deepEqual(tail('down'), ['--placement', 'split', '--direction', 'down', '--focus']);
  assert.deepEqual(tail('left'), ['--placement', 'split', '--direction', 'right', '--focus']);
  assert.deepEqual(tail('top'), ['--placement', 'split', '--direction', 'down', '--focus']);
  assert.deepEqual(tail('sideways'), ['--placement', 'overlay', '--focus']);
});

test('normalizePlacement keeps known values and defaults the rest to overlay', () => {
  for (const p of ['overlay', 'right', 'left', 'down', 'top']) assert.equal(normalizePlacement(p), p);
  assert.equal(normalizePlacement('bogus'), 'overlay');
  assert.equal(normalizePlacement(undefined), 'overlay');
});

test('swapDirectionFor only returns a direction for left/top', () => {
  assert.equal(swapDirectionFor('left'), 'left');
  assert.equal(swapDirectionFor('top'), 'up');
  assert.equal(swapDirectionFor('right'), null);
  assert.equal(swapDirectionFor('overlay'), null);
});

test('parsePaneId reads the opened pane id, null on junk', () => {
  assert.equal(parsePaneId('{"result":{"plugin_pane":{"pane":{"pane_id":"wR:pF"}}}}'), 'wR:pF');
  assert.equal(parsePaneId('not json'), null);
  assert.equal(parsePaneId('{"result":{}}'), null);
});

test('readPlacement reads config.json, tolerant of missing/invalid', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-pane-'));
  writeFileSync(join(dir, 'config.json'), '{"placement":"top"}');
  assert.equal(readPlacement(dir), 'top');
  writeFileSync(join(dir, 'config.json'), '{"placement":"nonsense"}');
  assert.equal(readPlacement(dir), 'overlay');
  writeFileSync(join(dir, 'config.json'), '{bad');
  assert.equal(readPlacement(dir), 'overlay');
  rmSync(dir, { recursive: true, force: true });
  assert.equal(readPlacement(dir), 'overlay');
  assert.equal(readPlacement(undefined), 'overlay');
});
