import { runCmd } from './exec.js';
import { listWorkspaces } from './herdr.js';
import { parseContext, selectTargetWorkspace } from './select.js';
import { deriveBranch, normalizeEntry } from './entry.js';
import { appendEntry } from './history.js';

// Record the current event into the history log. Best-effort: any failure is
// swallowed and the handler still exits 0 so herdr's dispatch is never blocked.
export function recordEvent({ env = process.env, exec = runCmd, now = () => Date.now() } = {}) {
  try {
    const configDir = env.HERDR_PLUGIN_CONFIG_DIR;
    if (!configDir) return 0;
    const herdrBin = env.HERDR_BIN_PATH || 'herdr';
    const ctx = parseContext(env.HERDR_PLUGIN_CONTEXT_JSON);
    const ws = selectTargetWorkspace(listWorkspaces(exec, herdrBin), ctx);
    if (!ws || !ws.worktree || !ws.worktree.checkout_path) return 0;
    const branch = deriveBranch(ws.worktree.checkout_path, exec);
    const entry = normalizeEntry(ws, { branch, ts: now(), event: env.HERDR_PLUGIN_EVENT || null });
    appendEntry(configDir, entry);
    return 0;
  } catch {
    return 0;
  }
}
