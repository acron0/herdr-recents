// Parse HERDR_PLUGIN_CONTEXT_JSON into an object, or null.
export function parseContext(contextJson) {
  try {
    const c = contextJson ? JSON.parse(contextJson) : null;
    return c && typeof c === 'object' ? c : null;
  } catch {
    return null;
  }
}

// Pick the workspace an event is about: prefer the event's own subject from
// context (workspace_id, then a worktree checkout_path), else the focused
// workspace, else null. Correct even when an event does not focus its subject.
export function selectTargetWorkspace(workspaces, ctx) {
  if (!Array.isArray(workspaces) || workspaces.length === 0) return null;
  if (ctx) {
    const wsId = ctx.workspace_id || (ctx.workspace && ctx.workspace.workspace_id);
    if (wsId) {
      const hit = workspaces.find((w) => w.workspace_id === wsId);
      if (hit) return hit;
    }
    const path =
      (ctx.worktree && (ctx.worktree.checkout_path || ctx.worktree.path)) || ctx.checkout_path || null;
    if (path) {
      const hit = workspaces.find((w) => w.worktree && w.worktree.checkout_path === path);
      if (hit) return hit;
    }
  }
  return workspaces.find((w) => w.focused) || null;
}
