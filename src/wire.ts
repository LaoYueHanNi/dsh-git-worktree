/**
 * Shared wire contract between the host half (HTTP routes under
 * `/plugin/git-worktree`) and the browser half (chip + plugin settings card).
 * Zero runtime dependencies: constants and types only, imported by both
 * builds.
 */

/** Absolute pathname prefix every route of this plugin lives under. */
export const ROUTE_PREFIX = '/plugin/git-worktree'

/** GET ROUTE_PREFIX/status?path=<absolute dir> */
export const ROUTE_STATUS = `${ROUTE_PREFIX}/status`

/** GET ROUTE_PREFIX/head?path=<absolute dir> — checked-out branch only.
 * A file read of HEAD, not a git process. */
export const ROUTE_HEAD = `${ROUTE_PREFIX}/head`

/** Read-only POSTs: bounded history, every author on that history, and one commit's full message/summary. */
export const ROUTE_HISTORY = `${ROUTE_PREFIX}/history`
export const ROUTE_AUTHORS = `${ROUTE_PREFIX}/authors`
export const ROUTE_COMMIT = `${ROUTE_PREFIX}/commit`

export interface HistoryBody {
  repoPath: string
  /** Explicit refs/heads/... or refs/remotes/...; HEAD for detached/unborn. */
  ref: string
  /** When true, walk commits across all local & remote branches (`git log --all`). */
  all?: boolean
  /** Subsequent pages stay pinned to the first response's tip. */
  tip?: string
  offset?: string
  /** The branch moved or the user reloaded: drop cached author lists for this repository. */
  freshAuthors?: boolean
  /** Optional server-side subject/hash search query. */
  query?: string
  /** Optional server-side exact author name filter. */
  author?: string
}

/** One parsed ref decoration attached to a commit in the commit graph. */
export interface CommitRefBadge {
  readonly kind: 'head' | 'local' | 'remote' | 'tag'
  readonly name: string
}

export interface HistoryCommit {
  oid: string
  parents: string[]
  author: string
  date: string
  subject: string
  /** Parsed ref decorations attached to this commit (HEAD / local / remote / tag). */
  refs?: CommitRefBadge[]
}

/** Supported hosting platform base URL for opening commits in the browser. */
export interface CommitWebTarget {
  readonly provider: PrProviderKind
  readonly webBase: string
}

export interface CommitHistory {
  tip: string | null
  commits: HistoryCommit[]
  next: number | null
  /** Supported remote web target for opening commits in the browser; absent when no supported remote exists. */
  commitWebTarget?: CommitWebTarget
}

/** Distinct `%an` names reachable from a branch tip (or all branches when `all` is true). */
export interface AuthorsBody {
  repoPath: string
  ref: string
  /** When true, list authors across all branches (`git log --all`). */
  all?: boolean
  /** Pins the list to the history response's tip. */
  tip?: string
  /** Drop this repository's cached author lists and walk again. */
  fresh?: boolean
}

export interface AuthorList {
  tip: string | null
  authors: readonly string[]
}

export interface CommitDetail extends HistoryCommit {
  body: string
  /** Summary relative to the first parent (empty tree for a root). */
  files: number
  firstFile: string | null
  added: number
  removed: number
  binaryFiles: number
}

export interface CommitBody { repoPath: string; oid: string }

/** POST ROUTE_PREFIX/worktree — create-or-reuse a worktree for a branch. */
export const ROUTE_WORKTREE = `${ROUTE_PREFIX}/worktree`

/** POST ROUTE_PREFIX/switch — in-place branch switch of the main checkout. */
export const ROUTE_SWITCH = `${ROUTE_PREFIX}/switch`

/** POST ROUTE_PREFIX/branch — create a NEW branch (at the current checkout
 * or an explicit start point, with or without checking it out). */
export const ROUTE_BRANCH = `${ROUTE_PREFIX}/branch`

/** POST ROUTE_PREFIX/initial-commit — create an explicit empty initial commit
 * (`git commit --allow-empty --only -m "Initial commit" --`) in an unborn
 * (0-commit) repository without staging or committing any working tree files. */
export const ROUTE_INITIAL_COMMIT = `${ROUTE_PREFIX}/initial-commit`

/** POST ROUTE_PREFIX/branch-rename — rename a LOCAL branch (refs are
 * repository-wide; worktree HEADs pointing at it follow). */
export const ROUTE_BRANCH_RENAME = `${ROUTE_PREFIX}/branch-rename`

/** POST ROUTE_PREFIX/branch-delete — delete a LOCAL branch (`-d`, or `-D` when
 * `force: true` is explicitly confirmed). */
export const ROUTE_BRANCH_DELETE = `${ROUTE_PREFIX}/branch-delete`

/** POST ROUTE_PREFIX/remote-branch-delete — delete a REMOTE branch
 * (`git push --delete -- <remote> refs/heads/<branch>`). */
export const ROUTE_REMOTE_BRANCH_DELETE = `${ROUTE_PREFIX}/remote-branch-delete`

/** POST ROUTE_PREFIX/branch-restore — restore a recently deleted LOCAL branch
 * at its recorded tip OID (`git branch <name> <oid>`, never overwrites). */
export const ROUTE_BRANCH_RESTORE = `${ROUTE_PREFIX}/branch-restore`

/** POST ROUTE_PREFIX/branch-integrate — merge another branch into the current
 * checkout or rebase the current branch onto it. */
export const ROUTE_BRANCH_INTEGRATE = `${ROUTE_PREFIX}/branch-integrate`

/** POST ROUTE_PREFIX/commit-cherry-pick — cherry-pick one commit onto the current checkout. */
export const ROUTE_COMMIT_CHERRY_PICK = `${ROUTE_PREFIX}/commit-cherry-pick`

/** POST ROUTE_PREFIX/commit-revert — revert one commit on the current checkout. */
export const ROUTE_COMMIT_REVERT = `${ROUTE_PREFIX}/commit-revert`

/** POST ROUTE_PREFIX/commit-reset — reset the current branch to a target commit (`soft` / `mixed` / `hard`). */
export const ROUTE_COMMIT_RESET = `${ROUTE_PREFIX}/commit-reset`

/** POST ROUTE_PREFIX/tag-create — create a lightweight or annotated tag on a commit. */
export const ROUTE_TAG_CREATE = `${ROUTE_PREFIX}/tag-create`

/** POST ROUTE_PREFIX/merge-cleanup — merge a linked worktree branch into the
 * current checkout (`ff-only`, `merge`, or `squash`), then remove the worktree
 * and delete its local branch. */
export const ROUTE_MERGE_CLEANUP = `${ROUTE_PREFIX}/merge-cleanup`

/** POST ROUTE_PREFIX/fetch — sync remote-tracking refs (fetch every remote + prune).
 * Streams {@link SyncFrame} lines (NDJSON) so a long transfer can show progress. */
export const ROUTE_FETCH = `${ROUTE_PREFIX}/fetch`

/** POST ROUTE_PREFIX/update — update the current branch to its upstream
 * (fast-forward by default, or explicit merge / rebase / reset-hard).
 * Streams {@link SyncFrame} lines (NDJSON), like {@link ROUTE_FETCH}. */
export const ROUTE_UPDATE = `${ROUTE_PREFIX}/update`

/** POST ROUTE_PREFIX/update-abort — abort an in-progress merge or rebase in
 * the checked-out worktree and restore the pre-sync state. */
export const ROUTE_UPDATE_ABORT = `${ROUTE_PREFIX}/update-abort`

/** POST ROUTE_PREFIX/update-resolve — resolve selected conflicted files by
 * accepting local (Yours) or incoming remote (Theirs) versions and staging them. */
export const ROUTE_UPDATE_RESOLVE = `${ROUTE_PREFIX}/update-resolve`

/** POST ROUTE_PREFIX/update-continue — complete an in-progress merge or rebase
 * once all conflicted files have been resolved and staged. */
export const ROUTE_UPDATE_CONTINUE = `${ROUTE_PREFIX}/update-continue`

/** POST push-plan — resolve the selected branch's push destination. */
export const ROUTE_PUSH_PLAN = `${ROUTE_PREFIX}/push-plan`
/** POST push-preview — inspect one explicit destination without pushing. */
export const ROUTE_PUSH_PREVIEW = `${ROUTE_PREFIX}/push-preview`
/** POST push — push one explicit local branch. Streams {@link SyncFrame}
 * lines (NDJSON), like {@link ROUTE_FETCH}; the `done` body is a
 * {@link PushResult}. A cancel (499) kills `git push`; the remote only moves
 * a ref once the whole pack has arrived, so a stopped transfer changes nothing. */
export const ROUTE_PUSH = `${ROUTE_PREFIX}/push`

/** POST ROUTE_PREFIX/group — git belonging facts for a batch of workspace paths. */
export const ROUTE_GROUP = `${ROUTE_PREFIX}/group`

/** POST ROUTE_PREFIX/inspect — pre-delete facts for one worktree directory. */
export const ROUTE_INSPECT = `${ROUTE_PREFIX}/inspect`

/** POST ROUTE_PREFIX/remove — delete one linked worktree (git registration + folder). */
export const ROUTE_REMOVE = `${ROUTE_PREFIX}/remove`

/** POST ROUTE_PREFIX/exists — batch directory-existence probe (fs, no git). */
export const ROUTE_EXISTS = `${ROUTE_PREFIX}/exists`

/** POST ROUTE_PREFIX/ensure-directory — mkdir -p a missing worktree storage slot. */
export const ROUTE_ENSURE_DIRECTORY = `${ROUTE_PREFIX}/ensure-directory`

/** POST ROUTE_PREFIX/worktrees-all — scan the storage root: git facts for
 * every direct child directory (the plugin-planned worktree slots). */
export const ROUTE_WORKTREES_ALL = `${ROUTE_PREFIX}/worktrees-all`

/** POST ROUTE_PREFIX/purge — delete a NON-git directory sitting DIRECTLY in
 * the storage root (an orphaned leftover whose .git is already gone). */
export const ROUTE_PURGE = `${ROUTE_PREFIX}/purge`

/** POST ROUTE_PREFIX/session-cwd — move an active blank session's working
 * directory to a worktree directory via the host `workingDirectory` service. */
export const ROUTE_SESSION_CWD = `${ROUTE_PREFIX}/session-cwd`

/** GET ROUTE_PREFIX/deferred?sessionId=<id> — read a session's deferred worktree state. */
export const ROUTE_DEFERRED = `${ROUTE_PREFIX}/deferred`

/** GET ROUTE_PREFIX/deferred/events?sessionId=<id> — SSE stream of deferred worktree updates. */
export const ROUTE_DEFERRED_EVENTS = `${ROUTE_PREFIX}/deferred/events`

/** POST ROUTE_PREFIX/deferred/arm — arm a deferred worktree creation for a blank session. */
export const ROUTE_DEFERRED_ARM = `${ROUTE_PREFIX}/deferred/arm`

/** POST ROUTE_PREFIX/deferred/action — cancel, retry, or withdraw a deferred worktree. */
export const ROUTE_DEFERRED_ACTION = `${ROUTE_PREFIX}/deferred/action`

/** POST ROUTE_PREFIX/pr-context — remotes, optional forge readiness, and open PR/MR candidates. */
export const ROUTE_PR_CONTEXT = `${ROUTE_PREFIX}/pr-context`

/** POST ROUTE_PREFIX/pr-resolve — resolve a PR/MR ID or URL to its fetch ref, branch, and path. */
export const ROUTE_PR_RESOLVE = `${ROUTE_PREFIX}/pr-resolve`

/** POST ROUTE_PREFIX/pr-checkout — stream PR/MR fetch + isolated worktree creation. */
export const ROUTE_PR_CHECKOUT = `${ROUTE_PREFIX}/pr-checkout`

/** One selectable branch row. */
export interface BranchEntry {
  /** Display name: a bare local name (`main`) or `<remote>/<name>`. */
  name: string
  kind: 'local' | 'remote'
  /** Commits the local branch is AHEAD of its upstream (local rows with an
   * upstream only; absent = no upstream or in sync). */
  ahead?: number
  /** Commits the local branch is BEHIND its upstream (same conditions). */
  behind?: number
  /** Configured upstream; absent means unpublished, not synchronized. */
  upstream?: string
  /** The configured upstream no longer exists in the local tracking refs. */
  upstreamGone?: true
}

export interface PushPlanBody {
  repoPath: string
  branch: string
}

export interface PushPlan {
  branch: string
  remotes: string[]
  remote: string
  target: string
  /** Publishing or changing the tracking destination requires a target dialog. */
  confirm: boolean
  upstream?: string
  /** `/push-plan` only: display-only snapshot of the default destination from
   * local refs, so opening the push window needs one request, not two. Absent
   * when it could not be built; never a substitute for the verified preview. */
  local?: PushPreview
}

export interface PushBody extends PushPlanBody {
  /** Both present only after the user confirms the publish destination. */
  remote?: string
  target?: string
  tags?: 'none' | 'all' | 'follow'
  /** Force only the destination branch, leased against the previewed OID. */
  force?: boolean
  /** Empty string means the remote branch did not exist in the preview. */
  expectedTarget?: string
  sourceOid?: string
}

export interface PushPreviewBody extends PushPlanBody {
  remote: string
  target: string
  /** Approximate display-only preview from local tracking refs; never contacts the remote. */
  localOnly?: boolean
}

export interface PushPreview {
  sourceOid: string
  targetOid: string | null
  commits: { oid: string; subject: string }[]
  total: number
  truncated: boolean
}

export interface PushResult {
  branch: string
  remote: string
  target: string
}

/** One existing worktree of the repository. */
export interface WorktreeEntry {
  /** Absolute path of the worktree directory. */
  path: string
  /** Checked-out local branch name; absent for a detached or bare worktree. */
  branch: string | undefined
  /** True for the main worktree (the one holding `.git`). */
  main: boolean
}

/** Response of GET status — `repo: false` for a directory outside any git repository. */
export type RepoStatus =
  | { repo: false }
  | {
      repo: true
      /** Main repository directory basename — the root folder of `<rootDir>/<repoName>/`. */
      repoName: string
      /** Absolute path of the main worktree directory. */
      repoRoot: string
      /** True when the queried directory IS the main worktree (its own
       * toplevel holds the shared `.git`). The client's "session sits in a
       * linked worktree" trigger — `repoRoot` cannot answer it, since it
       * names the main checkout from every worktree by construction. */
      main: boolean
      /** Branch checked out by the directory the client asked about. */
      currentBranch: string
      /** Local branches plus every remote's remote-only branches (those
       * without a same-named local twin; `<remote>/HEAD` dropped). */
      branches: BranchEntry[]
      /** Every worktree of the repository, main first (git order). */
      worktrees: WorktreeEntry[]
      /** Resolved worktree storage root (absolute) — what the settings say today. */
      rootDir: string
      /** True only on Windows when this linked-worktree session runs under a
       * restricted sandbox policy (e.g. `workspace-write`) where external
       * `<repo>/.git` write grants are unsupported. */
      sandboxGitWriteRestricted?: true
      /** True when HEAD is unborn (e.g. freshly initialized 0-commit repo). */
      unborn?: true
    }

/**
 * Response of GET head. `repo: false` — the directory is not inside a
 * repository. `pending` — a repository was found but HEAD could not be read
 * completely this tick (mid-checkout, partial write); callers skip the tick
 * rather than guess a name. `currentBranch` is the branch, or `HEAD` when
 * detached.
 */
export type HeadStatus =
  | { repo: false }
  | { repo: true; pending: true }
  | { repo: true; currentBranch: string }

/** POST worktree request body. */
export interface CreateWorktreeBody {
  /** Any directory inside the repository (workspace cwd). */
  repoPath: string
  /** Chosen branch display name: local (`feat-x`) or remote (`origin/feat-x`). */
  branch: string
  /** True: cut a NEW branch out of `branch` (the current checkout's
   * branch — occupied by the main worktree) and isolate it in a fresh
   * worktree. The storage folder is named after the new branch. */
  cutout?: boolean
  /** Cutout only: explicit name for the NEW branch. Default (absent):
   * derived `<branch>-wt`, suffixing past taken names (or random `<stem>-<4hex>`
   * when `random` is true). */
  name?: string
  /** Cutout only (when `name` is omitted): generate a random `<stem>-<4hex>`
   * branch name instead of the sequential `<branch>-wt` suffix. */
  random?: boolean
  /** Copy current uncommitted changes (tracked diff + untracked files) from
   * `repoPath` into the newly created worktree without touching the source
   * working tree. */
  carryChanges?: boolean
  /** Explicitly fetch the selected base branch's single remote ref before
   * creating the worktree; abort creation without leaving a partial directory
   * if the fetch fails. */
  fetchBase?: boolean
}

/** POST worktree response body. */
export interface CreateWorktreeResult {
  /** The worktree directory (created or reused). */
  path: string
  /** False when an existing worktree for the branch was reused. */
  created: boolean
  /** Present only when the pre-create remote sync (`fetchBeforeCreate`) was
   * enabled AND failed: the creation went ahead anyway (a local worktree
   * never consumes the fetch), this carries git's stderr summary for the
   * client to toast. */
  fetchWarning?: string
  /** Present only when the idempotent write of `/.dsh/gitworktree/` into
   * `<repo>/.git/info/exclude` failed: the worktree was created anyway (it
   * cannot be rolled back), so the SOURCE REPOSITORY now shows an untracked
   * `.dsh/` directory — the client must toast this or the user's next
   * `git status` reads as a mystery. */
  excludeWarning?: string
  /** Present only when copying declared configuration files into the new
   * worktree failed for one or more files: the worktree was created anyway,
   * this carries a summary of the failed copies for the client to toast. */
  copyWarning?: string
  /** Present only when `carryChanges` was enabled and copying/applying
   * uncommitted changes partially failed: the worktree was created anyway. */
  carryWarning?: string
  /** Present only when the user-configured global `postCreateCommand` failed
   * or timed out: the worktree was created anyway. */
  postCreateCommandWarning?: string
}

/** Checkout strategy accepted by POST /switch. */
export type SwitchStrategy = 'normal' | 'smart' | 'force'

/** Structured failure facts returned when POST /switch is blocked by local changes. */
export interface CheckoutFailureDetails {
  readonly kind: 'dirty'
  readonly currentBranch: string
  readonly targetBranch: string
  readonly dirty: number
  /** Files Git reported as blocking the checkout, when parseable from stderr. */
  readonly blockedFiles?: string[]
}

/** POST switch request body. */
export interface SwitchBody {
  /** Any directory inside the main worktree. */
  repoPath: string
  /** Target branch display name (local, or remote whose local twin is created by dwim). */
  branch: string
  /** Checkout strategy: default plain `normal`, `smart` (stash -> switch -> pop), or `force` (`switch --force`). */
  strategy?: SwitchStrategy
}

/** POST switch response body. */
export interface SwitchResult {
  /** The branch actually checked out after the switch. */
  branch: string
  /** True when `strategy: 'smart'` stashed and restored local changes across the switch. */
  stashed?: boolean
}

/** Integration mode accepted by POST /branch-integrate. */
export type BranchIntegrateMode = 'merge' | 'rebase'

/** POST branch-integrate request body. */
export interface BranchIntegrateBody {
  /** Any directory inside the repository (workspace cwd) — integrates into THIS checkout's current branch. */
  repoPath: string
  /** Source branch display name (local branch or remote-tracking ref like `origin/main`). */
  branch: string
  /** Whether to merge `branch` into current HEAD or rebase current HEAD onto `branch`. */
  mode: BranchIntegrateMode
  /** Automatically stash and reapply local uncommitted changes (`--autostash`). */
  autostash?: boolean
}

/** POST branch-integrate response body. */
export interface BranchIntegrateResult {
  /** Current branch after the merge or rebase completed. */
  branch: string
  /** Source branch that was merged or rebased onto. */
  target: string
  /** Integration mode that ran. */
  mode: BranchIntegrateMode
  /** False when HEAD did not move (already up to date). */
  updated: boolean
}

/** POST commit-cherry-pick request body. */
export interface CommitCherryPickBody {
  repoPath: string
  oid: string
}

/** POST commit-cherry-pick response body. */
export interface CommitCherryPickResult {
  branch: string
  oid: string
  headOid: string
}

/** POST commit-revert request body. */
export interface CommitRevertBody {
  repoPath: string
  oid: string
}

/** POST commit-revert response body. */
export interface CommitRevertResult {
  branch: string
  oid: string
  headOid: string
}

/** Reset mode accepted by POST /commit-reset. */
export type CommitResetMode = 'soft' | 'mixed' | 'hard'

/** POST commit-reset request body. */
export interface CommitResetBody {
  repoPath: string
  oid: string
  mode: CommitResetMode
}

/** POST commit-reset response body. */
export interface CommitResetResult {
  branch: string
  oid: string
  mode: CommitResetMode
}

/** POST tag-create request body. */
export interface CreateTagBody {
  repoPath: string
  name: string
  oid: string
  /** Optional annotation message; omitted/blank creates a lightweight tag. */
  message?: string
}

/** POST tag-create response body. */
export interface CreateTagResult {
  tag: string
  oid: string
  annotated: boolean
}

/** POST branch request body. */
export interface CreateBranchBody {
  /** Any directory inside the repository (workspace cwd). Without `from` the
   * new branch is cut from whatever this directory's HEAD points at and
   * checked out HERE. */
  repoPath: string
  /** User-typed name of the branch to create (a local name, verbatim). */
  name: string
  /** Optional start point (a local branch or a remote-tracking ref like
   * `origin/feat-x`). Absent keeps the original in-place semantics: create
   * AND check out here. */
  from?: string
  /** With `from`, ALSO check the new branch out in the queried directory
   * (`git switch -c <name> <from>`) instead of leaving every checkout
   * untouched (`git branch <name> <from>`). Ignored without `from` —
   * the no-`from` shape always checks out. */
  checkout?: boolean
}

/** POST branch response body. */
export interface CreateBranchResult {
  /** The branch created; checked out in the queried directory unless
   * created at a start point with `checkout` left false. */
  branch: string
}

/** POST initial-commit request body. */
export interface InitialCommitBody {
  /** Any directory inside the unborn git repository. */
  repoPath: string
}

/** POST initial-commit response body. */
export interface InitialCommitResult {
  /** The newly born branch name (e.g. `main` or `master`). */
  branch: string
  /** Full commit OID of the created empty initial commit. */
  oid: string
}

/** POST branch-rename request body. */
export interface RenameBranchBody {
  /** Any directory inside the repository (branch refs are repository-wide). */
  repoPath: string
  /** The branch to rename (a LOCAL name; remote branches are not ours). */
  name: string
  /** User-typed new name (a local name, verbatim). */
  newName: string
}

/** POST branch-rename response body. */
export interface RenameBranchResult {
  /** The branch's new name. */
  branch: string
}

/** POST branch-delete request body. */
export interface DeleteBranchBody {
  /** Any directory inside the repository (branch refs are repository-wide). */
  repoPath: string
  /** The branch to delete (a LOCAL name; remote branches are not ours). */
  name: string
  /** True: force-delete (`git branch -D`) after explicit confirmation for an
   * unmerged branch. Default false (`git branch -d`). */
  force?: boolean
}

/** POST branch-delete response body. */
export interface DeleteBranchResult {
  /** The branch that was deleted. */
  branch: string
  /** Recorded tip OID before deletion, enabling one-click undo restore. */
  oid?: string
}

/** POST remote-branch-delete request body. */
export interface DeleteRemoteBranchBody {
  /** Any directory inside the repository. */
  repoPath: string
  /** Full remote-tracking branch name (`<remote>/<branch>`). */
  branch: string
}

/** POST remote-branch-delete response body. */
export interface DeleteRemoteBranchResult {
  /** Remote name that received the deletion. */
  remote: string
  /** Branch name deleted on the remote (without remote prefix). */
  branch: string
  /** Canonical `<remote>/<branch>` display name. */
  fullName: string
}

/** POST branch-restore request body. */
export interface RestoreBranchBody {
  /** Any directory inside the repository. */
  repoPath: string
  /** Local branch name to recreate. */
  name: string
  /** Commit OID captured before deletion. */
  oid: string
}

/** POST branch-restore response body. */
export interface RestoreBranchResult {
  /** The restored branch name. */
  branch: string
  /** The commit OID the branch was restored to. */
  oid: string
}

/** Merge strategy accepted by POST /merge-cleanup. */
export type MergeCleanupStrategy = 'ff-only' | 'merge' | 'squash'

/** POST merge-cleanup request body. */
export interface MergeCleanupBody {
  /** Current checkout directory (e.g. main worktree) that receives the merge. */
  repoPath: string
  /** Linked worktree directory to remove after merge succeeds. */
  worktreePath: string
  /** Local branch checked out in `worktreePath` to merge and delete. */
  branch: string
  /** Merge strategy: `'ff-only'` (default), `'merge'` (`--no-ff --no-edit`), or `'squash'` (`--squash` + commit). */
  strategy?: MergeCleanupStrategy
  /** Optional commit message used when `strategy === 'squash'`. Omitted/blank uses a plain-text default built from pending commit subjects. */
  commitMessage?: string
}

/** POST merge-cleanup response body. */
export interface MergeCleanupResult {
  /** Always true on 200. */
  merged: true
  /** Strategy actually executed. */
  strategy?: MergeCleanupStrategy
  /** The merged worktree branch. */
  branch: string
  /** Target branch in `repoPath` that received the merge. */
  targetBranch: string
  /** The removed linked worktree directory path. */
  path: string
  /** Whether only a stale worktree registration was pruned. */
  pruned: boolean
  /** Whether the local branch was deleted after worktree removal. */
  branchDeleted: boolean
  /** Tip OID of the deleted branch (if deleted), for optional undo. */
  branchOid?: string
  /** Non-fatal warning if the branch could not be deleted after worktree removal. */
  branchWarning?: string
}

/** POST fetch request body. */
export interface FetchBody {
  /** Any directory inside the repository (workspace cwd). */
  repoPath: string
}

/** POST fetch response body — the fetch mutates refs server-side; the
 * client refetches /status for the fresh branch list. */
export interface FetchResult {
  /** What the fetch covered: "all" remotes (this plugin always fetches all). */
  remote: string
}

/** Sync strategy accepted by POST /update. */
export type UpdateStrategy = 'ff-only' | 'merge' | 'rebase' | 'reset-hard'

/** In-progress Git operation occupying a worktree. */
export type UpdateInProgressOp = 'merge' | 'rebase' | 'cherry-pick' | 'revert'

/** Structured failure categories returned by POST /update for recovery UI. */
export type UpdateFailureCode =
  | 'diverged'
  | 'dirty'
  | 'conflict'
  | 'in_progress'
  | 'no_upstream'
  | 'stash_conflict'

/** Origin operation that produced an {@link UpdateFailureDetails} payload. */
export type UpdateFailureSource = 'update' | 'integrate' | 'checkout' | 'commit'

/** Structured repository facts attached to recoverable sync / integration / checkout failures. */
export interface UpdateFailureDetails {
  readonly kind: UpdateFailureCode
  /** Origin flow; omitted defaults to `'update'` (sync current branch with upstream). */
  readonly source?: UpdateFailureSource
  readonly branch: string
  readonly upstream?: string
  readonly ahead: number
  readonly behind: number
  readonly dirty: number
  readonly operation?: UpdateInProgressOp
  readonly conflictedFiles?: string[]
}

/** POST update request body. */
export interface UpdateBody {
  /** Any directory inside the repository (workspace cwd) — the branch
   * checked out by THIS directory is the one updated. */
  repoPath: string
  /** Sync strategy; omitted defaults to `ff-only`. */
  strategy?: UpdateStrategy
  /** Skip `fetchAll` when the caller already synced remotes in the previous step. */
  skipFetch?: boolean
  /** Automatically stash and reapply local tracked changes (`--autostash`). */
  autostash?: boolean
}

/** POST update response body — fetch every remote (unless `skipFetch`), then
 * update the checked-out branch to its upstream. */
export interface UpdateResult {
  /** The branch that was updated (empty for a detached checkout, which
   * cannot be updated and always errors before this response). */
  branch: string
  /** False when the upstream already contained the branch (nothing moved). */
  updated: boolean
  /** Non-default strategy actually executed, when explicit. */
  strategy?: UpdateStrategy
}

/** POST update-abort request body. */
export interface UpdateAbortBody {
  /** Any directory inside the worktree holding the in-progress merge/rebase. */
  repoPath: string
  /** Optional hint of the operation being aborted. */
  operation?: UpdateInProgressOp
}

/** POST update-abort response body. */
export interface UpdateAbortResult {
  /** Always true on 200. */
  aborted: true
  /** The operation that was aborted. */
  operation: UpdateInProgressOp
  /** Current branch after aborting. */
  branch: string
}

/** Conflict resolution side in user-facing terms: `ours` = local changes
 * (Yours), `theirs` = incoming remote changes (Theirs). Rebase flips Git's
 * internal `--ours`/`--theirs` flags server-side so callers never invert. */
export type UpdateConflictSide = 'ours' | 'theirs'

/** POST update-resolve request body. */
export interface UpdateResolveBody {
  /** Any directory inside the worktree holding the conflicted files. */
  repoPath: string
  /** Repo-relative paths of conflicted files to resolve. */
  files: string[]
  /** Which side to accept (`ours` = local/Yours, `theirs` = incoming/Theirs). */
  side: UpdateConflictSide
}

/** POST update-resolve response body. */
export interface UpdateResolveResult {
  /** Files successfully resolved and staged. */
  resolved: string[]
  /** Side that was applied. */
  side: UpdateConflictSide
  /** Remaining unmerged files in the working tree after this call. */
  remainingFiles: string[]
  /** Active sync operation (`merge` or `rebase`), when one is in progress. */
  operation?: UpdateInProgressOp
}

/** POST update-continue request body. */
export interface UpdateContinueBody {
  /** Any directory inside the worktree holding the resolved merge/rebase. */
  repoPath: string
  /** Optional hint of the operation being completed. */
  operation?: UpdateInProgressOp
}

/** POST update-continue response body. */
export interface UpdateContinueResult {
  /** Always true on 200. */
  completed: true
  /** The operation that completed. */
  operation: UpdateInProgressOp
  /** Current branch after completing the operation. */
  branch: string
}

/** Content type of a streamed route: one JSON {@link SyncFrame} per line. */
export const NDJSON_TYPE = 'application/x-ndjson'

/**
 * A live event of a long route while it still runs.
 * - `progress` is git's own progress line (`Receiving objects:  3% (2147/58680),
 *   708.01 KiB | 128.00 KiB/s`) with its percentage when it has one, and the
 *   remote being fetched (the host fetches them one by one and names each
 *   ahead of its counter lines);
 * - `merge` marks the switch from fetching to the fast-forward, the one step
 *   that can no longer be cancelled.
 */
export type SyncEvent =
  | { type: 'progress'; text: string; percent?: number; remote?: string }
  | { type: 'merge' }
  | { type: 'stage'; stage: 'fetch' | 'worktree' | 'copy' }

/**
 * One line of a streamed route response. The last line is always `done`,
 * carrying the status and body the same route would have answered in one piece
 * (the result, or a {@link RouteError}); a stream that ends without it was cut.
 */
export type SyncFrame = SyncEvent | { type: 'done'; status: number; body: unknown }

/** Error envelope every non-2xx response carries. */
export interface RouteError {
  error: string
  /** Optional machine-readable error code for localized client presentation. */
  code?: string
  /** Optional structured parameters accompanying `code`. */
  params?: Record<string, string | number>
  /** Structured repository context attached to recoverable `/update` or `/branch-integrate` failures. */
  update?: UpdateFailureDetails
  /** Structured checkout context attached to dirty-worktree `/switch` failures. */
  checkout?: CheckoutFailureDetails
}

/** Git belonging facts of one workspace directory; null = not a git repository. */
export interface WorkspaceGitFacts {
  /** Grouping key: the repository's main worktree directory (canonical). */
  repoRoot: string
  /** Group title: the main repository directory basename. */
  repoName: string
  /** Branch checked out by this directory; null = detached or unborn HEAD. */
  branch: string | null
  /** True when this directory IS the main worktree (holds the shared .git). */
  main: boolean
  /** Optional base branch recorded when this linked worktree was created from another branch. */
  baseBranch?: string
  /** Unfinished Git operation occupying this checkout (low-cost fs probe), when present. */
  inProgressOp?: UpdateInProgressOp
}

/** POST group request body. */
export interface GroupWorkspacesBody {
  /** Absolute workspace directories to probe (deduped server-side). */
  paths: string[]
}

/** POST group response body — one entry per DISTINCT requested path. */
export interface GroupWorkspacesResult {
  /** Git facts per path; null marks a path outside any git repository. */
  facts: Record<string, WorkspaceGitFacts | null>
}

/** POST inspect request body. */
export interface InspectWorktreeBody {
  /** The worktree directory to inspect (absolute). */
  path: string
  /** When true, also check whether the worktree's checked-out branch is
   * already merged into the main repository HEAD. */
  includeMerged?: boolean
  /** When true, also probe fast-forward eligibility and pending commit
   * subjects relative to `targetPath` (defaulting to the main checkout). */
  includeMergePreview?: boolean
  /** Optional target checkout directory for `includeMergePreview` (absolute). */
  targetPath?: string
}

/** POST inspect response body — the facts the remove-confirm and merge-cleanup dialogs show. */
export interface InspectWorktreeResult {
  /** Uncommitted changes in the directory (staged + unstaged + untracked
   * file rows of `git status --porcelain`). */
  dirty: number
  /** Commits the checked-out branch is ahead of its upstream; absent = no
   * upstream. Purely informational: the branch ref survives the removal, so
   * these commits are NOT lost. */
  ahead?: number
  /** Present when `includeMerged: true` was requested and the branch merge
   * state relative to the main repository HEAD could be determined. */
  merged?: boolean
  /** Unfinished merge/rebase/cherry-pick/revert occupying this worktree, when present. */
  inProgressOp?: UpdateInProgressOp
  /** True when `git status --porcelain` reports unmerged/conflicted paths. */
  conflicted?: true
  /** Present when `includeMergePreview: true`: whether target HEAD is an
   * ancestor of this worktree branch (`git merge --ff-only` will not diverge). */
  canFastForward?: boolean
  /** Present when `includeMergePreview: true`: pending commit subjects in
   * chronological order (`targetHead..branch`), bounded for preview/prefill. */
  pendingCommits?: string[]
  /** Present when `includeMergePreview: true`: total pending commit count in
   * `targetHead..branch`. */
  pendingCommitCount?: number
}

/** POST remove request body. */
export interface RemoveWorktreeBody {
  /** The linked worktree directory to delete (absolute). */
  path: string
  /** True: force past uncommitted changes (the confirm dialog already
   * showed the dirty count). */
  force?: boolean
}

/** POST remove response body. */
export interface RemoveWorktreeResult {
  /** The removed worktree directory. */
  path: string
  /** True when only a stale registration was pruned (the directory was
   * already gone); false when `git worktree remove` deleted a live folder. */
  pruned: boolean
}

/** POST exists request body. */
export interface PathExistsBody {
  /** Absolute directories to probe (deduped server-side). */
  paths: string[]
}

/** POST exists response body — one entry per DISTINCT requested path; true =
 * the path exists AND is a directory. The client gates the register action on
 * this, so a missing folder never reaches the DSH workspace API. */
export interface PathExistsResult {
  exists: Record<string, boolean>
  /** Per MISSING path: true when it sits DIRECTLY inside the plugin's
   * worktree storage root — a slot this plugin planned, so rebuilding the
   * empty directory is safe (historical sessions reattach automatically once
   * realpath matches again). Absent paths and directories outside the root
   * never appear here. */
  rebuildable?: Record<string, boolean>
}

/** POST ensure-directory request body. */
export interface EnsureDirectoryBody {
  /** The missing directory to create (absolute; must sit directly inside the
   * legacy storage root or a repository's `.dsh/gitworktree`). */
  path: string
}

/** POST ensure-directory response body. */
export interface EnsureDirectoryResult {
  /** Always true on 200 — the directory now exists (created, or already
   * present as a directory). */
  created: boolean
}

/** POST worktrees-all request body (all-optional for shape compatibility). */
export interface WorktreesAllBody {
  /** Absolute directories of the REGISTERED workspaces, from which the host
   * derives the repository-root set to scan `<repo>/.dsh/gitworktree` under
   * (each probed once, deduplicated). Absent/empty scans only the legacy
   * storage root. */
  workspaces?: string[]
}

/** One direct child directory of a worktree storage location. */
export interface WorktreeScanEntry {
  /** Absolute directory path. */
  path: string
  /** Canonical main repository root directory; absent for unrecognized/orphan
   * directories or older host builds. */
  repoRoot?: string
  /** Main repository directory basename; null = the directory is not inside
   * a git repository (an orphan or foreign folder — shown as unrecognized,
   * never deleted, never counted against the prune cap). */
  repoName: string | null
  /** Branch checked out by the directory; null = unrecognized, detached, or
   * unborn HEAD. */
  branch: string | null
  /** Where the directory lives: `project` = inside `<repo>/.dsh/gitworktree`
   * (the current layout, auto-nested under its repository by the workspace
   * tree), `official` = inside `<repo>/.agents/worktrees` (when official
   * worktree management is enabled), `legacy` = inside the historical central
   * storage root. */
  source: 'legacy' | 'project' | 'official'
  /** Unfinished Git operation occupying this worktree (low-cost fs probe), when present. */
  inProgressOp?: UpdateInProgressOp
}

/** POST worktrees-all response body — one entry per DIRECT child of each
 * scanned storage location; a missing location answers its half as an empty
 * list. */
export interface WorktreesAllResult {
  worktrees: WorktreeScanEntry[]
  /** The resolved LEGACY storage root (historical central location): kept
   * read-only in the settings card so existing users can still find where
   * their old worktrees live. */
  legacyRoot: string
  /** False when the legacy root does not exist on disk — "未使用" rather
   * than hiding the field. */
  legacyRootExists: boolean
  /** Present and true when either scanned location held more children than
   * the scan probes: the list is the first slice, and the client says so
   * rather than presenting a truncated scan as the whole picture. */
  truncated?: boolean
}

/** POST purge request body. */
export interface PurgeDirectoryBody {
  /** The leftover directory to delete (absolute; must sit directly inside
   * the legacy storage root or a repository's `.dsh/gitworktree`, AND have
   * no git identity). */
  path: string
}

/** POST purge response body. */
export interface PurgeDirectoryResult {
  /** Always true on 200 — the directory (contents included) is gone. */
  path: string
  removed: boolean
}

/** POST session-cwd request body. */
export interface SetSessionDirectoryBody {
  /** Target session id whose working directory should move. */
  sessionId: string
  /** Existing absolute directory path (typically a created or reused worktree). */
  path: string
}

/** POST session-cwd response body. */
export interface SetSessionDirectoryResult {
  /** Target session id. */
  sessionId: string
  /** Canonical absolute directory committed by the host workingDirectory service. */
  path: string
}

/** Phases reported while a deferred worktree creation runs on the first user turn. */
export type DeferredWorktreePhase = 'fetch' | 'create' | 'copy' | 'switch'

/** PR/MR checkout payload attached to a deferred worktree request in shared-workspace mode. */
export interface DeferredPrCheckoutSpec {
  readonly input: string
  readonly remote?: string
  readonly provider?: PrProviderKind
  readonly ifExists?: 'reuse' | 'update' | 'reset'
  /** Canonical PR/MR web URL to track in host forge panel after completion, or null when auto-track was opted out. */
  readonly canonicalUrl?: string | null
}

/** Specification of a deferred worktree creation armed on a blank session. */
export interface DeferredWorktreeSpec {
  /** Main repository path (or any path inside the repository). */
  readonly repoPath: string
  /** Target branch or base branch (for cutout). */
  readonly branch: string
  /** Whether to cut a new branch out of `branch`. */
  readonly cutout: boolean
  /** Explicit new branch name (cutout only); absent when auto/random. */
  readonly name?: string
  /** Generate a random `<stem>-<4hex>` branch name when `cutout` is true and `name` is absent. */
  readonly random?: boolean
  /** Copy current uncommitted changes from `repoPath` into the new worktree. */
  readonly carryChanges?: boolean
  /** Explicitly fetch the selected base branch's remote ref before creating. */
  readonly fetchBase?: boolean
  /** Present when this deferred slot checks out or enters a PR/MR worktree on the first turn. */
  readonly pr?: DeferredPrCheckoutSpec
}

/** Live state of a deferred worktree for one session. */
export type DeferredWorktreeState =
  | {
      readonly kind: 'armed'
      readonly spec: DeferredWorktreeSpec
    }
  | {
      readonly kind: 'running'
      readonly spec: DeferredWorktreeSpec
      readonly phase: DeferredWorktreePhase
      /** Resolved branch name once known. */
      readonly resolvedBranch?: string
    }
  | {
      readonly kind: 'failed'
      readonly spec: DeferredWorktreeSpec
      readonly phase: DeferredWorktreePhase
      readonly message: string
      readonly resolvedBranch?: string
    }

/** One-shot completion notification emitted when a deferred creation succeeds. */
export interface DeferredWorktreeCompleted {
  readonly path: string
  readonly branch: string
  readonly created: boolean
  readonly fetchWarning?: string
  readonly excludeWarning?: string
  readonly copyWarning?: string
  readonly carryWarning?: string
  readonly postCreateCommandWarning?: string
  readonly trackPrUrl?: string
}

/** Snapshot / SSE payload pushed for a session's deferred worktree. */
export interface DeferredWorktreeSnapshot {
  readonly state: DeferredWorktreeState | null
  readonly completed?: DeferredWorktreeCompleted
}

/** POST deferred/arm request body. */
export interface ArmDeferredWorktreeBody {
  readonly sessionId: string
  readonly repoPath: string
  readonly branch: string
  readonly cutout?: boolean
  readonly name?: string
  readonly random?: boolean
  readonly carryChanges?: boolean
  readonly fetchBase?: boolean
  readonly pr?: DeferredPrCheckoutSpec
}

/** POST deferred/action request body. */
export interface DeferredWorktreeActionBody {
  readonly sessionId: string
  readonly action: 'cancel' | 'retry' | 'withdraw'
}

/** Supported code-hosting provider kinds for PR/MR checkout. */
export type PrProviderKind = 'github' | 'gitlab' | 'gitea' | 'gitee'

/** Machine-readable error codes emitted by PR/MR routes for localized UI handling. */
export type PrErrorCode =
  | 'no_remotes'
  | 'empty_input'
  | 'invalid_input'
  | 'unsupported_provider'
  | 'url_repo_mismatch'
  | 'remote_not_found'
  | 'provider_undetected'
  | 'occupied_by_main'
  | 'worktree_dirty'
  | 'worktree_diverged'
  | 'pr_ref_not_found'
  | 'pr_auth_failed'
  | 'pr_timeout'
  | 'pr_network_failed'

/** One Git remote classified for PR/MR resolution. */
export interface PrRemoteInfo {
  name: string
  url: string
  /** Classified provider kind (`github` or `gitlab`), or null when unrecognized. */
  provider: PrProviderKind | null
  host: string | null
  owner: string | null
  repo: string | null
}

/** One candidate PR/MR returned by optional host `ctx.forge` integration. */
export interface PrCandidateItem {
  provider: PrProviderKind
  host: string
  owner: string
  repo: string
  number: number
  url: string
  title: string
  author: string | null
  draft: boolean
  checksRollup: 'none' | 'pending' | 'success' | 'failure'
  reviewDecision: 'approved' | 'changes-requested' | 'review-required' | 'none'
  filter: 'review-requested' | 'authored' | 'involved'
  updatedAt: string
  remote: string
  localBranch: string
  existingWorktreePath?: string
}

/** POST pr-context request body. */
export interface PrContextBody {
  repoPath: string
  /** Optional explicit remote to scope optional Forge readiness & candidates. */
  remote?: string
}

/** POST pr-context response body. */
export interface PrContextResult {
  repoRoot: string
  repoName: string
  remotes: PrRemoteInfo[]
  defaultRemote: string | null
  forge: {
    available: boolean
    readiness: 'ready' | 'unauthenticated' | 'unavailable' | 'unsupported'
    signInCommand?: string
    message?: string
    /** True when the host `ctx.forge` service is ready but does not expose viewer PR list queries yet. */
    listUnsupported?: boolean
  }
  candidates: PrCandidateItem[]
}

/** POST pr-resolve request body. */
export interface PrResolveBody {
  repoPath: string
  /** Numeric ID (`42`, `#42`, `!42`) or full PR/MR web URL. */
  input: string
  remote?: string
  provider?: PrProviderKind
  /** Verify the target ref exists on the remote via `git ls-remote` (default: `true`). Pass `false` for items just picked from the live Forge candidate list. */
  verifyRemote?: boolean
}

/** POST pr-resolve response body. */
export interface PrResolveResult {
  provider: PrProviderKind
  number: number
  remote: string
  refSpec: string
  localBranch: string
  targetPath: string
  canonicalUrl: string | null
  existingWorktreePath?: string
  existingBranch?: boolean
  /** True when the main checkout itself currently holds `localBranch` (blocks linked worktree creation). */
  occupiedByMain?: boolean
  meta?: {
    title: string
    author: string | null
    state: 'open' | 'closed' | 'merged'
    draft: boolean
    headBranch: string
    baseBranch: string
  }
}

/** POST pr-checkout request body. */
export interface PrCheckoutBody {
  repoPath: string
  input: string
  remote?: string
  provider?: PrProviderKind
  /** When the PR's worktree already exists: reuse immediately, fast-forward/safe-sync when clean, or force-reset after confirmation. */
  ifExists?: 'reuse' | 'update' | 'reset'
}

/** POST pr-checkout response body. */
export interface PrCheckoutResult extends CreateWorktreeResult {
  branch: string
  provider: PrProviderKind
  number: number
  canonicalUrl: string | null
  updated?: boolean
  /** True when remote PR history was force-pushed and the clean local PR worktree had no local commits so it was safely synced. */
  forceUpdated?: boolean
  /** True when the user explicitly confirmed resetting a diverged local PR worktree to the latest remote PR tip. */
  reset?: boolean
  /** True when an existing local branch with diverged local commits was preserved as-is. */
  preservedLocalBranch?: boolean
}
