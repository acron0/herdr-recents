# herdr-recents — design

**Status:** Approved (design), pending spec review
**Date:** 2026-07-11

## Summary

A standalone herdr plugin that keeps a durable, recency-ordered history of the
workspaces and worktrees you have opened, so you can jump back to something you
were working on days or weeks ago — even after it has been closed. Capture is
event-driven; retrieval is an fzf picker, reusing the pane/fzf patterns proven
in `herdr-worktree-from-pr`.

## Goals

- Record every workspace/worktree you open or switch to, durably, surviving
  herdr restarts and workspace closure.
- Present a flat, global, newest-first picker of everything you have touched,
  with type-to-filter (e.g. type a repo name to see just its worktrees).
- Re-open a chosen entry: focus it if still open, recreate it if closed.
- Never interfere with herdr: the capture handler is best-effort and always
  exits cleanly.

## Non-goals (v1)

- No grouped/tree UI (flat list only).
- No auto-recreation of a git worktree whose on-disk path is gone (show a
  `(gone)` marker instead; recreation deferred).
- No cross-machine sync.
- No pruning UI; retention is keep-all with an optional numeric cap.

## Decisions (locked)

| Area | Decision |
|------|----------|
| Unit | Workspaces and their worktrees, one unified flat list |
| List shape | Flat, recency-sorted, type-to-filter |
| Recency signal | `workspace.focused` bumps recency; `workspace.created` / `worktree.created` / `worktree.opened` add |
| Scope | Global (all repos), newest first |
| Storage | Append-only JSONL, compacted in memory at read time |
| Re-open | Focus if open; recreate if closed; `(gone)` if path missing |
| Retention | Keep all (optional `maxEntries` cap) |
| Packaging | Standalone plugin `tdi.recents`, repo `~/Projects/herdr-recents` |

## Architecture

Two independent flows sharing one storage file:

```
herdr events ──► bin/record.js ──► append line ──► history.jsonl
                                                        │
keybind/action ─► bin/open.js ─► picker pane ─► bin/picker.js ─► compact+read
                                                        │
                                                   fzf select ─► reopen via herdr CLI
```

### Component 1 — Capture handler (`bin/record.js` + `lib/record.js`)

Manifest subscribes one handler script to four events:

```toml
[[events]]
on = "workspace.created"
command = ["node", "bin/record.js"]
# repeated for worktree.created, worktree.opened, workspace.focused
```

On each firing the handler:

1. Reads `HERDR_PLUGIN_CONTEXT_JSON` (may carry a `workspace_id` / focused info).
2. Queries `herdr workspace list` (JSON) for authoritative state.
3. Selects the **target workspace**, in priority order:
   1. The event's own subject from context — a `workspace_id`, or a
      `worktree.checkout_path` matched against the workspace list. This is
      correct even when an event does not focus (e.g. a `worktree.created`
      fired by another plugin without `--focus`).
   2. Otherwise the focused workspace (`focused: true`) — which covers the
      common case where `create`/`open`/`focused` all focus their subject.
   3. Otherwise skip (nothing identifiable to record).
4. Normalizes it into an entry and derives the branch via
   `git -C <checkout_path> rev-parse --abbrev-ref HEAD` (falls back to the short
   SHA on detached HEAD, then to the workspace label).
5. Appends one JSONL line.

Robustness: the entire handler is wrapped so it **always exits 0**. If
`workspace list` fails it falls back to the event context JSON; if that is also
unusable it exits silently. It must never block or crash herdr's event dispatch.

### Component 2 — Storage (`lib/history.js`)

File: `${HERDR_PLUGIN_CONFIG_DIR}/history.jsonl` (fallback to
`herdr plugin config-dir tdi.recents` when the env var is absent).

Entry (one JSON object per line):

```json
{
  "ts": 1752230400000,
  "event": "workspace.focused",
  "workspace_id": "w12",
  "label": "feature-customer-io",
  "repo_name": "whenubuy-backend",
  "repo_root": "/Users/darek/Projects/whenubuy-backend",
  "repo_key": "/Users/darek/Projects/whenubuy-backend/.git",
  "checkout_path": "/Users/darek/Projects/worktrees/whenubuy-backend/feature-customer-io",
  "is_linked_worktree": true,
  "branch": "feature-customer-io"
}
```

Why append-only: herdr spawns a fresh handler process per event, so a
read-modify-write JSON file would race and clobber. Appending one small line
(`fs.appendFileSync`) is atomic for lines under the OS append threshold, which
these always are.

**Identity = `checkout_path`**, not `workspace_id` (ids like `w12` are ephemeral
and reused across restarts; the on-disk path is the stable identity of "the
thing you were working in").

`compact(lines)`:
- Parse each line, skipping malformed ones (tolerant).
- Group by `checkout_path`; keep the newest `ts` as `last_touched`, taking
  `label`/`branch`/`is_linked_worktree` from the newest entry.
- Sort by `last_touched` descending.
- Apply optional `maxEntries` cap.

No file rewrite in v1 (keeps capture race-free). File growth is small; a future
maintenance step can rewrite the file compacted.

### Component 3 — Picker (`bin/open.js`, `bin/picker.js`, `lib/pane.js`, `lib/picker.js`, `lib/format.js`)

A `[[actions]]` entry `open` (contexts `workspace`/`tab`/`pane`, keybind left
unset for the user to configure) opens an fzf picker pane. `lib/pane.js` and the
fzf/placement/config code are ported from `herdr-worktree-from-pr` (placement:
`right`/`left`/`top`/`down`/`overlay`; `fzfLayout`: `down`/`top`).

The picker:
1. Reads + compacts the history.
2. Queries `herdr workspace list` to know which `checkout_path`s are currently
   open, and `fs.existsSync` to know which are `(gone)`.
3. Formats aligned lines: `repo_name  branch  <relative-time>  [~wt] [(open)] [(gone)]`.
4. Shows them in fzf (numbered-prompt fallback when fzf is absent).
5. Returns the selected entry to the reopen step.

### Component 4 — Re-open (`lib/reopen.js`)

`buildReopenArgs(entry, { openByPath, pathExists })` returns the herdr argv:

| Condition | Action |
|-----------|--------|
| `!pathExists(checkout_path)` | `{ kind: "gone" }` → print message, no-op |
| currently open (`openByPath` hit) | `workspace focus <workspace_id>` |
| closed & `is_linked_worktree` | `worktree open --cwd <repo_root> --path <checkout_path> --focus` |
| closed & plain repo | `workspace create --cwd <checkout_path> --label <label> --focus` |

Reopening fires `workspace.focused`/`created`, which the handler records — so the
thing you just reopened correctly becomes most-recent.

## Configuration (`config.json` in the plugin config dir)

```json
{ "placement": "overlay", "fzfLayout": "down", "maxEntries": 0 }
```

- `placement` / `fzfLayout` — as in worktree-from-pr.
- `maxEntries` — cap on entries shown/kept; `0` = unlimited (default).

## Error handling

- **record.js**: total try/catch, always exit 0, best-effort enrichment chain
  (`workspace list` → context JSON → silent).
- **picker**: empty/missing history → "no recents yet", exit 0. Reopen failure →
  print herdr stderr; picker exits non-zero but herdr is unaffected.
- **fzf missing**: numbered-prompt fallback.
- **Non-git workspace** (no `repo_key`): still recorded by `checkout_path`;
  name falls back to the directory basename; reopened via `workspace create --cwd`.

## Testing (`node --test`, injected `exec`/`fs`)

- `lib/history.js` — `compact`: dedup by path, newest-wins, sort desc, malformed
  lines skipped, `maxEntries` trimming.
- `lib/entry.js` — `normalizeEntry(workspaceRecord, branch)` for plain-repo and
  linked-worktree fixtures; non-git fallback.
- `lib/record.js` — `selectTargetWorkspace(workspaceList, contextJson)` prefers
  the context subject (`workspace_id` or `worktree.checkout_path`), falls back to
  the focused workspace, else returns null.
- `lib/format.js` — `formatLine(entry, { open, gone, now })` column alignment,
  relative-time rendering, marker placement.
- `lib/reopen.js` — `buildReopenArgs` returns correct argv for all four cases.
- `bin/` stay thin wrappers over `lib/` (smoke only).

## Risks / to verify during implementation (not blockers)

- **R1 — socket reachable from event handlers?** Whether `record.js` can call
  `herdr workspace list` during event dispatch. Mitigation: context-JSON
  fallback. Verify in the first implementation step.
- **R2 — focus noise.** `workspace.focused` appends a line per switch. Lines are
  tiny and compaction dedupes; debounce can be added later if needed.
- **R3 — branch derivation.** Detached HEAD → short SHA; documented behavior.
- **R4 — append atomicity.** Relies on small-line append atomicity; entries are
  well under the threshold.

## Reused from herdr-worktree-from-pr

`lib/pane.js` (placement/swap/parse), `lib/picker.js` (fzf args + numbered
fallback), `lib/exec.js` (`runCmd`), `lib/config.js` (config loading), and the
`bin/open.js` open-pane-then-swap flow. These are copied and trimmed, not
imported (separate plugin).
