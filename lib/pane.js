import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// herdr only splits `right` or `down`. Left/top are a right/down split followed
// by a `herdr pane swap`. `overlay` is a full-screen zoomed pane.
const PLACEMENTS = {
  overlay: { placement: 'overlay' },
  right: { placement: 'split', direction: 'right' },
  left: { placement: 'split', direction: 'right', swap: 'left' },
  down: { placement: 'split', direction: 'down' },
  top: { placement: 'split', direction: 'down', swap: 'up' },
};
const DEFAULT_PLACEMENT = 'overlay';

export function normalizePlacement(placement) {
  return Object.prototype.hasOwnProperty.call(PLACEMENTS, placement) ? placement : DEFAULT_PLACEMENT;
}

export function openPickerArgs(pluginId = 'tdi.recents', placement = DEFAULT_PLACEMENT) {
  const spec = PLACEMENTS[normalizePlacement(placement)];
  const args = ['plugin', 'pane', 'open', '--plugin', pluginId, '--entrypoint', 'picker', '--placement', spec.placement];
  if (spec.direction) args.push('--direction', spec.direction);
  args.push('--focus');
  return args;
}

export function swapDirectionFor(placement) {
  return PLACEMENTS[normalizePlacement(placement)].swap || null;
}

export function parsePaneId(stdout) {
  try {
    const d = JSON.parse(stdout);
    return d?.result?.plugin_pane?.pane?.pane_id ?? null;
  } catch {
    return null;
  }
}

export function readPlacement(configDir) {
  if (!configDir) return DEFAULT_PLACEMENT;
  try {
    const cfg = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8'));
    return normalizePlacement(cfg.placement);
  } catch {
    return DEFAULT_PLACEMENT;
  }
}
