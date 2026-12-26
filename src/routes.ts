/**
 * Route logic as pure functions: query/body in, status+body out. The HTTP
 * shell (index.ts) owns req/res mechanics; everything testable lives here.
 */

import { basename, dirname, join, resolve } from 'node:path'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { runPostCreateCopy, type CopyFilesSeams } from './copy-files.js'
import { abortUpdate, addWorktree, addWorktreeAtCommit, addWorktreeCutout, appendWorktreeExclude, CancelledError, carryUncommittedChanges, CheckoutDirtyError, cherryPickCommit, continueUpdate, countBranchAheadOfHead, createBranch, createInitialEmptyCommit, createTag, cutoutBranchName, deleteBranchWithOid, deleteRemoteBranch, fetchAll, fetchBaseBranchRef, fetchRefToTip, fsDirExists, fsExcludeSeams, GitError, inspectMergePreview, inspectWorktree, integrateBranch, isAbsoluteDir, isBranchMergedIntoHead, listRemotes, mergeBranchForCleanup, prepareFetchedBase, probeRemoteRef, probeRepo, probeWorkspaceGit, randomCutoutBranchName, readWorktreePrSha, removeWorktree, renameBranch, resetBranchToCommit, resolveBaseRemoteTarget, resolveBranch, resolveUpdateConflicts, restoreBranch, revertCommit, runPostCreateCommand, switchBranchWithStrategy, updateBranch, updateCleanWorktreeToCommit, UpdateRecoveryError, writeWorktreeBaseBranch, writeWorktreePrSha, type DirExists, type ExcludeSeams, type Exec, type LiveRun } from './git.js'
import { readCheckedOutBranch } from './head.js'
import { HistoryCancelledError, invalidateAuthorCache, readAuthors, readHistory, readCommit } from './history.js'
import { classifyRemotes, fetchPrMeta, formatPrBaseLabel, loadPrContext, PrResolutionError, resolvePrTarget, resolveRemoteCommitWebTarget, type ForgeServiceLike } from './pr.js'
import type { AuthorList, AuthorsBody, HistoryBody, CommitBody, CommitHistory, CommitDetail, PrCheckoutBody, PrCheckoutResult, PrContextBody, PrContextResult, PrErrorCode, PrResolveBody, PrResolveResult } from './wire.js'
import { openPush, previewPush, pushBranch } from './push.js'
import { isAbsoluteConfigPath, sanitizeBranchDir } from './normalize.js'
import { createProgressReader } from './progress.js'
import { resolveRootDir } from './settings.js'
import type {
  ArmDeferredWorktreeBody, BranchIntegrateBody, BranchIntegrateMode, BranchIntegrateResult, CommitCherryPickBody, CommitCherryPickResult, CommitResetBody, CommitResetMode, CommitResetResult, CommitRevertBody, CommitRevertResult, CreateBranchBody, CreateBranchResult, CreateTagBody, CreateTagResult, CreateWorktreeBody, CreateWorktreeResult, DeferredPrCheckoutSpec, DeferredWorktreeActionBody, DeferredWorktreePhase, DeferredWorktreeSnapshot, DeferredWorktreeSpec, DeleteBranchBody, DeleteBranchResult, DeleteRemoteBranchBody, DeleteRemoteBranchResult, EnsureDirectoryBody, EnsureDirectoryResult, FetchBody, FetchResult, GroupWorkspacesResult, HeadStatus, InitialCommitBody, InitialCommitResult, InspectWorktreeBody, InspectWorktreeResult, MergeCleanupBody, MergeCleanupResult, MergeCleanupStrategy, PathExistsResult, PushBody, PushPlan, PushPreview, PushPreviewBody, PushResult, PushPlanBody, PurgeDirectoryBody, PurgeDirectoryResult, RemoveWorktreeBody, RemoveWorktreeResult, RenameBranchBody, RenameBranchResult, RepoStatus, RestoreBranchBody, RestoreBranchResult, RouteError, SetSessionDirectoryBody, SetSessionDirectoryResult, SwitchBody, SwitchResult, SwitchStrategy, SyncEvent, UpdateAbortBody, UpdateAbortResult, UpdateBody, UpdateConflictSide, UpdateContinueBody, UpdateContinueResult, UpdateInProgressOp, UpdateResolveBody, UpdateResolveResult, UpdateResult, UpdateStrategy, WorktreesAllResult,
} from './wire.js'
import type { DeferredCreateOutcome, DeferredWorktreeCoordinator } from './deferred-worktree.js'

/** Everything the handlers need from the host half. */
export interface RouteDeps {
  exec: Exec
  /** The settings-resolved rootDir (absent/blank = the default location). */
  sectionRootDir: () => string | undefined
  /** Whether a worktree creation syncs the remotes first (absent = off). */
  sectionFetchBeforeCreate: () => boolean | undefined
  /** Post-create configuration files to copy when .worktreeinclude is absent. */
  sectionPostCreateCopyFiles?: () => string[] | undefined
  /** Optional user-configured global shell command run after creating a fresh worktree. */
  sectionPostCreateCommand?: () => string | undefined
  /** Seam for running `postCreateCommand` (tests substitute). */
  runPostCreateCommand?: (command: string | undefined, worktreePath: string) => Promise<string | undefined>
  /** Whether `/worktrees-all` and `/purge` also cover official `<repo>/.agents/worktrees`. */
  sectionManageOfficialWorktrees?: () => boolean | undefined
  /** Optional host `ctx.forge` service bridge when forge-bundle is enabled. */
  forge?: () => ForgeServiceLike | undefined
  /** User home directory seam. */
  home: () => string
  /** `$DSH_HOME` environment value seam. */
  envHome: () => string | undefined
  /** Worktree-registration existence seam (tests substitute). */
  dirExists?: DirExists
  /** Local-ignore write seams (tests substitute). */
  excludeSeams?: ExcludeSeams
  /** Post-create file copy seams (tests substitute). */
  copyFilesSeams?: CopyFilesSeams
  /** Directory probe seam over fs.stat (true = exists AND is a directory);
   * tests substitute. */
  statDirectory?: (path: string) => Promise<boolean>
  /** Recursive mkdir seam (fs.mkdir recursive); tests substitute. */
  mkdirRecursive?: (path: string) => Promise<void>
  /** One-level directory listing seam (fs.readdir with dirents); tests
   * substitute. */
  listDir?: (path: string) => Promise<string[]>
  /** Recursive force rm seam (fs.rm with retries); tests substitute. */
  rmRecursive?: (path: string) => Promise<void>
  /** Move a live session's working directory via host `agents` + `workingDirectory` services. */
  setSessionDirectory?: (sessionId: string, path: string) => Promise<string>
  /** Deferred worktree creation coordinator (available when host supports workingDirectory). */
  deferredWorktrees?: DeferredWorktreeCoordinator
  /** Deterministic 4-hex generator seam for random cutout branch tests. */
  randomHex?: () => string
  /** Host probe for Windows linked-worktree sessions under a restricted sandbox. */
  isSandboxGitWriteRestricted?: (sessionId: string) => boolean
}

/** Real fs-backed one-level directory listing (names only). Plain FILES are
 * filtered out — the storage root can carry strays (a legacy settings.json
 * was seen in the wild), and the scan lists worktree SLOTS, not entries. */
export async function fsListDir(path: string): Promise<string[]> {
  try {
    const dirents = await readdir(path, { withFileTypes: true })
    return dirents.filter(entry => entry.isDirectory()).map(entry => entry.name)
  } catch {
    // A missing storage root is the "no worktrees yet" answer, not an error.
    return []
  }
}

/** Real fs-backed directory probe: exists and is a directory. */
export async function fsStatDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/** Real fs-backed recursive mkdir. */
export async function fsMkdirRecursive(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}

/** One route outcome: HTTP status plus the JSON body. */
export interface RouteOutcome {
  status: number
  body: AuthorList | CommitHistory | CommitDetail | PushPlan | PushPreview | PushResult | RepoStatus | HeadStatus | CreateWorktreeResult | SwitchResult | CreateBranchResult | InitialCommitResult | DeleteRemoteBranchResult | BranchIntegrateResult | CommitCherryPickResult | CommitRevertResult | CommitResetResult | CreateTagResult | FetchResult | UpdateResult | UpdateAbortResult | UpdateResolveResult | UpdateContinueResult | GroupWorkspacesResult | InspectWorktreeResult | RemoveWorktreeResult | PathExistsResult | EnsureDirectoryResult | WorktreesAllResult | PurgeDirectoryResult | SetSessionDirectoryResult | DeferredWorktreeSnapshot | PrContextResult | PrResolveResult | PrCheckoutResult | { ok: true } | RouteError
}

/** Uniform failure envelope. */
function fail(status: number, error: string): RouteOutcome {
  return { status, body: { error } }
}

/** Upper bound on distinct paths one /group request may probe. */
const GROUP_PATHS_LIMIT = 256

/** Probes per in-flight batch — polite on Windows, where each git call is a
 * process spawn. The probe itself is a single `rev-parse` per directory, so
 * the batch can ride wider than the old three-spawn shape without stacking
 * an unreasonable number of concurrent git processes. */
const GROUP_BATCH_SIZE = 16

/** Upper bound on children one /worktrees-all scan probes. The storage root
 * is this plugin's own slot directory, so a healthy one stays far below;
 * the cap exists so a root pointed at something enormous (a misconfigured
 * rootDir, a home directory) cannot turn one dialog open into thousands of
 * git spawns. Past it the scan answers its first slice plus `truncated`. */
const SCAN_CHILDREN_LIMIT = 512

/**
 * POST /group — git belonging facts for a batch of workspace directories.
 * Deduplicates, validates, probes in bounded batches, and answers 200 with
 * per-path facts (null for non-repositories); a repository-wide git failure
 * is a per-path null, never a 500 — the sidebar must degrade to flat, not
 * error out.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ paths }`.
 */
export async function handleGroupWorktrees(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'request body must be a JSON object')
  const paths = (body as Record<string, unknown>).paths
  if (!Array.isArray(paths)) return fail(400, 'body key "paths" must be an array of absolute directories')
  const unknownKeys = Object.keys(body as Record<string, unknown>).filter(key => key !== 'paths')
  if (unknownKeys.length > 0) return fail(400, `unknown body key "${unknownKeys[0]}"`)
  const distinct: string[] = []
  for (const candidate of paths) {
    if (typeof candidate !== 'string' || !isAbsoluteDir(candidate)) return fail(400, 'body key "paths" must be an array of absolute directories')
    if (!distinct.includes(candidate)) distinct.push(candidate)
  }
  if (distinct.length > GROUP_PATHS_LIMIT) return fail(400, `body key "paths" accepts at most ${String(GROUP_PATHS_LIMIT)} distinct directories`)

  const facts: Record<string, GroupWorkspacesResult['facts'][string]> = {}
  for (let start = 0; start < distinct.length; start += GROUP_BATCH_SIZE) {
    const batch = distinct.slice(start, start + GROUP_BATCH_SIZE)
    const probed = await Promise.all(batch.map(async (path) => {
      // A probe never throws here by contract (gitMaybe folds non-zero exits),
      // but a defensive catch keeps ONE bad path from sinking the batch.
      try {
        return [path, await probeWorkspaceGit(deps.exec, path) ?? null] as const
      } catch {
        return [path, null] as const
      }
    }))
    for (const [path, value] of probed) facts[path] = value
  }
  return { status: 200, body: { facts } }
}

/** The project-internal layout directory name every repository uses. */
const PROJECT_LAYOUT_DIR = join('.dsh', 'gitworktree')

/** The official DSH worktree layout directory inside a repository. */
const OFFICIAL_LAYOUT_DIR = join('.agents', 'worktrees')

/**
 * Whether `canonical` sits DIRECTLY inside a `<repo>/.dsh/gitworktree`
 * layout root whose repository actually exists on disk. The layout names its
 * own owner (two levels up must hold a `.git`), so no workspace list is
 * needed to gate the plugin's territory — a plain fs probe decides.
 */
function insideProjectLayout(canonical: string, dirExists: DirExists): boolean {
  const layout = dirname(canonical)
  if (basename(layout) !== 'gitworktree') return false
  const dsh = dirname(layout)
  if (basename(dsh) !== '.dsh') return false
  return dirExists(join(dirname(dsh), '.git'))
}

/** Whether `canonical` sits DIRECTLY inside a `<repo>/.agents/worktrees` directory. */
function insideOfficialLayout(canonical: string, dirExists: DirExists): boolean {
  const layout = dirname(canonical)
  if (basename(layout) !== 'worktrees') return false
  const agents = dirname(layout)
  if (basename(agents) !== '.agents') return false
  return dirExists(join(dirname(agents), '.git'))
}

/**
 * POST /worktrees-all — git facts for every DIRECT child directory of the two
 * storage locations the plugin has ever used, merged:
 *
 * - legacy: the resolved central storage root (today a read-only historical
 *   location — existing worktrees stay put, `rootDir` still resolves it);
 * - project: `<repo>/.dsh/gitworktree` under every DISTINCT repository root
 *   derived from the caller's registered workspace paths (the current
 *   layout — its path prefix is what the workspace tree nests under).
 *
 * The management dialog's data source (and, through it, the lazy prune's):
 * one scan answers for all repositories at once, orphan directories included
 * (a child that probes as no git repository comes back with null facts
 * rather than being dropped — the dialog shows it as unrecognized). Missing
 * locations answer their half as an empty list; per-child probe failures
 * degrade to null facts, never a 500 — the dialog must render, not error
 * out. Each location that holds more than {@link SCAN_CHILDREN_LIMIT}
 * children answers its first slice, and any truncation marks the whole
 * response `truncated`, so a misconfigured location cannot turn one dialog
 * open into thousands of git spawns.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ workspaces? }`.
 */
export async function handleWorktreesAll(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'request body must be a JSON object')
  const workspacesRaw = (body as Record<string, unknown>).workspaces ?? []
  if (!Array.isArray(workspacesRaw)) return fail(400, 'body key "workspaces" must be an array of absolute directories')
  const unknownKeys = Object.keys(body as Record<string, unknown>).filter(key => key !== 'workspaces')
  if (unknownKeys.length > 0) return fail(400, `unknown body key "${unknownKeys[0]}"`)
  const workspaces: string[] = []
  for (const candidate of workspacesRaw) {
    if (typeof candidate !== 'string' || !isAbsoluteDir(candidate)) return fail(400, 'body key "workspaces" must be an array of absolute directories')
    if (!workspaces.includes(candidate)) workspaces.push(candidate)
  }
  if (workspaces.length > GROUP_PATHS_LIMIT) return fail(400, `body key "workspaces" accepts at most ${String(GROUP_PATHS_LIMIT)} distinct directories`)

  const listDir = deps.listDir ?? fsListDir
  const facts: WorktreesAllResult['worktrees'] = []
  let truncated = false
  const scanLocation = async (root: string, source: 'legacy' | 'project' | 'official'): Promise<void> => {
    const listed = await listDir(root)
    if (listed.length > SCAN_CHILDREN_LIMIT) {
      truncated = true
      listed.length = SCAN_CHILDREN_LIMIT
    }
    for (let start = 0; start < listed.length; start += GROUP_BATCH_SIZE) {
      const batch = listed.slice(start, start + GROUP_BATCH_SIZE)
      const probed = await Promise.all(batch.map(async (child) => {
        const path = join(root, child)
        try {
          const gitFacts = await probeWorkspaceGit(deps.exec, path)
          return gitFacts === undefined
            ? { path, repoName: null, branch: null, source }
            : {
                path,
                repoRoot: gitFacts.repoRoot,
                repoName: gitFacts.repoName,
                branch: gitFacts.branch,
                source,
                ...(gitFacts.inProgressOp === undefined ? {} : { inProgressOp: gitFacts.inProgressOp }),
              }
        } catch {
          return { path, repoName: null, branch: null, source }
        }
      }))
      facts.push(...probed)
    }
  }

  const legacyRoot = resolveRootDir(deps.sectionRootDir(), deps.home(), deps.envHome())
  await scanLocation(legacyRoot, 'legacy')
  const statDirectory = deps.statDirectory ?? fsStatDirectory
  const legacyRootExists = await statDirectory(legacyRoot)

  // Project half: one belonging probe per DISTINCT workspace path (bounded
  // batches, same as /group), then one scan per DISTINCT repository root.
  const repoRoots = new Set<string>()
  for (let start = 0; start < workspaces.length; start += GROUP_BATCH_SIZE) {
    const batch = workspaces.slice(start, start + GROUP_BATCH_SIZE)
    const probed = await Promise.all(batch.map(async (path) => {
      try {
        return await probeWorkspaceGit(deps.exec, path)
      } catch {
        return undefined
      }
    }))
    for (const workspaceFacts of probed) {
      if (workspaceFacts !== undefined) repoRoots.add(workspaceFacts.repoRoot)
    }
  }
  const includeOfficial = deps.sectionManageOfficialWorktrees?.() === true
  for (const repoRoot of repoRoots) {
    await scanLocation(join(repoRoot, PROJECT_LAYOUT_DIR), 'project')
    if (includeOfficial) {
      await scanLocation(join(repoRoot, OFFICIAL_LAYOUT_DIR), 'official')
    }
  }

  return { status: 200, body: { worktrees: facts, legacyRoot, legacyRootExists, ...truncated ? { truncated } : {} } }
}

/** Real fs-backed recursive force rm (Windows file-lock retries included). */
export async function fsRmRecursive(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
}

/** Create the layout root through the deps seam (tests substitute a no-op). */
function mkdirSlot(deps: RouteDeps, layoutRoot: string): Promise<void> {
  const mkdirRecursive = deps.mkdirRecursive ?? fsMkdirRecursive
  return mkdirRecursive(layoutRoot)
}

/**
 * POST /purge — delete a NON-git directory sitting DIRECTLY inside one of the
 * plugin's two storage layouts: the legacy central root or a repository's
 * `.dsh/gitworktree`. The orphaned leftover a half-failed `worktree remove`
 * can leave behind (git registration and the .git file already gone,
 * contents stranded on disk). Triple-gated: one level below a storage
 * location (resolved forms, same slot boundary as /ensure-directory), a real
 * directory, and NOT a git repository — anything git still recognizes must
 * go through /remove, where the removal carries the session-archive and
 * unregistration half. Deletion is a plain recursive force rm.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ path }`.
 */
export async function handlePurgeDirectory(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<PurgeDirectoryBody>(body, ['path'])
  if (isOutcome(parsed)) return parsed
  const { path } = parsed
  if (!isAbsoluteDir(path)) return fail(400, '"path" must be an absolute directory')
  const configured = deps.sectionRootDir()?.trim()
  if (configured !== undefined && configured !== '' && !isAbsoluteConfigPath(configured)) {
    return fail(400, `configured rootDir "${String(deps.sectionRootDir())}" is not an absolute path`)
  }
  const rootDir = resolveRootDir(deps.sectionRootDir(), deps.home(), deps.envHome())
  const canonical = resolve(path)
  const allowOfficialPurge = deps.sectionManageOfficialWorktrees?.() === true
  const dirExists = deps.dirExists ?? fsDirExists
  if (
    dirname(canonical) !== resolve(rootDir)
    && !insideProjectLayout(canonical, dirExists)
    && !(allowOfficialPurge && insideOfficialLayout(canonical, dirExists))
  ) {
    return fail(400, `"${canonical}" is outside the plugin's worktree storage locations`)
  }
  const statDirectory = deps.statDirectory ?? fsStatDirectory
  if (!(await statDirectory(canonical))) {
    return fail(400, `"${canonical}" is not a directory`)
  }
  const gitFacts = await probeWorkspaceGit(deps.exec, canonical)
  if (gitFacts !== undefined) {
    return fail(400, `"${canonical}" is a git repository; remove it as a worktree instead`)
  }
  const rmRecursive = deps.rmRecursive ?? fsRmRecursive
  try {
    await rmRecursive(canonical)
    return { status: 200, body: { path: canonical, removed: true } }
  } catch (error) {
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/** GitError to outcome: usage-shaped failures are 400, the rest 500. */
function gitFailure(error: GitError): RouteOutcome {
  const usage = error.stderr.includes('usage:')
    || error.stderr.includes('fatal: invalid')
    // A user-typed branch name git refuses (`'bad..name' is not a valid
    // branch name`) is caller misuse, not a host fault — the client
    // pre-flights the same rules, this is the backstop.
    || error.stderr.includes('not a valid branch name')
    // A name or storage folder that already exists is caller misuse too
    // (a stale worktree folder survives its branch's deletion): the client
    // pre-flights branch duplicates, this is the backstop.
    || error.stderr.includes('already exists')
    // Diverged/branchless states an update cannot fast-forward through are
    // the user's repo state, not host faults: no upstream to merge, a
    // detached HEAD, or local commits `--ff-only` must not paper over.
    || error.stderr.includes('Not possible to fast-forward')
    || error.stderr.includes('no tracking information')
    || error.stderr.includes("unknown revision")
    // A display name that resolves to no branch at all (a stale row the
    // menu no longer shows) is caller-side state, not a host fault. The
    // failure is the SYNTHETIC GitError from git.ts (`branch "x" not
    // found`), so match its `branch "` shape — git's own "not found"
    // texts (a remote that vanished mid-fetch: `Repository '...' not
    // found`) carry no quoted branch and stay 500 host faults.
    || error.stderr.includes('branch "')
    // Deletion refusals from `git branch -d` are the user's repo state the
    // same way: unmerged commits (the safe delete's whole point) and a
    // branch checked out in some worktree.
    || error.stderr.includes('is not fully merged')
    || error.stderr.includes('Cannot delete branch')
    // Removal refusals from git.ts are caller-side state the same way: the
    // main worktree (git refuses it too, but the route answers a clean 400
    // before ever spawning git) and a path the repository never registered
    // (a stale sidebar row racing a terminal-side removal).
    || error.stderr.includes('cannot remove the main worktree')
    || error.stderr.includes('is not a registered worktree')
    || error.stderr.includes('worktree has uncommitted changes')
    || error.stderr.includes("couldn't find remote ref")
    || error.stderr.includes('remote ref does not exist')
    || error.stderr.includes('repository already has commits')
  return fail(usage ? 400 : 500, error.message)
}

/**
 * GET /status 鈥?repository facts for one directory.
 * @param deps - host dependencies.
 * @param path - absolute directory the workspace reports.
 */
export async function handleStatus(deps: RouteDeps, path: string | undefined, sessionId?: string): Promise<RouteOutcome> {
  if (path === undefined || !isAbsoluteDir(path)) return fail(400, 'query parameter "path" must be an absolute directory')
  const facts = await probeRepo(deps.exec, path, deps.dirExists)
  const rootDir = resolveRootDir(deps.sectionRootDir(), deps.home(), deps.envHome())
  if (facts === undefined) return { status: 200, body: { repo: false } }
  const sandboxGitWriteRestricted = !facts.main && sessionId !== undefined && sessionId.length > 0
    ? deps.isSandboxGitWriteRestricted?.(sessionId) === true
    : false
  return {
    status: 200,
    body: {
      repo: true,
      repoName: facts.repoName,
      repoRoot: facts.repoRoot,
      main: facts.main,
      currentBranch: facts.currentBranch,
      branches: facts.branches,
      worktrees: facts.worktrees,
      rootDir,
      ...(facts.unborn === true ? { unborn: true as const } : {}),
      ...(sandboxGitWriteRestricted ? { sandboxGitWriteRestricted: true as const } : {}),
    },
  }
}

/**
 * GET /head — the checked-out branch of one directory, from the HEAD file.
 * `pending` is a skipped tick: the caller keeps the label it already has.
 * @param path - absolute directory the workspace reports.
 */
export async function handleHead(path: string | undefined): Promise<RouteOutcome> {
  if (path === undefined || !isAbsoluteDir(path)) return fail(400, 'query parameter "path" must be an absolute directory')
  const read = await readCheckedOutBranch(path)
  if (read.kind === 'absent') return { status: 200, body: { repo: false } }
  if (read.kind === 'unread') return { status: 200, body: { repo: true, pending: true } }
  return { status: 200, body: { repo: true, currentBranch: read.name } }
}

/** Validate a JSON body object with exactly the expected keys. */
function readBody<T>(
  body: unknown,
  keys: readonly (keyof T & string)[],
  booleanKeys: readonly (keyof T & string)[] = [],
  optionalKeys: readonly (keyof T & string)[] = [],
): T | RouteOutcome {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'request body must be a JSON object')
  const record = body as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!keys.includes(key as keyof T & string) && !booleanKeys.includes(key as keyof T & string) && !optionalKeys.includes(key as keyof T & string)) {
      return fail(400, `unknown body key "${key}"`)
    }
  }
  for (const key of keys) {
    if (typeof record[key] !== 'string') return fail(400, `body key "${key}" must be a string`)
  }
  for (const key of booleanKeys) {
    // Optional flag: absent stays absent (`cutout?: boolean`), present must type-check.
    if (record[key] !== undefined && typeof record[key] !== 'boolean') {
      return fail(400, `body key "${key}" must be a boolean`)
    }
  }
  for (const key of optionalKeys) {
    // Optional string: absent stays absent (`name?: string`), present must type-check.
    if (record[key] !== undefined && typeof record[key] !== 'string') {
      return fail(400, `body key "${key}" must be a string`)
    }
  }
  return record as T
}

/** Discriminator: a RouteOutcome carries the `status`/`body` pair no request body has. */
function isOutcome(value: unknown): value is RouteOutcome {
  return typeof value === 'object' && value !== null && 'status' in value && 'body' in value
}

export async function handleHistory(deps: RouteDeps, body: unknown, signal?: AbortSignal): Promise<RouteOutcome> {
  const parsed = readBody<HistoryBody>(body, ['repoPath', 'ref'], ['freshAuthors', 'all'], ['tip', 'offset', 'query', 'author'])
  if (isOutcome(parsed)) return parsed
  if (!isAbsoluteDir(parsed.repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (parsed.offset !== undefined && !/^\d+$/.test(parsed.offset)) return fail(400, 'Invalid history offset')
  try {
    if (parsed.freshAuthors === true) invalidateAuthorCache(parsed.repoPath)
    const offset = Number(parsed.offset ?? 0)
    const filter = (parsed.query !== undefined || parsed.author !== undefined || parsed.all === true)
      ? {
          ...(parsed.query === undefined ? {} : { query: parsed.query }),
          ...(parsed.author === undefined ? {} : { author: parsed.author }),
          ...(parsed.all === true ? { all: true } : {}),
        }
      : undefined
    const history = await readHistory(deps.exec, parsed.repoPath, parsed.ref, parsed.tip, offset, signal, filter)
    let commitWebTarget: CommitHistory['commitWebTarget']
    if (offset === 0 && signal?.aborted !== true) {
      try {
        const remotes = await listRemotes(deps.exec, parsed.repoPath)
        const remoteMatch = parsed.all === true ? null : /^refs\/remotes\/([^/]+)\//.exec(parsed.ref)
        const preferredRemote = remoteMatch?.[1]
        const forge = deps.forge?.()
        const resolved = resolveRemoteCommitWebTarget(remotes, {
          ...(forge === undefined ? {} : { forge }),
          ...(preferredRemote === undefined ? {} : { preferredRemote }),
        })
        if (resolved !== null) commitWebTarget = resolved
      } catch {
        // Optional remote resolution must never fail commit history reads.
      }
    }
    return {
      status: 200,
      body: commitWebTarget === undefined ? history : { ...history, commitWebTarget },
    }
  } catch (error) {
    if (error instanceof HistoryCancelledError) return fail(499, error.message)
    return fail(400, error instanceof Error ? error.message : String(error))
  }
}

export async function handleAuthors(deps: RouteDeps, body: unknown, signal?: AbortSignal): Promise<RouteOutcome> {
  const parsed = readBody<AuthorsBody>(body, ['repoPath', 'ref'], ['fresh', 'all'], ['tip'])
  if (isOutcome(parsed)) return parsed
  if (!isAbsoluteDir(parsed.repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  try {
    return { status: 200, body: await readAuthors(deps.exec, parsed.repoPath, parsed.ref, parsed.tip, parsed.fresh === true, signal, parsed.all === true) }
  } catch (error) {
    if (error instanceof HistoryCancelledError) return fail(499, error.message)
    return fail(400, error instanceof Error ? error.message : String(error))
  }
}

export async function handleCommit(deps: RouteDeps, body: unknown, signal?: AbortSignal): Promise<RouteOutcome> {
  const parsed = readBody<CommitBody>(body, ['repoPath', 'oid'])
  if (isOutcome(parsed)) return parsed
  if (!isAbsoluteDir(parsed.repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  try {
    return { status: 200, body: await readCommit(deps.exec, parsed.repoPath, parsed.oid, signal) }
  } catch (error) {
    if (error instanceof HistoryCancelledError) return fail(499, error.message)
    return fail(400, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /worktree — create or reuse the worktree for a branch, then report the
 * directory so the client can register it as a workspace. The worktree lands
 * at `<repo>/.dsh/gitworktree/<branch>` (path prefix = repository, so the
 * native workspace tree nests it under its repository automatically); an
 * existing registration for the branch ANYWHERE is reused first (the
 * repository-wide worktree list is location-independent — legacy-central
 * worktrees keep being returned, never duplicated). With `cutout: true` the
 * branch is the CURRENT checkout (occupied by the main worktree, so git
 * refuses to add it): a new branch is cut out of it (`<branch>-wt`, first
 * free `-wt<N>` suffix) and isolated in the fresh worktree instead.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 */
/**
 * Shared worktree creation execution pipeline used by both immediate
 * `POST /worktree` and deferred first-turn creation.
 */
async function runPostCreateExtras(
  deps: RouteDeps,
  repoRoot: string,
  sourceDir: string,
  targetDir: string,
  carryChanges: boolean,
): Promise<{ copyWarning?: string; carryWarning?: string; postCreateCommandWarning?: string }> {
  const copyWarning = await runPostCreateCopy(deps, repoRoot, targetDir)
  const carryWarning = carryChanges ? await carryUncommittedChanges(deps.exec, sourceDir, targetDir) : undefined
  const command = deps.sectionPostCreateCommand?.()
  const runner = deps.runPostCreateCommand ?? runPostCreateCommand
  const postCreateCommandWarning = command?.trim() ? await runner(command, targetDir) : undefined
  return {
    ...(copyWarning === undefined ? {} : { copyWarning }),
    ...(carryWarning === undefined ? {} : { carryWarning }),
    ...(postCreateCommandWarning === undefined ? {} : { postCreateCommandWarning }),
  }
}

export async function executeCreateWorktree(
  deps: RouteDeps,
  spec: DeferredWorktreeSpec,
  onPhase?: (phase: Exclude<DeferredWorktreePhase, 'switch'>, resolvedBranch?: string) => void,
  signal?: AbortSignal,
): Promise<DeferredCreateOutcome> {
  const throwIfAborted = (): void => {
    if (signal?.aborted) throw new CancelledError()
  }
  if (spec.pr !== undefined) {
    throwIfAborted()
    const pr = spec.pr
    const controller = new AbortController()
    const abortSignal = signal ?? controller.signal
    const outcome = await handlePrCheckout(
      deps,
      {
        repoPath: spec.repoPath,
        input: pr.input,
        ...(pr.remote === undefined ? {} : { remote: pr.remote }),
        ...(pr.provider === undefined ? {} : { provider: pr.provider }),
        ...(pr.ifExists === undefined ? {} : { ifExists: pr.ifExists }),
      },
      {
        signal: abortSignal,
        emit: (event) => {
          if (event.type !== 'stage') return
          if (event.stage === 'fetch') onPhase?.('fetch', spec.branch)
          else if (event.stage === 'worktree') onPhase?.('create', spec.branch)
          else if (event.stage === 'copy') onPhase?.('copy', spec.branch)
        },
      },
    )
    throwIfAborted()
    if (outcome.status !== 200) {
      const errBody = outcome.body as RouteError
      throw Object.assign(new Error(errBody.error), { httpStatus: outcome.status })
    }
    const res = outcome.body as PrCheckoutResult
    const trackPrUrl = pr.canonicalUrl === null ? undefined : (pr.canonicalUrl ?? res.canonicalUrl ?? undefined)
    return {
      path: res.path,
      branch: res.branch,
      created: res.created,
      ...(res.fetchWarning === undefined ? {} : { fetchWarning: res.fetchWarning }),
      ...(res.excludeWarning === undefined ? {} : { excludeWarning: res.excludeWarning }),
      ...(res.copyWarning === undefined ? {} : { copyWarning: res.copyWarning }),
      ...(trackPrUrl === undefined ? {} : { trackPrUrl }),
    }
  }
  throwIfAborted()
  const { repoPath, branch, cutout, random, name, fetchBase } = spec
  const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
  throwIfAborted()
  if (facts === undefined) {
    throw Object.assign(new Error(`"${repoPath}" is not inside a git repository`), { httpStatus: 400 })
  }
  const layoutRoot = join(facts.repoRoot, PROJECT_LAYOUT_DIR)
  let fetchWarning: string | undefined
  let resolvedBranch: { local: string; remote: string | undefined } | undefined
  let branchResolved = false
  let effectiveBase = branch

  if (fetchBase === true) {
    // Check whether a non-cutout pick will simply reuse an existing live
    // worktree — no need to contact the network when nothing will be created.
    resolvedBranch = await resolveBranch(deps.exec, facts.repoRoot, branch)
    throwIfAborted()
    branchResolved = true
    const willReuse = !cutout
      && resolvedBranch !== undefined
      && facts.worktrees.some(w => !w.main && w.branch === resolvedBranch?.local)
    if (!willReuse) {
      const remoteTarget = await resolveBaseRemoteTarget(deps.exec, facts.repoRoot, branch)
      throwIfAborted()
      if (remoteTarget !== undefined) {
        onPhase?.('fetch')
        await fetchBaseBranchRef(deps.exec, facts.repoRoot, remoteTarget, signal)
        throwIfAborted()
        effectiveBase = await prepareFetchedBase(
          deps.exec,
          facts.repoRoot,
          branch,
          remoteTarget,
          cutout,
          deps.dirExists,
        )
        throwIfAborted()
      }
    }
  } else if (deps.sectionFetchBeforeCreate() === true) {
    resolvedBranch = await resolveBranch(deps.exec, facts.repoRoot, branch)
    throwIfAborted()
    branchResolved = true
    if (resolvedBranch?.remote !== undefined) {
      onPhase?.('fetch')
      try {
        await fetchAll(deps.exec, facts.repoRoot, signal === undefined ? undefined : { signal })
      } catch (error) {
        if (error instanceof CancelledError || signal?.aborted) {
          throw error instanceof CancelledError ? error : new CancelledError()
        }
        fetchWarning = error instanceof GitError ? error.stderr.trim() : error instanceof Error ? error.message : String(error)
      }
      throwIfAborted()
    }
  }
  const excludeWarning = await appendWorktreeExclude(deps.excludeSeams ?? fsExcludeSeams, facts.repoRoot)
  throwIfAborted()
  const warnings = {
    ...(fetchWarning === undefined ? {} : { fetchWarning }),
    ...(excludeWarning === undefined ? {} : { excludeWarning }),
  }
  if (cutout) {
    const custom = name?.trim()
    if (custom !== undefined && custom !== '') {
      if (custom.startsWith('-')) {
        throw Object.assign(new Error('"name" must not start with "-"'), { httpStatus: 400 })
      }
      throwIfAborted()
      onPhase?.('create', custom)
      const target = join(layoutRoot, sanitizeBranchDir(custom))
      await mkdirSlot(deps, layoutRoot)
      throwIfAborted()
      await addWorktreeCutout(deps.exec, facts.repoRoot, effectiveBase, custom, target)
      throwIfAborted()
      await writeWorktreeBaseBranch(target, branch)
      onPhase?.('copy', custom)
      const extras = await runPostCreateExtras(deps, facts.repoRoot, repoPath, target, spec.carryChanges === true)
      throwIfAborted()
      return {
        path: target,
        branch: custom,
        created: true,
        ...warnings,
        ...extras,
      }
    }
    const dirExists = deps.dirExists ?? fsDirExists
    const folderTaken = (candidate: string): boolean =>
      dirExists(join(layoutRoot, sanitizeBranchDir(candidate)))
    const newBranch = random === true
      ? await randomCutoutBranchName(deps.exec, facts.repoRoot, branch, folderTaken, deps.randomHex)
      : await cutoutBranchName(deps.exec, facts.repoRoot, branch, folderTaken)
    throwIfAborted()
    onPhase?.('create', newBranch)
    const target = join(layoutRoot, sanitizeBranchDir(newBranch))
    await mkdirSlot(deps, layoutRoot)
    throwIfAborted()
    await addWorktreeCutout(deps.exec, facts.repoRoot, effectiveBase, newBranch, target)
    throwIfAborted()
    await writeWorktreeBaseBranch(target, branch)
    onPhase?.('copy', newBranch)
    const extras = await runPostCreateExtras(deps, facts.repoRoot, repoPath, target, spec.carryChanges === true)
    throwIfAborted()
    return {
      path: target,
      branch: newBranch,
      created: true,
      ...warnings,
      ...extras,
    }
  }
  if (!branchResolved) {
    resolvedBranch = await resolveBranch(deps.exec, facts.repoRoot, branch)
    throwIfAborted()
  }
  const isRemote = resolvedBranch?.remote !== undefined
  const localName = resolvedBranch?.local ?? branch
  onPhase?.('create', localName)
  const target = join(layoutRoot, sanitizeBranchDir(branch))
  await mkdirSlot(deps, layoutRoot)
  throwIfAborted()
  const result = await addWorktree(deps.exec, facts.repoRoot, branch, target, deps.dirExists)
  throwIfAborted()
  let extras: { copyWarning?: string; carryWarning?: string; postCreateCommandWarning?: string } = {}
  if (result.created) {
    if (isRemote) await writeWorktreeBaseBranch(result.path, branch)
    onPhase?.('copy', localName)
    extras = await runPostCreateExtras(deps, facts.repoRoot, repoPath, result.path, spec.carryChanges === true)
    throwIfAborted()
  }
  return {
    path: result.path,
    branch: localName,
    created: result.created,
    ...warnings,
    ...extras,
  }
}

export async function handleCreateWorktree(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<CreateWorktreeBody>(body, ['repoPath', 'branch'], ['cutout', 'random', 'carryChanges', 'fetchBase'], ['name'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, branch, cutout, random, carryChanges, fetchBase, name } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (branch.trim() === '') return fail(400, '"branch" must be non-empty')
  try {
    const outcome = await executeCreateWorktree(deps, {
      repoPath,
      branch,
      cutout: cutout === true,
      ...(name === undefined ? {} : { name }),
      ...(random === undefined ? {} : { random }),
      ...(carryChanges === true ? { carryChanges: true } : {}),
      ...(fetchBase === true ? { fetchBase: true } : {}),
    })
    const result: CreateWorktreeResult = {
      path: outcome.path,
      created: outcome.created,
      ...(outcome.fetchWarning === undefined ? {} : { fetchWarning: outcome.fetchWarning }),
      ...(outcome.excludeWarning === undefined ? {} : { excludeWarning: outcome.excludeWarning }),
      ...(outcome.copyWarning === undefined ? {} : { copyWarning: outcome.copyWarning }),
      ...(outcome.carryWarning === undefined ? {} : { carryWarning: outcome.carryWarning }),
      ...(outcome.postCreateCommandWarning === undefined ? {} : { postCreateCommandWarning: outcome.postCreateCommandWarning }),
    }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) {
      if (error.args[0] === 'fetch' && /timed out/i.test(error.stderr)) {
        return fail(504, error.message)
      }
      return gitFailure(error)
    }
    const status = typeof error === 'object' && error !== null && 'httpStatus' in error
      && typeof (error as { httpStatus?: unknown }).httpStatus === 'number'
      ? (error as { httpStatus: number }).httpStatus
      : 500
    return fail(status, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /initial-commit — create an explicit empty initial commit in an unborn
 * (0-commit) git repository without adding or committing any existing working
 * tree or staged files.
 */
export async function handleInitialCommit(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<InitialCommitBody>(body, ['repoPath'])
  if (isOutcome(parsed)) return parsed
  const { repoPath } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    if (facts.unborn !== true) return fail(400, 'Repository already has commits')
    const result: InitialCommitResult = await createInitialEmptyCommit(deps.exec, facts.toplevel)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

const VALID_SWITCH_STRATEGIES = new Set<SwitchStrategy>(['normal', 'smart', 'force'])
const VALID_INTEGRATE_MODES = new Set<BranchIntegrateMode>(['merge', 'rebase'])

/**
 * POST /switch — in-place branch switch of the main checkout.
 * Supports optional `strategy`: `normal` (default), `smart` (stash -> switch -> pop),
 * or `force` (`switch --force`). Dirty refusals under `normal` return 409 with
 * structured `checkout` details; smart-checkout pop conflicts return 409 with
 * `update` (`stash_conflict`) so the UI enters the shared conflict resolver.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 */
export async function handleSwitch(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<SwitchBody>(body, ['repoPath', 'branch'], [], ['strategy'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, branch, strategy } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (branch.trim() === '') return fail(400, '"branch" must be non-empty')
  if (strategy !== undefined && !VALID_SWITCH_STRATEGIES.has(strategy)) {
    return fail(400, 'body key "strategy" must be one of normal, smart, force')
  }
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const outcome = await switchBranchWithStrategy(deps.exec, facts.repoRoot, branch, {
      ...(strategy === undefined ? {} : { strategy }),
    })
    const result: SwitchResult = {
      branch: outcome.branch,
      ...(outcome.stashed === true ? { stashed: true } : {}),
    }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof CheckoutDirtyError) {
      return {
        status: 409,
        body: {
          error: error.message,
          code: 'checkout_dirty',
          checkout: error.details,
        },
      }
    }
    if (error instanceof UpdateRecoveryError) {
      return {
        status: error.httpStatus,
        body: {
          error: error.message,
          code: `update_${error.details.kind}`,
          update: error.details,
        },
      }
    }
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /branch-integrate — merge another branch into the current checkout or
 * rebase the current branch onto it. Recoverable failures (dirty working tree,
 * conflicts, unfinished merge/rebase, autostash conflict) return the same
 * structured `update` payload as POST /update so the client reuses the unified
 * conflict resolution & Agent handoff modal.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ repoPath, branch, mode, autostash? }`.
 */
export async function handleIntegrateBranch(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<BranchIntegrateBody>(body, ['repoPath', 'branch', 'mode'], ['autostash'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, branch, mode, autostash } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (branch.trim() === '') return fail(400, '"branch" must be non-empty')
  if (branch.startsWith('-')) return fail(400, '"branch" must not start with "-"')
  if (!VALID_INTEGRATE_MODES.has(mode)) {
    return fail(400, 'body key "mode" must be "merge" or "rebase"')
  }
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const outcome = await integrateBranch(deps.exec, facts.toplevel, branch, mode, {
      ...(autostash === true ? { autostash: true } : {}),
    })
    const result: BranchIntegrateResult = {
      branch: outcome.branch,
      target: outcome.target,
      mode: outcome.mode,
      updated: outcome.updated,
    }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof UpdateRecoveryError) {
      return {
        status: error.httpStatus,
        body: {
          error: error.message,
          code: `update_${error.details.kind}`,
          update: error.details,
        },
      }
    }
    if (error instanceof GitError) return gitFailure(error)
    if (error instanceof Error && (error.message.includes('HEAD is detached') || error.message.includes('onto itself'))) {
      return fail(400, error.message)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /branch — create a NEW branch. Without `from`, from the queried
 * directory's current checkout (whatever its HEAD points at, detached
 * included), checked out in place. With `from` (a local branch or a remote
 * tracking ref): checked out here too when `checkout` is set
 * (`git switch -c <name> <from>`), created with no checkout touched
 * otherwise (`git branch`) — a create aimed at another branch must not
 * silently move the session's HEAD unless the caller asked for exactly
 * that. Git validates both names; the client pre-flights the same rules
 * and only sends names it already accepts.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 */
export async function handleCreateBranch(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<CreateBranchBody>(body, ['repoPath', 'name'], ['checkout'], ['from'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, name, from, checkout } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (name.trim() === '') return fail(400, '"name" must be non-empty')
  // A leading dash would ride `git switch -c` as a flag — reject before the
  // exec, not as an "unknown switch" GitError.
  if (name.startsWith('-')) return fail(400, '"name" must not start with "-"')
  // The same flag-ride guard for the start point, which lands on
  // `git branch <name> <from>` verbatim (a remote ref like `origin/x` is
  // the caller's legitimate shape — passed through untouched).
  if (from !== undefined) {
    if (from.trim() === '') return fail(400, '"from" must be non-empty when present')
    if (from.startsWith('-')) return fail(400, '"from" must not start with "-"')
  }
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    // The session's OWN worktree: the no-`from` shape cuts from — and checks
    // out in — the queried directory's HEAD, and `from` + `checkout` checks
    // out HERE. `repoRoot` would move the main checkout instead of the
    // worktree the session sits in (identical directory when it IS the main
    // checkout).
    const created = await createBranch(deps.exec, facts.toplevel, name, from, checkout === true)
    const result: CreateBranchResult = { branch: created }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /branch-rename — rename a LOCAL branch (`git branch -m`). Runs at the
 * repository root: branch refs are repository-wide and worktree HEADs
 * pointing at the old name follow the ref. Git validates the new name and
 * refuses a target that already exists; both map to 400 through
 * {@link gitFailure}.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 */
export async function handleRenameBranch(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<RenameBranchBody>(body, ['repoPath', 'name', 'newName'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, name, newName } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (name.trim() === '') return fail(400, '"name" must be non-empty')
  if (newName.trim() === '') return fail(400, '"newName" must be non-empty')
  // Same flag-ride guard as the create route: the new name lands on
  // `git branch -m <name> <newName>` verbatim.
  if (newName.startsWith('-')) return fail(400, '"newName" must not start with "-"')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const renamed = await renameBranch(deps.exec, facts.repoRoot, name, newName)
    const result: RenameBranchResult = { branch: renamed }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /branch-delete — delete a LOCAL branch (`git branch -d` by default, or
 * `-D` when `force: true` is explicitly confirmed for an unmerged branch).
 * Returns the recorded tip OID when available so the UI can offer one-click
 * undo restore.
 */
export async function handleDeleteBranch(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<DeleteBranchBody>(body, ['repoPath', 'name'], ['force'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, name, force } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (name.trim() === '') return fail(400, '"name" must be non-empty')
  if (name.startsWith('-')) return fail(400, '"name" must not start with "-"')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const deleted = await deleteBranchWithOid(deps.exec, facts.repoRoot, name, force === true)
    invalidateAuthorCache(facts.repoRoot)
    const result: DeleteBranchResult = deleted.oid === undefined
      ? { branch: deleted.branch }
      : { branch: deleted.branch, oid: deleted.oid }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) {
      if (force !== true && /not fully merged/i.test(error.stderr)) {
        const ahead = await countBranchAheadOfHead(deps.exec, repoPath, name)
        return {
          status: 400,
          body: {
            error: error.stderr.trim() || error.message,
            code: 'branch_not_merged',
            params: { branch: name, ...(ahead === undefined ? {} : { ahead }) },
          },
        }
      }
      return gitFailure(error)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /branch-restore — restore a deleted local branch at a recorded OID
 * (`git branch -- <name> <oid>`). Never overwrites an existing branch.
 */
export async function handleRestoreBranch(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<RestoreBranchBody>(body, ['repoPath', 'name', 'oid'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, name, oid } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (name.trim() === '') return fail(400, '"name" must be non-empty')
  if (name.startsWith('-')) return fail(400, '"name" must not start with "-"')
  if (!/^[0-9a-f]{7,64}$/i.test(oid.trim())) return fail(400, '"oid" must be a valid commit OID')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const restored = await restoreBranch(deps.exec, facts.repoRoot, name, oid.trim())
    invalidateAuthorCache(facts.repoRoot)
    const result: RestoreBranchResult = restored
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /remote-branch-delete — delete a branch on its remote repository
 * (`git push --delete -- <remote> refs/heads/<branch>`). Rejects invalid
 * remote prefixes, leading dashes, and `<remote>/HEAD`.
 */
export async function handleDeleteRemoteBranch(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<DeleteRemoteBranchBody>(body, ['repoPath', 'branch'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, branch } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  const trimmed = branch.trim()
  if (trimmed === '') return fail(400, '"branch" must be non-empty')
  if (trimmed.startsWith('-')) return fail(400, '"branch" must not start with "-"')
  if (!trimmed.includes('/') || trimmed.endsWith('/HEAD')) return fail(400, '"branch" must be a valid remote branch (<remote>/<branch>)')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const deleted = await deleteRemoteBranch(deps.exec, facts.repoRoot, trimmed)
    invalidateAuthorCache(facts.repoRoot)
    const result: DeleteRemoteBranchResult = deleted
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

const VALID_MERGE_CLEANUP_STRATEGIES = new Set<MergeCleanupStrategy>(['ff-only', 'merge', 'squash'])

/**
 * POST /merge-cleanup — merge a linked worktree branch into the current
 * checkout (`ff-only`, `merge`, or `squash`), then remove the linked worktree
 * and delete the local branch. Refuses cleanly when the worktree has
 * uncommitted changes or when `ff-only` diverges. On `merge`/`squash`
 * conflicts, preserves the Git conflict state, leaves the worktree and branch
 * intact, and returns the unified 409 `update` conflict envelope.
 */
export async function handleMergeCleanup(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<MergeCleanupBody>(body, ['repoPath', 'worktreePath', 'branch'], [], ['strategy', 'commitMessage'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, worktreePath, branch, strategy, commitMessage } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (!isAbsoluteDir(worktreePath)) return fail(400, '"worktreePath" must be an absolute directory')
  if (branch.trim() === '' || branch.startsWith('-')) return fail(400, '"branch" must be a valid branch name')
  if (strategy !== undefined && !VALID_MERGE_CLEANUP_STRATEGIES.has(strategy)) {
    return fail(400, 'body key "strategy" must be one of ff-only, merge, squash')
  }
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const normCurrent = resolve(facts.toplevel)
    const normTarget = resolve(worktreePath)
    if (normCurrent === normTarget) {
      return {
        status: 400,
        body: { error: 'Cannot merge and remove the currently active worktree', code: 'same_worktree' },
      }
    }
    const inspected = await inspectWorktree(deps.exec, worktreePath)
    if (inspected.dirty > 0) {
      return {
        status: 400,
        body: {
          error: `Worktree has ${inspected.dirty} uncommitted change(s); commit or discard them before merging.`,
          code: 'worktree_dirty',
          params: { dirty: inspected.dirty },
        },
      }
    }
    let merged: { targetBranch: string; before: string; after: string; strategy: MergeCleanupStrategy }
    try {
      merged = await mergeBranchForCleanup(deps.exec, facts.toplevel, branch, {
        ...(strategy === undefined ? {} : { strategy }),
        ...(commitMessage === undefined ? {} : { commitMessage }),
      })
    } catch (error) {
      if (error instanceof UpdateRecoveryError) {
        return {
          status: error.httpStatus,
          body: {
            error: error.message,
            code: `update_${error.details.kind}`,
            update: error.details,
          },
        }
      }
      if (error instanceof GitError) {
        const lower = error.stderr.toLowerCase()
        if (lower.includes('not possible to fast-forward') || lower.includes('non-fast-forward')) {
          return {
            status: 400,
            body: {
              error: error.stderr.trim() || error.message,
              code: 'not_fast_forward',
              params: { branch },
            },
          }
        }
        if (
          lower.includes('would be overwritten by merge')
          || lower.includes('local changes')
          || lower.includes('please commit your changes or stash them')
        ) {
          return {
            status: 400,
            body: {
              error: error.stderr.trim() || error.message,
              code: 'main_dirty',
              params: { branch },
            },
          }
        }
        return gitFailure(error)
      }
      throw error
    }
    const removed = await removeWorktree(deps.exec, facts.repoRoot, worktreePath, false, deps.dirExists)
    let branchDeleted = false
    let branchOid: string | undefined
    let branchWarning: string | undefined
    try {
      // Squash-merged commits are not an ancestor of HEAD in git's DAG, so
      // safely force-delete (`-D`) after the squash commit has landed while
      // still capturing the pre-delete tip OID for 8s undo restore.
      const deleted = await deleteBranchWithOid(deps.exec, facts.repoRoot, branch, merged.strategy === 'squash')
      branchDeleted = true
      branchOid = deleted.oid
    } catch (error) {
      branchWarning = error instanceof GitError ? error.stderr.trim() : error instanceof Error ? error.message : String(error)
    }
    invalidateAuthorCache(facts.repoRoot)
    const result: MergeCleanupResult = {
      merged: true,
      strategy: merged.strategy,
      branch,
      targetBranch: merged.targetBranch,
      path: removed.path,
      pruned: removed.pruned,
      branchDeleted,
      ...(branchOid === undefined ? {} : { branchOid }),
      ...(branchWarning === undefined ? {} : { branchWarning }),
    }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * The live side of a long route: events out while it runs, and a signal in
 * when the caller leaves. The HTTP shell owns both ends (stream and socket);
 * the handlers only emit and pass the signal on to git.
 */
export interface RouteLive {
  /** Aborted when the caller goes away — git is killed and the route answers
   * 499 to nobody. */
  signal: AbortSignal
  /** Send one event to the caller. */
  emit: (event: SyncEvent) => void
}

/**
 * Translate a route's live channel into a git {@link LiveRun}: git's raw
 * output goes through the progress reader, so the caller sees structured,
 * throttled events instead of a thousand `\r` redraws.
 * @param live - the route's channel; absent for a plain, non-streamed call.
 * @returns the run to hand to git (undefined = no live behaviour) and `end`,
 * which flushes the reader's last held observation.
 */
function startLive(live: RouteLive | undefined): { run: LiveRun | undefined; end: () => void } {
  if (live === undefined) return { run: undefined, end: () => undefined }
  const reader = createProgressReader(progress => { live.emit({ type: 'progress', ...progress }) })
  return {
    run: {
      onOutput: (chunk) => { reader.feed(chunk) },
      onRemote: (remote) => { reader.remote(remote) },
      signal: live.signal,
      // The merge event must come after the last progress line, not before.
      onMerge: () => { reader.end(); live.emit({ type: 'merge' }) },
    },
    end: () => { reader.end() },
  }
}

/**
 * POST /fetch — sync remote-tracking refs for the repository: fetch every
 * remote and prune tracking branches the remotes no longer carry. Pure
 * metadata — the working tree and the current checkout are untouched; the
 * client refetches /status afterwards for the fresh branch list.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 * @param live - the streaming channel (absent = the plain request).
 */
export async function handleFetch(deps: RouteDeps, body: unknown, live?: RouteLive): Promise<RouteOutcome> {
  const parsed = readBody<FetchBody>(body, ['repoPath'])
  if (isOutcome(parsed)) return parsed
  const { repoPath } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  const { run, end } = startLive(live)
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    await fetchAll(deps.exec, facts.repoRoot, run)
    const result: FetchResult = { remote: 'all' }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof CancelledError) return fail(499, error.message)
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  } finally {
    end()
  }
}

/**
 * POST /push-plan — read-only destination resolution for one local branch,
 * bundled with a display-only local snapshot of what it would push (see
 * `openPush`). Publishing is a separate explicit POST.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ repoPath, branch }`.
 */
export async function handlePushPlan(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  return handlePushAction(deps, body, false)
}

/**
 * POST /push — push one explicit local branch to an explicit destination
 * (or, without one, to the confirmation-free default of `planPush`).
 * @param deps - host dependencies.
 * @param body - parsed request body.
 * @param live - the streaming channel (absent = the plain request, which
 * keeps its two-minute cap).
 */
export async function handlePush(deps: RouteDeps, body: unknown, live?: RouteLive): Promise<RouteOutcome> {
  return handlePushAction(deps, body, true, live)
}

/**
 * POST /push-preview — the commits one explicit remote/target would receive,
 * read from the real push destination (or from local tracking refs with
 * `localOnly`, which never touches the network). Pushes nothing.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 */
export async function handlePushPreview(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<PushPreviewBody>(body, ['repoPath', 'branch', 'remote', 'target'], ['localOnly'])
  if (isOutcome(parsed)) return parsed
  if (!isAbsoluteDir(parsed.repoPath) || !parsed.branch.trim() || !parsed.remote?.trim() || !parsed.target?.trim()) return fail(400, 'An absolute repoPath, branch, remote and target are required')
  try {
    return { status: 200, body: await previewPush(deps.exec, parsed.repoPath, { ...parsed, remote: parsed.remote, target: parsed.target }) }
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : String(error))
  }
}

async function handlePushAction(deps: RouteDeps, body: unknown, execute: boolean, live?: RouteLive): Promise<RouteOutcome> {
  const parsed = readBody<PushBody & PushPlanBody>(body, ['repoPath', 'branch'], execute ? ['force'] : [], execute ? ['remote', 'target', 'tags', 'expectedTarget', 'sourceOid'] : [])
  if (isOutcome(parsed)) return parsed
  if (!isAbsoluteDir(parsed.repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (parsed.branch.trim() === '') return fail(400, '"branch" must be non-empty')
  if (parsed.tags !== undefined && !['none', 'all', 'follow'].includes(parsed.tags)) return fail(400, '"tags" must be none, all or follow')
  if (parsed.sourceOid !== undefined && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(parsed.sourceOid)) return fail(400, '"sourceOid" must be a full object ID')
  if ((parsed.remote === undefined) !== (parsed.target === undefined)) return fail(400, '"remote" and "target" must be provided together')
  if (parsed.remote !== undefined && (typeof parsed.remote !== 'string' || parsed.remote.trim() === ''
    || typeof parsed.target !== 'string' || parsed.target.trim() === '')) return fail(400, '"remote" and "target" must be non-empty strings')
  const { run, end } = startLive(execute ? live : undefined)
  try {
    return { status: 200, body: execute
      ? await pushBranch(deps.exec, parsed.repoPath, parsed, run)
      : await openPush(deps.exec, parsed.repoPath, parsed.branch) }
  } catch (error) {
    // Stopped by the caller: not a failure, and nobody is left to read it.
    if (error instanceof CancelledError) return fail(499, error.message)
    return fail(400, error instanceof Error ? error.message : String(error))
  } finally {
    end()
  }
}

const VALID_UPDATE_STRATEGIES = new Set<UpdateStrategy>(['ff-only', 'merge', 'rebase', 'reset-hard'])
const VALID_UPDATE_OPS = new Set<UpdateInProgressOp>(['merge', 'rebase', 'cherry-pick', 'revert'])
const VALID_CONFLICT_SIDES = new Set<UpdateConflictSide>(['ours', 'theirs'])
const VALID_RESET_MODES = new Set<CommitResetMode>(['soft', 'mixed', 'hard'])
const FULL_OID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i
const MAX_RESOLVE_FILES = 200

function isSafeRepoRelativePath(value: string): boolean {
  if (value === '' || value.includes('\0') || value.startsWith('/') || value.startsWith('\\') || /^[a-zA-Z]:/.test(value)) {
    return false
  }
  const parts = value.replace(/\\/g, '/').split('/')
  return !parts.some(segment => segment === '' || segment === '.' || segment === '..')
}

/**
 * POST /update — update the CURRENT checkout: fetch every remote (unless
 * `skipFetch`), then sync the checked-out branch to its upstream using the
 * requested strategy (`ff-only` by default, or `merge` / `rebase` /
 * `reset-hard`). Recoverable failures (divergence, dirty working tree,
 * conflicts, unfinished merge/rebase, missing upstream) return structured
 * `code` + `update` details alongside git's own message.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 * @param live - the streaming channel (absent = the plain request).
 */
export async function handleUpdate(deps: RouteDeps, body: unknown, live?: RouteLive): Promise<RouteOutcome> {
  const parsed = readBody<UpdateBody>(body, ['repoPath'], ['skipFetch', 'autostash'], ['strategy'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, skipFetch, autostash, strategy } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (strategy !== undefined && !VALID_UPDATE_STRATEGIES.has(strategy)) {
    return fail(400, `body key "strategy" must be one of ff-only, merge, rebase, reset-hard`)
  }
  const { run, end } = startLive(live)
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    // The session's OWN worktree, not the main checkout: in a linked-worktree
    // session "update current branch" means the branch that worktree holds.
    // `repoRoot` would fast-forward the main checkout behind the user's back
    // (both are the same directory when the session IS the main checkout).
    const outcome = await updateBranch(deps.exec, facts.toplevel, run, {
      ...(strategy === undefined ? {} : { strategy }),
      ...(skipFetch === undefined ? {} : { skipFetch }),
      ...(autostash === undefined ? {} : { autostash }),
    })
    const result: UpdateResult = {
      branch: outcome.branch,
      updated: outcome.updated,
      ...(outcome.strategy === undefined ? {} : { strategy: outcome.strategy }),
    }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof CancelledError) return fail(499, error.message)
    if (error instanceof UpdateRecoveryError) {
      return {
        status: error.httpStatus,
        body: {
          error: error.message,
          code: `update_${error.details.kind}`,
          update: error.details,
        },
      }
    }
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  } finally {
    end()
  }
}

/**
 * POST /update-abort — abort an in-progress merge or rebase in the queried
 * checkout and restore its pre-sync state.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ repoPath, operation? }`.
 */
export async function handleUpdateAbort(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<UpdateAbortBody>(body, ['repoPath'], [], ['operation'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, operation } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (operation !== undefined && !VALID_UPDATE_OPS.has(operation)) {
    return fail(400, 'body key "operation" must be one of merge, rebase, cherry-pick, revert')
  }
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const result = await abortUpdate(deps.exec, facts.toplevel, operation)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    if (error instanceof Error && error.message.includes('is currently in progress')) {
      return fail(400, error.message)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /update-resolve — resolve selected conflicted files by accepting local
 * (`ours`, Yours) or incoming remote (`theirs`, Theirs) versions and staging them.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ repoPath, files, side }`.
 */
export async function handleUpdateResolve(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail(400, 'request body must be a JSON object')
  }
  const record = body as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (key !== 'repoPath' && key !== 'files' && key !== 'side') {
      return fail(400, `unknown body key "${key}"`)
    }
  }
  const repoPath = record.repoPath
  const files = record.files
  const side = record.side
  if (typeof repoPath !== 'string' || !isAbsoluteDir(repoPath)) {
    return fail(400, '"repoPath" must be an absolute directory')
  }
  if (typeof side !== 'string' || !VALID_CONFLICT_SIDES.has(side as UpdateConflictSide)) {
    return fail(400, 'body key "side" must be "ours" or "theirs"')
  }
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_RESOLVE_FILES) {
    return fail(400, `body key "files" must be a non-empty array of at most ${String(MAX_RESOLVE_FILES)} relative paths`)
  }
  const checkedFiles: string[] = []
  for (const item of files) {
    if (typeof item !== 'string' || !isSafeRepoRelativePath(item)) {
      return fail(400, 'each entry in "files" must be a safe repository-relative path')
    }
    checkedFiles.push(item)
  }
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const result: UpdateResolveResult = await resolveUpdateConflicts(
      deps.exec,
      facts.toplevel,
      checkedFiles,
      side as UpdateConflictSide,
    )
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    if (error instanceof Error && (error.message.includes('not currently conflicted') || error.message.includes('No conflicted files'))) {
      return fail(400, error.message)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /update-continue — complete an in-progress merge or rebase once all
 * conflicts are resolved (`git commit --no-edit` / `git rebase --continue`).
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ repoPath, operation? }`.
 */
export async function handleUpdateContinue(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<UpdateContinueBody>(body, ['repoPath'], [], ['operation'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, operation } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (operation !== undefined && !VALID_UPDATE_OPS.has(operation)) {
    return fail(400, 'body key "operation" must be one of merge, rebase, cherry-pick, revert')
  }
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const result: UpdateContinueResult = await continueUpdate(deps.exec, facts.toplevel, operation)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof UpdateRecoveryError) {
      return {
        status: error.httpStatus,
        body: {
          error: error.message,
          code: `update_${error.details.kind}`,
          update: error.details,
        },
      }
    }
    if (error instanceof GitError) return gitFailure(error)
    if (error instanceof Error && error.message.includes('is currently in progress')) {
      return fail(400, error.message)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /commit-cherry-pick — cherry-pick one commit onto the queried checkout.
 * Conflicts return 409 with `update` (`operation: 'cherry-pick'`) for the shared conflict resolver.
 */
export async function handleCherryPickCommit(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<CommitCherryPickBody>(body, ['repoPath', 'oid'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, oid } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (!FULL_OID_RE.test(oid)) return fail(400, '"oid" must be a full commit hash')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const result: CommitCherryPickResult = await cherryPickCommit(deps.exec, facts.toplevel, oid)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof UpdateRecoveryError) {
      return {
        status: error.httpStatus,
        body: {
          error: error.message,
          code: `update_${error.details.kind}`,
          update: error.details,
        },
      }
    }
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /commit-revert — revert one commit on the queried checkout (`--no-edit`,
 * automatically passing `-m 1` for merge commits). Conflicts return 409 with
 * `update` (`operation: 'revert'`) for the shared conflict resolver.
 */
export async function handleRevertCommit(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<CommitRevertBody>(body, ['repoPath', 'oid'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, oid } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (!FULL_OID_RE.test(oid)) return fail(400, '"oid" must be a full commit hash')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const result: CommitRevertResult = await revertCommit(deps.exec, facts.toplevel, oid)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof UpdateRecoveryError) {
      return {
        status: error.httpStatus,
        body: {
          error: error.message,
          code: `update_${error.details.kind}`,
          update: error.details,
        },
      }
    }
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /commit-reset — reset the queried checkout's current branch to `oid`
 * with `soft`, `mixed`, or `hard` mode.
 */
export async function handleResetCommit(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<CommitResetBody>(body, ['repoPath', 'oid', 'mode'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, oid, mode } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (!FULL_OID_RE.test(oid)) return fail(400, '"oid" must be a full commit hash')
  if (!VALID_RESET_MODES.has(mode)) return fail(400, 'body key "mode" must be one of soft, mixed, hard')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const result: CommitResetResult = await resetBranchToCommit(deps.exec, facts.toplevel, oid, mode)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof UpdateRecoveryError) {
      return {
        status: error.httpStatus,
        body: {
          error: error.message,
          code: `update_${error.details.kind}`,
          update: error.details,
        },
      }
    }
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /tag-create — create a lightweight or annotated tag at `oid`.
 */
export async function handleCreateTag(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<CreateTagBody>(body, ['repoPath', 'name', 'oid'], [], ['message'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, name, oid, message } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (name.trim() === '' || name.startsWith('-')) return fail(400, '"name" must be a valid non-empty tag name')
  if (!FULL_OID_RE.test(oid)) return fail(400, '"oid" must be a full commit hash')
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const result: CreateTagResult = await createTag(deps.exec, facts.repoRoot, name, oid, message)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    if (error instanceof Error && (error.message.includes('Invalid tag name') || error.message.includes('Invalid commit OID'))) {
      return fail(400, error.message)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /inspect — pre-delete facts for one worktree directory: the
 * uncommitted-file count (those die with the folder) and the checked-out
 * branch's ahead count (kept — the branch ref survives the removal).
 * Deliberately repo-wide neutral: any directory inside a repository answers,
 * so the dialog data stays meaningful even for odd shapes.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ path }`.
 */
export async function handleInspectWorktree(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<InspectWorktreeBody>(body, ['path'], ['includeMerged', 'includeMergePreview'], ['targetPath'])
  if (isOutcome(parsed)) return parsed
  const { path, includeMerged, includeMergePreview, targetPath } = parsed
  if (!isAbsoluteDir(path)) return fail(400, '"path" must be an absolute directory')
  if (targetPath !== undefined && !isAbsoluteDir(targetPath)) {
    return fail(400, '"targetPath" must be an absolute directory')
  }
  try {
    const facts = await probeRepo(deps.exec, path, deps.dirExists)
    if (facts === undefined) return fail(400, `"${path}" is not inside a git repository`)
    const inspected = await inspectWorktree(deps.exec, path)
    let merged: boolean | undefined
    if (includeMerged === true && !facts.main && facts.currentBranch !== '' && facts.currentBranch !== 'HEAD') {
      merged = await isBranchMergedIntoHead(deps.exec, facts.repoRoot, facts.currentBranch)
    }
    let mergePreview: { canFastForward: boolean; pendingCommits: string[]; pendingCommitCount: number } | undefined
    if (includeMergePreview === true && !facts.main && facts.currentBranch !== '' && facts.currentBranch !== 'HEAD') {
      mergePreview = await inspectMergePreview(deps.exec, targetPath ?? facts.repoRoot, facts.currentBranch)
    }
    const result: InspectWorktreeResult = {
      dirty: inspected.dirty,
      ...(inspected.ahead === undefined ? {} : { ahead: inspected.ahead }),
      ...(merged === undefined ? {} : { merged }),
      ...(inspected.inProgressOp === undefined ? {} : { inProgressOp: inspected.inProgressOp }),
      ...(inspected.conflicted === true ? { conflicted: true as const } : {}),
      ...(mergePreview === undefined ? {} : {
        canFastForward: mergePreview.canFastForward,
        pendingCommits: mergePreview.pendingCommits,
        pendingCommitCount: mergePreview.pendingCommitCount,
      }),
    }
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /remove — delete one linked worktree: git's registration plus the
 * folder in one stroke (`worktree remove`, `--force` past uncommitted
 * changes the dialog already showed). DSH-side cleanup (archiving the
 * workspace's sessions, dropping the workspace registration) is the
 * browser's follow-up, by design: git first, so a refused removal leaves
 * the workspace world untouched.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ path, force? }`.
 */
export async function handleRemoveWorktree(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<RemoveWorktreeBody>(body, ['path'], ['force'])
  if (isOutcome(parsed)) return parsed
  const { path, force } = parsed
  if (!isAbsoluteDir(path)) return fail(400, '"path" must be an absolute directory')
  try {
    const facts = await probeRepo(deps.exec, path, deps.dirExists)
    if (facts === undefined) return fail(400, `"${path}" is not inside a git repository`)
    const result = await removeWorktree(deps.exec, facts.repoRoot, path, force === true, deps.dirExists)
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /exists — batch directory-existence probe over plain fs (no git): true
 * per path that exists AND is a directory. The browser gates the
 * register-as-workspace action on this, so a missing folder (deleted, moved,
 * or a corrupted session-header cwd) is answered by THIS route — the DSH
 * workspace API never sees an unregistrable path.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ paths }`.
 */
export async function handlePathExists(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'request body must be a JSON object')
  const paths = (body as Record<string, unknown>).paths
  if (!Array.isArray(paths)) return fail(400, 'body key "paths" must be an array of absolute directories')
  const unknownKeys = Object.keys(body as Record<string, unknown>).filter(key => key !== 'paths')
  if (unknownKeys.length > 0) return fail(400, `unknown body key "${unknownKeys[0]}"`)
  const distinct: string[] = []
  for (const candidate of paths) {
    if (typeof candidate !== 'string' || !isAbsoluteDir(candidate)) return fail(400, 'body key "paths" must be an array of absolute directories')
    if (!distinct.includes(candidate)) distinct.push(candidate)
  }
  if (distinct.length > GROUP_PATHS_LIMIT) return fail(400, `body key "paths" accepts at most ${String(GROUP_PATHS_LIMIT)} distinct directories`)
  const statDirectory = deps.statDirectory ?? fsStatDirectory
  const exists: PathExistsResult['exists'] = {}
  await Promise.all(distinct.map(async (path) => {
    // One bad path must not sink the batch: a probe that throws reads as
    // "not a directory" — exactly the gating answer the client needs.
    exists[path] = await statDirectory(path).catch(() => false)
  }))
  // Rebuildability is a STORAGE-SLOT fact, not a general one: only a missing
  // path sitting DIRECTLY inside one of the plugin's storage locations (the
  // legacy root, or a repository's `.dsh/gitworktree`) is a slot this plugin
  // planned, so recreating the empty directory is safe self-healing (its
  // sessions reattach by realpath once the folder is back). Paths outside
  // both are the user's own territory — never rebuilt here.
  const rootDir = resolveRootDir(deps.sectionRootDir(), deps.home(), deps.envHome())
  const dirExists = deps.dirExists ?? fsDirExists
  const rebuildable: PathExistsResult['rebuildable'] = {}
  for (const path of distinct) {
    if (exists[path]) continue
    rebuildable[path] = dirname(resolve(path)) === resolve(rootDir) || insideProjectLayout(resolve(path), dirExists)
  }
  return { status: 200, body: { exists, ...Object.values(rebuildable).some(Boolean) ? { rebuildable } : {} } }
}

/**
 * POST /ensure-directory — recreate a MISSING worktree storage slot
 * (`mkdir -p`). Strictly gated to paths sitting DIRECTLY inside one of the
 * plugin's two storage layouts (the legacy central root, or a repository's
 * `.dsh/gitworktree`): those slots were planned and created by this plugin,
 * so rebuilding the empty folder is self-healing (historical sessions
 * reattach automatically once realpath matches again — DSH keeps the
 * workspace accounting and filters membership by the session header's cwd).
 * Anything else is outside this plugin's territory and is refused, so a
 * corrupted session-header cwd can never be materialized as stray folders.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ path }`.
 */
export async function handleEnsureDirectory(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<EnsureDirectoryBody>(body, ['path'])
  if (isOutcome(parsed)) return parsed
  const { path } = parsed
  if (!isAbsoluteDir(path)) return fail(400, '"path" must be an absolute directory')
  const configured = deps.sectionRootDir()?.trim()
  if (configured !== undefined && configured !== '' && !isAbsoluteConfigPath(configured)) {
    return fail(400, `configured rootDir "${String(deps.sectionRootDir())}" is not an absolute path`)
  }
  const rootDir = resolveRootDir(deps.sectionRootDir(), deps.home(), deps.envHome())
  const canonical = resolve(path)
  // Exactly one level below a storage location, compared on resolved forms
  // so `..` and spelling drift cannot escape the slot boundary.
  if (dirname(canonical) !== resolve(rootDir) && !insideProjectLayout(canonical, deps.dirExists ?? fsDirExists)) {
    return fail(400, `"${canonical}" is outside the plugin's worktree storage locations`)
  }
  const mkdirRecursive = deps.mkdirRecursive ?? fsMkdirRecursive
  try {
    const statDirectory = deps.statDirectory ?? fsStatDirectory
    if (await statDirectory(canonical)) return { status: 200, body: { created: true } }
    await mkdirRecursive(canonical)
    return { status: 200, body: { created: true } }
  } catch (error) {
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /session-cwd — move a session's working directory to an existing
 * directory via the host `workingDirectory` service. Used by the shared
 * workspace mode (`switchSessionDirectory`) so a blank session stays under
 * its parent repository workspace while working inside a linked worktree.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ sessionId, path }`.
 */
export async function handleSetSessionDirectory(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<SetSessionDirectoryBody>(body, ['sessionId', 'path'])
  if (isOutcome(parsed)) return parsed
  const sessionId = parsed.sessionId.trim()
  const { path } = parsed
  if (sessionId === '') return fail(400, '"sessionId" must be non-empty')
  if (!isAbsoluteDir(path)) return fail(400, '"path" must be an absolute directory')
  if (deps.setSessionDirectory === undefined) {
    return fail(501, 'Session working directory switching is not supported by this host')
  }
  const canonical = resolve(path)
  const statDirectory = deps.statDirectory ?? fsStatDirectory
  if (!(await statDirectory(canonical))) {
    return fail(400, `"${canonical}" is not an existing directory`)
  }
  try {
    const committed = await deps.setSessionDirectory(sessionId, canonical)
    return { status: 200, body: { sessionId, path: committed } }
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'httpStatus' in error
      && typeof (error as { httpStatus?: unknown }).httpStatus === 'number'
      ? (error as { httpStatus: number }).httpStatus
      : 500
    return fail(status, error instanceof Error ? error.message : String(error))
  }
}

/** GET /deferred?sessionId=<id> — read a session's current deferred worktree state. */
export async function handleGetDeferredWorktree(deps: RouteDeps, sessionId: string | undefined): Promise<RouteOutcome> {
  if (sessionId === undefined || sessionId.trim() === '') {
    return fail(400, 'query parameter "sessionId" must be non-empty')
  }
  const snapshot = deps.deferredWorktrees?.getSnapshot(sessionId.trim()) ?? { state: null }
  return { status: 200, body: snapshot }
}

function parseDeferredPr(raw: unknown): DeferredPrCheckoutSpec | RouteOutcome | undefined {
  if (raw === undefined) return undefined
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return fail(400, 'body key "pr" must be a JSON object')
  }
  const rec = raw as Record<string, unknown>
  const unknown = Object.keys(rec).filter(k => !['input', 'remote', 'provider', 'ifExists', 'canonicalUrl'].includes(k))
  if (unknown.length > 0) return fail(400, `unknown "pr" key "${unknown[0]}"`)
  if (typeof rec.input !== 'string' || rec.input.trim() === '') {
    return fail(400, '"pr.input" must be a non-empty string')
  }
  if (rec.remote !== undefined && (typeof rec.remote !== 'string' || rec.remote.trim() === '')) {
    return fail(400, '"pr.remote" must be a non-empty string when present')
  }
  if (rec.provider !== undefined && rec.provider !== 'github' && rec.provider !== 'gitlab' && rec.provider !== 'gitea' && rec.provider !== 'gitee') {
    return fail(400, '"pr.provider" must be "github", "gitlab", "gitea", or "gitee"')
  }
  if (rec.ifExists !== undefined && rec.ifExists !== 'reuse' && rec.ifExists !== 'update' && rec.ifExists !== 'reset') {
    return fail(400, '"pr.ifExists" must be "reuse", "update", or "reset"')
  }
  if (rec.canonicalUrl !== undefined && rec.canonicalUrl !== null && typeof rec.canonicalUrl !== 'string') {
    return fail(400, '"pr.canonicalUrl" must be a string or null when present')
  }
  return {
    input: rec.input.trim(),
    ...(typeof rec.remote === 'string' ? { remote: rec.remote } : {}),
    ...(rec.provider === 'github' || rec.provider === 'gitlab' || rec.provider === 'gitea' || rec.provider === 'gitee' ? { provider: rec.provider } : {}),
    ...(rec.ifExists === 'reuse' || rec.ifExists === 'update' || rec.ifExists === 'reset' ? { ifExists: rec.ifExists } : {}),
    ...(rec.canonicalUrl === null || typeof rec.canonicalUrl === 'string' ? { canonicalUrl: rec.canonicalUrl } : {}),
  }
}

/** POST /deferred/arm — arm a deferred worktree creation for a blank session. */
export async function handleArmDeferredWorktree(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail(400, 'request body must be a JSON object')
  }
  const { pr: rawPr, ...scalarBody } = body as Record<string, unknown>
  const parsed = readBody<Omit<ArmDeferredWorktreeBody, 'pr'>>(scalarBody, ['sessionId', 'repoPath', 'branch'], ['cutout', 'random', 'carryChanges', 'fetchBase'], ['name'])
  if (isOutcome(parsed)) return parsed
  const parsedPr = parseDeferredPr(rawPr)
  if (parsedPr !== undefined && isOutcome(parsedPr)) return parsedPr
  const sessionId = parsed.sessionId.trim()
  if (sessionId === '') return fail(400, '"sessionId" must be non-empty')
  if (!isAbsoluteDir(parsed.repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (parsed.branch.trim() === '') return fail(400, '"branch" must be non-empty')
  const custom = parsed.name?.trim()
  if (custom !== undefined && custom !== '' && custom.startsWith('-')) {
    return fail(400, '"name" must not start with "-"')
  }
  if (deps.deferredWorktrees === undefined) {
    return fail(501, 'Deferred worktree creation is not supported by this host')
  }
  try {
    const state = deps.deferredWorktrees.arm(sessionId, {
      repoPath: parsed.repoPath,
      branch: parsed.branch,
      cutout: parsed.cutout === true,
      ...(custom !== undefined && custom !== '' ? { name: custom } : {}),
      ...(parsed.random === true ? { random: true } : {}),
      ...(parsed.carryChanges === true ? { carryChanges: true } : {}),
      ...(parsed.fetchBase === true ? { fetchBase: true } : {}),
      ...(parsedPr === undefined ? {} : { pr: parsedPr }),
    })
    return { status: 200, body: { state } }
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'httpStatus' in error
      && typeof (error as { httpStatus?: unknown }).httpStatus === 'number'
      ? (error as { httpStatus: number }).httpStatus
      : 500
    return fail(status, error instanceof Error ? error.message : String(error))
  }
}

/** POST /deferred/action — cancel, retry, or withdraw a deferred worktree. */
export async function handleDeferredWorktreeAction(deps: RouteDeps, body: unknown): Promise<RouteOutcome> {
  const parsed = readBody<DeferredWorktreeActionBody>(body, ['sessionId', 'action'])
  if (isOutcome(parsed)) return parsed
  const sessionId = parsed.sessionId.trim()
  if (sessionId === '') return fail(400, '"sessionId" must be non-empty')
  const action = parsed.action
  if (action !== 'cancel' && action !== 'retry' && action !== 'withdraw') {
    return fail(400, '"action" must be "cancel", "retry", or "withdraw"')
  }
  if (deps.deferredWorktrees === undefined) {
    return fail(501, 'Deferred worktree creation is not supported by this host')
  }
  if (action === 'cancel') deps.deferredWorktrees.cancel(sessionId)
  else if (action === 'retry') deps.deferredWorktrees.retry(sessionId)
  else deps.deferredWorktrees.withdraw(sessionId)
  return { status: 200, body: { state: deps.deferredWorktrees.get(sessionId) } }
}

function failCode(
  status: number,
  error: string,
  code: PrErrorCode,
  params?: Record<string, string | number>,
): RouteOutcome {
  return {
    status,
    body: {
      error,
      code,
      ...(params === undefined ? {} : { params }),
    },
  }
}

function prGitFailure(
  error: GitError,
  context: { readonly remote: string; readonly refSpec: string; readonly branch: string },
): RouteOutcome {
  const stderr = error.stderr
  if (stderr.includes('worktree has uncommitted changes')) {
    return failCode(400, error.message, 'worktree_dirty')
  }
  const lowerStderr = stderr.toLowerCase()
  if (lowerStderr.includes('untracked working tree file') && lowerStderr.includes('would be overwritten')) {
    return fail(400, error.message)
  }
  if (stderr.includes('PR worktree has diverged local commits')) {
    return failCode(409, error.message, 'worktree_diverged', { branch: context.branch })
  }
  if (stderr.includes('already checked out in the main worktree')) {
    return failCode(400, error.message, 'occupied_by_main', { branch: context.branch })
  }
  if (stderr.includes("couldn't find remote ref")) {
    return failCode(400, error.message, 'pr_ref_not_found', { ref: context.refSpec, remote: context.remote })
  }
  if (
    stderr.includes('Authentication failed')
    || stderr.includes('HTTP Basic: Access denied')
    || stderr.includes('Invalid username or token')
    || stderr.includes('returned error: 403')
    || stderr.includes('could not read Username')
    || stderr.includes('terminal prompts disabled')
    || stderr.includes('Permission denied (publickey)')
    || stderr.includes('Permission denied, please try again')
    || stderr.includes('Host key verification failed')
  ) {
    return failCode(400, error.message, 'pr_auth_failed', { remote: context.remote })
  }
  if (
    stderr.includes('Git command timed out')
    || lowerStderr.includes('connection timed out')
    || lowerStderr.includes('operation timed out')
  ) {
    return failCode(504, error.message, 'pr_timeout', { remote: context.remote })
  }
  if (
    lowerStderr.includes('could not resolve host')
    || lowerStderr.includes('failed to connect')
    || lowerStderr.includes('network is unreachable')
    || lowerStderr.includes('connection refused')
    || lowerStderr.includes('could not read from remote repository')
  ) {
    return failCode(502, error.message, 'pr_network_failed', { remote: context.remote })
  }
  return gitFailure(error)
}

function validatePrOptionalFields(
  remote: string | undefined,
  provider: string | undefined,
): RouteOutcome | undefined {
  if (remote !== undefined && remote.trim() === '') return fail(400, '"remote" must be non-empty when present')
  if (provider !== undefined && provider !== 'github' && provider !== 'gitlab' && provider !== 'gitea' && provider !== 'gitee') {
    return fail(400, '"provider" must be "github", "gitlab", "gitea", or "gitee"')
  }
  return undefined
}

/**
 * POST /pr-context — remotes, optional `ctx.forge` readiness, and open PR/MR candidates.
 * @param deps - host dependencies.
 * @param body - parsed request body: `{ repoPath, remote? }`.
 * @param signal - optional cancellation signal aborted when the HTTP client disconnects.
 */
export async function handlePrContext(deps: RouteDeps, body: unknown, signal?: AbortSignal): Promise<RouteOutcome> {
  const parsed = readBody<PrContextBody>(body, ['repoPath'], [], ['remote'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, remote } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  if (remote !== undefined && remote.trim() === '') return fail(400, '"remote" must be non-empty when present')
  const isAborted = (): boolean => signal?.aborted === true
  try {
    if (isAborted()) return fail(499, 'Cancelled')
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const rawRemotes = await listRemotes(deps.exec, facts.repoRoot)
    const forge = deps.forge?.()
    const result = await loadPrContext({
      repoRoot: facts.repoRoot,
      repoName: facts.repoName,
      rawRemotes,
      worktrees: facts.worktrees,
      ...(remote === undefined ? {} : { requestedRemote: remote }),
      ...(forge === undefined ? {} : { forge }),
      ...(signal === undefined ? {} : { signal }),
    })
    if (isAborted()) return fail(499, 'Cancelled')
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof CancelledError) return fail(499, error.message)
    if (error instanceof GitError) return gitFailure(error)
    return fail(500, error instanceof Error ? error.message : String(error))
  }
}

/**
 * POST /pr-resolve — parse and validate a PR/MR ID or URL against repository remotes,
 * verifying remote ref existence via lightweight `git ls-remote` unless skipped for live
 * candidates or an already-existing local worktree.
 * @param deps - host dependencies.
 * @param body - parsed request body.
 * @param signal - optional cancellation signal aborted when the HTTP client disconnects.
 */
export async function handlePrResolve(deps: RouteDeps, body: unknown, signal?: AbortSignal): Promise<RouteOutcome> {
  const parsed = readBody<PrResolveBody>(body, ['repoPath', 'input'], ['verifyRemote'], ['remote', 'provider'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, input, remote, provider, verifyRemote } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  const fieldErr = validatePrOptionalFields(remote, provider)
  if (fieldErr !== undefined) return fieldErr
  let resolvedContext: { readonly remote: string; readonly refSpec: string; readonly branch: string } | undefined
  const metaController = new AbortController()
  const onAbort = (): void => { metaController.abort() }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const rawRemotes = await listRemotes(deps.exec, facts.repoRoot)
    const forge = deps.forge?.()
    const remotes = classifyRemotes(rawRemotes, forge)
    const localBranches = facts.branches.filter(b => b.kind === 'local').map(b => b.name)
    const resolved = resolvePrTarget({
      repoRoot: facts.repoRoot,
      input,
      remotes,
      worktrees: facts.worktrees,
      localBranches,
      ...(remote === undefined ? {} : { requestedRemote: remote }),
      ...(provider === undefined ? {} : { requestedProvider: provider }),
      ...(forge === undefined ? {} : { forge }),
    })
    resolvedContext = { remote: resolved.remote, refSpec: resolved.refSpec, branch: resolved.localBranch }

    const matchedRemote = remotes.find(r => r.name === resolved.remote)
    if (verifyRemote !== false && resolved.occupiedByMain !== true && resolved.existingWorktreePath === undefined) {
      const metaPromise = resolved.meta === undefined
        ? fetchPrMeta(forge, matchedRemote, resolved.provider, resolved.number, metaController.signal).catch(() => undefined)
        : Promise.resolve(undefined)
      const remoteSha = await probeRemoteRef(deps.exec, facts.repoRoot, resolved.remote, resolved.refSpec, signal)
      if (remoteSha === undefined) {
        metaController.abort()
        return failCode(
          400,
          `Could not find ref "${resolved.refSpec}" on remote "${resolved.remote}".`,
          'pr_ref_not_found',
          { ref: resolved.refSpec, remote: resolved.remote },
        )
      }
      const fetchedMeta = await metaPromise
      if (fetchedMeta !== undefined) {
        return { status: 200, body: { ...resolved, meta: fetchedMeta } }
      }
    } else if (resolved.existingWorktreePath !== undefined && resolved.meta === undefined) {
      const fetchedMeta = await fetchPrMeta(forge, matchedRemote, resolved.provider, resolved.number, metaController.signal).catch(() => undefined)
      if (fetchedMeta !== undefined) {
        return { status: 200, body: { ...resolved, meta: fetchedMeta } }
      }
    }

    return { status: 200, body: resolved }
  } catch (error) {
    metaController.abort()
    if (error instanceof CancelledError) return fail(499, error.message)
    if (error instanceof PrResolutionError) return failCode(400, error.message, error.code, error.params)
    if (error instanceof GitError) {
      return resolvedContext === undefined ? gitFailure(error) : prGitFailure(error, resolvedContext)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * POST /pr-checkout — stream native `git fetch refs/pull|merge-requests` + isolated worktree
 * creation (or safe reuse/update/reset when the worktree already exists).
 * @param deps - host dependencies.
 * @param body - parsed request body.
 * @param live - optional streaming channel for NDJSON progress events.
 */
export async function handlePrCheckout(deps: RouteDeps, body: unknown, live?: RouteLive): Promise<RouteOutcome> {
  const parsed = readBody<PrCheckoutBody>(body, ['repoPath', 'input'], [], ['remote', 'provider', 'ifExists'])
  if (isOutcome(parsed)) return parsed
  const { repoPath, input, remote, provider, ifExists } = parsed
  if (!isAbsoluteDir(repoPath)) return fail(400, '"repoPath" must be an absolute directory')
  const fieldErr = validatePrOptionalFields(remote, provider)
  if (fieldErr !== undefined) return fieldErr
  if (ifExists !== undefined && ifExists !== 'reuse' && ifExists !== 'update' && ifExists !== 'reset') {
    return fail(400, '"ifExists" must be "reuse", "update", or "reset"')
  }
  const { run, end } = startLive(live)
  let resolvedContext: { readonly remote: string; readonly refSpec: string; readonly branch: string } | undefined
  try {
    const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
    if (facts === undefined) return fail(400, `"${repoPath}" is not inside a git repository`)
    const rawRemotes = await listRemotes(deps.exec, facts.repoRoot)
    const forge = deps.forge?.()
    const remotes = classifyRemotes(rawRemotes, forge)
    const localBranches = facts.branches.filter(b => b.kind === 'local').map(b => b.name)
    const resolved = resolvePrTarget({
      repoRoot: facts.repoRoot,
      input,
      remotes,
      worktrees: facts.worktrees,
      localBranches,
      ...(remote === undefined ? {} : { requestedRemote: remote }),
      ...(provider === undefined ? {} : { requestedProvider: provider }),
      ...(forge === undefined ? {} : { forge }),
    })
    resolvedContext = { remote: resolved.remote, refSpec: resolved.refSpec, branch: resolved.localBranch }

    if (resolved.occupiedByMain === true) {
      return failCode(
        400,
        `Branch "${resolved.localBranch}" is already checked out in the main worktree.`,
        'occupied_by_main',
        { branch: resolved.localBranch },
      )
    }

    if (resolved.existingWorktreePath !== undefined && ifExists !== 'update' && ifExists !== 'reset') {
      return {
        status: 200,
        body: {
          path: resolved.existingWorktreePath,
          created: false,
          branch: resolved.localBranch,
          provider: resolved.provider,
          number: resolved.number,
          canonicalUrl: resolved.canonicalUrl,
        },
      }
    }

    live?.emit({ type: 'stage', stage: 'fetch' })
    const commitSha = await fetchRefToTip(deps.exec, facts.repoRoot, resolved.remote, resolved.refSpec, run)
    if (live?.signal.aborted) throw new CancelledError()

    if (resolved.existingWorktreePath !== undefined) {
      live?.emit({ type: 'stage', stage: 'worktree' })
      const lastKnownPrSha = await readWorktreePrSha(resolved.existingWorktreePath)
      const updated = await updateCleanWorktreeToCommit(
        deps.exec,
        resolved.existingWorktreePath,
        commitSha,
        { forceReset: ifExists === 'reset', lastKnownPrSha },
      )
      await writeWorktreePrSha(resolved.existingWorktreePath, commitSha)
      await writeWorktreeBaseBranch(
        resolved.existingWorktreePath,
        formatPrBaseLabel(resolved.provider, resolved.number, resolved.meta?.baseBranch),
      )
      return {
        status: 200,
        body: {
          path: resolved.existingWorktreePath,
          created: false,
          updated: updated.updated,
          ...(updated.mode === 'force-updated' ? { forceUpdated: true } : {}),
          ...(updated.mode === 'reset' ? { reset: true } : {}),
          branch: resolved.localBranch,
          provider: resolved.provider,
          number: resolved.number,
          canonicalUrl: resolved.canonicalUrl,
        },
      }
    }

    const excludeWarning = await appendWorktreeExclude(deps.excludeSeams ?? fsExcludeSeams, facts.repoRoot)
    const layoutRoot = join(facts.repoRoot, PROJECT_LAYOUT_DIR)
    live?.emit({ type: 'stage', stage: 'worktree' })
    await mkdirSlot(deps, layoutRoot)
    const added = await addWorktreeAtCommit(
      deps.exec,
      facts.repoRoot,
      resolved.localBranch,
      commitSha,
      resolved.targetPath,
      deps.dirExists,
    )
    let copyWarning: string | undefined
    if (added.created) {
      if (added.preservedLocalBranch !== true) {
        await writeWorktreePrSha(added.path, commitSha)
      }
      await writeWorktreeBaseBranch(
        added.path,
        formatPrBaseLabel(resolved.provider, resolved.number, resolved.meta?.baseBranch),
      )
      live?.emit({ type: 'stage', stage: 'copy' })
      copyWarning = await runPostCreateCopy(deps, facts.repoRoot, added.path)
    }
    return {
      status: 200,
      body: {
        path: added.path,
        created: added.created,
        branch: resolved.localBranch,
        provider: resolved.provider,
        number: resolved.number,
        canonicalUrl: resolved.canonicalUrl,
        ...(added.preservedLocalBranch === true ? { preservedLocalBranch: true } : {}),
        ...(excludeWarning === undefined ? {} : { excludeWarning }),
        ...(copyWarning === undefined ? {} : { copyWarning }),
      },
    }
  } catch (error) {
    if (error instanceof CancelledError) return fail(499, error.message)
    if (error instanceof PrResolutionError) return failCode(400, error.message, error.code, error.params)
    if (error instanceof GitError) {
      return resolvedContext === undefined ? gitFailure(error) : prGitFailure(error, resolvedContext)
    }
    return fail(500, error instanceof Error ? error.message : String(error))
  } finally {
    end()
  }
}
