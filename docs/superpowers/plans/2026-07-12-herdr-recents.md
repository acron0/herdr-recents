# herdr-recents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone herdr plugin that durably records the workspaces and worktrees you open and lets you reopen any of them, newest-first, from an fzf picker.

**Architecture:** An event handler subscribed to `workspace.created/focused` and `worktree.created/opened` appends a normalized line to an append-only `history.jsonl` on every open/focus. A picker action reads and compacts that log (dedup by on-disk `checkout_path`, newest wins), shows a flat global list, and reopens the selection — focusing it if still open, recreating it if closed. All logic lives in injectable pure functions in `lib/`; `bin/` files are thin wrappers.

**Tech Stack:** Node.js (ESM, `"type": "module"`), zero runtime dependencies, `node --test` for tests, the `herdr` CLI (socket API) and `git` invoked via a `runCmd(cmd, args, opts)` seam, `fzf` for the picker.

## Global Constraints

- Node built-ins only — **no runtime dependencies** (`package.json` has no `dependencies`).
- ESM modules (`"type": "module"`); use `import`/`export`, `.js` extensions in imports.
- Tests use `node --test` with `node:assert/strict`; run a file with `node --test test/<name>.test.js`.
- `min_herdr_version = "0.7.0"`; `platforms = ["linux", "macos"]`.
- Plugin id is exactly `tdi.recents`; user-facing log lines are prefixed `recents: `.
- The capture handler is **best-effort and must always exit 0** — it may never throw or block herdr's event dispatch.
- Entry identity across time is the on-disk **`checkout_path`**, never the ephemeral `workspace_id`.
- The `runCmd`-shaped `exec(cmd, args, opts?)` returns `{ status, stdout, stderr }` and is the injection seam for every subprocess call; production defaults to `runCmd`.
- Commit after every task with a message explaining *why*, not *what*. No `--no-verify`. No co-author/generated trailers.

---

### Task 1: Scaffold, manifest, exec seam, config loader

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `herdr-plugin.toml`
- Create: `config.example.json`
- Create: `lib/exec.js`
- Create: `lib/config.js`
- Test: `test/config.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `runCmd(cmd, args, opts = {}) -> { status:number, stdout:string, stderr:string }`
  - `loadConfig(configDir?:string) -> { fzfLayout:string, maxEntries:number }` (tolerant of missing/absent dir; throws only on a present-but-invalid `config.json`)

- [ ] **Step 1: Create the package manifest**

`package.json`:
```json
{
  "name": "herdr-recents",
  "version": "0.1.0",
  "description": "History of recently touched workspaces and worktrees, reopenable from a picker",
  "type": "module",
  "private": true,
  "scripts": {
    "test": "node --test"
  }
}
```

- [ ] **Step 2: Create `.gitignore`**

`.gitignore`:
```
node_modules
```

- [ ] **Step 3: Create the herdr plugin manifest**

`herdr-plugin.toml`:
```toml
id = "tdi.recents"
name = "Recents"
version = "0.1.0"
min_herdr_version = "0.7.0"
description = "History of recently touched workspaces and worktrees; reopen from a picker"
platforms = ["linux", "macos"]

[[actions]]
id = "open"
title = "Recent workspaces & worktrees"
contexts = ["workspace", "tab", "pane"]
command = ["node", "bin/open.js"]

[[panes]]
id = "picker"
title = "Recent workspaces & worktrees"
placement = "overlay"
command = ["node", "bin/picker.js"]

[[events]]
on = "workspace.created"
command = ["node", "bin/record.js"]

[[events]]
on = "workspace.focused"
command = ["node", "bin/record.js"]

[[events]]
on = "worktree.created"
command = ["node", "bin/record.js"]

[[events]]
on = "worktree.opened"
command = ["node", "bin/record.js"]
```

- [ ] **Step 4: Create the example config**

`config.example.json`:
```json
{
  "placement": "overlay",
  "fzfLayout": "down",
  "maxEntries": 0
}
```

- [ ] **Step 5: Create the exec seam**

`lib/exec.js`:
```js
import { spawnSync } from 'node:child_process';

export function runCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}
```

- [ ] **Step 6: Write the failing config test**

`test/config.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../lib/config.js';

test('loadConfig returns defaults with no dir', () => {
  assert.deepEqual(loadConfig(undefined), { fzfLayout: 'down', maxEntries: 0 });
});

test('loadConfig returns defaults when config.json is missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-cfg-'));
  assert.deepEqual(loadConfig(dir), { fzfLayout: 'down', maxEntries: 0 });
  rmSync(dir, { recursive: true, force: true });
});

test('loadConfig merges user values over defaults', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-cfg-'));
  writeFileSync(join(dir, 'config.json'), '{"fzfLayout":"top","maxEntries":50}');
  assert.deepEqual(loadConfig(dir), { fzfLayout: 'top', maxEntries: 50 });
  rmSync(dir, { recursive: true, force: true });
});

test('loadConfig throws on invalid JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-cfg-'));
  writeFileSync(join(dir, 'config.json'), '{bad');
  assert.throws(() => loadConfig(dir), /invalid config\.json/);
  rmSync(dir, { recursive: true, force: true });
});
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `node --test test/config.test.js`
Expected: FAIL — `Cannot find module '../lib/config.js'`.

- [ ] **Step 8: Implement the config loader**

`lib/config.js`:
```js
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
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `node --test test/config.test.js`
Expected: PASS — 4 tests.

- [ ] **Step 10: Commit**

```bash
git add package.json .gitignore herdr-plugin.toml config.example.json lib/exec.js lib/config.js test/config.test.js
git commit -m "Scaffold plugin: manifest, exec seam, config loader

Establishes the event/action/pane wiring and the injectable subprocess seam
every later component is tested through."
```

---

### Task 2: History storage and compaction

**Files:**
- Create: `lib/history.js`
- Test: `test/history.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `historyPath(configDir:string) -> string`
  - `appendEntry(configDir:string, entry:object, fs?) -> void` (appends one JSONL line)
  - `readLines(configDir:string, fs?) -> string[]` (non-empty lines; `[]` if file absent)
  - `compact(lines:string[], opts?:{maxEntries:number}) -> entry[]` (dedup by `checkout_path`, newest `ts` wins, sorted `ts` desc, malformed lines skipped, optional cap)

- [ ] **Step 1: Write the failing history test**

`test/history.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { historyPath, appendEntry, readLines, compact } from '../lib/history.js';

test('historyPath joins configDir with history.jsonl', () => {
  assert.equal(historyPath('/cfg'), join('/cfg', 'history.jsonl'));
});

test('append then read round-trips lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-hist-'));
  appendEntry(dir, { ts: 1, checkout_path: '/a' });
  appendEntry(dir, { ts: 2, checkout_path: '/b' });
  assert.deepEqual(readLines(dir).map((l) => JSON.parse(l).checkout_path), ['/a', '/b']);
  rmSync(dir, { recursive: true, force: true });
});

test('readLines returns [] when the file is absent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-hist-'));
  assert.deepEqual(readLines(dir), []);
  rmSync(dir, { recursive: true, force: true });
});

test('compact dedups by checkout_path keeping the newest, sorted desc', () => {
  const lines = [
    JSON.stringify({ ts: 10, checkout_path: '/a', branch: 'old' }),
    JSON.stringify({ ts: 30, checkout_path: '/b' }),
    JSON.stringify({ ts: 20, checkout_path: '/a', branch: 'new' }),
  ];
  const out = compact(lines);
  assert.deepEqual(out.map((e) => e.checkout_path), ['/b', '/a']);
  assert.equal(out.find((e) => e.checkout_path === '/a').branch, 'new');
});

test('compact skips malformed lines', () => {
  const lines = [
    'not json',
    JSON.stringify({ ts: 5, checkout_path: '/a' }),
    JSON.stringify({ checkout_path: '/no-ts' }),
    JSON.stringify({ ts: 6 }),
  ];
  assert.deepEqual(compact(lines).map((e) => e.checkout_path), ['/a']);
});

test('compact applies maxEntries cap', () => {
  const lines = [1, 2, 3].map((n) => JSON.stringify({ ts: n, checkout_path: `/p${n}` }));
  assert.equal(compact(lines, { maxEntries: 2 }).length, 2);
  assert.equal(compact(lines, { maxEntries: 0 }).length, 3);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/history.test.js`
Expected: FAIL — `Cannot find module '../lib/history.js'`.

- [ ] **Step 3: Implement history storage**

`lib/history.js`:
```js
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
  } catch {
    return [];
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/history.test.js`
Expected: PASS — 6 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/history.js test/history.test.js
git commit -m "Add append-only history storage with read-time compaction

Append-only avoids the read-modify-write race between per-event handler
processes; compaction gives one newest-wins entry per on-disk checkout."
```

---

### Task 3: Entry normalization and branch derivation

**Files:**
- Create: `lib/entry.js`
- Test: `test/entry.test.js`

**Interfaces:**
- Consumes: `exec` seam (Task 1).
- Produces:
  - `deriveBranch(checkoutPath:string, exec?) -> string|null` (branch name, else short SHA on detached HEAD, else null)
  - `normalizeEntry(ws:object, opts?:{branch:string|null, ts:number, event:string|null}) -> entry` where `entry = { ts, event, workspace_id, label, repo_name, repo_root, repo_key, checkout_path, is_linked_worktree, branch }`

- [ ] **Step 1: Write the failing entry test**

`test/entry.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveBranch, normalizeEntry } from '../lib/entry.js';

const okExec = (out) => () => ({ status: 0, stdout: out, stderr: '' });

test('deriveBranch returns the branch name', () => {
  assert.equal(deriveBranch('/repo', okExec('feature-x\n')), 'feature-x');
});

test('deriveBranch falls back to short SHA on detached HEAD', () => {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args.join(' '));
    return args.includes('--abbrev-ref')
      ? { status: 0, stdout: 'HEAD\n', stderr: '' }
      : { status: 0, stdout: 'a1b2c3d\n', stderr: '' };
  };
  assert.equal(deriveBranch('/repo', exec), 'a1b2c3d');
});

test('deriveBranch returns null when git fails', () => {
  assert.equal(deriveBranch('/repo', () => ({ status: 128, stdout: '', stderr: 'x' })), null);
  assert.equal(deriveBranch('', okExec('main')), null);
});

test('normalizeEntry maps a linked-worktree workspace record', () => {
  const ws = {
    workspace_id: 'w12',
    label: 'feature-customer-io',
    worktree: {
      checkout_path: '/wt/feature-customer-io',
      is_linked_worktree: true,
      repo_key: '/repo/.git',
      repo_name: 'backend',
      repo_root: '/repo',
    },
  };
  assert.deepEqual(normalizeEntry(ws, { branch: 'feature-customer-io', ts: 42, event: 'worktree.opened' }), {
    ts: 42,
    event: 'worktree.opened',
    workspace_id: 'w12',
    label: 'feature-customer-io',
    repo_name: 'backend',
    repo_root: '/repo',
    repo_key: '/repo/.git',
    checkout_path: '/wt/feature-customer-io',
    is_linked_worktree: true,
    branch: 'feature-customer-io',
  });
});

test('normalizeEntry marks plain repos and falls back to basename for name', () => {
  const ws = { workspace_id: 'wN', label: 'x', worktree: { checkout_path: '/Users/d/Projects/portal' } };
  const e = normalizeEntry(ws, { branch: 'main', ts: 1 });
  assert.equal(e.is_linked_worktree, false);
  assert.equal(e.repo_name, 'portal');
  assert.equal(e.event, null);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/entry.test.js`
Expected: FAIL — `Cannot find module '../lib/entry.js'`.

- [ ] **Step 3: Implement entry normalization**

`lib/entry.js`:
```js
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/entry.test.js`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/entry.js test/entry.test.js
git commit -m "Add entry normalization and git branch derivation

Turns a herdr workspace record into a stable history entry; branch comes from
git so both plain repos and worktrees carry a meaningful label."
```

---

### Task 4: Workspace listing and event-target selection

**Files:**
- Create: `lib/herdr.js`
- Create: `lib/select.js`
- Test: `test/herdr.test.js`
- Test: `test/select.test.js`

**Interfaces:**
- Consumes: `exec` seam (Task 1).
- Produces:
  - `parseWorkspaceList(stdout:string) -> ws[]`
  - `listWorkspaces(exec?, herdrBin?) -> ws[]` (`[]` on failure)
  - `parseContext(contextJson:string|undefined) -> object|null`
  - `selectTargetWorkspace(workspaces:ws[], ctx:object|null) -> ws|null` (prefer context subject by `workspace_id` then `worktree.checkout_path`, else the focused workspace, else null)

- [ ] **Step 1: Write the failing herdr-list test**

`test/herdr.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkspaceList, listWorkspaces } from '../lib/herdr.js';

const SAMPLE = JSON.stringify({
  id: 'cli:workspace:list',
  result: {
    type: 'workspace_list',
    workspaces: [
      { workspace_id: 'wN', label: 'a', focused: false, worktree: { checkout_path: '/a' } },
      { workspace_id: 'w1', label: 'b', focused: true, worktree: { checkout_path: '/b' } },
    ],
  },
});

test('parseWorkspaceList extracts the workspaces array', () => {
  assert.equal(parseWorkspaceList(SAMPLE).length, 2);
  assert.equal(parseWorkspaceList(SAMPLE)[1].workspace_id, 'w1');
});

test('parseWorkspaceList returns [] on junk', () => {
  assert.deepEqual(parseWorkspaceList('not json'), []);
  assert.deepEqual(parseWorkspaceList('{"result":{}}'), []);
});

test('listWorkspaces returns [] when the command fails', () => {
  assert.deepEqual(listWorkspaces(() => ({ status: 1, stdout: '', stderr: 'x' })), []);
});

test('listWorkspaces parses a successful call', () => {
  assert.equal(listWorkspaces(() => ({ status: 0, stdout: SAMPLE, stderr: '' })).length, 2);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/herdr.test.js`
Expected: FAIL — `Cannot find module '../lib/herdr.js'`.

- [ ] **Step 3: Implement workspace listing**

`lib/herdr.js`:
```js
import { runCmd } from './exec.js';

export function parseWorkspaceList(stdout) {
  try {
    const d = JSON.parse(stdout);
    const list = d?.result?.workspaces;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function listWorkspaces(exec = runCmd, herdrBin = 'herdr') {
  const res = exec(herdrBin, ['workspace', 'list']);
  if (res.status !== 0) return [];
  return parseWorkspaceList(res.stdout);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/herdr.test.js`
Expected: PASS — 4 tests.

- [ ] **Step 5: Write the failing select test**

`test/select.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContext, selectTargetWorkspace } from '../lib/select.js';

const WS = [
  { workspace_id: 'wN', focused: false, worktree: { checkout_path: '/a' } },
  { workspace_id: 'w1', focused: true, worktree: { checkout_path: '/b' } },
];

test('parseContext tolerates junk and empties', () => {
  assert.equal(parseContext(undefined), null);
  assert.equal(parseContext('nope'), null);
  assert.deepEqual(parseContext('{"workspace_id":"w1"}'), { workspace_id: 'w1' });
});

test('selectTargetWorkspace prefers context workspace_id', () => {
  assert.equal(selectTargetWorkspace(WS, { workspace_id: 'wN' }).workspace_id, 'wN');
});

test('selectTargetWorkspace matches context worktree checkout_path', () => {
  assert.equal(selectTargetWorkspace(WS, { worktree: { checkout_path: '/a' } }).workspace_id, 'wN');
});

test('selectTargetWorkspace falls back to the focused workspace', () => {
  assert.equal(selectTargetWorkspace(WS, null).workspace_id, 'w1');
  assert.equal(selectTargetWorkspace(WS, { workspace_id: 'missing' }).workspace_id, 'w1');
});

test('selectTargetWorkspace returns null when nothing matches and none focused', () => {
  const none = [{ workspace_id: 'wN', focused: false, worktree: { checkout_path: '/a' } }];
  assert.equal(selectTargetWorkspace(none, null), null);
  assert.equal(selectTargetWorkspace([], null), null);
});
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `node --test test/select.test.js`
Expected: FAIL — `Cannot find module '../lib/select.js'`.

- [ ] **Step 7: Implement target selection**

`lib/select.js`:
```js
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
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `node --test test/select.test.js`
Expected: PASS — 5 tests.

- [ ] **Step 9: Commit**

```bash
git add lib/herdr.js lib/select.js test/herdr.test.js test/select.test.js
git commit -m "Add workspace listing and event-target selection

Selection prefers the event's own subject so a non-focusing worktree.created
from another plugin can't be misattributed to whatever is focused."
```

---

### Task 5: Capture orchestration and handler entrypoint

**Files:**
- Create: `lib/record.js`
- Create: `bin/record.js`
- Test: `test/record.test.js`

**Interfaces:**
- Consumes: `listWorkspaces` (Task 4), `parseContext`/`selectTargetWorkspace` (Task 4), `deriveBranch`/`normalizeEntry` (Task 3), `appendEntry` (Task 2).
- Produces: `recordEvent({ env?, exec?, now? }) -> 0` — best-effort, never throws; appends exactly one entry when a target workspace with a `checkout_path` is found, otherwise appends nothing.

- [ ] **Step 1: Write the failing record test**

`test/record.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordEvent } from '../lib/record.js';
import { readLines } from '../lib/history.js';

const WS_LIST = JSON.stringify({
  result: {
    workspaces: [
      {
        workspace_id: 'w1',
        label: 'feature-x',
        focused: true,
        worktree: { checkout_path: '/wt/feature-x', is_linked_worktree: true, repo_name: 'backend', repo_root: '/repo', repo_key: '/repo/.git' },
      },
    ],
  },
});

// exec stub: workspace list -> WS_LIST; git branch -> feature-x
const execOk = (cmd, args) => {
  if (cmd === 'herdr' && args[0] === 'workspace') return { status: 0, stdout: WS_LIST, stderr: '' };
  if (cmd === 'git' && args.includes('--abbrev-ref')) return { status: 0, stdout: 'feature-x\n', stderr: '' };
  return { status: 0, stdout: '', stderr: '' };
};

test('recordEvent appends one normalized entry for the focused workspace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-rec-'));
  const rc = recordEvent({ env: { HERDR_PLUGIN_CONFIG_DIR: dir }, exec: execOk, now: () => 999 });
  assert.equal(rc, 0);
  const rows = readLines(dir).map((l) => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].checkout_path, '/wt/feature-x');
  assert.equal(rows[0].branch, 'feature-x');
  assert.equal(rows[0].ts, 999);
  assert.equal(rows[0].is_linked_worktree, true);
  rmSync(dir, { recursive: true, force: true });
});

test('recordEvent writes nothing and returns 0 with no config dir', () => {
  assert.equal(recordEvent({ env: {}, exec: execOk }), 0);
});

test('recordEvent writes nothing when the workspace list is empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-rec-'));
  const rc = recordEvent({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec: () => ({ status: 1, stdout: '', stderr: 'down' }),
    now: () => 1,
  });
  assert.equal(rc, 0);
  assert.deepEqual(readLines(dir), []);
  rmSync(dir, { recursive: true, force: true });
});

test('recordEvent never throws even if exec throws', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-rec-'));
  const rc = recordEvent({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec: () => { throw new Error('boom'); },
  });
  assert.equal(rc, 0);
  rmSync(dir, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/record.test.js`
Expected: FAIL — `Cannot find module '../lib/record.js'`.

- [ ] **Step 3: Implement capture orchestration**

`lib/record.js`:
```js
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/record.test.js`
Expected: PASS — 4 tests.

- [ ] **Step 5: Create the handler entrypoint**

`bin/record.js`:
```js
#!/usr/bin/env node
import { recordEvent } from '../lib/record.js';

process.exit(recordEvent());
```

- [ ] **Step 6: Smoke-test the entrypoint runs cleanly with no herdr running**

Run: `HERDR_PLUGIN_CONFIG_DIR="$(mktemp -d)" HERDR_BIN_PATH=/usr/bin/false node bin/record.js; echo "exit=$?"`
Expected: `exit=0` (no throw, nothing recorded because the fake herdr binary fails).

- [ ] **Step 7: Commit**

```bash
git add lib/record.js bin/record.js test/record.test.js
git commit -m "Add capture handler that records the focused workspace per event

Wires listing + selection + branch + normalization + append into one
best-effort call that always exits 0; four manifest events share this handler."
```

---

### Task 6: Display formatting

**Files:**
- Create: `lib/format.js`
- Test: `test/format.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `relativeTime(ts:number, now?:number) -> string`
  - `formatLine(entry, opts?:{open:bool, gone:bool, now:number}) -> string`
  - `formatList(entries[], opts?:{openPaths:Set, pathExists:fn, now:number}) -> string[]` (each line is `"<index>\t<display>"`)
  - `lineToEntry(line:string, entries[]) -> entry|null`

- [ ] **Step 1: Write the failing format test**

`test/format.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relativeTime, formatLine, formatList, lineToEntry } from '../lib/format.js';

const NOW = 1_000_000_000_000;
const ago = (ms) => NOW - ms;

test('relativeTime buckets seconds/minutes/hours/days/weeks', () => {
  assert.equal(relativeTime(ago(10 * 1000), NOW), 'just now');
  assert.equal(relativeTime(ago(5 * 60 * 1000), NOW), '5m');
  assert.equal(relativeTime(ago(3 * 3600 * 1000), NOW), '3h');
  assert.equal(relativeTime(ago(2 * 86400 * 1000), NOW), '2d');
  assert.equal(relativeTime(ago(3 * 7 * 86400 * 1000), NOW), '3w');
});

test('formatLine shows repo, branch, time and markers', () => {
  const e = { repo_name: 'backend', branch: 'feature-x', ts: ago(120000), is_linked_worktree: true, checkout_path: '/wt' };
  const line = formatLine(e, { open: true, gone: false, now: NOW });
  assert.match(line, /backend/);
  assert.match(line, /feature-x/);
  assert.match(line, /2m/);
  assert.match(line, /~wt/);
  assert.match(line, /\(open\)/);
  assert.doesNotMatch(line, /\(gone\)/);
});

test('formatLine falls back to label then ? for the branch column', () => {
  assert.match(formatLine({ repo_name: 'r', label: 'lbl', ts: NOW }, { now: NOW }), /lbl/);
  assert.match(formatLine({ ts: NOW }, { now: NOW }), /\?/);
});

test('formatList prefixes a hidden index and lineToEntry maps it back', () => {
  const entries = [
    { repo_name: 'a', branch: 'm', ts: NOW, checkout_path: '/a' },
    { repo_name: 'b', branch: 'm', ts: NOW, checkout_path: '/b' },
  ];
  const lines = formatList(entries, { openPaths: new Set(['/a']), pathExists: () => true, now: NOW });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^0\t/);
  assert.match(lines[1], /^1\t/);
  assert.equal(lineToEntry(lines[1], entries).checkout_path, '/b');
});

test('formatList marks gone paths and lineToEntry rejects junk', () => {
  const entries = [{ repo_name: 'a', branch: 'm', ts: NOW, checkout_path: '/gone' }];
  const lines = formatList(entries, { pathExists: () => false, now: NOW });
  assert.match(lines[0], /\(gone\)/);
  assert.equal(lineToEntry('no-tab-here', entries), null);
  assert.equal(lineToEntry('9\tx', entries), null);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/format.test.js`
Expected: FAIL — `Cannot find module '../lib/format.js'`.

- [ ] **Step 3: Implement formatting**

`lib/format.js`:
```js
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/format.test.js`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/format.js test/format.test.js
git commit -m "Add picker line formatting with a hidden index for exact mapping

The hidden index survives fzf's --with-nth display trimming, so the chosen
line always resolves back to one entry even when two look identical."
```

---

### Task 7: Reopen decision

**Files:**
- Create: `lib/reopen.js`
- Test: `test/reopen.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: `buildReopenArgs(entry, deps?:{openByPath:Map, pathExists:fn}) -> { kind:'gone'|'focus'|'worktree-open'|'create', argv?:string[], entry? }`

- [ ] **Step 1: Write the failing reopen test**

`test/reopen.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReopenArgs } from '../lib/reopen.js';

const base = { checkout_path: '/wt/x', repo_root: '/repo', label: 'x', is_linked_worktree: true };

test('gone when the path no longer exists', () => {
  const out = buildReopenArgs(base, { pathExists: () => false });
  assert.equal(out.kind, 'gone');
});

test('focus when currently open', () => {
  const out = buildReopenArgs(base, { openByPath: new Map([['/wt/x', 'w9']]), pathExists: () => true });
  assert.deepEqual(out, { kind: 'focus', argv: ['workspace', 'focus', 'w9'] });
});

test('worktree-open when a closed linked worktree', () => {
  const out = buildReopenArgs(base, { pathExists: () => true });
  assert.deepEqual(out, {
    kind: 'worktree-open',
    argv: ['worktree', 'open', '--cwd', '/repo', '--path', '/wt/x', '--focus'],
  });
});

test('create when a closed plain repo, with label', () => {
  const plain = { checkout_path: '/repo/portal', repo_root: '/repo/portal', label: 'portal', is_linked_worktree: false };
  const out = buildReopenArgs(plain, { pathExists: () => true });
  assert.deepEqual(out, {
    kind: 'create',
    argv: ['workspace', 'create', '--cwd', '/repo/portal', '--focus', '--label', 'portal'],
  });
});

test('create omits --label when there is none', () => {
  const plain = { checkout_path: '/repo/x', is_linked_worktree: false };
  const out = buildReopenArgs(plain, { pathExists: () => true });
  assert.deepEqual(out.argv, ['workspace', 'create', '--cwd', '/repo/x', '--focus']);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/reopen.test.js`
Expected: FAIL — `Cannot find module '../lib/reopen.js'`.

- [ ] **Step 3: Implement the reopen decision**

`lib/reopen.js`:
```js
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/reopen.test.js`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/reopen.js test/reopen.test.js
git commit -m "Add reopen decision: focus if open, recreate if closed, gone if missing

Keeps the four reopen paths in one tested function so the orchestrator just
runs the returned argv."
```

---

### Task 8: Pane args and picker selection (ported)

**Files:**
- Create: `lib/pane.js`
- Create: `lib/picker.js`
- Test: `test/pane.test.js`
- Test: `test/picker.test.js`

**Interfaces:**
- Consumes: `exec` seam (Task 1).
- Produces:
  - `normalizePlacement(p) -> string`, `openPickerArgs(pluginId?, placement?) -> string[]`, `swapDirectionFor(p) -> string|null`, `parsePaneId(stdout) -> string|null`, `readPlacement(configDir?) -> string`
  - `fzfArgs(layout) -> string[]`, `select(lines:string[], {exec?, layout?}) -> Promise<string|null>` (resolves to the chosen raw line, index prefix intact)

- [ ] **Step 1: Write the failing pane test**

`test/pane.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPickerArgs, normalizePlacement, swapDirectionFor, parsePaneId, readPlacement } from '../lib/pane.js';

test('openPickerArgs defaults to a full-screen overlay', () => {
  assert.deepEqual(openPickerArgs('tdi.recents'), [
    'plugin', 'pane', 'open', '--plugin', 'tdi.recents', '--entrypoint', 'picker', '--placement', 'overlay', '--focus',
  ]);
});

test('openPickerArgs falls back to the default plugin id', () => {
  assert.equal(openPickerArgs()[4], 'tdi.recents');
});

test('openPickerArgs maps each placement to herdr flags', () => {
  const tail = (p) => openPickerArgs('id', p).slice(7);
  assert.deepEqual(tail('overlay'), ['--placement', 'overlay', '--focus']);
  assert.deepEqual(tail('right'), ['--placement', 'split', '--direction', 'right', '--focus']);
  assert.deepEqual(tail('down'), ['--placement', 'split', '--direction', 'down', '--focus']);
  assert.deepEqual(tail('left'), ['--placement', 'split', '--direction', 'right', '--focus']);
  assert.deepEqual(tail('top'), ['--placement', 'split', '--direction', 'down', '--focus']);
  assert.deepEqual(tail('sideways'), ['--placement', 'overlay', '--focus']);
});

test('normalizePlacement keeps known values and defaults the rest to overlay', () => {
  for (const p of ['overlay', 'right', 'left', 'down', 'top']) assert.equal(normalizePlacement(p), p);
  assert.equal(normalizePlacement('bogus'), 'overlay');
  assert.equal(normalizePlacement(undefined), 'overlay');
});

test('swapDirectionFor only returns a direction for left/top', () => {
  assert.equal(swapDirectionFor('left'), 'left');
  assert.equal(swapDirectionFor('top'), 'up');
  assert.equal(swapDirectionFor('right'), null);
  assert.equal(swapDirectionFor('overlay'), null);
});

test('parsePaneId reads the opened pane id, null on junk', () => {
  assert.equal(parsePaneId('{"result":{"plugin_pane":{"pane":{"pane_id":"wR:pF"}}}}'), 'wR:pF');
  assert.equal(parsePaneId('not json'), null);
  assert.equal(parsePaneId('{"result":{}}'), null);
});

test('readPlacement reads config.json, tolerant of missing/invalid', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-pane-'));
  writeFileSync(join(dir, 'config.json'), '{"placement":"top"}');
  assert.equal(readPlacement(dir), 'top');
  writeFileSync(join(dir, 'config.json'), '{"placement":"nonsense"}');
  assert.equal(readPlacement(dir), 'overlay');
  writeFileSync(join(dir, 'config.json'), '{bad');
  assert.equal(readPlacement(dir), 'overlay');
  rmSync(dir, { recursive: true, force: true });
  assert.equal(readPlacement(dir), 'overlay');
  assert.equal(readPlacement(undefined), 'overlay');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/pane.test.js`
Expected: FAIL — `Cannot find module '../lib/pane.js'`.

- [ ] **Step 3: Implement pane args**

`lib/pane.js`:
```js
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/pane.test.js`
Expected: PASS — 7 tests.

- [ ] **Step 5: Write the failing picker test**

`test/picker.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fzfArgs, select } from '../lib/picker.js';

test('fzfArgs hides the index column and sets the prompt', () => {
  const a = fzfArgs('down');
  assert.ok(a.includes('--delimiter') && a.includes('\t'));
  assert.ok(a.includes('--with-nth') && a.includes('2..'));
  assert.equal(a.includes('--layout=reverse'), false);
  const t = fzfArgs('top');
  assert.ok(t.includes('--layout=reverse'));
});

test('select returns null for an empty list without calling exec', async () => {
  let called = false;
  const r = await select([], { exec: () => { called = true; return { status: 0, stdout: '', stderr: '' }; } });
  assert.equal(r, null);
  assert.equal(called, false);
});

test('select returns the chosen raw line via fzf', async () => {
  const exec = (cmd) => {
    if (cmd === 'sh') return { status: 0, stdout: '', stderr: '' }; // command -v fzf
    return { status: 0, stdout: '1\tsecond\n', stderr: '' };        // fzf
  };
  assert.equal(await select(['0\tfirst', '1\tsecond'], { exec, layout: 'down' }), '1\tsecond');
});

test('select returns null when fzf is cancelled', async () => {
  const exec = (cmd) => (cmd === 'sh' ? { status: 0, stdout: '', stderr: '' } : { status: 130, stdout: '', stderr: '' });
  assert.equal(await select(['0\tx'], { exec }), null);
});
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `node --test test/picker.test.js`
Expected: FAIL — `Cannot find module '../lib/picker.js'`.

- [ ] **Step 7: Implement picker selection**

`lib/picker.js`:
```js
import { createInterface } from 'node:readline';
import { runCmd } from './exec.js';

function hasFzf(exec) {
  return exec('sh', ['-c', 'command -v fzf']).status === 0;
}

// "top" puts the search bar at the top; "down" (default) uses fzf's bottom
// layout. The hidden index column (field 1) is excluded from display + search.
export function fzfArgs(layout) {
  const args = ['--delimiter', '\t', '--with-nth', '2..'];
  if (layout === 'top') args.push('--layout=reverse');
  args.push('--height=~40%', '--prompt', 'recents> ');
  return args;
}

function display(line) {
  const i = line.indexOf('\t');
  return i >= 0 ? line.slice(i + 1) : line;
}

function nodeSelect(lines) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    lines.forEach((l, i) => process.stdout.write(`  ${i + 1}) ${display(l)}\n`));
    rl.question('Select a number (or blank to cancel): ', (answer) => {
      rl.close();
      const idx = Number(answer.trim()) - 1;
      resolve(Number.isInteger(idx) && idx >= 0 && idx < lines.length ? lines[idx] : null);
    });
  });
}

// Resolves to the chosen raw line (index prefix intact), or null.
export function select(lines, { exec = runCmd, layout = 'down' } = {}) {
  if (!lines.length) return Promise.resolve(null);
  if (hasFzf(exec)) {
    const res = exec('fzf', fzfArgs(layout), { input: lines.join('\n') });
    if (res.status !== 0) return Promise.resolve(null);
    return Promise.resolve(res.stdout.trim());
  }
  return nodeSelect(lines);
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `node --test test/picker.test.js`
Expected: PASS — 4 tests.

- [ ] **Step 9: Commit**

```bash
git add lib/pane.js lib/picker.js test/pane.test.js test/picker.test.js
git commit -m "Add pane placement and fzf selection ported from worktree-from-pr

Overlay default suits a global history picker; fzf hides the index column that
maps a selection back to its entry."
```

---

### Task 9: Picker orchestration and entrypoints

**Files:**
- Create: `lib/run.js`
- Create: `bin/open.js`
- Create: `bin/picker.js`
- Test: `test/run.test.js`

**Interfaces:**
- Consumes: `loadConfig` (Task 1), `readLines`/`compact` (Task 2), `listWorkspaces` (Task 4), `formatList`/`lineToEntry` (Task 6), `select` (Task 8), `buildReopenArgs` (Task 7).
- Produces: `run({ env?, exec?, select?, pathExists?, now?, log? }) -> Promise<0|1>`

- [ ] **Step 1: Write the failing run test**

`test/run.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../lib/run.js';

function seed(entries) {
  const dir = mkdtempSync(join(tmpdir(), 'recents-run-'));
  writeFileSync(join(dir, 'history.jsonl'), entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return dir;
}
const OPEN_LIST = (path, id) => JSON.stringify({ result: { workspaces: [{ workspace_id: id, worktree: { checkout_path: path } }] } });

test('run reports empty history and never calls select', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'recents-run-'));
  const logs = [];
  let selected = false;
  const rc = await run({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec: () => ({ status: 0, stdout: '{"result":{"workspaces":[]}}', stderr: '' }),
    select: () => { selected = true; return Promise.resolve(null); },
    log: (m) => logs.push(m),
  });
  assert.equal(rc, 0);
  assert.equal(selected, false);
  assert.match(logs.join('\n'), /no history yet/);
  rmSync(dir, { recursive: true, force: true });
});

test('run focuses an entry that is currently open', async () => {
  const dir = seed([{ ts: 5, checkout_path: '/b', repo_name: 'b', branch: 'main', is_linked_worktree: false }]);
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args);
    if (args[0] === 'workspace' && args[1] === 'list') return { status: 0, stdout: OPEN_LIST('/b', 'w9'), stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  const rc = await run({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec,
    select: (lines) => Promise.resolve(lines[0]),
    pathExists: () => true,
    now: () => 10,
  });
  assert.equal(rc, 0);
  assert.ok(calls.some((a) => a[0] === 'workspace' && a[1] === 'focus' && a[2] === 'w9'));
  rmSync(dir, { recursive: true, force: true });
});

test('run reopens a closed linked worktree', async () => {
  const dir = seed([{ ts: 5, checkout_path: '/wt/x', repo_root: '/repo', repo_name: 'r', branch: 'x', is_linked_worktree: true }]);
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args);
    if (args[0] === 'workspace' && args[1] === 'list') return { status: 0, stdout: '{"result":{"workspaces":[]}}', stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  const rc = await run({ env: { HERDR_PLUGIN_CONFIG_DIR: dir }, exec, select: (l) => Promise.resolve(l[0]), pathExists: () => true, now: () => 10 });
  assert.equal(rc, 0);
  assert.ok(calls.some((a) => a[0] === 'worktree' && a[1] === 'open' && a.includes('/wt/x')));
  rmSync(dir, { recursive: true, force: true });
});

test('run reports a gone path and does not reopen', async () => {
  const dir = seed([{ ts: 5, checkout_path: '/wt/gone', repo_name: 'r', branch: 'x', is_linked_worktree: true }]);
  const logs = [];
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args);
    return { status: 0, stdout: '{"result":{"workspaces":[]}}', stderr: '' };
  };
  const rc = await run({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec,
    select: (l) => Promise.resolve(l[0]),
    pathExists: () => false,
    now: () => 10,
    log: (m) => logs.push(m),
  });
  assert.equal(rc, 0);
  assert.match(logs.join('\n'), /no longer exists/);
  assert.equal(calls.some((a) => a[0] === 'worktree' || a[1] === 'focus' || a[1] === 'create'), false);
  rmSync(dir, { recursive: true, force: true });
});

test('run reports cancellation when nothing is selected', async () => {
  const dir = seed([{ ts: 5, checkout_path: '/b', repo_name: 'b', branch: 'm', is_linked_worktree: false }]);
  const logs = [];
  const rc = await run({
    env: { HERDR_PLUGIN_CONFIG_DIR: dir },
    exec: () => ({ status: 0, stdout: '{"result":{"workspaces":[]}}', stderr: '' }),
    select: () => Promise.resolve(null),
    pathExists: () => true,
    log: (m) => logs.push(m),
  });
  assert.equal(rc, 0);
  assert.match(logs.join('\n'), /cancelled/);
  rmSync(dir, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/run.test.js`
Expected: FAIL — `Cannot find module '../lib/run.js'`.

- [ ] **Step 3: Implement picker orchestration**

`lib/run.js`:
```js
import { existsSync } from 'node:fs';
import { runCmd } from './exec.js';
import { loadConfig } from './config.js';
import { readLines, compact } from './history.js';
import { listWorkspaces } from './herdr.js';
import { formatList, lineToEntry } from './format.js';
import { select as defaultSelect } from './picker.js';
import { buildReopenArgs } from './reopen.js';

export async function run({
  env = process.env,
  exec = runCmd,
  select = defaultSelect,
  pathExists = existsSync,
  now = () => Date.now(),
  log = (m) => process.stdout.write(`${m}\n`),
} = {}) {
  const configDir = env.HERDR_PLUGIN_CONFIG_DIR;
  const herdrBin = env.HERDR_BIN_PATH || 'herdr';
  const config = loadConfig(configDir);
  const entries = compact(readLines(configDir), { maxEntries: config.maxEntries });
  if (entries.length === 0) {
    log('recents: no history yet');
    return 0;
  }
  const openByPath = new Map();
  for (const w of listWorkspaces(exec, herdrBin)) {
    if (w.worktree && w.worktree.checkout_path) openByPath.set(w.worktree.checkout_path, w.workspace_id);
  }
  const lines = formatList(entries, { openPaths: new Set(openByPath.keys()), pathExists, now: now() });
  const entry = lineToEntry(await select(lines, { exec, layout: config.fzfLayout }), entries);
  if (!entry) {
    log('recents: cancelled');
    return 0;
  }
  const action = buildReopenArgs(entry, { openByPath, pathExists });
  if (action.kind === 'gone') {
    log(`recents: ${entry.checkout_path} no longer exists on disk`);
    return 0;
  }
  const res = exec(herdrBin, action.argv);
  if (res.status !== 0) {
    log(`recents: reopen failed: ${res.stderr.trim() || 'unknown error'}`);
    return 1;
  }
  return 0;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/run.test.js`
Expected: PASS — 5 tests.

- [ ] **Step 5: Create the action entrypoint**

`bin/open.js`:
```js
#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { openPickerArgs, swapDirectionFor, parsePaneId, readPlacement } from '../lib/pane.js';

const herdr = process.env.HERDR_BIN_PATH || 'herdr';
const placement = readPlacement(process.env.HERDR_PLUGIN_CONFIG_DIR);

const res = spawnSync(herdr, openPickerArgs(process.env.HERDR_PLUGIN_ID, placement), { encoding: 'utf8' });
if (res.stdout) process.stdout.write(res.stdout);
if (res.stderr) process.stderr.write(res.stderr);

// left/top open as a right/down split, then swap the new pane into place.
const swap = swapDirectionFor(placement);
if (res.status === 0 && swap) {
  const paneId = parsePaneId(res.stdout);
  if (paneId) spawnSync(herdr, ['pane', 'swap', '--direction', swap, '--pane', paneId], { stdio: 'inherit' });
}

process.exit(res.status ?? 1);
```

- [ ] **Step 6: Create the picker entrypoint**

`bin/picker.js`:
```js
#!/usr/bin/env node
import { run } from '../lib/run.js';

run()
  .then((code) => process.exit(code))
  .catch((err) => {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  });
```

- [ ] **Step 7: Run the whole suite**

Run: `npm test`
Expected: PASS — all test files, no failures.

- [ ] **Step 8: Commit**

```bash
git add lib/run.js bin/open.js bin/picker.js test/run.test.js
git commit -m "Add picker orchestration and entrypoints

Reads and compacts history, marks open/gone against live state, and runs the
reopen decision on the selection; open.js opens the picker pane."
```

---

### Task 10: README and manual verification against a live herdr

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: the whole plugin.
- Produces: install/use/configure docs; confirmation that capture and reopen work against a running herdr (resolves spec risk R1 — whether an event handler can reach the socket API).

- [ ] **Step 1: Write the README**

`README.md`:
```markdown
# Recents — herdr plugin

Keeps a durable, newest-first history of the workspaces and worktrees you open,
so you can jump back to something you were working on days or weeks ago — even
after it has been closed. Keybind, pick from the list, and herdr focuses it if
it is still open or recreates it if it is not.

## Install

```bash
herdr plugin install <owner>/herdr-recents
```

Local development checkout:

```bash
herdr plugin link /path/to/herdr-recents
```

### Prerequisites

- **`fzf`** — the fuzzy picker (`brew install fzf`). Without it the plugin falls
  back to a plain numbered prompt.
- **`git`** and **Node.js** (herdr invokes `node`).

## Use

Bind the `Recent workspaces & worktrees` action to a key (herdr config), or run
it from the plugin action menu. A picker lists everything you have touched,
newest first: `repo  branch  when  [~wt] [(open)] [(gone)]`. Type to filter
(e.g. a repo name narrows to just its worktrees). Select to reopen.

History is captured automatically in the background whenever you create or focus
a workspace or open a worktree; nothing to run.

## Configure (optional)

`config.json` in the plugin config dir (`herdr plugin config-dir tdi.recents`):

```json
{
  "placement": "overlay",
  "fzfLayout": "down",
  "maxEntries": 0
}
```

- `placement` — `overlay` (default), `right`, `left`, `top`, or `down`.
- `fzfLayout` — `down` (default) or `top`.
- `maxEntries` — cap the number of entries shown; `0` means unlimited.

## Develop

```bash
npm test
```
```

- [ ] **Step 2: Link the plugin into a running herdr**

Run: `herdr plugin link "$PWD"`
Expected: the plugin appears in `herdr plugin list --json` with `plugin_id` `tdi.recents` and four `events` entries.

- [ ] **Step 3: Verify capture reaches the socket (spec risk R1)**

Create/focus a couple of workspaces in herdr, then:

Run: `cat "$(herdr plugin config-dir tdi.recents)/history.jsonl"`
Expected: one JSON line per focus/open, each with a real `checkout_path`, `repo_name`, and `branch`.

If the file is empty after focusing workspaces, the handler could not reach the
socket during dispatch. Fallback fix: in `lib/record.js`, when `listWorkspaces`
returns `[]`, build the entry from the event context JSON alone —
`parseContext(env.HERDR_PLUGIN_CONTEXT_JSON)` already exposes `workspace`/
`worktree` fields; map those into `normalizeEntry`'s expected `ws` shape and
derive the branch from the context `checkout_path`. Re-run this step.

- [ ] **Step 4: Verify reopen end-to-end**

Bind/trigger the action, pick a **closed** entry, and confirm herdr recreates it
focused. Pick a still-open entry and confirm it focuses the existing workspace.

Expected: closed worktree entry runs `herdr worktree open ... --focus`; closed
plain repo runs `herdr workspace create --cwd ... --focus`; open entry runs
`herdr workspace focus <id>`.

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "Document install/use/config and record manual verification

Confirms capture reaches the socket API during event dispatch (spec R1) and
that reopen focuses-or-recreates as designed."
```

---

## Self-Review

**Spec coverage:**
- Capture handler + four events → Tasks 1 (manifest), 4–5. ✓
- Append-only JSONL, compaction by `checkout_path` → Task 2. ✓
- Entry schema + branch derivation → Task 3. ✓
- Target selection preferring context subject → Task 4. ✓
- Flat global newest-first picker, type-to-filter, markers → Tasks 6, 8, 9. ✓
- Reopen: focus / worktree-open / create / gone → Tasks 7, 9. ✓
- Config (`placement`, `fzfLayout`, `maxEntries`) → Tasks 1, 8. ✓
- Error handling: handler always exits 0; empty/cancel/gone/reopen-failure messages → Tasks 5, 9. ✓
- Non-git workspace basename fallback → Task 3 (`normalizeEntry`). ✓
- Testing per the spec's list → each task's test file. ✓
- Risk R1 verification → Task 10 Step 3, with a concrete fallback. ✓

**Placeholder scan:** No TBD/TODO; every code and test step carries full content. ✓

**Type consistency:** `runCmd`/`exec` shape, `entry` fields, `ws.worktree.checkout_path`, `openByPath: Map<path, workspace_id>`, and `select(lines) -> raw line` / `lineToEntry(line, entries)` are used consistently across Tasks 1–9. `buildReopenArgs` argv matches the herdr CLI verified during design (`worktree open --cwd <repo_root> --path <path> --focus`; `workspace create --cwd <path> --focus [--label]`; `workspace focus <id>`). ✓
