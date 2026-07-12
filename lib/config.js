import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULTS = { fzfLayout: 'down', maxEntries: 0 };

export function loadConfig(configDir) {
  if (!configDir) return { ...DEFAULTS };
  let text;
  try {
    text = readFileSync(join(configDir, 'config.json'), 'utf8');
  } catch {
    return { ...DEFAULTS };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`recents: invalid config.json: ${err.message}`);
  }
  return { ...DEFAULTS, ...parsed };
}
