import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function historyPath(configDir) {
  return join(configDir, 'history.jsonl');
}

// Append one entry as a single JSONL line. Small-line appends are atomic, so
// concurrent per-event handler processes never clobber each other.
export function appendEntry(configDir, entry, fs = { appendFileSync }) {
  fs.appendFileSync(historyPath(configDir), `${JSON.stringify(entry)}\n`, 'utf8');
}

export function readLines(configDir, fs = { readFileSync }) {
  let text;
  try {
    text = fs.readFileSync(historyPath(configDir), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return text.split('\n').filter((l) => l.trim() !== '');
}

// Compact raw JSONL lines into deduped, newest-first entries. Identity is
// checkout_path; malformed lines and entries without a numeric ts are skipped.
export function compact(lines, { maxEntries = 0 } = {}) {
  const byPath = new Map();
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!e || !e.checkout_path || typeof e.ts !== 'number') continue;
    const prev = byPath.get(e.checkout_path);
    if (!prev || e.ts >= prev.ts) byPath.set(e.checkout_path, e);
  }
  const entries = [...byPath.values()].sort((a, b) => b.ts - a.ts);
  return maxEntries > 0 ? entries.slice(0, maxEntries) : entries;
}
