<div align="center">

<img src="./icon.svg" width="64" height="64" alt="dsh-git-worktree icon" />

# dsh-git-worktree

**IDEA-style branch picker, commit graph, non-blocking git actions & worktree isolation for [DeepSeek Harness (dsh)][dsh].**

<p>
  <a href="https://awesome-dsh-plugin.com"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="awesome · DSH plugin" height="20" /></a>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-git-worktree"><img src="https://img.shields.io/npm/v/%40laoyuehanni%2Fdsh-git-worktree?color=cb3837" alt="npm version" height="20" /></a>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-git-worktree"><img src="https://img.shields.io/npm/dm/%40laoyuehanni%2Fdsh-git-worktree?color=0ea5e9" alt="npm downloads" height="20" /></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/dsh-%3E%3D0.3.0--rc.1-6366f1" alt="dsh >= 0.3.0-rc.1" height="20" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/LaoYueHanNi/dsh-git-worktree" alt="MIT License" height="20" /></a>
</p>

[简体中文](./README.zh.md) · **English**

[Install](#install) · [Features](#features) · [Worktree Isolation & Manager](#4-worktree-isolation-removal--manager) · [Permissions & Data Boundaries](#permissions--data-boundaries) · [Development](#development)

</div>

<p align="center">
  <img src="docs/images/hero.jpeg" alt="dsh-git-worktree — IDEA-Style Branch Picker, Commit Graph & Worktree Isolation for DeepSeek Harness" width="100%" />
</p>

---

## Highlights

| Capability | What you get |
| --- | --- |
| **IDEA-Style Branch Picker** | `/` folder hierarchy, per-repo starred favorites pinned at top, local & remote groups, instant search, locate-current-branch, and colored `↗N` / `↙N` / `↗` / `!` tracking marks. |
| **In-Place Commit Graph** | Expand the popup to browse single-branch or **All branches** history with inline HEAD/local/remote/tag ref badges, full-history server search, branch/worktree/tag creation, Cherry-Pick, Revert, Reset, Undo commit, Open commit in browser, and Send to chat. |
| **One-Click Worktree Isolation** | Isolate sessions (and GitHub / GitLab / Gitea / Gitee PRs/MRs, including fork PRs) into `<repo>/.dsh/gitworktree/<branch>/`, carrying blank-session composer drafts, optional base fetch, uncommitted changes, empty-repo initial commit guidance, and post-create setup command. |
| **Safe Push, Update & Conflicts** | Compact push review dialog with tag options and explicit `force-with-lease`, fast-forward-first updates with IDEA-style merge/rebase/`--autostash` recovery, split-pane conflict resolution & Agent handoff, and non-blocking floating progress cards. |
| **Cross-Repo Worktree Manager** | Manage per-repo and legacy worktrees from **Settings → Plugins** with attention-first sorting & status filters, running indicators, merged badges, one-click **Clean up merged**, cascade branch delete (with 8s Undo restore), and multi-strategy merge-and-cleanup (`--ff-only` / `--no-ff` / `--squash`). |

---

## Install

Requires the `web` profile (`dsh web`) and **DSH >= 0.3.0-rc.1** (`0.3.x` and `0.4.x`; users on DSH `0.2.x` should stay on plugin `0.4.19`).

### Option 1: CLI (npm)

```sh
dsh plugin --profile web add @laoyuehanni/dsh-git-worktree
```

### Option 2: Desktop / Web GUI (Settings → Plugins)

Open DeepSeek Harness, go to **Settings → Plugins**, search for `@laoyuehanni/dsh-git-worktree` (or paste the package name directly), and click **Install** — no terminal required. Updates and removal are available on the same page.

### Option 3: GitHub Release prebuilt `.tgz` (offline / mirror-lag workaround)

If `pnpm minimumReleaseAge` blocks a freshly published version, your npm mirror lags behind, or you are installing in a restricted network environment, download the prebuilt tarball (`laoyuehanni-dsh-git-worktree-<version>.tgz`) and `SHA256SUMS` from [GitHub Releases](https://github.com/LaoYueHanNi/dsh-git-worktree/releases):

```sh
# 1. Verify integrity against SHA256SUMS
sha256sum -c SHA256SUMS          # macOS: shasum -a 256 -c SHA256SUMS

# 2. Install directly from the local prebuilt tarball (no local build needed)
dsh plugin --profile web add ./laoyuehanni-dsh-git-worktree-<version>.tgz
```

> [!TIP]
> The package declares `dsh.bundle`, so `add` (and GUI install) wires the plugin into the profile's layer stack automatically — no manual config editing needed. Prebuilt Release `.tgz` archives are packed in the same CI build as the npm release and include `lib/`, `locale/`, and `cordis.patch.yml`.

**Update & Remove**

```sh
# Update
dsh plugin --profile web update @laoyuehanni/dsh-git-worktree

# Remove (keeps worktree folders at both storage locations; settings stay in the dsh settings document)
dsh plugin --profile web remove @laoyuehanni/dsh-git-worktree
```

<details>
<summary>Running dsh <code>0.1.2 alpha</code> or upgrading from a legacy <code>github:</code> install (≤ 0.3.2)?</summary>

**For dsh `0.1.2 alpha` hosts**, install the dedicated compatibility dist-tag (currently `0.4.3-dsh-0.1.2-alpha.5`, peers pinned so plain `update` never mixes channels):

```sh
dsh plugin --profile web add @laoyuehanni/dsh-git-worktree@dsh-alpha
```

**Upgrading from a legacy `github:` install (≤ 0.3.2, package name `dsh-git-worktree`)?** GitHub direct installs have ended and an in-place `update` fails to load — remove the old name first, then install from npm:

```sh
dsh plugin --profile web remove dsh-git-worktree
dsh plugin --profile web add @laoyuehanni/dsh-git-worktree
```

Existing worktree folders and plugin settings carry over untouched.

</details>

---

## Features

### 1. IDEA-Style Branch Picker & Commit Graph

- **Hierarchical branch tree & starred favorites**: treats `/` as collapsible folders with last-segment labels and centers the checked-out branch's chain on open. Local and remote branches split into two collapsible groups (a single remote strips its prefix); click a row's trailing star or use **Add to favorites** in the context menu to pin frequently used branches in a collapsible **Favorites** section at the top (persisted per repository and automatically preserved across local renames).
- **Search & tracking indicators**: bottom search preserves ancestor folders and highlights hits; toolbar buttons locate the current branch and expand/collapse all. Tracking rows show green `↗N` / blue `↙N` divergence, a bare green `↗` for unpublished branches (only when the repo has a remote), and `!` for missing upstreams.
- **In-place commit graph (IDEA Git Log style)**: expand the branch popup to browse branches on the left and real commit history and merge graphs on the right without checking anything out. Toggle **All branches** from the header for a repository-wide topology view; each commit displays compact colored pills for HEAD, local branches, remote branches, and tags (collapsing overflow into `+N`). Select a commit for author, date, full message (3-line preview expanding into a scrollable body), file summary, and one-click copy buttons; right-click any commit for grouped actions — **Copy hash / message** / **Open commit in browser** (GitHub / GitLab / Gitea / Forgejo / Gitee, `http`/`https` validated) | **New branch… / Create worktree / New tag…** (lightweight or annotated) | **Cherry-Pick / Revert commit / Reset current branch to here…** (`Soft`/`Mixed`/`Hard`) / **Undo commit** (on HEAD) | **Send to chat**, with Cherry-Pick and Revert conflicts flowing directly into the shared conflict split view and Agent handoff.

<p align="center">
  <img src="docs/images/commit-graph.png" alt="Branch popup with an in-place commit graph, tracking marks and the Worktrees group" width="100%" />
</p>

<details>
<summary>Details: Commit graph pagination, server-side search & author cache</summary>

- History automatically loads the next page when scrolled to the bottom (a **Load more** button remains available). The search field (260ms debounce) and exact author filter query the full branch history on the server, including short commit hash prefixes.
- The author filter lists every author on the branch and shares an in-memory cache per main repository scope; any branch update, fetch, or reload drops the cache, and fetch errors surface an inline Retry button.

</details>

---

### 2. Branch Actions & Row Context Menu

- **One-click switching, Smart Checkout & remote checkout**: pick any local branch for an immediate `git switch`, or pick `origin/feat-x` to check out in place with a tracking branch automatically. When uncommitted changes block the switch, a **Smart Checkout** recovery modal opens with **Smart Checkout** (automatically `stash push -u` → `switch` → `stash pop`, rolling the stash back on switch failure and transitioning straight into the conflict split view on pop conflicts), **Hand off to Agent**, and a collapsible **Force check out (`switch --force`)** danger section. Inside a linked worktree, the menu focuses on its own branch plus other worktrees to hop to (fetch and update still work); a started main-checkout session hides worktree creation verbs.
- **Row context menu (keyboard: arrow keys + Enter, plus trailing star & `···` buttons for touch)**: organized into semantic groups separated by dividers — branch rows offer **Check out / New branch…** (flyout includes a **Check out branch** checkbox, checked by default) | **Merge into current / Rebase current onto this** (non-current local & remote branches, full direction in tooltip, with `--autostash` dirty recovery and shared split-pane conflict resolution + Agent handoff) | **Create worktree…** (blank sessions; flyout includes a **Create a new branch from here** toggle plus carry-changes option) | **Update / Push…** | **Add to favorites / Copy branch name / Send to chat** | **Rename…** (local) / **Delete branch** (local, danger-toned at the bottom; safe `-d` first, escalating to explicit `-D` confirmation when unmerged and offering an 8-second **Undo** toast afterwards) or **Delete remote branch…** (remote, danger-toned at the bottom; targets `refs/heads/<branch>` explicitly so same-named tags stay safe, behind an irreversible-action confirmation); worktree rows offer **Go to this worktree** | **Update / Push…** | **Add to favorites / Copy path / Send to chat** | **Merge into current & clean up** (main checkout) / **Remove worktree** (danger-toned at the bottom).
- **In-place flyouts**: secondary dialogs (create / rename / confirm) open in place of the menu, validate git ref rules and duplicates as you type, and keep the menu open after in-place actions so you can act on multiple rows in a run (failures keep the flyout open for retry).

<p align="center">
  <img src="docs/images/branch-menu.png" alt="Branch row context menu: check out, new branch, create worktree, push, rename, delete" width="100%" />
</p>

---

### 3. Remote Sync, Smart Update & Conflicts, Push & Live Progress

- **Remote sync**: the last toolbar button fetches every remote and prunes stale tracking branches, refreshing the list in place without a terminal round-trip.
- **Branch update, strategy recovery & split-pane conflicts**: updating from the toolbar or row menu runs a quiet fast-forward (`fetch` + `merge --ff-only`) by default. When branches diverge, uncommitted changes block the update, or a merge/rebase is already in progress, a compact IDEA-style recovery dialog opens with **Merge incoming changes**, **Rebase onto incoming changes**, **Hand off to Agent**, an `--autostash` option, and a collapsible `reset --hard` danger section. Conflicts preserve the Git state and open a split-pane list with per-file **Accept Yours / Accept Theirs**, **Abort**, **Complete Merge / Continue Rebase** once resolved, or one-click Agent handoff with a prefilled prompt in a fresh session for this workspace.
- **Compact branch push**: right-click **Push** on any local or worktree row to preview local commits (independent scroll above a fixed footer) while verifying the remote in the background, without switching checkouts or committing working files. Supports tag options (**All** / **Follow commits**) and **Force push** with an explicit lease (`--force-with-lease`).
- **Floating live progress card**: fetch, update, and push run under a non-blocking IDEA-style floating card showing remote, git stage, count, speed, and a `×` cancel button. Survives switching sessions; long transfers are no longer killed by 20s/120s timeouts (only 5 silent minutes abort them).

<p align="center">
  <img src="docs/images/push-dialog.png" alt="Compact push review dialog with the commits to be pushed and tag options" width="100%" />
</p>

<details>
<summary>Details: Push dialog behavior & concurrency rules</summary>

- **Remote & target editing**: the remote selector appears only when multiple remotes exist; target branch editing applies on `Enter` or via the explicit **Apply** button and closes on Apply, `Esc`, or `×` (`Esc` closes an open submenu or editor before closing the push dialog, and clicking outside never dismisses it).
- **Failure recovery**: clicking **Push** closes the dialog and continues in the progress card; if push fails, the dialog reopens with the reason (remote moved on, expired lease, protected branch, auth), restores your previous remote/target/tag choices, and re-reads the destination for retry.
- **Directory serialization**: other git actions on the same directory wait until the active transfer finishes; the final fast-forward step of an update cannot be cancelled once started.

</details>

---

### 4. Worktree Isolation, Removal & Manager

- **Worktree isolation, draft carry, base fetch, empty-repo guidance & post-create setup**: in a blank session, right-click any branch row for **Create worktree…** (optionally checking **Create a new branch from here** inside the flyout) or open **New worktree from branch…** in the sidebar with full `ArrowUp`/`ArrowDown`/`Enter` keyboard support. Isolates into `<repo>/.dsh/gitworktree/<branch>/` (locally ignored via `.git/info/exclude` so `git status` stays clean) and registers a real workspace. Creating from a blank session carries over any typed composer draft into the target session without overwriting existing text; creating from a remote branch or upstream-tracked local branch offers an opt-in **Fetch latest base commits before creating** toggle (single-branch fetch, off by default); and on freshly initialized empty repositories (`0` commits / unborn `HEAD`), both the branch menu and create dialog guide you through a two-step confirmed **Create initial empty commit** (`git commit --allow-empty --only`, never staging existing files) to unlock worktree creation. Also supports optional **Carry uncommitted changes** (read-only copy to the new worktree without mutating the main checkout), auto-copying `.worktreeinclude` (or fallback) files, and an optional global `postCreateCommand` (60s non-blocking timeout warning). Recreating the same branch reuses its existing worktree; once a session starts, the directory is locked and worktree creation verbs hide.
- **Worktree quick hop & running indicator**: the main checkout's blank-session menu groups live worktree branches under **Worktrees** (hover shows the path; active worktree and starred worktree rows display a subtle running indicator dot); **Go to this worktree** jumps straight into that directory for a fresh session.

<p align="center">
  <img src="docs/images/worktree-group.png" alt="Branch picker with tracking marks and the Worktrees group" width="100%" />
</p>
- **Multi-strategy merge-and-cleanup & safe removal (cascade delete + Undo)**: worktree rows in the main checkout offer **Merge into current & clean up** supporting three remembered strategies — **Fast-forward (`--ff-only`)**, **Merge commit (`--no-ff`)**, and **Squash (`--squash`)** with a prefilled, editable plain-text commit message (automatically prompting to switch from `--ff-only` to `--no-ff` or `--squash` when branches have diverged). On success it removes the worktree, archives sessions, and deletes the merged branch (with an 8-second **Undo** restore by OID after `-D` squash cleanup); if `--no-ff` or `--squash` hits conflicts, the worktree and branch stay intact and hand off straight into the shared split-pane conflict resolver (including optional Agent handoff). The removal confirmation dialog counts uncommitted files (red) and ahead commits (blocking confirm while inspecting or while a session runs) and includes an opt-in **Also delete local branch** checkbox (escalates to explicit `-D` confirmation if unmerged, with an 8-second **Undo** toast to restore the deleted branch by OID).
- **Worktree manager (attention-first sorting, filters & batch merged cleanup)**: open from **Settings → Plugins** to view every worktree across both per-repository `.dsh/gitworktree` layouts and the read-only legacy central root (`~/.dsh/gitworktree` by default, auto-migrating `~/.dsh/gitworktree/settings.json`), grouped by canonical repository root with disambiguated parent paths for same-named repos. Within each repo group, worktrees sort by attention priority (conflicted or in-progress merge/rebase/cherry-pick/revert → uncommitted changes → unpushed ahead commits → merged → clean), with header status filters (**All / Needs attention / Merged**), inline conflict/in-progress/ahead/merged badges, running-session indicators, and attachment mode tags (standalone workspace / session directory); a top **Clean up merged** button batch-removes clean, idle, non-conflicted merged worktrees (never touching official worktrees) with optional cascade branch deletion.

<p align="center">
  <img src="docs/images/worktree-manager.png" alt="Manage worktrees dialog listing every worktree grouped by repository" width="100%" />
</p>
- **Blank name = random branch**: when cutting a new branch into a worktree, leave the name empty to get `<base>-<4 hex>`, avoiding existing branches and folders.
- **Official entry takeover** (setting "Take over official new-worktree entry", on by default): hides DSH's own new-worktree control in the top-right of blank sessions so worktrees are created from the branch menu, and withdraws any leftover official worktree request on that session to prevent nested creation. The changes and review panels are unaffected.
- **Session directory mode** (setting "Switch worktree directory in current workspace", off by default): worktrees are no longer registered as standalone workspaces; the session's working directory moves inside its repository workspace, as DSH's own worktrees do. A new worktree is created only when the first message is sent: a pending bar above the composer can be cancelled until then, creation reports each phase, and a failure offers Retry or Continue without worktree. Opening an existing worktree that already has a standalone workspace enters that workspace.
- **Checkout PR / MR to isolated worktree**: open from the branch menu toolbar, a repository workspace's context menu, or DSH's optional Forge change-request card / diff toolbar. Fetches `refs/pull/<id>/head` (GitHub / Gitea / Forgejo / Gitee) or `refs/merge-requests/<id>/head` (GitLab) directly into `github-pr-<id>` / `gitlab-mr-<id>` / `gitea-pr-<id>` / `gitee-pr-<id>` (preserving custom ports and matching common SSH host aliases) without touching the main checkout — works with zero external CLI dependencies, and enhances with candidate lists, keyboard navigation, auto-tracking in the Forge panel, and one-click sync (including safe sync after remote force-push, with confirmation before discarding local commits) when `forge-bundle` is active.

<p align="center">
  <img src="docs/images/checkout-pr.png" alt="Checkout PR / MR to worktree dialog" width="100%" />
</p>
- **Official worktree management** (setting "Manage official worktrees", off by default): the manager also lists `<repo>/.agents/worktrees` under a "DSH official" group, which can be opened and removed manually but is never auto-pruned.

> [!NOTE]
> - **Native sidebar untouched**: worktrees are ordinary registered workspaces, and the workspace tree nests per-repository layouts under their repository automatically (legacy centrally-stored worktrees keep their old location). Session directory mode adds no workspace; worktree sessions in both modes show a worktree badge on their row.
> - A pending worktree in session directory mode lives only in the dsh server's memory: restarting dsh or reloading the plugin drops the pending bar, and the worktree must be chosen again.
> - **`git clean -xdff` (double `-f`)** deletes in-repository worktree directories (a single `-f` skips nested repos); `git worktree prune` restores registrations afterwards, but uncommitted work inside them is lost.
> - If every workspace of a repository is deregistered, its worktrees no longer appear in the manager or auto-prune; re-register any directory of that repository to bring them back.

---

## Permissions & Data Boundaries

`dsh-git-worktree` is designed as a strictly local, human-operated Git UI plugin with minimal privilege surface:

| Boundary | Guarantee |
| --- | --- |
| **Human-operated only** | Every branch switch, worktree creation/removal, fetch, update, conflict action, and push is explicitly triggered by you in the UI — nothing runs autonomously in the background without user initiation. |
| **Zero Agent token overhead** | Registers **no Agent tools**, injects **no system prompt or hidden context**, and adds zero tokens to your model conversations (optional "Send to chat" / conflict handoff only fills the composer when you click it). |
| **Zero LLM calls & no diff exfiltration** | The plugin never invokes any LLM API and never sends your code, commit history, branch names, or diffs to external model services. |
| **No credential reading or storage** | Never reads, caches, or proxies your Git credentials, SSH keys, or Forge tokens. Remote operations delegate directly to your local `git` binary's configured credential helper / SSH agent; optional Forge enrichment communicates strictly through the host's already-authorized `ctx.forge` service. |
| **Pure `argv` Git execution (no shell injection)** | All Git subprocesses run via Node's `execFile` / `spawn` with explicit argument arrays (`argv`), never concatenated through a shell. The optional global `postCreateCommand` is read solely from your own DSH plugin settings (never from files inside cloned repositories) and guarded by a 60-second non-blocking timeout warning. |
| **Path `realpath` boundary validation** | Worktree scanning, status probing, removal, and directory purging normalize paths and verify `realpath` boundaries against the repository's registered worktrees and managed roots so symlinks cannot escape target directories. |
| **Zero telemetry** | No analytics, no usage tracking, no crash beacons, and no third-party network calls. Network traffic occurs solely on local host routes or when you explicitly trigger a Git remote sync / push / PR fetch. |

---

## Development

```sh
pnpm install
pnpm build:all
pnpm test                # vitest
pnpm run check:compat    # offline manifest, peer, patch, locale & DR gate
node scripts/smoke.mjs   # real-git smoke over the built lib
dsh plugin --profile web add link:D:/Code/dsh-worktree
```

Rebuild and restart `dsh web` to apply host changes, or run `pnpm watch:client` for client hot reload. `lib/` is intentionally excluded from git and built fresh on `pnpm publish`.

<details>
<summary>Temporary host-only mount (without modifying profile)</summary>

Create a `cordis.yml` next to the repo pointing at the built host entry (Windows requires the `file:///` form):

```yml
- insert:
    - id: git-worktree
      name: 'file:///D:/Code/dsh-worktree/lib/index.js'
```

Then launch with:

```sh
dsh web --patch <plugin-dir>/cordis.yml
```

Only the host half mounts in this mode (the `/plugin/git-worktree/*` routes keep working); for UI development use the `link:` install above.

</details>

---

[dsh]: https://github.com/deepseek-ai/deepseek-harness
