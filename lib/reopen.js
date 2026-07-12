// Decide how to reopen a history entry.
//  - gone:          path is missing on disk -> caller prints a message
//  - focus:         still open -> focus the live workspace
//  - worktree-open: closed linked worktree -> reopen at its path within the repo
//  - create:        closed plain repo -> create a workspace at the path
export function buildReopenArgs(entry, { openByPath = new Map(), pathExists = () => true } = {}) {
  const path = entry.checkout_path;
  if (!path || !pathExists(path)) return { kind: 'gone', entry };
  const openId = openByPath.get(path);
  if (openId) return { kind: 'focus', argv: ['workspace', 'focus', openId] };
  if (entry.is_linked_worktree) {
    return { kind: 'worktree-open', argv: ['worktree', 'open', '--cwd', entry.repo_root || path, '--path', path, '--focus'] };
  }
  const argv = ['workspace', 'create', '--cwd', path, '--focus'];
  if (entry.label) argv.push('--label', entry.label);
  return { kind: 'create', argv };
}
