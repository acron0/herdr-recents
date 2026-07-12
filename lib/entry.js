import { basename } from 'node:path';
import { runCmd } from './exec.js';

// Current git branch at a checkout: the branch name, a short SHA on detached
// HEAD, or null when it cannot be determined.
export function deriveBranch(checkoutPath, exec = runCmd) {
  if (!checkoutPath) return null;
  const ref = exec('git', ['-C', checkoutPath, 'rev-parse', '--abbrev-ref', 'HEAD']);
  if (ref.status !== 0) return null;
  const name = ref.stdout.trim();
  if (name && name !== 'HEAD') return name;
  const sha = exec('git', ['-C', checkoutPath, 'rev-parse', '--short', 'HEAD']);
  return sha.status === 0 && sha.stdout.trim() ? sha.stdout.trim() : null;
}

// Build a normalized history entry from a herdr workspace record.
export function normalizeEntry(ws, { branch = null, ts, event = null } = {}) {
  const wt = (ws && ws.worktree) || {};
  const checkoutPath = wt.checkout_path || null;
  const repoName = wt.repo_name || (checkoutPath ? basename(checkoutPath) : null);
  return {
    ts,
    event,
    workspace_id: ws.workspace_id || null,
    label: ws.label || null,
    repo_name: repoName,
    repo_root: wt.repo_root || null,
    repo_key: wt.repo_key || null,
    checkout_path: checkoutPath,
    is_linked_worktree: Boolean(wt.is_linked_worktree),
    branch,
  };
}
