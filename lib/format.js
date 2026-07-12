// Relative time like "just now", "5m", "3h", "2d", "3w".
export function relativeTime(ts, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 45) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return `${Math.floor(d / 7)}w`;
}

function pad(s, n) {
  const v = s || '';
  return v.length >= n ? v.slice(0, n) : v + ' '.repeat(n - v.length);
}

// One display line for an entry, with trailing markers.
export function formatLine(entry, { open = false, gone = false, now = Date.now() } = {}) {
  const repo = pad(entry.repo_name || '?', 20);
  const branch = pad(entry.branch || entry.label || '?', 28);
  const when = pad(relativeTime(entry.ts, now), 8);
  const marks = [];
  if (entry.is_linked_worktree) marks.push('~wt');
  if (open) marks.push('(open)');
  if (gone) marks.push('(gone)');
  return `${repo}  ${branch}  ${when}  ${marks.join(' ')}`.trimEnd();
}

// Display lines carrying a hidden leading "<index>\t" so the selection can be
// mapped back to an exact entry regardless of duplicate-looking text.
export function formatList(entries, { openPaths = new Set(), pathExists = () => true, now = Date.now() } = {}) {
  return entries.map((e, i) => {
    const open = openPaths.has(e.checkout_path);
    const gone = !pathExists(e.checkout_path);
    return `${i}\t${formatLine(e, { open, gone, now })}`;
  });
}

export function lineToEntry(line, entries) {
  const m = /^(\d+)\t/.exec(line || '');
  if (!m) return null;
  const i = Number(m[1]);
  return Number.isInteger(i) && i >= 0 && i < entries.length ? entries[i] : null;
}
