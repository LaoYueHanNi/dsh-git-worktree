/**
 * Browser-side fetch client for the plugin's host routes. Plain fetch against
 * same-origin paths; every failure resolves to `{ error }` so callers can
 * branch without try/catch.
 */

import type { PushBody, PushPlan, PushPreview, PushPreviewBody, PushResult, SyncEvent, SyncFrame } from '../wire.ts'
import { NDJSON_TYPE, ROUTE_PUSH, ROUTE_PUSH_PLAN, ROUTE_PUSH_PREVIEW } from '../wire.ts'
import { ROUTE_AUTHORS, ROUTE_HISTORY, ROUTE_COMMIT, type AuthorList, type AuthorsBody, type CommitHistory, type CommitDetail, type HistoryBody } from '../wire.ts'

/** Read-only history requests can be cancelled when the user browses another branch. */
async function graphRead<T>(url: string, body: unknown, signal: AbortSignal): Promise<Call<T>> {
  try {
    return await readEnvelope<T>(await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal, cache: 'no-store' }))
  } catch (cause) { return { ok: false, error: cause instanceof Error ? cause.message : String(cause) } }
}

export const fetchHistory = (body: HistoryBody, signal: AbortSignal): Promise<Call<CommitHistory>> => graphRead(ROUTE_HISTORY, body, signal)
export const fetchAuthors = (body: AuthorsBody, signal: AbortSignal): Promise<Call<AuthorList>> => graphRead(ROUTE_AUTHORS, body, signal)
export const fetchCommit = (repoPath: string, oid: string, signal: AbortSignal): Promise<Call<CommitDetail>> => graphRead(ROUTE_COMMIT, { repoPath, oid }, signal)
import type {
  ArmDeferredWorktreeBody, BranchIntegrateMode, BranchIntegrateResult, CheckoutFailureDetails, CommitCherryPickResult, CommitResetMode, CommitResetResult, CommitRevertResult, CreateBranchResult, CreateTagResult, CreateWorktreeResult, DeferredWorktreeActionBody, DeferredWorktreeSnapshot, DeleteBranchResult, DeleteRemoteBranchResult, EnsureDirectoryResult, FetchResult, GroupWorkspacesResult, HeadStatus, InitialCommitResult, InspectWorktreeResult, MergeCleanupResult, MergeCleanupStrategy, PathExistsResult, PrCheckoutBody, PrCheckoutResult, PrContextResult, PrResolveBody, PrResolveResult, PurgeDirectoryResult, RemoveWorktreeResult, RenameBranchResult, RepoStatus, RestoreBranchResult, RouteError, SetSessionDirectoryResult, SwitchResult, SwitchStrategy, UpdateAbortResult, UpdateBody, UpdateConflictSide, UpdateContinueResult, UpdateFailureDetails, UpdateInProgressOp, UpdateResolveResult, UpdateResult, WorktreesAllResult,
} from '../wire.ts'
import { ROUTE_BRANCH, ROUTE_BRANCH_DELETE, ROUTE_BRANCH_INTEGRATE, ROUTE_BRANCH_RENAME, ROUTE_BRANCH_RESTORE, ROUTE_COMMIT_CHERRY_PICK, ROUTE_COMMIT_RESET, ROUTE_COMMIT_REVERT, ROUTE_DEFERRED, ROUTE_DEFERRED_ACTION, ROUTE_DEFERRED_ARM, ROUTE_DEFERRED_EVENTS, ROUTE_ENSURE_DIRECTORY, ROUTE_EXISTS, ROUTE_FETCH, ROUTE_GROUP, ROUTE_HEAD, ROUTE_INITIAL_COMMIT, ROUTE_INSPECT, ROUTE_MERGE_CLEANUP, ROUTE_PR_CHECKOUT, ROUTE_PR_CONTEXT, ROUTE_PR_RESOLVE, ROUTE_PURGE, ROUTE_REMOTE_BRANCH_DELETE, ROUTE_REMOVE, ROUTE_SESSION_CWD, ROUTE_STATUS, ROUTE_SWITCH, ROUTE_TAG_CREATE, ROUTE_UPDATE, ROUTE_UPDATE_ABORT, ROUTE_UPDATE_CONTINUE, ROUTE_UPDATE_RESOLVE, ROUTE_WORKTREE, ROUTE_WORKTREES_ALL } from '../wire.ts'

/** One route call outcome: the parsed body, or the error envelope text (+ optional structured code). */
type Call<T> =
  | (T & { ok: true })
  | {
      ok: false
      error: string
      code?: string
      params?: Record<string, string | number>
      update?: UpdateFailureDetails
      checkout?: CheckoutFailureDetails
    }

/** POST one JSON body and parse the uniform envelope. */
async function post<T>(url: string, body: unknown): Promise<Call<T>> {
  return send<T>('POST', url, body)
}

/** Send one JSON body with any method and parse the uniform envelope. */
async function send<T>(method: string, url: string, body: unknown): Promise<Call<T>> {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return await readEnvelope<T>(response)
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/** Parse one whole-body JSON response into the uniform envelope. */
async function readEnvelope<T>(response: Response): Promise<Call<T>> {
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    // An empty or non-JSON body (e.g. a 404 from a host that has not
    // loaded this build yet): the status code is the whole message.
    return { ok: false, error: `HTTP ${String(response.status)}` }
  }
  if (!response.ok) {
    const error = payload as RouteError
    return {
      ok: false,
      error: error.error ?? `HTTP ${String(response.status)}`,
      ...(error.code === undefined ? {} : { code: error.code }),
      ...(error.params === undefined ? {} : { params: error.params }),
      ...(error.update === undefined ? {} : { update: error.update }),
      ...(error.checkout === undefined ? {} : { checkout: error.checkout }),
    }
  }
  return { ...(payload as T), ok: true }
}

/** Live side of a streamed call: progress events in, cancellation out. */
export interface LiveCall {
  /** Aborting closes the connection, which makes the host kill git. */
  signal?: AbortSignal
  /** Receives each progress event while the call runs. */
  onEvent?: (event: SyncEvent) => void
}

/** The text a stream cut short (host restart, dropped connection) reports. */
const STREAM_CUT = 'Connection closed before the operation finished'

/**
 * POST one JSON body to a streamed route (NDJSON of {@link SyncFrame}s) and
 * resolve with what the route would have answered in one piece, taken from
 * the closing `done` frame. A response that is not a stream — a body-level
 * 400, or a host build that predates streaming and answers plain JSON — is
 * read as the ordinary envelope, so both ends upgrade independently.
 * @param url - the streamed route.
 * @param body - JSON request body.
 * @param live - progress listener and cancellation signal.
 */
async function postStream<T>(url: string, body: unknown, live: LiveCall = {}): Promise<Call<T>> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...(live.signal === undefined ? {} : { signal: live.signal }),
    })
    if (response.body === null || !(response.headers.get('content-type') ?? '').includes(NDJSON_TYPE)) {
      return await readEnvelope<T>(response)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let pending = ''
    const closing: { frame?: Extract<SyncFrame, { type: 'done' }> } = {}
    const take = (line: string): void => {
      if (line.trim() === '') return
      let frame: SyncFrame
      try {
        frame = JSON.parse(line) as SyncFrame
      } catch {
        // A garbled line costs one progress tick, never the whole call.
        return
      }
      if (frame.type === 'done') closing.frame = frame
      else live.onEvent?.(frame)
    }
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      pending += decoder.decode(chunk.value, { stream: true })
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      lines.forEach(take)
    }
    take(pending + decoder.decode())
    const done = closing.frame
    if (done === undefined) return { ok: false, error: STREAM_CUT }
    if (done.status < 200 || done.status >= 300) {
      const error = done.body as Partial<RouteError> | undefined
      return {
        ok: false,
        error: error?.error ?? `HTTP ${String(done.status)}`,
        ...(error?.code === undefined ? {} : { code: error.code }),
        ...(error?.params === undefined ? {} : { params: error.params }),
        ...(error?.update === undefined ? {} : { update: error.update }),
      }
    }
    return { ...(done.body as T), ok: true }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * Repository status for one directory.
 * @param path - absolute workspace directory.
 */
export async function fetchStatus(path: string, sessionId?: string): Promise<Call<RepoStatus>> {
  try {
    const query = sessionId !== undefined && sessionId.length > 0
      ? `path=${encodeURIComponent(path)}&sessionId=${encodeURIComponent(sessionId)}`
      : `path=${encodeURIComponent(path)}`
    const response = await fetch(`${ROUTE_STATUS}?${query}`, { cache: 'no-store' })
    if (!response.ok) return { ok: false, error: `HTTP ${String(response.status)}` }
    return { ...(await response.json() as RepoStatus), ok: true }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * Checked-out branch of one directory (the HEAD file, not a full status).
 * @param path - absolute workspace directory.
 */
export async function fetchHead(path: string, signal?: AbortSignal): Promise<Call<HeadStatus>> {
  try {
    const response = await fetch(`${ROUTE_HEAD}?path=${encodeURIComponent(path)}`, {
      cache: 'no-store',
      ...(signal === undefined ? {} : { signal }),
    })
    if (!response.ok) return { ok: false, error: `HTTP ${String(response.status)}` }
    return { ...(await response.json() as HeadStatus), ok: true }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * Create or reuse the worktree for a branch.
 * @param repoPath - absolute directory inside the repository.
 * @param branch - branch display name.
 */
export function requestWorktree(
  repoPath: string,
  branch: string,
  options?: { readonly carryChanges?: boolean; readonly fetchBase?: boolean },
): Promise<Call<CreateWorktreeResult>> {
  return post<CreateWorktreeResult>(ROUTE_WORKTREE, {
    repoPath,
    branch,
    ...(options?.carryChanges === true ? { carryChanges: true } : {}),
    ...(options?.fetchBase === true ? { fetchBase: true } : {}),
  })
}

/**
 * Cut a NEW branch out of the current checkout and isolate it in a fresh
 * worktree (the current branch itself is occupied by the main worktree).
 * @param repoPath - absolute directory inside the repository.
 * @param branch - the current checkout's branch (or `HEAD` when detached).
 * @param name - explicit name for the new branch; omitted, the host
 * derives `<branch>-wt`, suffixing past taken names.
 */
export function requestWorktreeCutout(
  repoPath: string,
  branch: string,
  name?: string,
  options?: { readonly random?: boolean; readonly carryChanges?: boolean; readonly fetchBase?: boolean },
): Promise<Call<CreateWorktreeResult>> {
  const trimmed = name?.trim()
  return post<CreateWorktreeResult>(ROUTE_WORKTREE, {
    repoPath,
    branch,
    cutout: true,
    ...(trimmed !== undefined && trimmed !== '' ? { name: trimmed } : {}),
    ...(options?.random === true ? { random: true } : {}),
    ...(options?.carryChanges === true ? { carryChanges: true } : {}),
    ...(options?.fetchBase === true ? { fetchBase: true } : {}),
  })
}

/**
 * Create an explicit empty initial commit (`git commit --allow-empty -m "Initial commit"`)
 * in a freshly initialized (unborn HEAD) repository without adding or committing
 * any existing working-tree files.
 */
export function requestInitialCommit(repoPath: string): Promise<Call<InitialCommitResult>> {
  return post<InitialCommitResult>(ROUTE_INITIAL_COMMIT, { repoPath })
}

/**
 * Move a session's working directory to `path` via the host `workingDirectory` service.
 * @param sessionId - target session id.
 * @param path - absolute target directory (existing worktree).
 */
export function requestSetSessionDirectory(sessionId: string, path: string): Promise<Call<SetSessionDirectoryResult>> {
  return post<SetSessionDirectoryResult>(ROUTE_SESSION_CWD, { sessionId, path })
}

/** Build the SSE stream URL for one session's deferred worktree state. */
export function deferredWorktreeEventsUrl(sessionId: string): string {
  return `${ROUTE_DEFERRED_EVENTS}?sessionId=${encodeURIComponent(sessionId)}`
}

/** Read one session's current deferred worktree snapshot. */
export async function fetchDeferredWorktree(sessionId: string): Promise<Call<DeferredWorktreeSnapshot>> {
  try {
    const response = await fetch(`${ROUTE_DEFERRED}?sessionId=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
    return await readEnvelope<DeferredWorktreeSnapshot>(response)
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/** Arm a deferred worktree creation for a blank session. */
export function requestArmDeferredWorktree(body: ArmDeferredWorktreeBody): Promise<Call<DeferredWorktreeSnapshot>> {
  return post<DeferredWorktreeSnapshot>(ROUTE_DEFERRED_ARM, body)
}

/** Cancel, retry, or withdraw a deferred worktree on a session. */
export function requestDeferredWorktreeAction(
  sessionId: string,
  action: DeferredWorktreeActionBody['action'],
): Promise<Call<DeferredWorktreeSnapshot>> {
  return post<DeferredWorktreeSnapshot>(ROUTE_DEFERRED_ACTION, { sessionId, action })
}

/**
 * Switch the main checkout in place.
 * @param repoPath - absolute directory inside the main worktree.
 * @param branch - branch display name.
 * @param strategy - optional checkout strategy (`normal`, `smart`, `force`).
 */
export function requestSwitch(repoPath: string, branch: string, strategy?: SwitchStrategy): Promise<Call<SwitchResult>> {
  return post<SwitchResult>(ROUTE_SWITCH, {
    repoPath,
    branch,
    ...(strategy === undefined ? {} : { strategy }),
  })
}

/**
 * Merge another branch into the current checkout or rebase the current branch onto it.
 * @param repoPath - absolute directory inside the repository (workspace cwd).
 * @param branch - source branch display name (local or remote-tracking ref).
 * @param mode - `'merge'` or `'rebase'`.
 * @param autostash - automatically stash and reapply uncommitted local edits (`--autostash`).
 */
export function requestIntegrateBranch(
  repoPath: string,
  branch: string,
  mode: BranchIntegrateMode,
  autostash = false,
): Promise<Call<BranchIntegrateResult>> {
  return post<BranchIntegrateResult>(ROUTE_BRANCH_INTEGRATE, {
    repoPath,
    branch,
    mode,
    ...(autostash ? { autostash: true } : {}),
  })
}

/** Cherry-pick one commit onto the current checkout. */
export function requestCherryPickCommit(repoPath: string, oid: string): Promise<Call<CommitCherryPickResult>> {
  return post<CommitCherryPickResult>(ROUTE_COMMIT_CHERRY_PICK, { repoPath, oid })
}

/** Revert one commit on the current checkout (`--no-edit`). */
export function requestRevertCommit(repoPath: string, oid: string): Promise<Call<CommitRevertResult>> {
  return post<CommitRevertResult>(ROUTE_COMMIT_REVERT, { repoPath, oid })
}

/** Reset the current branch to a target commit (`soft` / `mixed` / `hard`). */
export function requestResetCommit(repoPath: string, oid: string, mode: CommitResetMode): Promise<Call<CommitResetResult>> {
  return post<CommitResetResult>(ROUTE_COMMIT_RESET, { repoPath, oid, mode })
}

/** Create a lightweight or annotated tag on a target commit. */
export function requestCreateTag(repoPath: string, name: string, oid: string, message?: string): Promise<Call<CreateTagResult>> {
  const trimmed = message?.trim()
  return post<CreateTagResult>(ROUTE_TAG_CREATE, {
    repoPath,
    name,
    oid,
    ...(trimmed !== undefined && trimmed !== '' ? { message: trimmed } : {}),
  })
}

/**
 * Create a NEW branch. Without `from`: cut from the directory's current
 * checkout and switch to it in place (the original in-place shape). With
 * `from` (a local branch or remote-tracking ref): created AT that start
 * point — left unchecked-out by default (the row menu's 新建), or checked
 * out here too with `checkout` (the row menu's 新建并检出).
 * @param repoPath - absolute directory inside the repository.
 * @param name - user-typed new branch name (validated client-side already).
 * @param from - optional start point; absent keeps the in-place semantics.
 * @param checkout - with `from`, also check the new branch out here.
 */
export function requestCreateBranch(repoPath: string, name: string, from?: string, checkout?: boolean): Promise<Call<CreateBranchResult>> {
  if (from === undefined) return post<CreateBranchResult>(ROUTE_BRANCH, { repoPath, name })
  return post<CreateBranchResult>(ROUTE_BRANCH, { repoPath, name, from, ...(checkout === true ? { checkout: true } : {}) })
}

/**
 * Rename a LOCAL branch (`git branch -m`); repository-wide, worktree HEADs
 * follow.
 * @param repoPath - absolute directory inside the repository.
 * @param name - branch to rename.
 * @param newName - user-typed new name (validated client-side already).
 */
export function requestRenameBranch(repoPath: string, name: string, newName: string): Promise<Call<RenameBranchResult>> {
  return post<RenameBranchResult>(ROUTE_BRANCH_RENAME, { repoPath, name, newName })
}

/**
 * Delete a LOCAL branch (`git branch -d` by default, or `-D` when `force: true`
 * is explicitly confirmed after an unmerged warning).
 * @param repoPath - absolute directory inside the repository.
 * @param name - branch to delete.
 * @param force - pass `true` after explicit user confirmation to force-delete.
 */
export function requestDeleteBranch(repoPath: string, name: string, force = false): Promise<Call<DeleteBranchResult>> {
  return post<DeleteBranchResult>(ROUTE_BRANCH_DELETE, {
    repoPath,
    name,
    ...(force ? { force: true } : {}),
  })
}

/**
 * Delete a branch on its remote repository (`git push --delete`).
 * @param repoPath - absolute directory inside the repository.
 * @param branch - full remote-tracking branch name (`<remote>/<branch>`).
 */
export function requestDeleteRemoteBranch(repoPath: string, branch: string): Promise<Call<DeleteRemoteBranchResult>> {
  return post<DeleteRemoteBranchResult>(ROUTE_REMOTE_BRANCH_DELETE, { repoPath, branch })
}

/**
 * Restore a previously deleted local branch at a recorded tip OID.
 */
export function requestRestoreBranch(repoPath: string, name: string, oid: string): Promise<Call<RestoreBranchResult>> {
  return post<RestoreBranchResult>(ROUTE_BRANCH_RESTORE, { repoPath, name, oid })
}

/**
 * Merge a linked worktree branch into the current checkout (`ff-only`, `merge`,
 * or `squash`), then remove the worktree and delete its local branch.
 */
export function requestMergeCleanupWorktree(
  repoPath: string,
  worktreePath: string,
  branch: string,
  options?: { readonly strategy?: MergeCleanupStrategy; readonly commitMessage?: string },
): Promise<Call<MergeCleanupResult>> {
  const trimmedMsg = options?.commitMessage?.trim()
  return post<MergeCleanupResult>(ROUTE_MERGE_CLEANUP, {
    repoPath,
    worktreePath,
    branch,
    ...(options?.strategy === undefined ? {} : { strategy: options.strategy }),
    ...(trimmedMsg !== undefined && trimmedMsg !== '' ? { commitMessage: trimmedMsg } : {}),
  })
}

/**
 * Sync remote-tracking refs (fetch every remote + prune) for the repository.
 * @param repoPath - absolute directory inside the repository.
 * @param live - progress listener and cancellation signal.
 */
export function requestFetch(repoPath: string, live?: LiveCall): Promise<Call<FetchResult>> {
  return postStream<FetchResult>(ROUTE_FETCH, { repoPath }, live)
}

/**
 * Update the CURRENT checkout: fetch every remote (unless `skipFetch`), then
 * sync the checked-out branch to its upstream using the requested strategy.
 * @param repoPath - absolute directory whose checked-out branch is updated.
 * @param live - progress listener and cancellation signal.
 * @param options - optional strategy (`merge`, `rebase`, `reset-hard`), `skipFetch`, and `autostash`.
 */
export function requestUpdate(
  repoPath: string,
  live?: LiveCall,
  options?: Omit<UpdateBody, 'repoPath'>,
): Promise<Call<UpdateResult>> {
  const body: UpdateBody = {
    repoPath,
    ...(options?.strategy === undefined ? {} : { strategy: options.strategy }),
    ...(options?.skipFetch === true ? { skipFetch: true } : {}),
    ...(options?.autostash === true ? { autostash: true } : {}),
  }
  return postStream<UpdateResult>(ROUTE_UPDATE, body, live)
}

/**
 * Abort an in-progress merge or rebase in the queried checkout.
 * @param repoPath - absolute directory holding the in-progress operation.
 * @param operation - optional operation hint (`merge` or `rebase`).
 */
export function requestUpdateAbort(
  repoPath: string,
  operation?: UpdateInProgressOp,
): Promise<Call<UpdateAbortResult>> {
  return post<UpdateAbortResult>(ROUTE_UPDATE_ABORT, {
    repoPath,
    ...(operation === undefined ? {} : { operation }),
  })
}

/**
 * Resolve selected conflicted files by accepting local (`ours`, Yours) or
 * incoming remote (`theirs`, Theirs) versions and staging them.
 * @param repoPath - absolute directory holding the conflicts.
 * @param files - repo-relative conflicted file paths.
 * @param side - `ours` (local/Yours) or `theirs` (incoming/Theirs).
 */
export function requestUpdateResolve(
  repoPath: string,
  files: readonly string[],
  side: UpdateConflictSide,
): Promise<Call<UpdateResolveResult>> {
  return post<UpdateResolveResult>(ROUTE_UPDATE_RESOLVE, {
    repoPath,
    files: [...files],
    side,
  })
}

/**
 * Complete an in-progress merge or rebase after all conflicts are resolved.
 * @param repoPath - absolute directory holding the resolved merge/rebase.
 * @param operation - optional operation hint (`merge` or `rebase`).
 */
export function requestUpdateContinue(
  repoPath: string,
  operation?: UpdateInProgressOp,
): Promise<Call<UpdateContinueResult>> {
  return post<UpdateContinueResult>(ROUTE_UPDATE_CONTINUE, {
    repoPath,
    ...(operation === undefined ? {} : { operation }),
  })
}

export function requestPushPlan(repoPath: string, branch: string): Promise<Call<PushPlan>> {
  return post<PushPlan>(ROUTE_PUSH_PLAN, { repoPath, branch })
}

export function requestPushPreview(body: PushPreviewBody): Promise<Call<PushPreview>> {
  return post<PushPreview>(ROUTE_PUSH_PREVIEW, body)
}

/**
 * Push one branch: streamed, so a long upload reports git's progress and can
 * be cancelled by aborting.
 * @param body - what to push and where.
 * @param live - progress listener and cancellation signal.
 */
export function requestPush(body: PushBody, live?: LiveCall): Promise<Call<PushResult>> {
  return postStream<PushResult>(ROUTE_PUSH, body, live)
}

/**
 * Git belonging facts for a batch of workspace directories; a path outside
 * any git repository answers null, a failed route call answers the error
 * envelope (the sidebar then renders flat, its degrade shape).
 * @param paths - absolute workspace directories to probe.
 */
export async function requestGroupWorktrees(paths: readonly string[]): Promise<Call<GroupWorkspacesResult>> {
  return post<GroupWorkspacesResult>(ROUTE_GROUP, { paths })
}

/**
 * Pre-delete facts for one worktree directory: the uncommitted-file count
 * (lost with the folder) and the branch's ahead count (kept).
 * @param path - absolute worktree directory.
 */
export function requestInspectWorktree(
  path: string,
  options?: {
    readonly includeMerged?: boolean
    readonly includeMergePreview?: boolean
    readonly targetPath?: string
  },
): Promise<Call<InspectWorktreeResult>> {
  return post<InspectWorktreeResult>(ROUTE_INSPECT, {
    path,
    ...(options?.includeMerged === true ? { includeMerged: true } : {}),
    ...(options?.includeMergePreview === true ? { includeMergePreview: true } : {}),
    ...(options?.targetPath === undefined ? {} : { targetPath: options.targetPath }),
  })
}

/**
 * Remove one linked worktree (git registration + folder). `force` rides
 * `--force` past uncommitted changes the confirm dialog already showed.
 * @param path - absolute worktree directory to delete.
 * @param force - delete past uncommitted changes.
 */
export function requestRemoveWorktree(path: string, force: boolean): Promise<Call<RemoveWorktreeResult>> {
  return post<RemoveWorktreeResult>(ROUTE_REMOVE, { path, force })
}

/**
 * Batch directory-existence probe (true = exists AND is a directory). The
 * sidebar gates register-as-workspace on this so a missing folder never
 * reaches the DSH workspace API.
 * @param paths - absolute directories to probe.
 */
export function requestPathExists(paths: readonly string[]): Promise<Call<PathExistsResult>> {
  return post<PathExistsResult>(ROUTE_EXISTS, { paths })
}

/**
 * Recreate a missing worktree storage slot (`mkdir -p`). The host gates this
 * to paths directly inside one of the plugin's storage locations; historical
 * sessions reattach automatically once the directory is back.
 * @param path - the missing slot directory (absolute).
 */
export function requestEnsureDirectory(path: string): Promise<Call<EnsureDirectoryResult>> {
  return post<EnsureDirectoryResult>(ROUTE_ENSURE_DIRECTORY, { path })
}

/**
 * Scan both worktree storage locations: the legacy central root and every
 * repository's `.dsh/gitworktree` derived from the workspace paths. Orphan/
 * foreign folders answer null facts — the manager dialog shows them as
 * unrecognized.
 * @param workspaces - absolute directories of the registered workspaces
 * (drives the project-internal half); absent scans only the legacy root.
 */
export function requestWorktreesAll(workspaces?: readonly string[]): Promise<Call<WorktreesAllResult>> {
  return post<WorktreesAllResult>(ROUTE_WORKTREES_ALL, { ...(workspaces === undefined || workspaces.length === 0 ? {} : { workspaces: [...workspaces] }) })
}

/**
 * Delete a NON-git directory sitting directly inside one of the plugin's
 * storage locations (an orphaned leftover whose .git is already gone). The
 * host triple-gates this: slot boundary, real directory, no git identity —
 * anything git still recognizes must go through requestRemoveWorktree
 * instead.
 * @param path - the leftover directory (absolute).
 */
export function requestPurgeDirectory(path: string): Promise<Call<PurgeDirectoryResult>> {
  return post<PurgeDirectoryResult>(ROUTE_PURGE, { path })
}

/**
 * Probe remotes, optional host `ctx.forge` readiness, and open PR/MR candidates for a repository.
 * @param repoPath - absolute directory inside the repository.
 * @param signalOrOptions - optional cancellation signal or `{ remote, signal }`.
 */
export async function requestPrContext(
  repoPath: string,
  signalOrOptions?: AbortSignal | { readonly remote?: string; readonly signal?: AbortSignal },
): Promise<Call<PrContextResult>> {
  const signal = signalOrOptions instanceof AbortSignal ? signalOrOptions : signalOrOptions?.signal
  const remote = signalOrOptions instanceof AbortSignal ? undefined : signalOrOptions?.remote
  try {
    const response = await fetch(ROUTE_PR_CONTEXT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ repoPath, ...(remote === undefined || remote === '' ? {} : { remote }) }),
      cache: 'no-store',
      ...(signal === undefined ? {} : { signal }),
    })
    return await readEnvelope<PrContextResult>(response)
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * Resolve and validate a PR/MR ID or URL against repository remotes.
 * @param body - repoPath, input, and optional remote/provider overrides.
 * @param signal - optional cancellation signal.
 */
export async function requestPrResolve(body: PrResolveBody, signal?: AbortSignal): Promise<Call<PrResolveResult>> {
  try {
    const response = await fetch(ROUTE_PR_RESOLVE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      ...(signal === undefined ? {} : { signal }),
    })
    return await readEnvelope<PrResolveResult>(response)
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * Stream PR/MR fetch + isolated worktree creation (or safe reuse/update).
 * @param body - checkout request payload.
 * @param live - progress listener and cancellation signal.
 */
export function requestPrCheckout(body: PrCheckoutBody, live?: LiveCall): Promise<Call<PrCheckoutResult>> {
  return postStream<PrCheckoutResult>(ROUTE_PR_CHECKOUT, body, live)
}
