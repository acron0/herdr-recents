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
