/**
 * Git command wrapper for the host half. All git access goes through one
 * injectable `exec` seam (tests substitute it); every method is plain
 * argument assembly plus porcelain parsing, no ambient state.
 */

import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { appendFile, copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path'
import { buildDefaultSquashMessage, generateRandomBranchName, localBranchName } from './normalize.js'
import { stripProgress } from './progress.js'
import type { BranchEntry, BranchIntegrateMode, CheckoutFailureDetails, CommitResetMode, MergeCleanupStrategy, SwitchStrategy, UpdateFailureDetails, UpdateFailureSource, UpdateInProgressOp, UpdateStrategy, WorktreeEntry, WorkspaceGitFacts } from './wire.js'

/** One process result as the seam reports it. */
export interface ExecResult {
  code: number
  stdout: string
  stderr: string
  /** The run was stopped by its `signal` (set by a live run only). */
  cancelled?: boolean
}

/** Options of one {@link Exec} call. */
export interface ExecOptions {
  cwd: string
  /** Hard cap on the whole run. Absent = 20 s for a plain run, none for a
   * live one (which is bounded by `idleTimeoutMs` and its `signal`). */
  timeoutMs?: number
  nonInteractive?: boolean
  /** Live run: git's stdout and stderr text, chunk by chunk as it is written.
   * Any of the live options moves the run onto a streaming spawn. */
  onOutput?: (chunk: string) => void
  /** Live run: stream stdout chunks directly to the caller without retaining
   * them in the returned `stdout` string (prevents maxBuffer crashes on huge
   * `git log` / `git ls-tree` output). */
  onStdout?: (chunk: string) => void
  /** Maximum buffered stdout size in bytes for buffered/live runs (default 16 MiB). */
  maxBufferBytes?: number
  /** Live run: aborting kills git and its transport children and answers
   * `cancelled`. */
  signal?: AbortSignal
  /** Live run: kill git after this long without a byte of output. */
  idleTimeoutMs?: number
  /** Extra environment variables layered on top of process.env for this run. */
  env?: Readonly<Record<string, string>>
}

/**
 * Process executor seam. Runs `file args` with cwd set, captures output as
 * UTF-8 text, and never throws — a non-zero exit is a normal result.
 */
export type Exec = (file: string, args: readonly string[], options: ExecOptions) => Promise<ExecResult>

/** Failure of one git invocation: non-zero exit with the stderr text. */
export class GitError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly code: number,
    readonly stderr: string,
  ) {
    super(`git ${args.join(' ')} failed (exit ${code}): ${stderr.trim()}`)
    this.name = 'GitError'
  }
}

/** Facts the status route assembles: branches, worktrees, repo identity. */
export interface RepoFacts {
  /** Absolute main worktree path (`dirname` of `--git-common-dir`, not the
   * queried directory's `--show-toplevel` — a linked worktree's toplevel
   * dies during `worktree remove`). */
  repoRoot: string
  /** Main repository directory basename. */
  repoName: string
  /** The QUERIED directory's own toplevel — the worktree the session
   * actually sits in. Repository-wide commands (branch refs, fetch,
   * worktree registration) run at {@link RepoFacts.repoRoot}; commands that
   * act on the session's own checkout (switch/update/create-and-check-out)
   * run HERE, or a linked-worktree session would silently operate on the
   * main checkout instead. */
  toplevel: string
  /** Whether the QUERIED directory is the main worktree — see
   * {@link isMainWorktree}. `repoRoot` cannot answer this: it names the main
   * checkout from every worktree by construction. */
  main: boolean
  /** Branch checked out by the queried directory. */
  currentBranch: string
  /** True when HEAD is unborn (0 commits on current branch / freshly git init). */
  unborn?: true
  branches: BranchEntry[]
  worktrees: WorktreeEntry[]
}

/** Appended to the stderr of a run that was killed for taking too long. */
const TIMED_OUT = 'Git command timed out; check the remote before retrying.'

/** Default stdout buffer cap (16 MiB) for plain and streaming runs. */
const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024

/** Environment of one run: always force English git diagnostic output
 * (`LC_MESSAGES=C`, `LANGUAGE=en`) while keeping `LC_CTYPE` intact for UTF-8
 * paths and commit messages; `nonInteractive` additionally prevents credential
 * helpers from hanging on a prompt nobody can answer. */
export function execEnv(options: Pick<ExecOptions, 'nonInteractive' | 'env'>): { env: NodeJS.ProcessEnv } {
  return {
    env: {
      ...process.env,
      LC_MESSAGES: 'C',
      LANGUAGE: 'en',
      ...(options.nonInteractive ? { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } : {}),
      ...(options.env ?? {}),
    },
  }
}

/** Real executor over node:child_process: a buffered run with a hard timeout,
 * or — when the caller asks for live output / streaming / cancellation — a
 * streaming spawn. */
export function childProcessExec(file: string, args: readonly string[], options: ExecOptions): Promise<ExecResult> {
  if (
    options.onOutput !== undefined
    || options.onStdout !== undefined
    || options.signal !== undefined
    || options.idleTimeoutMs !== undefined
  ) {
    return liveProcessExec(file, args, options)
  }
  return new Promise((resolvePromise) => {
    execFile(file, args, {
      cwd: options.cwd,
      encoding: 'utf8',
      timeout: options.timeoutMs ?? 20_000,
      windowsHide: true,
      maxBuffer: options.maxBufferBytes ?? DEFAULT_MAX_BUFFER,
      ...execEnv(options),
    }, (error, stdout, stderr) => {
      // execFile reports any failure (non-zero exit, spawn error, timeout) as
      // a truthy error; the specific exit code never carries signal here —
      // stderr does — so every failure collapses to 1.
      resolvePromise({ code: error !== null ? 1 : 0, stdout: stdout ?? '', stderr: error?.killed ? `${stderr ?? ''}\n${TIMED_OUT}` : stderr || error?.message || '' })
    })
  })
}

/** What a live run keeps of stderr (the tail is where git prints errors). */
const STDERR_KEEP = 256 * 1024

/**
 * Stop git AND the transport processes it started. `child.kill()` alone
 * leaves them running on Windows (it is TerminateProcess on one pid), so a
 * cancelled fetch would keep downloading in the background; POSIX git cleans
 * up its own children on SIGTERM.
 */
function killProcessTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    killer.on('error', () => { child.kill() })
    return
  }
  child.kill('SIGTERM')
}

/** Streaming executor: reports output as it arrives and honours a signal. */
function liveProcessExec(file: string, args: readonly string[], options: ExecOptions): Promise<ExecResult> {
  return new Promise((resolvePromise) => {
    if (options.signal?.aborted) {
      resolvePromise({ code: 1, stdout: '', stderr: '', cancelled: true })
      return
    }
    const child = spawn(file, args, { cwd: options.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...execEnv(options) })
    let stdout = ''
    let stderr = ''
    let cancelled = false
    let timedOut = false
    let settled = false
    let idleTimer: NodeJS.Timeout | undefined
    let hardTimer: NodeJS.Timeout | undefined

    const result = (code: number): ExecResult => ({
      code: cancelled || timedOut ? 1 : code,
      stdout,
      stderr: timedOut ? `${stderr}\n${TIMED_OUT}` : stderr,
      ...cancelled ? { cancelled: true } : {},
    })
    const settle = (outcome: ExecResult): void => {
      if (settled) return
      settled = true
      clearTimeout(idleTimer)
      clearTimeout(hardTimer)
      options.signal?.removeEventListener('abort', onAbort)
      resolvePromise(outcome)
    }
    const stop = (): void => { killProcessTree(child) }
    const onAbort = (): void => { cancelled = true; stop() }
    const armIdle = (): void => {
      if (options.idleTimeoutMs === undefined) return
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => { timedOut = true; stop() }, options.idleTimeoutMs)
    }

    options.signal?.addEventListener('abort', onAbort, { once: true })
    if (options.timeoutMs !== undefined) hardTimer = setTimeout(() => { timedOut = true; stop() }, options.timeoutMs)
    armIdle()

    const stdoutKeep = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (options.onStdout !== undefined) {
        options.onStdout(chunk)
      } else if (stdout.length < stdoutKeep) {
        stdout += chunk
      }
      armIdle()
      options.onOutput?.(chunk)
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
      if (stderr.length > STDERR_KEEP * 2) stderr = stderr.slice(-STDERR_KEEP)
      armIdle()
      options.onOutput?.(chunk)
    })
    child.on('error', (error) => { settle({ code: 1, stdout, stderr: stderr || error.message }) })
    // A killed run settles on exit: a transport grandchild that outlived the
    // kill could hold the pipes open and postpone `close` indefinitely.
    child.on('exit', (code) => { if (cancelled || timedOut) settle(result(code ?? 1)) })
    child.on('close', (code) => { settle(result(code ?? 1)) })
  })
}

/** Run one git command; a non-zero exit raises {@link GitError} with stderr. */
async function git(
  exec: Exec,
  cwd: string,
  args: readonly string[],
  env?: Readonly<Record<string, string>>,
): Promise<string> {
  const result = await exec('git', args, env === undefined ? { cwd } : { cwd, env })
  if (result.code !== 0) throw new GitError(args, result.code, result.stderr)
  return result.stdout
}

/** Run one git command, mapping a non-zero exit to undefined instead of throwing. */
async function gitMaybe(exec: Exec, cwd: string, args: readonly string[]): Promise<string | undefined> {
  const result = await exec('git', args, { cwd })
  return result.code === 0 ? result.stdout : undefined
}

/** Directory-existence seam over the parsed worktree registrations. */
export type DirExists = (path: string) => boolean

/** Real existence check. */
export const fsDirExists: DirExists = path => existsSync(path)

/**
 * Leftover-directory sweeper after `git worktree remove` unregisters but
 * fails partway through deleting the tree — a Windows hold (EPERM when a
 * process still has the folder as cwd) or a deep path beyond the 260-char
 * limit (`Filename too long`, node_modules chains). `gone` = deleted;
 * `empty` = still there but vacant (cwd hold); `occupied` = still has
 * files — the caller must not pretend removal finished.
 */
export type SweepDir = (path: string) => Promise<'gone' | 'empty' | 'occupied'>

/**
 * Windows extended-length form (`\\?\…`) of a path: the prefix skips the
 * 260-char normalization that makes deep node_modules chains unlink-fail —
 * exactly the shape `git worktree remove` gave up on. POSIX paths and
 * already extended paths pass through.
 */
function asExtendedLengthPath(path: string): string {
  if (process.platform !== 'win32') return path
  const abs = resolve(path)
  if (abs.startsWith('\\\\?\\')) return abs
  return abs.startsWith('\\\\') ? `\\\\?\\UNC${abs.slice(1)}` : `\\\\?\\${abs}`
}

/** Real leftover sweep: `fs.rm` (extended-length on Windows) with EPERM
 * retries, then classify. */
export async function fsSweepDir(path: string): Promise<'gone' | 'empty' | 'occupied'> {
  if (!existsSync(path)) return 'gone'
  try {
    await rm(asExtendedLengthPath(path), { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  } catch {
    // Retries exhausted; classify whatever is still on disk.
  }
  if (!existsSync(path)) return 'gone'
  try {
    return readdirSync(path).length === 0 ? 'empty' : 'occupied'
  } catch {
    return 'occupied'
  }
}

/** stderr of a git rmdir that lost to the OS (not git's dirty check): an
 * open handle on the tree, or a deep path past the 260-char limit. */
function isDirBusyGitError(error: GitError): boolean {
  const text = error.stderr
  return /permission denied/i.test(text)
    || /\bEPERM\b/i.test(text)
    || /\bEACCES\b/i.test(text)
    || /\bEBUSY\b/i.test(text)
    || /filename too long/i.test(text)
}

/**
 * Whether a directory IS the main worktree of its repository: exactly when
 * its own toplevel holds the SHARED `.git` that `--git-common-dir` names.
 * From a linked worktree that path resolves to the shared `<repo>/.git` too,
 * but its toplevel is the linked folder — so the two differ and the answer
 * is false.
 *
 * Deliberately NOT "is the first entry of `worktree list`": that list is
 * filtered by directory existence downstream (a stale main registration
 * would flip the answer), it costs a second git spawn, and its `main` flag
 * describes a different question — which entry git considers main, not
 * which directory was asked about. Same rule as {@link probeWorkspaceGit}
 * applies for the sidebar's grouping, extracted here so both answers are the
 * same answer.
 * @param toplevel - the queried directory's own `--show-toplevel`.
 * @param gitDir - the SHARED git dir (`--git-common-dir`) every worktree
 * resolves back to.
 */
/**
 * Whether two paths refer to the same directory on disk, accounting for
 * trailing slashes, slash directions, and Windows case-insensitivity.
 */
function isSamePath(a: string, b: string): boolean {
  const normA = normalize(resolve(a))
  const normB = normalize(resolve(b))
  return process.platform === 'win32'
    ? normA.toLowerCase() === normB.toLowerCase()
    : normA === normB
}

function isMainWorktree(toplevel: string, gitDir: string): boolean {
  return isSamePath(resolve(toplevel, '.git'), gitDir)
}

/**
 * Resolve a directory to repository facts, or undefined outside any git
 * repository (including the `git` binary missing: ENOENT surfaces as a
 * non-zero exit through the seam).
 * @param exec - executor seam.
 * @param path - absolute directory the workspace reports.
 * @param dirExists - existence seam for stale-registration filtering.
 */
/** One process for the three facts both probes need. On Windows each git
 * spawn costs tens of milliseconds before it does any work, so folding
 * these flags is the difference between one round trip and three. */
const REV_PARSE_FACTS = ['rev-parse', '--show-toplevel', '--git-common-dir', '--abbrev-ref', 'HEAD'] as const

/**
 * Parse the single `REV_PARSE_FACTS` invocation, distinguishing three states
 * without spawning an extra git process on non-git directories:
 * - Normal repo (`code === 0`): returns `{ top, common, branchName, unborn: false }`.
 * - Unborn HEAD / 0-commit repo (`code !== 0`, e.g. fresh `git init`): git
 *   already prints `<toplevel>\n<commonDir>` to stdout before failing on
 *   `--abbrev-ref HEAD` (`ambiguous argument 'HEAD'` / `unknown revision`).
 * - Outside any git repo or git error: returns `undefined` in one spawn.
 */
function parseRevParseFacts(result: ExecResult): { top: string; common: string; branchName: string; unborn: boolean } | undefined {
  const lines = result.stdout.split('\n').map(line => line.trim())
  const top = lines[0] ?? ''
  const common = lines[1] ?? ''
  const branchName = lines[2] ?? ''
  if (result.code === 0) {
    if (top === '' || common === '') return undefined
    return { top, common, branchName, unborn: false }
  }
  if (top === '' || common === '') return undefined
  if (/not a git repository/i.test(result.stderr)) return undefined
  if (!/unknown revision|ambiguous argument 'HEAD'|bad revision/i.test(result.stderr)) return undefined
  return { top, common, branchName: 'HEAD', unborn: true }
}

export async function probeRepo(exec: Exec, path: string, dirExists: DirExists = fsDirExists): Promise<RepoFacts | undefined> {
  const res = await exec('git', REV_PARSE_FACTS, { cwd: path })
  const parsed = parseRevParseFacts(res)
  if (parsed === undefined) return undefined
  let branchName = parsed.branchName
  if (parsed.unborn) {
    const symBranch = (await gitMaybe(exec, path, ['symbolic-ref', '--short', 'HEAD']))?.trim() ?? ''
    if (symBranch !== '') branchName = symBranch
  }
  // repoName comes from the shared .git location: a linked worktree's own
  // toplevel would name the branch folder, not the repository. Both git
  // outputs carry forward slashes on Windows — normalize every derived path.
  const toplevel = normalize(parsed.top)
  const gitDir = normalize(resolve(path, parsed.common))
  // Main worktree, not the queried directory: a linked worktree's
  // `--show-toplevel` is its own folder, which `git worktree remove` then
  // destroys (including `.git`). Later `worktree list` / `worktree prune`
  // must still run in a living git dir — the shared checkout
  // (`dirname(--git-common-dir)`), same grouping key as probeWorkspaceGit.
  const repoRoot = dirname(gitDir)
  // Branch list and worktree list do not depend on each other. listBranches
  // itself overlaps the local and remote ref walks.
  const [branches, worktrees] = await Promise.all([
    listBranches(exec, repoRoot),
    listWorktrees(exec, repoRoot),
  ])
  return {
    repoRoot,
    repoName: basename(dirname(gitDir)),
    toplevel,
    main: isMainWorktree(toplevel, gitDir),
    // `--abbrev-ref HEAD` prints the synthetic `HEAD` when detached or unborn,
    // which is the same answer an empty `branch --show-current` used to map to.
    currentBranch: branchName === '' || branchName === 'HEAD' ? 'HEAD' : branchName,
    ...(parsed.unborn ? { unborn: true as const } : {}),
    branches,
    // A stale registration (directory removed behind git's back) must not
    // reach the UI as a real worktree — it would disable branch rows for a
    // folder that no longer exists.
    worktrees: worktrees.filter(w => dirExists(w.path)),
  }
}

/**
 * Local branches (each carrying its ahead/behind vs the upstream when one
 * exists) plus remote-only branches across EVERY remote (`<remote>/HEAD`
 * dropped).
 *
 * Track follows the refname (`[` is forbidden in refs); a tab separates
 * the configured upstream. Keeping the upstream and [gone] fact lets the
 * UI distinguish unpublished branches from synchronized and deleted ones.
 */
async function listBranches(exec: Exec, repoRoot: string): Promise<BranchEntry[]> {
  const [localOut, remoteOut] = await Promise.all([
    git(exec, repoRoot, ['for-each-ref', 'refs/heads', '--format=%(refname:short)%(upstream:track)%09%(upstream:short)']),
    gitMaybe(exec, repoRoot, ['for-each-ref', 'refs/remotes', '--format=%(refname:short)']),
  ])
  const entries: BranchEntry[] = []
  for (const line of localOut.split('\n')) {
    const [label = '', upstream = ''] = line.split('\t')
    const trimmed = label.trim()
    if (trimmed === '') continue
    const bracket = trimmed.indexOf('[')
    const name = (bracket === -1 ? trimmed : trimmed.slice(0, bracket)).trim()
    if (name === '') continue
    const track = bracket === -1 ? '' : trimmed.slice(bracket)
    const ahead = /\bahead (\d+)/.exec(track)
    const behind = /\bbehind (\d+)/.exec(track)
    const entry: BranchEntry = { name, kind: 'local' }
    if (upstream !== '') entry.upstream = upstream.trim()
    if (track === '[gone]') entry.upstreamGone = true
    if (ahead !== null) entry.ahead = Number(ahead[1])
    if (behind !== null) entry.behind = Number(behind[1])
    entries.push(entry)
  }
  if (remoteOut !== undefined) {
    // Local names as a Set: the twin lookup runs once per remote row, and a
    // linear scan over the assembled list would make the loop quadratic —
    // felt at thousand-branch repos, free to avoid.
    const localNames = new Set(entries.filter(e => e.kind === 'local').map(e => e.name))
    for (const line of remoteOut.split('\n')) {
      const name = line.trim()
      if (name === '') continue
      const localName = localBranchName(name)
      // A bare ref directly under refs/remotes (shortname without `/`, like
      // a leftover `refs/remotes/origin`) is not a remote branch — git
      // branch -r hides it, the menu must not offer it either.
      if (localName === name) continue
      // A remote branch with a local twin stays hidden: the twin is the
      // actionable row, showing both would duplicate it in the menu.
      if (localName === 'HEAD' || localNames.has(localName)) continue
      entries.push({ name, kind: 'remote' })
    }
  }
  return entries
}

/** Parse `git worktree list --porcelain` into entries, main first. */
export async function listWorktrees(exec: Exec, repoRoot: string): Promise<WorktreeEntry[]> {
  const out = await git(exec, repoRoot, ['worktree', 'list', '--porcelain'])
  const entries: WorktreeEntry[] = []
  let path: string | undefined
  let branch: string | undefined
  let detached = false
  const flush = (): void => {
    if (path === undefined) return
    // Porcelain reports forward slashes on Windows; normalize so consumers
    // can compare against join()-built paths.
    entries.push({ path: normalize(path), branch: detached || branch === undefined ? undefined : branch.replace('refs/heads/', ''), main: entries.length === 0 })
    path = undefined
    branch = undefined
    detached = false
  }
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) {
      flush()
      path = line.slice('worktree '.length).trim()
    } else if (line.startsWith('branch ')) {
      branch = line.slice('branch '.length).trim()
    } else if (line === 'detached') {
      detached = true
    }
  }
  flush()
  return entries
}

/**
 * Resolve a branch display name against the authoritative branch list of the
 * repository. Exported for the /worktree route's fetch gate: the pre-create
 * remote sync only earns its round trip when the display name is REMOTE-only
 * (a local branch's worktree never consumes fetched refs).
 * @returns the local name plus the tracking remote when the display name is
 * remote-only, or undefined when neither shape exists.
 */
export async function resolveBranch(exec: Exec, repoRoot: string, branch: string): Promise<{ local: string; remote: string | undefined } | undefined> {
  const localsOut = await git(exec, repoRoot, ['for-each-ref', 'refs/heads', '--format=%(refname:short)'])
  const locals = localsOut.split('\n').map(l => l.trim()).filter(l => l !== '')
  if (locals.includes(branch)) return { local: branch, remote: undefined }
  // A name without `/` can never name a remote branch — `<remote>/<name>`
  // always carries the slash. This guards the leftover bare `refs/remotes/<x>`
  // ref too: matching it would compute a garbage remote part.
  if (!branch.includes('/')) return undefined
  const local = localBranchName(branch)
  if (local !== branch && locals.includes(local)) return undefined // the display names a remote, but the local twin exists: use the twin
  const remoteOut = await gitMaybe(exec, repoRoot, ['for-each-ref', 'refs/remotes', `refs/remotes/${branch}`, '--format=%(refname:short)'])
  if (remoteOut !== undefined && remoteOut.trim() !== '') return { local, remote: branch.slice(0, branch.length - local.length - 1) }
  return undefined
}

/**
 * Create (or reuse) the worktree for one branch.
 *
 * Idempotence: git allows one worktree per checked-out branch, so an existing
 * worktree already on `branch` (compared by local name) is returned unreused.
 * A local branch gets `git worktree add <path> <name>`; a remote-only branch
 * gets a new local twin via `git worktree add <path> -b <name> <remoteRef>`.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param branch - branch display name.
 * @param targetPath - absolute directory to create.
 * @returns the worktree path and whether this call created it.
 */
export async function addWorktree(
  exec: Exec,
  repoRoot: string,
  branch: string,
  targetPath: string,
  dirExists: DirExists = fsDirExists,
): Promise<{ path: string; created: boolean }> {
  const resolved = await resolveBranch(exec, repoRoot, branch)
  if (resolved === undefined) throw new GitError(['worktree', 'add'], 1, `branch "${branch}" not found`)
  let worktrees = await listWorktrees(exec, repoRoot)
  const existing = worktrees.find(w => w.branch === resolved.local)
  if (existing !== undefined && dirExists(existing.path)) return { path: existing.path, created: false }
  if (existing !== undefined) {
    // Stale registration: the directory is gone but git's administrative
    // record still claims the branch. Prune (git-side no-op when clean) and
    // re-read before creating, or `worktree add` would refuse the branch.
    await git(exec, repoRoot, ['worktree', 'prune'])
    worktrees = await listWorktrees(exec, repoRoot)
    const afterPrune = worktrees.find(w => w.branch === resolved.local)
    if (afterPrune !== undefined && dirExists(afterPrune.path)) return { path: afterPrune.path, created: false }
  }
  if (resolved.remote === undefined) {
    await git(exec, repoRoot, ['worktree', 'add', targetPath, resolved.local])
  } else {
    await git(exec, repoRoot, ['worktree', 'add', targetPath, '-b', resolved.local, branch])
  }
  return { path: targetPath, created: true }
}

/**
 * Plan a new branch name to cut out of `base`: `<base>-wt`, or the first
 * `-wt<N>` suffix not already taken (`main` → `main-wt`; if that exists,
 * `main-wt2`, …). One `for-each-ref` pass decides; the worktree folder
 * name derives from the returned name, so the caller should resolve it
 * BEFORE computing the target path. With `folderTaken` given, a name is
 * only free when its storage folder is free too: a leftover folder of a
 * since-deleted branch would otherwise fail `worktree add` with a bare
 * "already exists" — the suffix walk skips it the same way.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param base - base branch local name (or `HEAD` when detached).
 * @param folderTaken - storage-folder occupancy probe (branch name → taken).
 * @returns the free cutout branch name.
 */
export async function cutoutBranchName(
  exec: Exec,
  repoRoot: string,
  base: string,
  folderTaken?: (branch: string) => boolean,
): Promise<string> {
  const out = await git(exec, repoRoot, ['for-each-ref', 'refs/heads', '--format=%(refname:short)'])
  const locals = new Set(out.split('\n').map(l => l.trim()).filter(l => l !== ''))
  // `base` is the checked-out branch (`branch --show-current` output), which
  // never carries a remote prefix — pass it through verbatim so a local name
  // containing '/' survives.
  const free = (candidate: string): boolean =>
    !locals.has(candidate) && !(folderTaken?.(candidate) ?? false)
  const shortBase = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(base) ? base.slice(0, 7) : base
  const stem = `${shortBase}-wt`
  if (free(stem)) return stem
  for (let i = 2; ; i += 1) {
    const candidate = `${stem}${i}`
    if (free(candidate)) return candidate
  }
}

/**
 * Plan a random branch name (`<stem>-<4hex>`) to cut out of `base`, avoiding
 * collisions with existing local branches and storage folders. Remote display
 * names (`origin/feat/x`) strip their remote prefix before generating the stem.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param base - base branch display name (local, `<remote>/<name>`, or `HEAD`).
 * @param folderTaken - storage-folder occupancy probe (branch name → taken).
 * @param randomHex - optional 4-hex generator seam for deterministic tests.
 */
export async function randomCutoutBranchName(
  exec: Exec,
  repoRoot: string,
  base: string,
  folderTaken?: (branch: string) => boolean,
  randomHex?: () => string,
): Promise<string> {
  const out = await git(exec, repoRoot, ['for-each-ref', 'refs/heads', '--format=%(refname:short)'])
  const locals = new Set(out.split('\n').map(l => l.trim()).filter(l => l !== ''))
  let stem = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(base) ? base.slice(0, 7) : base
  if (base !== 'HEAD' && !locals.has(base) && base.includes('/')) {
    const remoteOut = await gitMaybe(exec, repoRoot, ['for-each-ref', `refs/remotes/${base}`, '--format=%(refname:short)'])
    if (remoteOut !== undefined && remoteOut.trim() !== '') {
      stem = localBranchName(base)
    }
  }
  return generateRandomBranchName(
    stem,
    candidate => locals.has(candidate) || (folderTaken?.(candidate) ?? false),
    randomHex,
  )
}

/**
 * Create a worktree on a brand-new branch cut out of `base`: the base is
 * checked out by the main worktree (git forbids a second worktree on it),
 * so the new branch is created from it and checked out in the fresh
 * worktree instead.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param base - base branch local name (`main` or `HEAD`).
 * @param newBranch - the cutout branch name (see {@link cutoutBranchName}).
 * @param targetPath - absolute directory to create.
 */
export async function addWorktreeCutout(
  exec: Exec,
  repoRoot: string,
  base: string,
  newBranch: string,
  targetPath: string,
): Promise<void> {
  await git(exec, repoRoot, ['worktree', 'add', targetPath, '-b', newBranch, base])
}

/** Structured failure raised when a plain branch checkout is blocked by local changes. */
export class CheckoutDirtyError extends Error {
  constructor(
    message: string,
    readonly details: CheckoutFailureDetails,
  ) {
    super(message)
    this.name = 'CheckoutDirtyError'
  }
}

/** Options controlling {@link switchBranchWithStrategy}. */
export interface SwitchBranchOptions {
  /** Checkout strategy (`normal` default, `smart` stash+switch+pop, or `force`). */
  strategy?: SwitchStrategy
  /** Filesystem existence seam for probing conflict state in tests. */
  pathExists?: (path: string) => boolean
}

/** Outcome of {@link switchBranchWithStrategy}. */
export interface SwitchBranchOutcome {
  /** Local branch name now checked out. */
  branch: string
  /** True when `strategy: 'smart'` stashed and popped local changes. */
  stashed?: boolean
}

const CHECKOUT_DIRTY_PATTERN = /would be overwritten by checkout|please commit your changes or stash them before you switch|local changes.*would be overwritten|untracked working tree files would be overwritten/i
const STASH_POP_CONFLICT_PATTERN = /CONFLICT|could not restore untracked files from stash|already exists, no checkout|could not apply|merge conflict/i

/** Parse indented file paths listed under Git's "would be overwritten by checkout" stderr block. */
function parseCheckoutBlockedFiles(stderr: string): string[] {
  const files: string[] = []
  let collecting = false
  for (const rawLine of stderr.split(/\r?\n/)) {
    if (/would be overwritten by (?:checkout|merge)/i.test(rawLine)) {
      collecting = true
      continue
    }
    if (!collecting) continue
    if (/^(?:Please |Aborting|error:|fatal:|hint:)/i.test(rawLine.trim())) {
      collecting = false
      continue
    }
    if (/^[\t ]+\S/.test(rawLine)) {
      const candidate = rawLine.trim()
      if (candidate !== '' && !files.includes(candidate)) files.push(candidate)
    } else if (rawLine.trim() === '') {
      collecting = false
    }
  }
  return files
}

async function runSwitchWithPruneRetry(exec: Exec, repoRoot: string, localBranch: string, force: boolean): Promise<void> {
  const args = force ? ['switch', '--force', localBranch] : ['switch', localBranch]
  try {
    await git(exec, repoRoot, args)
  } catch (error) {
    // A stale worktree registration claims the branch; prune (no-op on a
    // healthy repo) and retry once — a live worktree still refuses, as it must.
    const stale = error instanceof GitError && error.stderr.includes('already used by worktree')
    if (!stale) throw error
    await git(exec, repoRoot, ['worktree', 'prune'])
    await git(exec, repoRoot, args)
  }
}

/**
 * In-place branch switch of the main checkout. A remote display name relies
 * on git's dwim: `git switch <local>` creates the tracking branch when
 * exactly one remote has it.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param branch - branch display name.
 * @returns the local branch name now checked out.
 */
export async function switchBranch(exec: Exec, repoRoot: string, branch: string): Promise<string> {
  const outcome = await switchBranchWithStrategy(exec, repoRoot, branch)
  return outcome.branch
}

/**
 * In-place branch switch supporting IDEA-style recovery strategies:
 * - `normal` (default): runs `git switch`; dirty-worktree refusals raise {@link CheckoutDirtyError}.
 * - `smart`: stashes local tracked + untracked changes (`git stash push -u`), switches, and pops
 *   them back. If the switch fails, the stash is popped back onto the original branch so user edits
 *   are never silently buried; if popping on the target branch hits conflicts, conflict markers and
 *   the stash entry remain intact and {@link UpdateRecoveryError} (`stash_conflict`) is raised.
 * - `force`: runs `git switch --force` after explicit user acknowledgement.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param branch - target branch display name.
 * @param options - checkout strategy and test seams.
 */
export async function switchBranchWithStrategy(
  exec: Exec,
  repoRoot: string,
  branch: string,
  options: SwitchBranchOptions = {},
): Promise<SwitchBranchOutcome> {
  const strategy: SwitchStrategy = options.strategy ?? 'normal'
  const pathExists = options.pathExists ?? existsSync
  const resolved = await resolveBranch(exec, repoRoot, branch)
  if (resolved === undefined) throw new GitError(['switch'], 1, `branch "${branch}" not found`)

  if (strategy === 'force') {
    await runSwitchWithPruneRetry(exec, repoRoot, resolved.local, true)
    return { branch: resolved.local }
  }

  if (strategy === 'normal') {
    try {
      await runSwitchWithPruneRetry(exec, repoRoot, resolved.local, false)
      return { branch: resolved.local }
    } catch (error) {
      if (error instanceof GitError && CHECKOUT_DIRTY_PATTERN.test(`${error.message}\n${error.stderr}`)) {
        const [currentRaw, statusRaw] = await Promise.all([
          safeGitMaybe(exec, repoRoot, ['branch', '--show-current']),
          safeGitMaybe(exec, repoRoot, ['status', '--porcelain']),
        ])
        const blockedFiles = parseCheckoutBlockedFiles(error.stderr)
        const dirtyFromStatus = statusRaw === undefined
          ? 0
          : statusRaw.split(/\r?\n/).filter(line => line.trim() !== '').length
        const dirty = dirtyFromStatus > 0 ? dirtyFromStatus : Math.max(1, blockedFiles.length)
        throw new CheckoutDirtyError(error.message, {
          kind: 'dirty',
          currentBranch: currentRaw?.trim() || 'HEAD',
          targetBranch: branch,
          dirty,
          ...(blockedFiles.length === 0 ? {} : { blockedFiles }),
        })
      }
      throw error
    }
  }

  // Smart Checkout: stash uncommitted edits (including untracked), switch, then pop.
  const fromBranch = (await safeGitMaybe(exec, repoRoot, ['branch', '--show-current']))?.trim() || 'HEAD'
  const statusBefore = await safeGitMaybe(exec, repoRoot, ['status', '--porcelain'])
  const hasDirty = statusBefore !== undefined && statusBefore.split(/\r?\n/).some(line => line.trim() !== '')

  let stashed = false
  if (hasDirty) {
    const beforeStashRef = (await safeGitMaybe(exec, repoRoot, ['rev-parse', '--verify', '--quiet', 'refs/stash']))?.trim()
    await git(exec, repoRoot, ['stash', 'push', '-u', '-m', `dsh-smart-checkout: ${fromBranch} -> ${resolved.local}`])
    const afterStashRef = (await safeGitMaybe(exec, repoRoot, ['rev-parse', '--verify', '--quiet', 'refs/stash']))?.trim()
    stashed = afterStashRef !== undefined && afterStashRef !== '' && afterStashRef !== beforeStashRef
  }

  try {
    await runSwitchWithPruneRetry(exec, repoRoot, resolved.local, false)
  } catch (switchError) {
    if (stashed) {
      try {
        await git(exec, repoRoot, ['stash', 'pop'])
      } catch {
        const baseMsg = switchError instanceof Error ? switchError.message : String(switchError)
        throw new Error(`${baseMsg} (saved local changes remain in git stash list)`)
      }
    }
    throw switchError
  }

  if (stashed) {
    try {
      await git(exec, repoRoot, ['stash', 'pop'])
    } catch (popError) {
      const ctx = await inspectUpdateContext(exec, repoRoot, pathExists)
      const combined = popError instanceof GitError ? `${popError.message}\n${popError.stderr}` : String(popError)
      if (ctx.conflictedFiles.length > 0 || STASH_POP_CONFLICT_PATTERN.test(combined)) {
        throw new UpdateRecoveryError(
          popError instanceof Error ? popError.message : String(popError),
          buildFailureDetails('stash_conflict', { ...ctx, branch: resolved.local, upstream: fromBranch }, {
            source: 'checkout',
            conflictedFiles: ctx.conflictedFiles,
          }),
          409,
        )
      }
      throw popError
    }

    const conflicts = await listConflictedFiles(exec, repoRoot)
    if (conflicts.length > 0) {
      const ctx = await inspectUpdateContext(exec, repoRoot, pathExists)
      throw new UpdateRecoveryError(
        'Applying stashed changes after smart checkout resulted in conflicts.',
        buildFailureDetails('stash_conflict', { ...ctx, branch: resolved.local, upstream: fromBranch }, {
          source: 'checkout',
          conflictedFiles: conflicts,
        }),
        409,
      )
    }
  }

  return stashed ? { branch: resolved.local, stashed: true } : { branch: resolved.local }
}

/**
 * Create a NEW branch. Three shapes:
 *
 *   - no `from`: cut from the current checkout and check it out in place
 *     (`git switch -c`) — the cut point is whatever the queried directory's
 *     HEAD points at, so a detached or unborn checkout cuts from the current
 *     commit too. Runs at the queried directory's own toplevel — a session
 *     inside a linked worktree creates and checks out within that worktree,
 *     never the main checkout (the same semantics as {@link switchBranch}).
 *   - `from` without `checkout`: create AT that start point WITHOUT touching
 *     any checkout (`git branch`) — a create aimed at another branch must
 *     not move this session's HEAD.
 *   - `from` with `checkout`: create at the start point AND check it out
 *     here in one stroke (`git switch -c <name> <from>`).
 * @param exec - executor seam.
 * @param cwd - directory whose HEAD the branch is cut from (worktree toplevel).
 * @param name - new branch name (git validates; failures raise GitError).
 * @param from - optional start point; absent keeps the in-place semantics.
 * @param checkout - with `from`, also check the new branch out here.
 * @returns the branch name now created (checked out unless created at a
 * start point with `checkout` false).
 */
export async function createBranch(exec: Exec, cwd: string, name: string, from?: string, checkout = false): Promise<string> {
  if (from === undefined || checkout) {
    const startPoint = from === undefined ? [] : [from]
    await git(exec, cwd, ['switch', '-c', name, ...startPoint])
    return name
  }
  await git(exec, cwd, ['branch', name, from])
  return name
}

/**
 * Rename a LOCAL branch (`git branch -m`): branch refs are repository-wide,
 * so the command runs at the repository root and every worktree HEAD pointing
 * at the old name follows the ref. Git validates the new name and refuses a
 * target that already exists; remote branches are not renameable (not ours).
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param name - branch to rename.
 * @param newName - the new local name.
 * @returns the new name.
 */
export async function renameBranch(exec: Exec, repoRoot: string, name: string, newName: string): Promise<string> {
  await git(exec, repoRoot, ['branch', '-m', name, newName])
  return newName
}

const BRANCH_OID = /^[0-9a-f]{7,64}$/i

/**
 * Delete a LOCAL branch (`git branch -d` by default, or `-D` when `force` is
 * explicitly requested after user confirmation). Runs at the repository root;
 * remote branches are not ours to delete.
 */
export async function deleteBranch(exec: Exec, repoRoot: string, name: string, force = false): Promise<string> {
  await git(exec, repoRoot, ['branch', force ? '-D' : '-d', name])
  return name
}

/**
 * Delete a LOCAL branch and capture its tip OID for one-click undo restore.
 * Reads the full OID before deletion when available, falling back to parsing
 * git's `Deleted branch <name> (was <sha>).` stdout so mock executors without
 * `rev-parse` stay compatible.
 */
export async function deleteBranchWithOid(
  exec: Exec,
  repoRoot: string,
  name: string,
  force = false,
): Promise<{ branch: string; oid?: string }> {
  let preOid: string | undefined
  try {
    const raw = await gitMaybe(exec, repoRoot, ['rev-parse', '--verify', '--end-of-options', `refs/heads/${name}`])
    const trimmed = raw?.trim()
    if (trimmed !== undefined && BRANCH_OID.test(trimmed)) preOid = trimmed
  } catch {
    // Optional pre-probe; fall back to parsing git branch -d/-D stdout.
  }
  const stdout = await git(exec, repoRoot, ['branch', force ? '-D' : '-d', name])
  const parsed = /\(was ([0-9a-f]{7,64})\)/i.exec(stdout)?.[1]
  const oid = preOid ?? parsed
  return oid === undefined ? { branch: name } : { branch: name, oid }
}

/**
 * Restore a previously deleted local branch at a recorded commit OID.
 * Deliberately uses `git branch` without `-f` so an existing branch is never
 * overwritten.
 */
export async function restoreBranch(exec: Exec, repoRoot: string, name: string, oid: string): Promise<{ branch: string; oid: string }> {
  if (!BRANCH_OID.test(oid)) {
    throw new GitError(['branch', name, oid], 1, `Invalid commit OID "${oid}"`)
  }
  await git(exec, repoRoot, ['branch', '--', name, oid])
  return { branch: name, oid }
}

/**
 * Split a canonical `<remote>/<branch>` reference against the repository's
 * configured remotes using longest-prefix matching (supporting remotes or
 * branch names that contain `/`). Rejects empty segments, leading dashes,
 * NUL bytes, and `<remote>/HEAD`.
 */
export function parseRemoteBranchName(
  remotes: readonly string[],
  fullRemoteBranch: string,
): { remote: string; branch: string } | null {
  const trimmed = fullRemoteBranch.trim()
  if (trimmed === '' || trimmed.startsWith('-') || trimmed.includes('\0')) return null
  const ordered = [...remotes]
    .map(r => r.trim())
    .filter(r => r !== '')
    .sort((a, b) => b.length - a.length)
  for (const remote of ordered) {
    const prefix = `${remote}/`
    if (!trimmed.startsWith(prefix)) continue
    const branch = trimmed.slice(prefix.length)
    if (branch === '' || branch === 'HEAD' || branch.startsWith('-') || branch.includes('\0')) {
      return null
    }
    return { remote, branch }
  }
  return null
}

/**
 * Delete a branch on a remote repository (`git push --delete -- <remote> refs/heads/<branch>`).
 * Uses the explicit `refs/heads/` namespace so a same-named remote tag can never
 * be deleted accidentally, and runs non-interactively so credential prompts
 * never hang the host process.
 */
export async function deleteRemoteBranch(
  exec: Exec,
  repoRoot: string,
  fullRemoteBranch: string,
): Promise<{ remote: string; branch: string; fullName: string }> {
  const remotesRaw = await git(exec, repoRoot, ['remote'])
  const remotes = remotesRaw.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const parsed = parseRemoteBranchName(remotes, fullRemoteBranch)
  if (parsed === null) {
    throw new GitError(
      ['push', '--delete', fullRemoteBranch],
      1,
      `fatal: invalid remote branch "${fullRemoteBranch}"`,
    )
  }
  const { remote, branch } = parsed
  const refSpec = `refs/heads/${branch}`
  const res = await exec('git', ['push', '--delete', '--', remote, refSpec], {
    cwd: repoRoot,
    nonInteractive: true,
  })
  if (res.code !== 0) {
    throw new GitError(['push', '--delete', remote, refSpec], res.code, res.stderr)
  }
  // Ensure stale local remote-tracking ref is also removed even when the remote
  // branch was already gone and `git push --delete` succeeded idempotently.
  await exec('git', ['update-ref', '-d', `refs/remotes/${remote}/${branch}`], {
    cwd: repoRoot,
    nonInteractive: true,
  }).catch(() => undefined)
  return { remote, branch, fullName: `${remote}/${branch}` }
}

/** Preview facts for merging a local branch into a target checkout. */
export interface MergePreviewInfo {
  /** True when target HEAD is an ancestor of `branch` (`--ff-only` can succeed without divergence). */
  canFastForward: boolean
  /** Pending commit subjects in chronological order (`targetHead..branch`), bounded to 50 entries. */
  pendingCommits: string[]
  /** Total pending commit count in `targetHead..branch`. */
  pendingCommitCount: number
}

const MERGE_PREVIEW_MAX_COMMITS = 50

/**
 * Inspect whether `branch` can fast-forward `targetDir`'s HEAD and collect its
 * pending commit subjects (`HEAD..refs/heads/<branch>`) for squash prefill.
 */
export async function inspectMergePreview(
  exec: Exec,
  targetDir: string,
  branch: string,
): Promise<MergePreviewInfo | undefined> {
  const targetHead = (await safeGitMaybe(exec, targetDir, ['rev-parse', '--verify', 'HEAD']))?.trim()
  if (targetHead === undefined || targetHead === '') return undefined
  const branchRef = `refs/heads/${branch}`
  const [ancestorRes, countRaw, logRaw] = await Promise.all([
    exec('git', ['merge-base', '--is-ancestor', targetHead, branchRef], { cwd: targetDir }),
    safeGitMaybe(exec, targetDir, ['rev-list', '--count', `${targetHead}..${branchRef}`]),
    safeGitMaybe(exec, targetDir, ['log', '--reverse', `--max-count=${String(MERGE_PREVIEW_MAX_COMMITS)}`, '--format=%s', `${targetHead}..${branchRef}`]),
  ])
  let canFastForward: boolean
  if (ancestorRes.code === 0) {
    canFastForward = true
  } else if (!/\b(?:fatal|error|not a valid object|not a git repository)\b/i.test(ancestorRes.stderr)) {
    canFastForward = false
  } else {
    return undefined
  }
  const pendingCommits = (logRaw ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '')
  const parsedCount = countRaw === undefined ? Number.NaN : Number(countRaw.trim())
  const pendingCommitCount = Number.isFinite(parsedCount) && parsedCount >= 0
    ? parsedCount
    : pendingCommits.length
  return {
    canFastForward,
    pendingCommits,
    pendingCommitCount,
  }
}

/**
 * Fast-forward merge `branch` into the current checkout at `toplevel`.
 * Uses `--ff-only` so diverged histories or dirty conflicts abort cleanly
 * without leaving merge state or modifying files.
 */
export async function fastForwardMergeBranch(
  exec: Exec,
  toplevel: string,
  branch: string,
): Promise<{ targetBranch: string; before: string; after: string }> {
  const result = await mergeBranchForCleanup(exec, toplevel, branch, { strategy: 'ff-only' })
  return { targetBranch: result.targetBranch, before: result.before, after: result.after }
}

/** Options controlling {@link mergeBranchForCleanup}. */
export interface MergeCleanupOptions {
  /** Merge strategy (`ff-only` default, `merge` (`--no-ff --no-edit`), or `squash` (`--squash` + commit)). */
  strategy?: MergeCleanupStrategy
  /** Optional commit message for `strategy === 'squash'`. */
  commitMessage?: string
  /** Filesystem existence seam for probing conflict state in tests. */
  pathExists?: (path: string) => boolean
}

/**
 * Merge local `branch` into the current checkout at `toplevel` for the
 * merge-and-cleanup workflow.
 * - `ff-only`: strict `git merge --ff-only` (leaves working tree untouched on divergence).
 * - `merge`: `git merge --no-ff --no-edit` (preserves conflict state & raises {@link UpdateRecoveryError} on conflict).
 * - `squash`: `git merge --squash` + `git commit` with `commitMessage` (or plain-text default
 *   built from pending commit subjects); preserves conflict state & `.git/SQUASH_MSG` and raises
 *   {@link UpdateRecoveryError} on conflict.
 */
export async function mergeBranchForCleanup(
  exec: Exec,
  toplevel: string,
  branch: string,
  options: MergeCleanupOptions = {},
): Promise<{ targetBranch: string; before: string; after: string; strategy: MergeCleanupStrategy }> {
  const strategy: MergeCleanupStrategy = options.strategy ?? 'ff-only'
  const pathExists = options.pathExists ?? existsSync

  const existingOp = await detectInProgressUpdateOp(exec, toplevel, pathExists)
  if (existingOp !== undefined) {
    const ctx = await inspectIntegrateContext(exec, toplevel, branch, pathExists)
    throw new UpdateRecoveryError(
      `A git ${existingOp} is already in progress; resolve conflicts or abort before continuing.`,
      buildFailureDetails('in_progress', ctx, { source: 'integrate', operation: existingOp }),
      409,
    )
  }

  const before = (await git(exec, toplevel, ['rev-parse', 'HEAD'])).trim()
  const targetBranch = (await gitMaybe(exec, toplevel, ['branch', '--show-current']))?.trim() ?? ''
  if (targetBranch === '') {
    throw new GitError(['merge', strategy, branch], 1, 'HEAD is detached; switch to a local branch before merging')
  }

  const branchRef = `refs/heads/${branch}`

  if (strategy === 'ff-only') {
    await git(exec, toplevel, ['merge', '--ff-only', branchRef])
    const after = (await git(exec, toplevel, ['rev-parse', 'HEAD'])).trim()
    return { targetBranch, before, after, strategy }
  }

  if (strategy === 'merge') {
    try {
      await git(
        exec,
        toplevel,
        ['-c', 'core.editor=:', 'merge', '--no-ff', '--no-edit', branchRef],
        { GIT_EDITOR: 'true' },
      )
    } catch (error) {
      if (!(error instanceof GitError)) throw error
      const ctx = await inspectIntegrateContext(exec, toplevel, branch, pathExists)
      if (ctx.inProgressOp !== undefined || ctx.conflictedFiles.length > 0) {
        throw new UpdateRecoveryError(
          error.message,
          buildFailureDetails('conflict', ctx, { source: 'integrate', operation: ctx.inProgressOp ?? 'merge' }),
          409,
        )
      }
      throw error
    }
    const after = (await git(exec, toplevel, ['rev-parse', 'HEAD'])).trim()
    return { targetBranch, before, after, strategy }
  }

  // Squash strategy: refuse tracked uncommitted edits in the target checkout
  // before squashing so unrelated staged/unstaged work is never folded into
  // the squash commit or mixed into a conflict state.
  const trackedStatus = await safeGitMaybe(exec, toplevel, ['status', '--porcelain', '--untracked-files=no'])
  if (trackedStatus !== undefined && trackedStatus.split(/\r?\n/).some(line => line.trim() !== '')) {
    throw new GitError(
      ['merge', '--squash', branchRef],
      1,
      'Your local changes to tracked files would be overwritten by merge. Please commit or stash them before you merge.',
    )
  }

  let message = options.commitMessage?.trim() ?? ''
  if (message === '') {
    const preview = await inspectMergePreview(exec, toplevel, branch)
    message = buildDefaultSquashMessage(branch, preview?.pendingCommits ?? [], preview?.pendingCommitCount)
  }

  const gitDir = await resolveGitDirFromFs(toplevel)
  const squashMsgPath = gitDir === undefined ? undefined : join(gitDir, 'SQUASH_MSG')

  try {
    await git(exec, toplevel, ['merge', '--squash', branchRef])
  } catch (error) {
    if (!(error instanceof GitError)) throw error
    const ctx = await inspectIntegrateContext(exec, toplevel, branch, pathExists)
    if (ctx.conflictedFiles.length > 0 || ctx.inProgressOp !== undefined) {
      if (squashMsgPath !== undefined) {
        await writeFile(squashMsgPath, `${message}\n`, 'utf8').catch(() => {})
      }
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('conflict', ctx, { source: 'integrate', operation: 'merge' }),
        409,
      )
    }
    throw error
  }

  const diffCached = await exec('git', ['diff', '--cached', '--quiet'], { cwd: toplevel })
  if (diffCached.code !== 0) {
    await git(exec, toplevel, ['commit', '-m', message])
  }
  if (squashMsgPath !== undefined) {
    await rm(squashMsgPath, { force: true }).catch(() => {})
  }
  const after = (await git(exec, toplevel, ['rev-parse', 'HEAD'])).trim()
  return { targetBranch, before, after, strategy }
}

/**
 * Check whether local `branch` is already an ancestor of `repoRoot`'s HEAD.
 * Returns `true` when merged, `false` when unmerged, or `undefined` when
 * git cannot answer (e.g. unborn HEAD or missing branch).
 */
export async function isBranchMergedIntoHead(exec: Exec, repoRoot: string, branch: string): Promise<boolean | undefined> {
  try {
    const res = await exec('git', ['merge-base', '--is-ancestor', `refs/heads/${branch}`, 'HEAD'], { cwd: repoRoot })
    if (res.code === 0) return true
    if (!/\b(?:fatal|error|not a valid object|not a git repository)\b/i.test(res.stderr)) return false
    return undefined
  } catch {
    return undefined
  }
}

/** Count commits in `branch` not yet reachable from `repoRoot`'s HEAD. */
export async function countBranchAheadOfHead(exec: Exec, repoRoot: string, branch: string): Promise<number | undefined> {
  try {
    const out = await gitMaybe(exec, repoRoot, ['rev-list', '--count', `HEAD..refs/heads/${branch}`])
    if (out === undefined) return undefined
    const parsed = Number(out.trim())
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
  } catch {
    return undefined
  }
}

/**
 * Copy uncommitted working-tree changes (tracked diff + non-ignored untracked
 * files) from `sourceDir` into `targetDir` without modifying or stashing
 * `sourceDir`. Returns a concise warning string on partial failure, or
 * undefined when everything succeeded (or there were no changes to carry).
 */
export async function carryUncommittedChanges(
  exec: Exec,
  sourceDir: string,
  targetDir: string,
): Promise<string | undefined> {
  if (resolve(sourceDir) === resolve(targetDir)) return undefined
  const warnings: string[] = []
  let patchPath: string | undefined
  try {
    const diffRes = await exec('git', ['diff', '--binary', 'HEAD'], { cwd: sourceDir, maxBufferBytes: 32 * 1024 * 1024 })
    if (diffRes.code === 0 && diffRes.stdout.length > 0) {
      patchPath = join(targetDir, `.dsh-carry-${randomUUID()}.patch`)
      await writeFile(patchPath, diffRes.stdout, 'utf8')
      const applyRes = await exec('git', ['apply', '--whitespace=nowarn', patchPath], { cwd: targetDir })
      if (applyRes.code !== 0) {
        // Retry with 3-way fallback if target base differs slightly.
        const fallbackRes = await exec('git', ['apply', '--3way', '--whitespace=nowarn', patchPath], { cwd: targetDir })
        if (fallbackRes.code !== 0) {
          warnings.push(`patch apply failed: ${(fallbackRes.stderr || applyRes.stderr).trim().split('\n')[0] ?? 'unknown error'}`)
        }
      }
    }
  } catch (error) {
    warnings.push(`diff carry failed: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    if (patchPath !== undefined) {
      await rm(patchPath, { force: true }).catch(() => {})
    }
  }

  try {
    const untrackedRes = await exec('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: sourceDir })
    if (untrackedRes.code === 0 && untrackedRes.stdout.length > 0) {
      for (const rel of untrackedRes.stdout.split('\0')) {
        if (rel === '' || rel.startsWith('.dsh/') || rel === '.dsh' || rel.startsWith('.agents/')) continue
        const src = join(sourceDir, rel)
        const dst = join(targetDir, rel)
        if (existsSync(dst)) continue
        try {
          const info = await stat(src)
          if (!info.isFile()) continue
          await mkdir(dirname(dst), { recursive: true })
          await copyFile(src, dst)
        } catch (error) {
          warnings.push(`${rel}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
  } catch (error) {
    warnings.push(`untracked copy failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  if (warnings.length === 0) return undefined
  return warnings.slice(0, 3).join('; ') + (warnings.length > 3 ? ` (+${warnings.length - 3})` : '')
}

/**
 * Run a user-configured global post-create shell command inside a freshly
 * created worktree with a bounded timeout. Never throws — returns a concise
 * warning summary on non-zero exit or timeout so the worktree stays usable.
 */
export async function runPostCreateCommand(
  command: string | undefined,
  worktreePath: string,
  timeoutMs = 60_000,
): Promise<string | undefined> {
  const trimmed = command?.trim()
  if (trimmed === undefined || trimmed === '') return undefined
  return new Promise((resolvePromise) => {
    const child = spawn(trimmed, {
      cwd: worktreePath,
      shell: true,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    })
    let stderr = ''
    let stdout = ''
    let timedOut = false
    let settled = false
    const finish = (warning: string | undefined): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise(warning)
    }
    const timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child)
    }, timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < 4096) stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 4096) stderr += chunk
    })
    child.on('error', (error) => finish(`postCreateCommand failed: ${error.message}`))
    child.on('close', (code) => {
      if (timedOut) {
        finish(`postCreateCommand timed out after ${Math.round(timeoutMs / 1000)}s`)
        return
      }
      if (code !== 0) {
        const detail = (stderr.trim() || stdout.trim()).split('\n').filter(Boolean).slice(-2).join(' | ').slice(0, 240)
        finish(detail ? `postCreateCommand exited ${code ?? 1}: ${detail}` : `postCreateCommand exited ${code ?? 1}`)
        return
      }
      finish(undefined)
    })
  })
}

/** Timeout for targeted single-branch pre-create remote fetch. */
export const FETCH_BASE_TIMEOUT_MS = 30_000

/** Resolved remote tracking target for targeted pre-create base fetch. */
export type BaseRemoteTarget =
  | {
      readonly kind: 'remote'
      readonly remote: string
      readonly remoteBranch: string
      readonly trackingRef: string
    }
  | {
      readonly kind: 'local'
      readonly localBranch: string
      readonly remote: string
      readonly remoteBranch: string
      readonly trackingRef: string
    }

/**
 * Resolve a worktree base branch display name to a single remote branch + local
 * tracking ref suitable for targeted pre-create fetching:
 * - Remote branch (`<remote>/<branch>`): fetches that exact remote branch into
 *   `refs/remotes/<remote>/<branch>`.
 * - Local branch with a configured remote upstream (`branch.<name>.remote` +
 *   `branch.<name>.merge`): fetches its upstream branch into its tracking ref.
 * - Pure local branch without upstream, detached `HEAD`, or commit OID: returns
 *   `undefined` so creation proceeds cleanly without network calls.
 */
export async function resolveBaseRemoteTarget(
  exec: Exec,
  repoRoot: string,
  branch: string,
): Promise<BaseRemoteTarget | undefined> {
  const trimmed = branch.trim()
  if (trimmed === '' || trimmed === 'HEAD' || trimmed.startsWith('-') || trimmed.includes('\0')) return undefined
  const remotesRaw = await gitMaybe(exec, repoRoot, ['remote'])
  const remotes = (remotesRaw ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (remotes.length === 0) return undefined

  const hasLocal = (await gitMaybe(exec, repoRoot, ['for-each-ref', `refs/heads/${trimmed}`, '--format=%(refname:short)']))?.trim() === trimmed
  if (hasLocal) {
    const [remoteRaw, mergeRaw, upstreamRefRaw] = await Promise.all([
      gitMaybe(exec, repoRoot, ['config', '--get', `branch.${trimmed}.remote`]),
      gitMaybe(exec, repoRoot, ['config', '--get', `branch.${trimmed}.merge`]),
      gitMaybe(exec, repoRoot, ['for-each-ref', `refs/heads/${trimmed}`, '--format=%(upstream)']),
    ])
    const remote = remoteRaw?.trim() ?? ''
    const merge = mergeRaw?.trim() ?? ''
    if (remote === '' || remote === '.' || remote.startsWith('-') || !remotes.includes(remote)) return undefined
    if (!merge.startsWith('refs/heads/')) return undefined
    const remoteBranch = merge.slice('refs/heads/'.length)
    if (remoteBranch === '' || remoteBranch === 'HEAD' || remoteBranch.startsWith('-') || remoteBranch.includes('\0') || /\s/.test(remoteBranch)) {
      return undefined
    }
    const configuredUpstream = upstreamRefRaw?.trim() ?? ''
    const trackingRef = configuredUpstream.startsWith('refs/remotes/') && !/\s/.test(configuredUpstream) && !configuredUpstream.includes('\0')
      ? configuredUpstream
      : `refs/remotes/${remote}/${remoteBranch}`
    return {
      kind: 'local',
      localBranch: trimmed,
      remote,
      remoteBranch,
      trackingRef,
    }
  }

  const parsed = parseRemoteBranchName(remotes, trimmed)
  if (parsed === null || /\s/.test(parsed.branch)) return undefined
  const trackingRef = `refs/remotes/${parsed.remote}/${parsed.branch}`
  const remoteRefExists = (await gitMaybe(exec, repoRoot, ['for-each-ref', trackingRef, '--format=%(refname)']))?.trim() === trackingRef
  if (!remoteRefExists) return undefined
  return {
    kind: 'remote',
    remote: parsed.remote,
    remoteBranch: parsed.branch,
    trackingRef,
  }
}

/**
 * Execute a targeted, single-branch remote fetch strictly via argv array with
 * timeout and non-interactive protection:
 * `git fetch --no-tags --no-recurse-submodules --no-write-fetch-head --no-auto-maintenance <remote> +refs/heads/<branch>:<ref>`
 *
 * Throws {@link GitError} (including remote + URL header for plain-language UI
 * diagnostics) or {@link CancelledError} on failure so worktree creation aborts
 * cleanly before creating any directory.
 */
export async function fetchBaseBranchRef(
  exec: Exec,
  repoRoot: string,
  target: BaseRemoteTarget,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new CancelledError()
  if (
    target.remote === ''
    || target.remote.startsWith('-')
    || /\s/.test(target.remote)
    || target.remote.includes('\0')
    || target.remoteBranch === ''
    || target.remoteBranch.startsWith('-')
    || /\s/.test(target.remoteBranch)
    || target.remoteBranch.includes('\0')
    || !target.trackingRef.startsWith('refs/remotes/')
    || /\s/.test(target.trackingRef)
    || target.trackingRef.includes('\0')
  ) {
    throw new GitError(['fetch'], 1, `fatal: invalid base remote target "${target.remote}/${target.remoteBranch}"`)
  }
  const refspec = `+refs/heads/${target.remoteBranch}:${target.trackingRef}`
  const args = [
    'fetch',
    '--no-tags',
    '--no-recurse-submodules',
    '--no-write-fetch-head',
    '--no-auto-maintenance',
    target.remote,
    refspec,
  ] as const
  const result = await exec('git', args, {
    cwd: repoRoot,
    nonInteractive: true,
    timeoutMs: FETCH_BASE_TIMEOUT_MS,
    ...(signal === undefined ? {} : { signal }),
  })
  if (result.cancelled) throw new CancelledError()
  if (result.code !== 0) {
    const url = await remoteUrl(exec, repoRoot, target.remote)
    const detail = stripProgress(result.stderr).trim()
    throw new GitError(args, result.code, `remote "${target.remote}" (url: ${url})\n${detail}`)
  }
}

/**
 * Decide the effective start ref after {@link fetchBaseBranchRef} updated
 * `target.trackingRef`:
 * - Remote branch: `branch` already resolves to `target.trackingRef`.
 * - Local branch + `cutout`: keep `target.localBranch` when it already contains
 *   `target.trackingRef` (preserving local ahead commits); otherwise start the
 *   cutout from `target.trackingRef` so the new branch gets the latest upstream
 *   tip without touching the main checkout.
 * - Local branch without `cutout`: if the local branch is not checked out in
 *   any worktree and is an ancestor of `target.trackingRef` (lossless fast-
 *   forward), advance `refs/heads/<local>` via CAS `update-ref` before adding
 *   the worktree. Diverged local branches are never overwritten.
 */
export async function prepareFetchedBase(
  exec: Exec,
  repoRoot: string,
  branch: string,
  target: BaseRemoteTarget,
  cutout: boolean,
  dirExists: DirExists = fsDirExists,
): Promise<string> {
  if (target.kind === 'remote') return branch
  const localRef = `refs/heads/${target.localBranch}`
  if (cutout) {
    const localAheadOrEqual = (await exec('git', ['merge-base', '--is-ancestor', target.trackingRef, localRef], { cwd: repoRoot })).code === 0
    return localAheadOrEqual ? target.localBranch : target.trackingRef
  }
  const worktrees = await listWorktrees(exec, repoRoot)
  const checkedOut = worktrees.some(w => w.branch === target.localBranch && dirExists(w.path))
  if (!checkedOut) {
    const canFastForward = (await exec('git', ['merge-base', '--is-ancestor', localRef, target.trackingRef], { cwd: repoRoot })).code === 0
    if (canFastForward) {
      const [oldOidRaw, newOidRaw] = await Promise.all([
        gitMaybe(exec, repoRoot, ['rev-parse', '--verify', localRef]),
        gitMaybe(exec, repoRoot, ['rev-parse', '--verify', target.trackingRef]),
      ])
      const oldOid = oldOidRaw?.trim() ?? ''
      const newOid = newOidRaw?.trim() ?? ''
      if (oldOid !== '' && newOid !== '' && oldOid !== newOid) {
        await git(exec, repoRoot, ['update-ref', localRef, newOid, oldOid])
      }
    }
  }
  return branch
}

/**
 * Create an explicit empty initial commit (`git commit --allow-empty --only -m
 * "Initial commit" --`) in a freshly initialized (unborn HEAD) repository.
 * Refuses if HEAD already resolves to a commit, and `--only --` guarantees
 * neither staged nor untracked working-tree files are ever added or committed.
 */
export async function createInitialEmptyCommit(
  exec: Exec,
  toplevel: string,
): Promise<{ branch: string; oid: string }> {
  const existingHead = await gitMaybe(exec, toplevel, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  if (existingHead !== undefined && existingHead.trim() !== '') {
    throw new GitError(['commit', '--allow-empty'], 1, 'repository already has commits')
  }
  await git(exec, toplevel, ['commit', '--allow-empty', '--only', '-m', 'Initial commit', '--'])
  const [branchRaw, oidRaw] = await Promise.all([
    gitMaybe(exec, toplevel, ['branch', '--show-current']),
    git(exec, toplevel, ['rev-parse', 'HEAD']),
  ])
  return {
    branch: branchRaw?.trim() || 'HEAD',
    oid: oidRaw.trim(),
  }
}

/**
 * Sync remote-tracking refs: fetch every remote and prune tracking branches
 * the remotes no longer carry (the CLI equivalent of IDEA's "synchronize
 * remote branches"). Pure metadata — the working tree, local branches, and
 * the current checkout are untouched. A plain call is bounded by the
 * executor's hard timeout; a {@link LiveRun} lifts that for a transfer the
 * user can watch and cancel.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory (fetch is repository-wide).
 * @param live - optional live output / cancellation of this run.
 */
export async function fetchAll(exec: Exec, repoRoot: string, live?: LiveRun): Promise<void> {
  if (live === undefined) {
    await git(exec, repoRoot, FETCH_ARGS)
    return
  }
  // One fetch per remote instead of `--all --progress`: with several remotes
  // git runs a child per remote and never hands it `--progress`, so the
  // counters would silently vanish exactly in the fork setups that have them.
  // Like `--all`, a failing remote does not stop the others.
  let failure: { code: number; messages: string[] } | undefined
  for (const remote of await fetchableRemotes(exec, repoRoot)) {
    live.onRemote?.(remote)
    // `--progress` because git only draws its counters on a terminal otherwise.
    const result = await exec('git', ['fetch', remote, '--prune', '--progress'], { cwd: repoRoot, ...liveExecOptions(live) })
    if (result.cancelled) throw new CancelledError()
    if (result.code !== 0) {
      failure ??= { code: result.code, messages: [] }
      // git's words without the thousand progress redraws before them, and
      // under a head that names the remote and its address: `git fetch --all`
      // itself reports neither, and a remote whose address was moved out
      // from under it is the failure the user must act on.
      failure.messages.push(`remote "${remote}" (url: ${await remoteUrl(exec, repoRoot, remote)})\n${stripProgress(result.stderr)}`)
    }
  }
  // The error names the command the user knows, not the per-remote plumbing.
  if (failure !== undefined) throw new GitError(FETCH_ARGS, failure.code, failure.messages.join('\n'))
}

/** The fetch every plain sync runs. */
const FETCH_ARGS: readonly string[] = ['fetch', '--all', '--prune']

/**
 * The address one remote points at. Read only after that remote's fetch
 * failed: the address is the one fact the failure message needs, and a
 * healthy fetch never pays for it.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param remote - remote name.
 * @returns the remote's address, or an empty string when git cannot say.
 */
async function remoteUrl(exec: Exec, repoRoot: string, remote: string): Promise<string> {
  const url = await gitMaybe(exec, repoRoot, ['remote', 'get-url', remote])
  return url?.trim() ?? ''
}

/**
 * The remotes `git fetch --all` would visit: all of them except those marked
 * `remote.<name>.skipFetchAll` — a live run walks them itself.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @returns remote names, in git's order.
 */
async function fetchableRemotes(exec: Exec, repoRoot: string): Promise<string[]> {
  const names = (await git(exec, repoRoot, ['remote'])).split('\n').map(line => line.trim()).filter(line => line !== '')
  const flags = await gitMaybe(exec, repoRoot, ['config', '--bool', '--get-regexp', '^remote\\..+\\.skipfetchall$'])
  const skipped = new Set<string>()
  for (const line of (flags ?? '').split('\n')) {
    const name = /^remote\.(.+)\.skipfetchall\s+true$/i.exec(line.trim())?.[1]
    if (name !== undefined) skipped.add(name)
  }
  return names.filter(name => !skipped.has(name))
}

/** A live run's patience with a silent git: long enough for a remote that
 * takes minutes to enumerate a huge repository (or a pre-push hook that runs
 * the test suite), short enough that a stuck connection is not left spinning
 * for good. */
export const LIVE_IDLE_TIMEOUT_MS = 5 * 60_000

/**
 * The executor options that make one git run live: no whole-run cap, only
 * {@link LIVE_IDLE_TIMEOUT_MS} of silence, plus the caller's output sink and
 * cancellation signal.
 * @param live - the run's live channel.
 * @returns options to spread into an {@link Exec} call (next to `cwd`).
 */
export function liveExecOptions(live: LiveRun): Pick<ExecOptions, 'idleTimeoutMs' | 'onOutput' | 'signal'> {
  return {
    idleTimeoutMs: LIVE_IDLE_TIMEOUT_MS,
    ...live.onOutput === undefined ? {} : { onOutput: live.onOutput },
    ...live.signal === undefined ? {} : { signal: live.signal },
  }
}

/** Watching and stopping one long git run (a fetch the UI shows progress for). */
export interface LiveRun {
  /** git's stdout and stderr text as it is written. */
  onOutput?: (chunk: string) => void
  /** The fetch moves on to this remote; its output follows. */
  onRemote?: (remote: string) => void
  /** Aborting kills git; the call then throws {@link CancelledError}. */
  signal?: AbortSignal
  /** The fetch is over and the fast-forward begins — the last step, which
   * is quick and not worth interrupting half way. */
  onMerge?: () => void
}

/** A live run its caller aborted — not a failure anyone needs to hear about. */
export class CancelledError extends Error {
  constructor() {
    super('Cancelled')
    this.name = 'CancelledError'
  }
}

/** Outcome of {@link updateBranch}: the branch touched and whether it moved. */
export interface UpdateOutcome {
  branch: string
  updated: boolean
  strategy?: UpdateStrategy
}

/** Options controlling {@link updateBranch}. */
export interface UpdateBranchOptions {
  /** Sync strategy; defaults to `ff-only`. */
  strategy?: UpdateStrategy
  /** Skip `fetchAll` when the caller already synced remotes. */
  skipFetch?: boolean
  /** Automatically stash and reapply local tracked changes (`--autostash`). */
  autostash?: boolean
  /** Filesystem existence seam for probing MERGE_HEAD / rebase state in tests. */
  pathExists?: (path: string) => boolean
}

/** Structured recoverable failure raised by {@link updateBranch}. */
export class UpdateRecoveryError extends Error {
  constructor(
    message: string,
    readonly details: UpdateFailureDetails,
    readonly httpStatus: number = 400,
  ) {
    super(message)
    this.name = 'UpdateRecoveryError'
  }
}

async function safeGitMaybe(exec: Exec, cwd: string, args: readonly string[]): Promise<string | undefined> {
  try {
    return await gitMaybe(exec, cwd, args)
  } catch {
    // Scripted test executors throw on unscripted diagnostic calls; degrade cleanly.
    return undefined
  }
}

/**
 * Resolve the checkout's git directory directly from the filesystem (walking
 * upward for `.git` directory or linked-worktree `gitdir:` file), avoiding an
 * extra git process spawn on every update call.
 */
async function resolveGitDirFromFs(cwd: string): Promise<string | undefined> {
  let cursor = cwd
  for (;;) {
    const candidate = join(cursor, '.git')
    try {
      const info = await stat(candidate)
      if (info.isDirectory()) return candidate
      if (info.isFile()) {
        const text = await readFile(candidate, 'utf8')
        const firstLine = (text.split(/\r?\n/, 1)[0] ?? '').trim()
        if (!firstLine.startsWith('gitdir:')) return undefined
        const target = firstLine.slice('gitdir:'.length).trim()
        return target === '' ? undefined : resolve(dirname(candidate), target)
      }
      return undefined
    } catch {
      const parent = dirname(cursor)
      if (parent === cursor) return undefined
      cursor = parent
    }
  }
}

function detectInProgressOpInGitDir(
  gitDir: string,
  pathExists: (path: string) => boolean = existsSync,
): UpdateInProgressOp | undefined {
  if (
    pathExists(join(gitDir, 'rebase-merge'))
    || pathExists(join(gitDir, 'rebase-apply'))
    || pathExists(join(gitDir, 'REBASE_HEAD'))
  ) {
    return 'rebase'
  }
  if (pathExists(join(gitDir, 'MERGE_HEAD')) || pathExists(join(gitDir, 'SQUASH_MSG'))) {
    return 'merge'
  }
  if (pathExists(join(gitDir, 'CHERRY_PICK_HEAD'))) {
    return 'cherry-pick'
  }
  if (pathExists(join(gitDir, 'REVERT_HEAD'))) {
    return 'revert'
  }
  return undefined
}

/**
 * Low-cost filesystem probe for an unfinished merge/rebase/cherry-pick/revert
 * in a worktree's own gitdir (zero git spawns).
 */
export async function detectWorktreeInProgressOp(
  cwd: string,
  pathExists: (path: string) => boolean = existsSync,
): Promise<UpdateInProgressOp | undefined> {
  const gitDir = await resolveGitDirFromFs(cwd)
  if (gitDir === undefined) return undefined
  return detectInProgressOpInGitDir(gitDir, pathExists)
}

/**
 * Detect whether `cwd`'s git directory currently holds an unfinished merge or
 * rebase (works for both main checkouts and linked worktrees with zero git
 * spawns on real directories).
 */
export async function detectInProgressUpdateOp(
  exec: Exec,
  cwd: string,
  pathExists: (path: string) => boolean = existsSync,
  allowGitFallback = false,
): Promise<UpdateInProgressOp | undefined> {
  let gitDir = await resolveGitDirFromFs(cwd)
  if (gitDir === undefined && allowGitFallback) {
    const raw = (await safeGitMaybe(exec, cwd, ['rev-parse', '--git-dir']))?.trim()
    if (raw !== undefined && raw !== '') gitDir = resolve(cwd, raw)
  }
  if (gitDir === undefined) return undefined
  return detectInProgressOpInGitDir(gitDir, pathExists)
}

/** List unmerged (conflicted) file paths in the working tree. */
export async function listConflictedFiles(exec: Exec, cwd: string): Promise<string[]> {
  const raw = await safeGitMaybe(exec, cwd, ['diff', '--name-only', '--diff-filter=U'])
  if (raw === undefined) return []
  const seen = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed !== '') seen.add(trimmed)
  }
  return [...seen].sort((a, b) => a.localeCompare(b))
}

/** Read the original branch name saved by Git during an in-progress rebase. */
async function readRebaseHeadBranch(cwd: string): Promise<string | undefined> {
  const gitDir = await resolveGitDirFromFs(cwd)
  if (gitDir === undefined) return undefined
  for (const dir of ['rebase-merge', 'rebase-apply']) {
    try {
      const raw = (await readFile(join(gitDir, dir, 'head-name'), 'utf8')).trim()
      if (raw.startsWith('refs/heads/')) return raw.slice('refs/heads/'.length)
      if (raw !== '' && raw !== 'detached HEAD') return raw
    } catch {
      // Directory does not exist or has no head-name; try next.
    }
  }
  return undefined
}

/** Snapshot branch, upstream, ahead/behind counts, dirty count, and conflict state. */
async function inspectUpdateContext(
  exec: Exec,
  cwd: string,
  pathExists: (path: string) => boolean = existsSync,
): Promise<{
  branch: string
  upstream: string | undefined
  ahead: number
  behind: number
  dirty: number
  inProgressOp: UpdateInProgressOp | undefined
  conflictedFiles: string[]
}> {
  const [branchRaw, upstreamRaw, statusRaw, inProgressOp, conflictedFiles] = await Promise.all([
    safeGitMaybe(exec, cwd, ['branch', '--show-current']),
    safeGitMaybe(exec, cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']),
    safeGitMaybe(exec, cwd, ['status', '--porcelain']),
    detectInProgressUpdateOp(exec, cwd, pathExists, true),
    listConflictedFiles(exec, cwd),
  ])
  let branch = branchRaw?.trim() ?? ''
  let upstreamTrimmed = upstreamRaw?.trim() ?? ''
  if (branch === '' && inProgressOp === 'rebase') {
    const rebaseBranch = await readRebaseHeadBranch(cwd)
    if (rebaseBranch !== undefined) {
      branch = rebaseBranch
      if (upstreamTrimmed === '' || upstreamTrimmed === '@{u}') {
        upstreamTrimmed = (await safeGitMaybe(exec, cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{u}`]))?.trim() ?? ''
      }
    }
  }
  const upstream = upstreamTrimmed === '' || upstreamTrimmed === '@{u}' ? undefined : upstreamTrimmed
  const dirty = statusRaw === undefined
    ? 0
    : statusRaw.split(/\r?\n/).filter(line => line.trim() !== '').length

  let ahead = 0
  let behind = 0
  if (upstream !== undefined) {
    const lr = (await safeGitMaybe(exec, cwd, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']))?.trim()
    if (lr !== undefined) {
      const match = /^(\d+)\s+(\d+)$/.exec(lr)
      if (match !== null) {
        ahead = Number(match[1])
        behind = Number(match[2])
      }
    }
  }
  return { branch, upstream, ahead, behind, dirty, inProgressOp, conflictedFiles }
}

const DIVERGED_PATTERN = /not possible to fast-forward|diverging branches can't be fast-forwarded/i
const DIRTY_PATTERN = /would be overwritten by merge|please commit your changes or stash them|cannot rebase: you have unstaged changes|cannot rebase: your index contains uncommitted changes|untracked working tree files would be overwritten/i
const NO_UPSTREAM_PATTERN = /no upstream configured|does not have (?:an |any )?upstream|no tracking information for the current branch|unknown revision.*@\{u\}/i
const STASH_CONFLICT_PATTERN = /applying autostash resulted in conflicts|could not restore untracked files from stash|autostash.*conflict/i

function buildFailureDetails(
  kind: UpdateFailureDetails['kind'],
  ctx: Awaited<ReturnType<typeof inspectUpdateContext>>,
  overrides: { source?: UpdateFailureSource; operation?: UpdateInProgressOp; conflictedFiles?: string[] } = {},
): UpdateFailureDetails {
  const files = overrides.conflictedFiles ?? ctx.conflictedFiles
  return {
    kind,
    ...(overrides.source === undefined ? {} : { source: overrides.source }),
    branch: ctx.branch,
    ...(ctx.upstream === undefined ? {} : { upstream: ctx.upstream }),
    ahead: ctx.ahead,
    behind: ctx.behind,
    dirty: ctx.dirty,
    ...(overrides.operation === undefined ? {} : { operation: overrides.operation }),
    ...(files.length === 0 ? {} : { conflictedFiles: files }),
  }
}

/** Options controlling {@link integrateBranch}. */
export interface BranchIntegrateOptions {
  /** Automatically stash and reapply local uncommitted changes (`--autostash`). */
  autostash?: boolean
  /** Filesystem existence seam for probing MERGE_HEAD / rebase state in tests. */
  pathExists?: (path: string) => boolean
}

/** Outcome of {@link integrateBranch}. */
export interface BranchIntegrateOutcome {
  branch: string
  target: string
  mode: BranchIntegrateMode
  updated: boolean
}

/** Snapshot current branch context relative to an explicit integration target branch. */
async function inspectIntegrateContext(
  exec: Exec,
  cwd: string,
  target: string,
  pathExists: (path: string) => boolean = existsSync,
): Promise<Awaited<ReturnType<typeof inspectUpdateContext>>> {
  const base = await inspectUpdateContext(exec, cwd, pathExists)
  let ahead = 0
  let behind = 0
  const lr = (await safeGitMaybe(exec, cwd, ['rev-list', '--left-right', '--count', `HEAD...${target}`]))?.trim()
  if (lr !== undefined) {
    const match = /^(\d+)\s+(\d+)$/.exec(lr)
    if (match !== null) {
      ahead = Number(match[1])
      behind = Number(match[2])
    }
  }
  return {
    ...base,
    upstream: target,
    ahead,
    behind,
  }
}

/**
 * Merge another branch into the current checkout (`git merge --no-edit <target>`)
 * or rebase the current branch onto it (`git rebase <target>`).
 *
 * Reuses the exact same {@link UpdateRecoveryError} state machine as {@link updateBranch}:
 * - In-progress merge/rebase -> `in_progress` (409)
 * - Dirty working tree refusal -> `dirty` (400)
 * - Merge/rebase conflict -> `conflict` (409) with conflict markers preserved
 * - Autostash reapply conflict -> `stash_conflict` (409)
 * @param exec - executor seam.
 * @param cwd - worktree directory whose checked-out branch is updated.
 * @param target - source branch display name (local branch or remote-tracking ref).
 * @param mode - `'merge'` or `'rebase'`.
 * @param options - `autostash` and test seams.
 */
export async function integrateBranch(
  exec: Exec,
  cwd: string,
  target: string,
  mode: BranchIntegrateMode,
  options: BranchIntegrateOptions = {},
): Promise<BranchIntegrateOutcome> {
  const autostash = options.autostash === true
  const pathExists = options.pathExists ?? existsSync

  const existingOp = await detectInProgressUpdateOp(exec, cwd, pathExists)
  if (existingOp !== undefined) {
    const ctx = await inspectIntegrateContext(exec, cwd, target, pathExists)
    throw new UpdateRecoveryError(
      `A git ${existingOp} is already in progress; resolve conflicts or abort before continuing.`,
      buildFailureDetails('in_progress', ctx, { source: 'integrate', operation: existingOp }),
      409,
    )
  }

  const currentBranch = (await safeGitMaybe(exec, cwd, ['branch', '--show-current']))?.trim() ?? ''
  if (currentBranch === '') {
    throw new Error('Cannot merge or rebase while HEAD is detached')
  }
  if (currentBranch === target) {
    throw new Error(`Cannot ${mode} branch "${target}" onto itself`)
  }

  const resolved = await resolveBranch(exec, cwd, target)
  if (resolved === undefined) {
    throw new GitError([mode], 1, `branch "${target}" not found`)
  }

  const before = (await git(exec, cwd, ['rev-parse', 'HEAD'])).trim()
  const runArgs: string[] = mode === 'merge'
    ? ['-c', 'core.editor=:', 'merge', '--no-edit', ...(autostash ? ['--autostash'] : []), target]
    : ['-c', 'core.editor=:', '-c', 'sequence.editor=:', 'rebase', ...(autostash ? ['--autostash'] : []), target]

  try {
    await git(exec, cwd, runArgs, { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' })
  } catch (error) {
    if (!(error instanceof GitError)) throw error
    const combined = `${error.message}\n${error.stderr}`
    const ctx = await inspectIntegrateContext(exec, cwd, target, pathExists)

    if (ctx.inProgressOp !== undefined) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('conflict', ctx, { source: 'integrate', operation: ctx.inProgressOp }),
        409,
      )
    }

    if (ctx.conflictedFiles.length > 0 || STASH_CONFLICT_PATTERN.test(combined)) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('stash_conflict', ctx, { source: 'integrate', operation: mode }),
        409,
      )
    }

    if (DIRTY_PATTERN.test(combined)) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('dirty', ctx, { source: 'integrate', operation: mode }),
        400,
      )
    }

    throw error
  }

  if (autostash) {
    const conflicts = await listConflictedFiles(exec, cwd)
    if (conflicts.length > 0) {
      const ctx = await inspectIntegrateContext(exec, cwd, target, pathExists)
      throw new UpdateRecoveryError(
        'Applying autostash resulted in conflicts.',
        buildFailureDetails('stash_conflict', ctx, {
          source: 'integrate',
          operation: mode,
          conflictedFiles: conflicts,
        }),
        409,
      )
    }
  }

  const after = (await git(exec, cwd, ['rev-parse', 'HEAD'])).trim()
  const branch = (await gitMaybe(exec, cwd, ['branch', '--show-current']))?.trim() || currentBranch
  return {
    branch,
    target,
    mode,
    updated: before !== after,
  }
}

/**
 * Update the CURRENT checkout: fetch every remote (unless `skipFetch`), then
 * update the branch checked out by `cwd` to its upstream (`@{u}`).
 *
 * Default strategy is `--ff-only`: diverged branches, dirty working trees,
 * and missing upstreams surface as {@link UpdateRecoveryError} with structured
 * repository facts so the UI can guide the user through merge, rebase,
 * autostash, hard reset, or Agent handoff. Explicit `merge` / `rebase` leave
 * conflict markers intact on conflict and raise `conflict` (`409`).
 * @param exec - executor seam.
 * @param cwd - directory whose checked-out branch is updated.
 * @param live - optional live output / cancellation of the fetch step.
 * @param options - sync strategy, `skipFetch`, and `autostash` options.
 */
export async function updateBranch(
  exec: Exec,
  cwd: string,
  live?: LiveRun,
  options: UpdateBranchOptions = {},
): Promise<UpdateOutcome> {
  const strategy: UpdateStrategy = options.strategy ?? 'ff-only'
  const skipFetch = options.skipFetch === true
  const autostash = options.autostash === true
  const pathExists = options.pathExists ?? existsSync

  const existingOp = await detectInProgressUpdateOp(exec, cwd, pathExists)
  if (existingOp !== undefined) {
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    throw new UpdateRecoveryError(
      `A git ${existingOp} is already in progress; resolve conflicts or abort before updating.`,
      buildFailureDetails('in_progress', ctx, { operation: existingOp }),
      409,
    )
  }

  if (!skipFetch) {
    await fetchAll(exec, cwd, live)
    // Cancelled in the instant between the fetch ending and now: honour it,
    // never move the user's branch after they said stop.
    if (live?.signal?.aborted) throw new CancelledError()
  }
  live?.onMerge?.()
  const before = (await git(exec, cwd, ['rev-parse', 'HEAD'])).trim()

  const runArgs: string[] =
    strategy === 'reset-hard'
      ? ['reset', '--hard', '@{u}']
      : strategy === 'merge'
        ? ['-c', 'core.editor=:', 'merge', '--no-edit', ...(autostash ? ['--autostash'] : []), '@{u}']
        : strategy === 'rebase'
          ? ['-c', 'core.editor=:', '-c', 'sequence.editor=:', 'rebase', ...(autostash ? ['--autostash'] : []), '@{u}']
          : ['merge', '--ff-only', ...(autostash ? ['--autostash'] : []), '@{u}']

  const nonInteractiveEditorEnv = (strategy === 'merge' || strategy === 'rebase')
    ? { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' }
    : undefined

  try {
    await git(exec, cwd, runArgs, nonInteractiveEditorEnv)
  } catch (error) {
    if (!(error instanceof GitError)) throw error
    const combined = `${error.message}\n${error.stderr}`
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)

    if (ctx.inProgressOp !== undefined) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('conflict', ctx, { operation: ctx.inProgressOp }),
        409,
      )
    }

    if (ctx.conflictedFiles.length > 0 || STASH_CONFLICT_PATTERN.test(combined)) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('stash_conflict', ctx, {
          ...(strategy === 'merge' || strategy === 'rebase' ? { operation: strategy } : {}),
        }),
        409,
      )
    }

    if (NO_UPSTREAM_PATTERN.test(combined)) {
      throw new UpdateRecoveryError(error.message, buildFailureDetails('no_upstream', ctx), 400)
    }

    if (DIVERGED_PATTERN.test(combined)) {
      throw new UpdateRecoveryError(error.message, buildFailureDetails('diverged', ctx), 400)
    }

    if (DIRTY_PATTERN.test(combined)) {
      const kind = ctx.ahead > 0 && ctx.behind > 0 ? 'diverged' : 'dirty'
      throw new UpdateRecoveryError(error.message, buildFailureDetails(kind, ctx), 400)
    }

    throw error
  }

  // Some Git versions return exit 0 on `rebase --autostash` / `merge --autostash`
  // even when reapplying the autostash produced unmerged conflicts.
  if (autostash) {
    const conflicts = await listConflictedFiles(exec, cwd)
    if (conflicts.length > 0) {
      const ctx = await inspectUpdateContext(exec, cwd, pathExists)
      throw new UpdateRecoveryError(
        'Applying autostash resulted in conflicts.',
        buildFailureDetails('stash_conflict', ctx, {
          ...(strategy === 'merge' || strategy === 'rebase' ? { operation: strategy } : {}),
          conflictedFiles: conflicts,
        }),
        409,
      )
    }
  }

  const after = (await git(exec, cwd, ['rev-parse', 'HEAD'])).trim()
  const branch = (await gitMaybe(exec, cwd, ['branch', '--show-current']))?.trim() ?? ''
  return {
    branch,
    updated: before !== after,
    ...(options.strategy === undefined ? {} : { strategy }),
  }
}

/**
 * Resolve `.git/SQUASH_MSG` when the checkout holds an unfinished
 * `git merge --squash` (no `MERGE_HEAD`, `SQUASH_MSG` present).
 */
async function resolveSquashMsgPath(
  exec: Exec,
  cwd: string,
  pathExists: (path: string) => boolean = existsSync,
): Promise<string | undefined> {
  let gitDir = await resolveGitDirFromFs(cwd)
  if (gitDir === undefined) {
    const raw = (await safeGitMaybe(exec, cwd, ['rev-parse', '--git-dir']))?.trim()
    if (raw !== undefined && raw !== '') gitDir = resolve(cwd, raw)
  }
  if (gitDir === undefined) return undefined
  if (pathExists(join(gitDir, 'MERGE_HEAD'))) return undefined
  const squashPath = join(gitDir, 'SQUASH_MSG')
  return pathExists(squashPath) ? squashPath : undefined
}

/**
 * Abort an in-progress merge or rebase in `cwd` and restore the pre-sync state.
 * @param exec - executor seam.
 * @param cwd - worktree directory holding the unfinished operation.
 * @param expectedOp - optional operation hint; the actual detected operation wins.
 * @param pathExists - optional fs existence seam for tests.
 */
export async function abortUpdate(
  exec: Exec,
  cwd: string,
  expectedOp?: UpdateInProgressOp,
  pathExists: (path: string) => boolean = existsSync,
): Promise<{ aborted: true; operation: UpdateInProgressOp; branch: string }> {
  const detected = await detectInProgressUpdateOp(exec, cwd, pathExists, true)
  const operation = detected ?? expectedOp
  if (operation === undefined) {
    throw new Error('No merge, rebase, cherry-pick, or revert is currently in progress')
  }
  if (operation === 'merge') {
    const squashMsgPath = await resolveSquashMsgPath(exec, cwd, pathExists)
    if (squashMsgPath !== undefined) {
      await git(exec, cwd, ['reset', '--merge'])
      await rm(squashMsgPath, { force: true }).catch(() => {})
      const branch = (await gitMaybe(exec, cwd, ['branch', '--show-current']))?.trim() ?? ''
      return { aborted: true, operation, branch }
    }
  }
  await git(exec, cwd, [operation, '--abort'])
  const branch = (await gitMaybe(exec, cwd, ['branch', '--show-current']))?.trim() ?? ''
  return { aborted: true, operation, branch }
}

/** Read which unmerged index stages (1=base, 2=ours, 3=theirs) exist for one file. */
async function readUnmergedStages(exec: Exec, cwd: string, file: string): Promise<Set<number>> {
  const raw = await safeGitMaybe(exec, cwd, ['ls-files', '-u', '--', file])
  const stages = new Set<number>()
  if (raw === undefined) return stages
  for (const line of raw.split(/\r?\n/)) {
    const match = /^\d+\s+[0-9a-f]+\s+([123])\t/.exec(line)
    if (match !== null) stages.add(Number(match[1]))
  }
  return stages
}

/**
 * Resolve selected conflicted files by accepting either local (`ours`, Yours)
 * or incoming remote (`theirs`, Theirs) versions and staging the result.
 *
 * During a `rebase`, Git swaps its own `--ours` (upstream) and `--theirs`
 * (replayed local commit) meanings; this helper maps user-facing `ours`/`theirs`
 * to the corresponding Git flag so "Yours" always keeps local work and "Theirs"
 * always accepts incoming remote changes. Delete/modify conflicts where the
 * chosen side deleted the file are resolved with `git rm -f -- <file>`.
 * @param exec - executor seam.
 * @param cwd - worktree root holding the conflicts.
 * @param files - repo-relative paths of conflicted files to resolve.
 * @param side - `ours` (local/Yours) or `theirs` (incoming/Theirs).
 * @param pathExists - optional fs existence seam for tests.
 */
export async function resolveUpdateConflicts(
  exec: Exec,
  cwd: string,
  files: readonly string[],
  side: 'ours' | 'theirs',
  pathExists: (path: string) => boolean = existsSync,
): Promise<{
  resolved: string[]
  side: 'ours' | 'theirs'
  remainingFiles: string[]
  operation?: UpdateInProgressOp
}> {
  const operation = await detectInProgressUpdateOp(exec, cwd, pathExists, true)
  const currentConflicts = new Set(await listConflictedFiles(exec, cwd))
  if (currentConflicts.size === 0) {
    throw new Error('No conflicted files are currently present')
  }
  const targets: string[] = []
  for (const file of files) {
    const normalized = file.replace(/\\/g, '/')
    if (!currentConflicts.has(normalized)) {
      throw new Error(`File "${file}" is not currently conflicted`)
    }
    if (!targets.includes(normalized)) targets.push(normalized)
  }
  if (targets.length === 0) {
    throw new Error('At least one conflicted file is required')
  }

  // Rebase replays local commits on top of upstream, inverting Git's stage 2/3.
  const gitSide: 'ours' | 'theirs' = operation === 'rebase'
    ? (side === 'ours' ? 'theirs' : 'ours')
    : side
  const targetStage = gitSide === 'ours' ? 2 : 3
  const checkoutFlag = gitSide === 'ours' ? '--ours' : '--theirs'

  for (const file of targets) {
    const stages = await readUnmergedStages(exec, cwd, file)
    if (stages.size > 0 && !stages.has(targetStage)) {
      await git(exec, cwd, ['rm', '-f', '--', file])
    } else {
      await git(exec, cwd, ['checkout', checkoutFlag, '--', file])
      await git(exec, cwd, ['add', '--', file])
    }
  }

  const remainingFiles = await listConflictedFiles(exec, cwd)
  return {
    resolved: targets,
    side,
    remainingFiles,
    ...(operation === undefined ? {} : { operation }),
  }
}

/**
 * Complete an in-progress merge (`git commit --no-edit`) or rebase
 * (`git rebase --continue`) after all conflicted files have been resolved.
 * Raises {@link UpdateRecoveryError} (`conflict`, HTTP 409) when unresolved
 * files remain or when a multi-commit rebase hits another conflict.
 * @param exec - executor seam.
 * @param cwd - worktree root holding the in-progress operation.
 * @param expectedOp - optional operation hint; detected operation wins.
 * @param pathExists - optional fs existence seam for tests.
 */
export async function continueUpdate(
  exec: Exec,
  cwd: string,
  expectedOp?: UpdateInProgressOp,
  pathExists: (path: string) => boolean = existsSync,
): Promise<{ completed: true; operation: UpdateInProgressOp; branch: string }> {
  const detected = await detectInProgressUpdateOp(exec, cwd, pathExists, true)
  const operation = detected ?? expectedOp
  if (operation === undefined) {
    throw new Error('No merge, rebase, cherry-pick, or revert is currently in progress')
  }

  const pending = await listConflictedFiles(exec, cwd)
  if (pending.length > 0) {
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    throw new UpdateRecoveryError(
      'Unresolved conflicts remain; resolve all conflicted files before continuing.',
      buildFailureDetails('conflict', ctx, { operation, conflictedFiles: pending }),
      409,
    )
  }

  const squashMsgPath = operation === 'merge'
    ? await resolveSquashMsgPath(exec, cwd, pathExists)
    : undefined

  let args: string[]
  if (squashMsgPath !== undefined) {
    const msgText = (await readFile(squashMsgPath, 'utf8').catch(() => '')).trim()
    args = msgText !== ''
      ? ['-c', 'core.editor=:', 'commit', '-F', squashMsgPath]
      : ['-c', 'core.editor=:', 'commit', '-m', 'Squash merge']
  } else {
    args = operation === 'rebase'
      ? ['-c', 'core.editor=:', '-c', 'sequence.editor=:', 'rebase', '--continue']
      : operation === 'cherry-pick'
        ? ['-c', 'core.editor=:', 'cherry-pick', '--continue']
        : operation === 'revert'
          ? ['-c', 'core.editor=:', 'revert', '--continue']
          : ['-c', 'core.editor=:', 'commit', '--no-edit']
  }

  try {
    await git(exec, cwd, args, { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' })
  } catch (error) {
    if (!(error instanceof GitError)) throw error
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    if (ctx.inProgressOp !== undefined || ctx.conflictedFiles.length > 0) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('conflict', ctx, { operation: ctx.inProgressOp ?? operation }),
        409,
      )
    }
    throw error
  }

  if (squashMsgPath !== undefined) {
    await rm(squashMsgPath, { force: true }).catch(() => {})
  }

  const branch = (await gitMaybe(exec, cwd, ['branch', '--show-current']))?.trim() ?? ''
  return { completed: true, operation, branch }
}

const FULL_COMMIT_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

/**
 * Cherry-pick a single commit onto the current checkout (`git cherry-pick <oid>`).
 * Conflicts preserve the cherry-pick state and raise {@link UpdateRecoveryError}
 * (`conflict`, 409, `operation: 'cherry-pick'`) so the unified conflict resolver
 * handles resolution, abort, continue, and Agent handoff.
 */
export async function cherryPickCommit(
  exec: Exec,
  cwd: string,
  oid: string,
  pathExists: (path: string) => boolean = existsSync,
): Promise<{ branch: string; oid: string; headOid: string }> {
  if (!FULL_COMMIT_OID.test(oid)) throw new Error('Invalid commit OID')
  const existingOp = await detectInProgressUpdateOp(exec, cwd, pathExists)
  if (existingOp !== undefined) {
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    throw new UpdateRecoveryError(
      `A git ${existingOp} is already in progress; resolve conflicts or abort before cherry-picking.`,
      buildFailureDetails('in_progress', { ...ctx, upstream: oid.slice(0, 7) }, { source: 'commit', operation: existingOp }),
      409,
    )
  }

  try {
    await git(exec, cwd, ['-c', 'core.editor=:', 'cherry-pick', oid], { GIT_EDITOR: 'true' })
  } catch (error) {
    if (!(error instanceof GitError)) throw error
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    if (ctx.inProgressOp !== undefined || ctx.conflictedFiles.length > 0) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('conflict', { ...ctx, upstream: oid.slice(0, 7) }, {
          source: 'commit',
          operation: ctx.inProgressOp ?? 'cherry-pick',
        }),
        409,
      )
    }
    throw error
  }

  const [branchRaw, headOid] = await Promise.all([
    gitMaybe(exec, cwd, ['branch', '--show-current']),
    git(exec, cwd, ['rev-parse', 'HEAD']),
  ])
  return { branch: branchRaw?.trim() ?? '', oid, headOid: headOid.trim() }
}

/**
 * Revert a single commit on the current checkout (`git revert --no-edit <oid>`).
 * Merge commits automatically pass `-m 1` (first-parent mainline view).
 * Conflicts preserve `REVERT_HEAD` and raise {@link UpdateRecoveryError}.
 */
export async function revertCommit(
  exec: Exec,
  cwd: string,
  oid: string,
  pathExists: (path: string) => boolean = existsSync,
): Promise<{ branch: string; oid: string; headOid: string }> {
  if (!FULL_COMMIT_OID.test(oid)) throw new Error('Invalid commit OID')
  const existingOp = await detectInProgressUpdateOp(exec, cwd, pathExists)
  if (existingOp !== undefined) {
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    throw new UpdateRecoveryError(
      `A git ${existingOp} is already in progress; resolve conflicts or abort before reverting.`,
      buildFailureDetails('in_progress', { ...ctx, upstream: oid.slice(0, 7) }, { source: 'commit', operation: existingOp }),
      409,
    )
  }

  const parentsLine = (await safeGitMaybe(exec, cwd, ['rev-list', '--parents', '-n', '1', oid]))?.trim() ?? ''
  const parentCount = Math.max(0, parentsLine.split(/\s+/).filter(Boolean).length - 1)
  const revertArgs = parentCount > 1
    ? ['-c', 'core.editor=:', 'revert', '--no-edit', '-m', '1', oid]
    : ['-c', 'core.editor=:', 'revert', '--no-edit', oid]

  try {
    await git(exec, cwd, revertArgs, { GIT_EDITOR: 'true' })
  } catch (error) {
    if (!(error instanceof GitError)) throw error
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    if (ctx.inProgressOp !== undefined || ctx.conflictedFiles.length > 0) {
      throw new UpdateRecoveryError(
        error.message,
        buildFailureDetails('conflict', { ...ctx, upstream: oid.slice(0, 7) }, {
          source: 'commit',
          operation: ctx.inProgressOp ?? 'revert',
        }),
        409,
      )
    }
    throw error
  }

  const [branchRaw, headOid] = await Promise.all([
    gitMaybe(exec, cwd, ['branch', '--show-current']),
    git(exec, cwd, ['rev-parse', 'HEAD']),
  ])
  return { branch: branchRaw?.trim() ?? '', oid, headOid: headOid.trim() }
}

/**
 * Reset the current checkout to a target commit (`git reset --soft|--mixed|--hard <oid>`).
 */
export async function resetBranchToCommit(
  exec: Exec,
  cwd: string,
  oid: string,
  mode: CommitResetMode,
  pathExists: (path: string) => boolean = existsSync,
): Promise<{ branch: string; oid: string; mode: CommitResetMode }> {
  if (!FULL_COMMIT_OID.test(oid)) throw new Error('Invalid commit OID')
  const existingOp = await detectInProgressUpdateOp(exec, cwd, pathExists)
  if (existingOp !== undefined) {
    const ctx = await inspectUpdateContext(exec, cwd, pathExists)
    throw new UpdateRecoveryError(
      `A git ${existingOp} is already in progress; resolve conflicts or abort before resetting.`,
      buildFailureDetails('in_progress', { ...ctx, upstream: oid.slice(0, 7) }, { source: 'commit', operation: existingOp }),
      409,
    )
  }

  await git(exec, cwd, ['reset', `--${mode}`, oid])
  const branch = (await gitMaybe(exec, cwd, ['branch', '--show-current']))?.trim() ?? ''
  return { branch, oid, mode }
}

/**
 * Create a lightweight (`git tag <name> <oid>`) or annotated
 * (`git tag -a <name> -m <message> <oid>`) tag on a commit.
 */
export async function createTag(
  exec: Exec,
  cwd: string,
  name: string,
  oid: string,
  message?: string,
): Promise<{ tag: string; oid: string; annotated: boolean }> {
  const trimmedName = name.trim()
  if (trimmedName === '' || trimmedName.startsWith('-')) {
    throw new Error('Invalid tag name')
  }
  if (!FULL_COMMIT_OID.test(oid)) throw new Error('Invalid commit OID')
  await git(exec, cwd, ['check-ref-format', `refs/tags/${trimmedName}`])
  const trimmedMessage = message?.trim() ?? ''
  if (trimmedMessage !== '') {
    await git(exec, cwd, ['tag', '-a', trimmedName, '-m', trimmedMessage, oid])
    return { tag: trimmedName, oid, annotated: true }
  }
  await git(exec, cwd, ['tag', trimmedName, oid])
  return { tag: trimmedName, oid, annotated: false }
}

/** Guard for route inputs: a non-empty absolute directory path. */
export function isAbsoluteDir(value: string): boolean {
  return value.trim() !== '' && isAbsolute(value)
}

/** Git status --porcelain XY codes representing unmerged (conflicted) index entries. */
const PORCELAIN_UNMERGED_CODES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])

/** Whether `git status --porcelain` output contains any unmerged/conflicted entry. */
export function hasPorcelainConflict(statusOutput: string): boolean {
  for (const rawLine of statusOutput.split(/\r?\n/)) {
    if (rawLine.length < 2) continue
    if (PORCELAIN_UNMERGED_CODES.has(rawLine.slice(0, 2))) return true
  }
  return false
}

/** Pre-delete facts of one worktree directory, for the remove-confirm dialog. */
export interface WorktreeInspect {
  /** Uncommitted-change file rows (`git status --porcelain` line count). */
  dirty: number
  /** Commits ahead of the branch's upstream; undefined when no upstream. */
  ahead: number | undefined
  /** Unfinished merge/rebase/cherry-pick/revert detected in the worktree gitdir. */
  inProgressOp?: UpdateInProgressOp
  /** True when `git status --porcelain` reports unmerged/conflicted entries. */
  conflicted?: true
}

/**
 * Inspect one worktree directory for removal: how many files carry
 * uncommitted changes (those ARE lost with the folder), how many commits
 * the checked-out branch leads its upstream by (informational only — the
 * branch ref survives `worktree remove`, so those are kept), and whether a
 * merge/rebase/cherry-pick/revert or conflict is active (zero extra git spawns).
 * @param exec - executor seam.
 * @param worktreePath - the worktree directory (absolute).
 * @param pathExists - optional filesystem existence seam for testing gitdir probes.
 */
export async function inspectWorktree(
  exec: Exec,
  worktreePath: string,
  pathExists: (path: string) => boolean = existsSync,
): Promise<WorktreeInspect> {
  const [status, inProgressOp] = await Promise.all([
    git(exec, worktreePath, ['status', '--porcelain']),
    detectWorktreeInProgressOp(worktreePath, pathExists),
  ])
  const dirty = status.split('\n').filter(line => line.trim() !== '').length
  const conflicted = hasPorcelainConflict(status)
  // No upstream (local-only branch) fails the rev-list — that is a normal
  // answer, not an error: ahead stays undefined.
  const aheadOut = await gitMaybe(exec, worktreePath, ['rev-list', '--count', '@{u}..HEAD'])
  const parsed = aheadOut === undefined ? Number.NaN : Number(aheadOut.trim())
  return {
    dirty,
    ahead: Number.isFinite(parsed) ? parsed : undefined,
    ...(inProgressOp === undefined ? {} : { inProgressOp }),
    ...(conflicted ? { conflicted: true as const } : {}),
  }
}

/**
 * Remove one linked worktree: `git worktree remove` deletes the folder and
 * the registration in one stroke. A stale registration (folder already gone
 * behind git's back) resolves through `worktree prune` instead — the outcome
 * the user asked for either way, which keeps the route idempotent.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param worktreePath - the linked worktree directory to delete (absolute).
 * @param force - pass `--force` past uncommitted changes.
 * @param dirExists - existence seam for the stale-registration branch.
 * @param sweepDir - leftover rmdir after git unregisters but the OS holds the
 * folder (Windows Permission denied on the empty directory).
 * @returns the path plus whether only a stale registration was pruned.
 * @throws GitError for the main worktree, an unregistered path, or a refused
 * removal (git's own stderr verbatim).
 */
export async function removeWorktree(
  exec: Exec,
  repoRoot: string,
  worktreePath: string,
  force: boolean,
  dirExists: DirExists = fsDirExists,
  sweepDir: SweepDir = fsSweepDir,
): Promise<{ path: string; pruned: boolean }> {
  const target = normalize(worktreePath)
  const worktrees = await listWorktrees(exec, repoRoot)
  let registered = worktrees.find(w => w.path === target)
  if (registered === undefined) {
    try {
      const realTarget = normalize(realpathSync(target))
      registered = worktrees.find((w) => {
        if (w.path === realTarget) return true
        try { return normalize(realpathSync(w.path)) === realTarget } catch { return false }
      })
    } catch {
      // Directory may already be gone (stale registration); keep undefined.
    }
  }
  if (registered === undefined) {
    throw new GitError(['worktree', 'remove'], 1, `"${target}" is not a registered worktree of this repository`)
  }
  const effectiveTarget = registered.path
  if (registered.main) {
    throw new GitError(['worktree', 'remove'], 1, 'cannot remove the main worktree')
  }
  if (!dirExists(effectiveTarget)) {
    // Stale registration: the folder is already gone, so removal means
    // clearing git's administrative record — exactly what prune does.
    await git(exec, repoRoot, ['worktree', 'prune'])
    return { path: effectiveTarget, pruned: true }
  }
  try {
    await git(exec, repoRoot, force ? ['worktree', 'remove', '--force', effectiveTarget] : ['worktree', 'remove', effectiveTarget])
    return { path: effectiveTarget, pruned: false }
  } catch (error) {
    if (!(error instanceof GitError) || !isDirBusyGitError(error)) throw error
    const remaining = (await listWorktrees(exec, repoRoot)).find(w => w.path === effectiveTarget)
    if (remaining !== undefined) throw error
    if (!dirExists(effectiveTarget)) return { path: effectiveTarget, pruned: false }
    const leftover = await sweepDir(effectiveTarget)
    if (leftover === 'occupied') throw error
    return { path: effectiveTarget, pruned: false }
  }
}

/**
 * Lightweight git belonging probe for ONE workspace directory: the three
 * facts the sidebar grouping needs and nothing else (no branch list, no
 * worktree list — {@link probeRepo} stays the full-facts path for the chip).
 *
 * All three facts come from ONE `git rev-parse` invocation: the sidebar
 * probes every registered workspace on each mount, and on Windows every git
 * call is a process spawn, so three sequential spawns per directory made the
 * startup probe cost scale with the workspace count directly. `rev-parse`
 * evaluates each flag in turn and prints one line per answer, so
 * `--show-toplevel`, `--git-common-dir`, and `--abbrev-ref HEAD` fold into a
 * single process.
 *
 * `repoRoot` — the grouping key — is derived from `--git-common-dir`, which
 * names the SHARED `<repo>/.git` from every worktree of the repository: the
 * main checkout reports it directly, a linked worktree reports the path back
 * to it. Both therefore resolve to the same repository root and group
 * together, wherever the linked folder physically lives.
 * `main` is decided without `worktree list`: a directory is the main worktree
 * exactly when its own toplevel holds that shared .git.
 * `branch` uses `--abbrev-ref HEAD`, whose detached/unborn output is git's
 * synthetic `HEAD` — normalized to null HERE so no consumer downstream ever
 * string-compares against it (the same contract the old `branch
 * --show-current` empty output mapped to).
 * @param exec - executor seam.
 * @param path - absolute directory the workspace reports.
 * @returns the facts, or undefined outside any git repository (a missing git
 * binary surfaces the same way — a non-zero exit through the seam).
 */
export async function probeWorkspaceGit(exec: Exec, path: string): Promise<WorkspaceGitFacts | undefined> {
  const res = await exec('git', REV_PARSE_FACTS, { cwd: path })
  const parsed = parseRevParseFacts(res)
  if (parsed === undefined) return undefined
  const { top, common: commonDir, branchName } = parsed
  const toplevel = normalize(top)
  // A directory whose git toplevel is an ancestor is an ordinary subdirectory,
  // not an independent worktree or repository root.
  if (!isSamePath(toplevel, path)) return undefined
  // Git outputs carry forward slashes on Windows — normalize every derived
  // path so consumers can compare against join()-built ones.
  const gitDir = normalize(resolve(path, commonDir))
  const main = isMainWorktree(toplevel, gitDir)
  const branch = branchName === '' || branchName === 'HEAD' ? null : branchName
  const [rawBaseBranch, inProgressOp] = await Promise.all([
    main ? Promise.resolve(undefined) : readWorktreeBaseBranch(toplevel),
    detectWorktreeInProgressOp(toplevel),
  ])
  const baseBranch = rawBaseBranch !== undefined && rawBaseBranch !== branch ? rawBaseBranch : undefined
  return {
    repoRoot: dirname(gitDir),
    repoName: basename(dirname(gitDir)),
    branch,
    main,
    ...(baseBranch === undefined ? {} : { baseBranch }),
    ...(inProgressOp === undefined ? {} : { inProgressOp }),
  }
}

/** Filename inside a linked worktree's gitdir storing the base branch it was created from. */
const WORKTREE_BASE_FILE = 'dsh-worktree-base'

/** Filename inside a linked PR/MR worktree's gitdir storing the last synced PR head commit SHA. */
const WORKTREE_PR_SHA_FILE = 'dsh-worktree-pr-sha'

/** Resolve the linked worktree's private gitdir from its `.git` pointer file. */
async function resolveWorktreeGitDir(worktreePath: string): Promise<string | undefined> {
  try {
    const raw = await readFile(join(worktreePath, '.git'), 'utf8')
    const match = /^gitdir:\s*(.+)$/m.exec(raw)
    if (match === null) return undefined
    const target = match[1]?.trim()
    if (target === undefined || target === '') return undefined
    return isAbsolute(target) ? normalize(target) : normalize(resolve(worktreePath, target))
  } catch {
    return undefined
  }
}

/**
 * Best-effort persistence of the base branch a linked worktree was created
 * from, stored inside `<worktreeGitDir>/dsh-worktree-base` so it never dirties
 * the working tree and is removed automatically by `git worktree remove`.
 */
export async function writeWorktreeBaseBranch(worktreePath: string, baseBranch: string): Promise<void> {
  const trimmed = baseBranch.trim()
  if (trimmed === '') return
  const gitDir = await resolveWorktreeGitDir(worktreePath)
  if (gitDir === undefined) return
  try {
    await writeFile(join(gitDir, WORKTREE_BASE_FILE), `${trimmed}\n`, 'utf8')
  } catch {
    // Metadata persistence must never fail worktree creation.
  }
}

/** Read the persisted base branch for a linked worktree, or undefined when absent. */
export async function readWorktreeBaseBranch(worktreePath: string): Promise<string | undefined> {
  const gitDir = await resolveWorktreeGitDir(worktreePath)
  if (gitDir === undefined) return undefined
  try {
    const text = (await readFile(join(gitDir, WORKTREE_BASE_FILE), 'utf8')).trim()
    return text === '' ? undefined : text
  } catch {
    return undefined
  }
}

/**
 * Best-effort persistence of the last fetched PR/MR commit SHA inside
 * `<worktreeGitDir>/dsh-worktree-pr-sha` so later updates can distinguish a
 * remote force-push (clean, zero local commits) from diverged local commits.
 */
export async function writeWorktreePrSha(worktreePath: string, sha: string): Promise<void> {
  const trimmed = sha.trim()
  if (trimmed === '') return
  const gitDir = await resolveWorktreeGitDir(worktreePath)
  if (gitDir === undefined) return
  try {
    await writeFile(join(gitDir, WORKTREE_PR_SHA_FILE), `${trimmed}\n`, 'utf8')
  } catch {
    // Metadata persistence must never fail worktree creation or update.
  }
}

/** Read the last synced PR/MR head SHA for a linked worktree, or undefined when absent. */
export async function readWorktreePrSha(worktreePath: string): Promise<string | undefined> {
  const gitDir = await resolveWorktreeGitDir(worktreePath)
  if (gitDir === undefined) return undefined
  try {
    const text = (await readFile(join(gitDir, WORKTREE_PR_SHA_FILE), 'utf8')).trim()
    return text === '' ? undefined : text
  } catch {
    return undefined
  }
}

/** The one local-ignore rule the project-internal worktree layout needs.
 * Exactly this pattern — NOT `/.dsh/` — so project-level `.dsh/` files a user
 * may want to commit stay trackable. */
export const WORKTREE_EXCLUDE_RULE = '/.dsh/gitworktree/'

/** fs seams for {@link appendWorktreeExclude}; tests substitute. */
export interface ExcludeSeams {
  /** Whole file as UTF-8 text; a missing file reads as '' (the rule is
   * simply not there yet). */
  readFile: (path: string) => Promise<string>
  /** Append text to the end of the file, creating it when missing. */
  appendFile: (path: string, text: string) => Promise<void>
  /** Recursive mkdir for the `info` directory (git init ships it; a stripped
   * or hand-moved clone may not). */
  mkdir: (path: string) => Promise<void>
}

/** Real fs-backed seams. */
export const fsExcludeSeams: ExcludeSeams = {
  readFile: async (path) => {
    try {
      return await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
      throw error
    }
  },
  appendFile: async (path, text) => {
    await appendFile(path, text, 'utf8')
  },
  mkdir: async (path) => {
    await mkdir(path, { recursive: true })
  },
}

/**
 * Idempotently add {@link WORKTREE_EXCLUDE_RULE} to the repository's local
 * ignore file (`<repo>/.git/info/exclude`, reachable from every worktree
 * because it lives in the SHARED git dir): the git-blessed place for rules
 * that must stay private to this clone — never committed, never cloned.
 *
 * The write never blocks a worktree creation (the folder cannot be rolled
 * back once built), so a failure is returned as text for the response to
 * carry, not thrown. Idempotent by full-content line match: an absent rule
 * is appended behind a newline guard so it never glues onto the user's last
 * line; an existing rule — or any pre-existing content — is left untouched.
 * @param seams - fs seams (tests substitute).
 * @param repoRoot - the repository's main worktree directory.
 * @returns undefined on success (or the rule already being present); the
 * failure text otherwise.
 */
export async function appendWorktreeExclude(seams: ExcludeSeams, repoRoot: string): Promise<string | undefined> {
  try {
    const infoDir = join(repoRoot, '.git', 'info')
    const excludePath = join(infoDir, 'exclude')
    const text = await seams.readFile(excludePath)
    if (!text.split(/\r?\n/).includes(WORKTREE_EXCLUDE_RULE)) {
      await seams.mkdir(infoDir)
      const prefix = text === '' || text.endsWith('\n') ? '' : '\n'
      await seams.appendFile(excludePath, `${prefix}${WORKTREE_EXCLUDE_RULE}\n`)
    }
    return undefined
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/**
 * List repository remotes with their fetch URL, preserving git order and deduplicating names.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 */
export async function listRemotes(exec: Exec, repoRoot: string): Promise<Array<{ name: string; url: string }>> {
  const out = await gitMaybe(exec, repoRoot, ['remote', '-v'])
  if (out === undefined) return []
  const byName = new Map<string, string>()
  for (const line of out.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const match = /^(\S+)\s+(\S+)(?:\s+\((fetch|push)\))?$/.exec(trimmed)
    if (match === null) continue
    const name = match[1]
    const url = match[2]
    const kind = match[3]
    if (name === undefined || url === undefined) continue
    if (kind === 'fetch' || !byName.has(name)) {
      byName.set(name, url)
    }
  }
  return [...byName.entries()].map(([name, url]) => ({ name, url }))
}

/** Timeout for lightweight `git ls-remote` PR/MR ref existence probes. */
const REMOTE_REF_PROBE_TIMEOUT_MS = 12_000

/**
 * Probe whether a specific ref (e.g. `refs/pull/42/head` or `refs/merge-requests/17/head`)
 * exists on `remote` via `git ls-remote` without transferring any Git objects.
 * Returns the tip commit SHA when present, or `undefined` when the remote is reachable
 * and does not advertise the ref.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param remote - target remote name.
 * @param refSpec - exact remote ref name to check.
 * @param signal - optional cancellation signal that kills the child process tree on abort.
 */
export async function probeRemoteRef(
  exec: Exec,
  repoRoot: string,
  remote: string,
  refSpec: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  if (signal?.aborted) throw new CancelledError()
  const res = await exec('git', ['ls-remote', '--', remote, refSpec], {
    cwd: repoRoot,
    nonInteractive: true,
    timeoutMs: REMOTE_REF_PROBE_TIMEOUT_MS,
    ...(signal === undefined ? {} : { signal }),
  })
  if (res.cancelled) throw new CancelledError()
  if (res.code !== 0) throw new GitError(['ls-remote', remote, refSpec], res.code, res.stderr)
  for (const line of res.stdout.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const [sha, name] = trimmed.split(/\s+/)
    if (sha !== undefined && sha !== '' && name === refSpec) return sha
  }
  return undefined
}

/**
 * Fetch an explicit remote ref (e.g. `refs/pull/42/head`) into a unique temporary ref
 * and return its commit SHA without touching `FETCH_HEAD`, any local branch, or the working tree.
 * @param exec - executor seam.
 * @param repoRoot - main worktree directory.
 * @param remote - target remote name.
 * @param refSpec - remote ref to fetch.
 * @param live - optional streaming progress and cancellation.
 */
export async function fetchRefToTip(
  exec: Exec,
  repoRoot: string,
  remote: string,
  refSpec: string,
  live?: LiveRun,
): Promise<string> {
  const tmpRef = `refs/dsh-pr-tmp/${randomUUID()}`
  const fetchSpec = `+${refSpec}:${tmpRef}`
  try {
    if (live === undefined) {
      const res = await exec('git', ['fetch', '--no-tags', '--', remote, fetchSpec], { cwd: repoRoot, nonInteractive: true })
      if (res.code !== 0) throw new GitError(['fetch', remote, refSpec], res.code, res.stderr)
    } else {
      live.onRemote?.(remote)
      const res = await exec('git', ['fetch', '--no-tags', '--progress', '--', remote, fetchSpec], {
        cwd: repoRoot,
        nonInteractive: true,
        ...liveExecOptions(live),
      })
      if (res.cancelled) throw new CancelledError()
      if (res.code !== 0) throw new GitError(['fetch', remote, refSpec], res.code, stripProgress(res.stderr))
    }
    const sha = (await git(exec, repoRoot, ['rev-parse', '--verify', tmpRef])).trim()
    if (sha === '') throw new GitError(['rev-parse', tmpRef], 1, 'fetched ref is empty')
    return sha
  } finally {
    await exec('git', ['update-ref', '-d', tmpRef], { cwd: repoRoot, nonInteractive: true }).catch(() => undefined)
  }
}

/**
 * Create (or reuse) a linked worktree for `branch` pointing at `commitSha`.
 * - If a live worktree already holds `branch`, returns it unchanged (`created: false`).
 * - If `branch` does not exist yet, creates it at `commitSha` via `git worktree add <path> -b <branch> <sha>`.
 * - If `branch` already exists locally without a worktree: fast-forwards it when it is an ancestor of
 *   `commitSha`, or preserves the local branch untouched (`preservedLocalBranch: true`) when it has local-only commits.
 */
export async function addWorktreeAtCommit(
  exec: Exec,
  repoRoot: string,
  branch: string,
  commitSha: string,
  targetPath: string,
  dirExists: DirExists = fsDirExists,
): Promise<{ path: string; created: boolean; preservedLocalBranch?: boolean }> {
  let worktrees = await listWorktrees(exec, repoRoot)
  const mainHolder = worktrees.find(w => w.main && w.branch === branch)
  if (mainHolder !== undefined) {
    throw new GitError(
      ['worktree', 'add', targetPath, branch],
      1,
      `branch "${branch}" is already checked out in the main worktree`,
    )
  }
  const existing = worktrees.find(w => !w.main && w.branch === branch)
  if (existing !== undefined && dirExists(existing.path)) {
    return { path: existing.path, created: false }
  }
  if (existing !== undefined) {
    await git(exec, repoRoot, ['worktree', 'prune'])
    worktrees = await listWorktrees(exec, repoRoot)
    const afterPrune = worktrees.find(w => !w.main && w.branch === branch)
    if (afterPrune !== undefined && dirExists(afterPrune.path)) {
      return { path: afterPrune.path, created: false }
    }
  }
  const hasBranch = (await exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repoRoot })).code === 0
  if (!hasBranch) {
    await git(exec, repoRoot, ['worktree', 'add', targetPath, '-b', branch, commitSha])
    return { path: targetPath, created: true }
  }
  const canFastForward = (await exec('git', ['merge-base', '--is-ancestor', `refs/heads/${branch}`, commitSha], { cwd: repoRoot })).code === 0
  if (canFastForward) {
    await git(exec, repoRoot, ['branch', '-f', branch, commitSha])
    await git(exec, repoRoot, ['worktree', 'add', targetPath, branch])
    return { path: targetPath, created: true }
  }
  await git(exec, repoRoot, ['worktree', 'add', targetPath, branch])
  return { path: targetPath, created: true, preservedLocalBranch: true }
}

/**
 * Return whether a worktree contains tracked or staged uncommitted changes
 * (`--untracked-files=no`), ignoring pure untracked files such as copied
 * `.worktreeinclude` config files (e.g. `.env.local`).
 */
export async function hasTrackedChanges(exec: Exec, worktreePath: string): Promise<boolean> {
  const status = await git(exec, worktreePath, ['status', '--porcelain', '--untracked-files=no'])
  return status.split('\n').some(line => line.trim() !== '')
}

function normalizeGitPathForCollision(filePath: string): string {
  const unified = filePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  return process.platform === 'win32' || process.platform === 'darwin'
    ? unified.toLowerCase()
    : unified
}

function addPathAncestors(target: Set<string>, normalizedPath: string): void {
  let slash = normalizedPath.lastIndexOf('/')
  while (slash > 0) {
    target.add(normalizedPath.slice(0, slash))
    slash = normalizedPath.lastIndexOf('/', slash - 1)
  }
}

function checkFileCollision(
  file: string,
  targetFiles: ReadonlySet<string>,
  targetDirs: ReadonlySet<string>,
  commitSha: string,
): void {
  const norm = normalizeGitPathForCollision(file)
  if (targetFiles.has(norm) || targetDirs.has(norm)) {
    throw new GitError(
      ['update', commitSha],
      1,
      `untracked working tree file "${file}" would be overwritten by update; move or remove it before updating`,
    )
  }
  let slash = norm.lastIndexOf('/')
  while (slash > 0) {
    if (targetFiles.has(norm.slice(0, slash))) {
      throw new GitError(
        ['update', commitSha],
        1,
        `untracked working tree file "${file}" would be overwritten by update; move or remove it before updating`,
      )
    }
    slash = norm.lastIndexOf('/', slash - 1)
  }
}

/**
 * Guard PR worktree updates (`merge --ff-only` and `reset --hard`) against silently
 * overwriting untracked or `.gitignore`-ignored local files (such as `.worktreeinclude`
 * copies like `.env.local`) when `commitSha` introduces a tracked file at the same path
 * or a colliding file/directory prefix.
 */
async function assertNoUntrackedOrIgnoredOverwriteCollision(
  exec: Exec,
  worktreePath: string,
  commitSha: string,
): Promise<void> {
  const untrackedRaw = await git(exec, worktreePath, ['ls-files', '--others', '--exclude-standard', '-z'])
  const untracked = untrackedRaw.split('\0').filter(Boolean)
  const ignoredRaw = await git(exec, worktreePath, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'])
  const ignoredEntries = ignoredRaw.split('\0').filter(Boolean)
  if (untracked.length === 0 && ignoredEntries.length === 0) return

  const targetFiles = new Set<string>()
  const targetDirs = new Set<string>()
  const ingestEntry = (entry: string): void => {
    if (entry === '') return
    const norm = normalizeGitPathForCollision(entry)
    targetFiles.add(norm)
    addPathAncestors(targetDirs, norm)
  }
  let streamed = false
  let carry = ''
  const treeResult = await exec('git', ['ls-tree', '-r', '--name-only', '-z', commitSha], {
    cwd: worktreePath,
    timeoutMs: 30_000,
    onStdout: (chunk) => {
      streamed = true
      carry += chunk
      const parts = carry.split('\0')
      carry = parts.pop() ?? ''
      for (const entry of parts) ingestEntry(entry)
    },
  })
  if (treeResult.code !== 0) throw new GitError(['ls-tree', '-r', '--name-only', '-z', commitSha], treeResult.code, treeResult.stderr)
  if (streamed) {
    if (carry !== '') ingestEntry(carry)
  } else {
    for (const entry of treeResult.stdout.split('\0')) ingestEntry(entry)
  }

  for (const file of untracked) {
    checkFileCollision(file, targetFiles, targetDirs, commitSha)
  }

  for (const entry of ignoredEntries) {
    if (!entry.endsWith('/')) {
      checkFileCollision(entry, targetFiles, targetDirs, commitSha)
      continue
    }
    const dirPath = entry.slice(0, -1)
    const dirNorm = normalizeGitPathForCollision(dirPath)
    if (targetFiles.has(dirNorm)) {
      throw new GitError(
        ['update', commitSha],
        1,
        `untracked working tree file "${dirPath}" would be overwritten by update; move or remove it before updating`,
      )
    }
    let slash = dirNorm.lastIndexOf('/')
    while (slash > 0) {
      if (targetFiles.has(dirNorm.slice(0, slash))) {
        throw new GitError(
          ['update', commitSha],
          1,
          `untracked working tree file "${dirPath}" would be overwritten by update; move or remove it before updating`,
        )
      }
      slash = dirNorm.lastIndexOf('/', slash - 1)
    }
    if (targetDirs.has(dirNorm)) {
      // Only descend into ignored directories that overlap with paths in commitSha
      // (avoids scanning unrelated heavy directories like node_modules/).
      const nestedRaw = await git(exec, worktreePath, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', dirPath])
      for (const nestedFile of nestedRaw.split('\0').filter(Boolean)) {
        checkFileCollision(nestedFile, targetFiles, targetDirs, commitSha)
      }
    }
  }
}

/**
 * Sync an existing clean linked PR/MR worktree to `commitSha`:
 * - refuses immediately if tracked/staged uncommitted changes exist (pure untracked or ignored
 *   files such as `.worktreeinclude` copies do not block syncing unless they collide with `commitSha`);
 * - returns `up-to-date` when HEAD already equals `commitSha`;
 * - fast-forwards when HEAD is an ancestor of `commitSha`;
 * - when histories diverged (e.g. PR author rebased & force-pushed): safely resets via
 *   `git reset --hard <sha>` if `HEAD === lastKnownPrSha` (proving zero local-only commits),
 *   or if `forceReset: true` (after explicit user confirmation);
 * - refuses to overwrite colliding untracked or `.gitignore`-ignored local files on all update paths;
 * - otherwise refuses with a clear GitError so local commits are never silently discarded.
 */
export async function updateCleanWorktreeToCommit(
  exec: Exec,
  worktreePath: string,
  commitSha: string,
  options?: { readonly forceReset?: boolean; readonly lastKnownPrSha?: string | undefined },
): Promise<{ updated: boolean; mode: 'up-to-date' | 'ff' | 'force-updated' | 'reset' }> {
  if (await hasTrackedChanges(exec, worktreePath)) {
    throw new GitError(['merge', '--ff-only'], 1, 'worktree has uncommitted changes; commit or stash them before updating')
  }
  const before = (await git(exec, worktreePath, ['rev-parse', 'HEAD'])).trim()
  if (before === commitSha) return { updated: false, mode: 'up-to-date' }
  if (options?.forceReset === true) {
    await assertNoUntrackedOrIgnoredOverwriteCollision(exec, worktreePath, commitSha)
    await git(exec, worktreePath, ['reset', '--hard', commitSha])
    return { updated: true, mode: 'reset' }
  }
  const canFastForward = (await exec('git', ['merge-base', '--is-ancestor', before, commitSha], { cwd: worktreePath })).code === 0
  if (canFastForward) {
    await assertNoUntrackedOrIgnoredOverwriteCollision(exec, worktreePath, commitSha)
    await git(exec, worktreePath, ['merge', '--ff-only', commitSha])
    const after = (await git(exec, worktreePath, ['rev-parse', 'HEAD'])).trim()
    return { updated: before !== after, mode: before !== after ? 'ff' : 'up-to-date' }
  }
  if (options?.lastKnownPrSha !== undefined && before === options.lastKnownPrSha) {
    await assertNoUntrackedOrIgnoredOverwriteCollision(exec, worktreePath, commitSha)
    await git(exec, worktreePath, ['reset', '--hard', commitSha])
    return { updated: true, mode: 'force-updated' }
  }
  throw new GitError(['merge', '--ff-only'], 1, 'PR worktree has diverged local commits')
}
