// Relative time like "just now", "5m", "3h", "2d", "3w".
export function relativeTime(ts, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 60) return 'just now';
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

// herdr's own agent-status dots, in its default (catppuccin) theme colours.
const STATUS_DOTS = {
  blocked: ['243;139;168', '●'], // red
  working: ['249;226;175', '●'], // yellow
  done: ['148;226;213', '●'], // teal
  idle: ['166;227;161', '○'], // green
  unknown: ['108;112;134', '·'], // dim grey
};

// herdr's dot for an open workspace's agent status; blank (same width) when the
// workspace is closed and so has no status.
export function statusDot(status) {
  const dot = STATUS_DOTS[status];
  return dot ? `\x1b[38;2;${dot[0]}m${dot[1]}\x1b[0m` : ' ';
}

// One display line for an entry: status dot, columns, trailing markers.
export function formatLine(entry, { open = false, gone = false, status = null, label = entry.label, now = Date.now() } = {}) {
  const repo = pad(entry.repo_name || '?', 20);
  const name = pad(label || entry.branch || '?', 28);
  const when = pad(relativeTime(entry.ts, now), 8);
  const wt = pad(entry.is_linked_worktree ? '~wt' : '', 3);
  const marks = [];
  if (open) marks.push('(open)');
  if (gone) marks.push('(gone)');
  return `${statusDot(status)} ${repo}  ${name}  ${when}  ${wt} ${marks.join(' ')}`.trimEnd();
}

// Display lines carrying a hidden leading "<index>\t" so the selection can be
// mapped back to an exact entry regardless of duplicate-looking text. Open
// entries take their status and name from the live workspace.
export function formatList(entries, { workspaceByPath = new Map(), pathExists = () => true, now = Date.now() } = {}) {
  return entries.map((e, i) => {
    const ws = workspaceByPath.get(e.checkout_path);
    const gone = !pathExists(e.checkout_path);
    return `${i}\t${formatLine(e, { open: Boolean(ws), gone, status: ws?.agent_status, label: ws?.label || e.label, now })}`;
  });
}

export function lineToEntry(line, entries) {
  const m = /^(\d+)\t/.exec(line || '');
  if (!m) return null;
  const i = Number(m[1]);
  return Number.isInteger(i) && i >= 0 && i < entries.length ? entries[i] : null;
}
