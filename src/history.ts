import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { GitError, type Exec, type ExecOptions } from './git.js'
import type { AuthorList, CommitDetail, CommitHistory, CommitRefBadge, HistoryCommit } from './wire.js'

export const HISTORY_PAGE_SIZE = 100
/** Distinct author lists kept per repository scope and pinned tip. */
const AUTHOR_CACHE_LIMIT = 32
const HISTORY_TIMEOUT_MS = 30_000
// Embed `%D` behind ASCII Unit Separator (`%x1f`) inside the 5th field so
// existing 5-field NUL-delimited test stubs stay 100% compatible.
const FORMAT = '%H%x00%P%x00%an%x00%aI%x00%s%x1f%D'
const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/

export class HistoryCancelledError extends Error {
  constructor() {
    super('History request cancelled')
    this.name = 'HistoryCancelledError'
  }
}

interface AuthorWalk {
  readonly promise: Promise<readonly string[]>
  readonly controller: AbortController
  waiters: number
}

const authorCache = new Map<string, readonly string[]>()
const authorInflight = new Map<string, AuthorWalk>()
const authorEpochs = new Map<string, number>()

/**
 * Normalize a linked worktree path to its owning main repository root by
 * reading the `.git` gitfile directly (zero git spawns). Falls back to `cwd`
 * for virtual test paths or main repositories.
 */
function canonicalScopePath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

export function resolveAuthorScope(cwd: string): string {
  try {
    const dotGit = join(cwd, '.git')
    if (!statSync(dotGit).isFile()) return canonicalScopePath(cwd)
    const text = readFileSync(dotGit, 'utf8')
    const match = /^gitdir:\s*(.+)$/m.exec(text)
    if (!match) return canonicalScopePath(cwd)
    const rawGitDir = match[1]!.trim()
    const gitDir = isAbsolute(rawGitDir) ? resolve(rawGitDir) : resolve(cwd, rawGitDir)
    const worktreesDir = dirname(gitDir)
    if (worktreesDir.endsWith('/worktrees') || worktreesDir.endsWith('\\worktrees')) {
      const commonGitDir = dirname(worktreesDir)
      if (commonGitDir.endsWith('/.git') || commonGitDir.endsWith('\\.git')) {
        return canonicalScopePath(dirname(commonGitDir))
      }
    }
    return canonicalScopePath(cwd)
  } catch {
    return canonicalScopePath(cwd)
  }
}

/** Drops cached author lists. Tests use this so one file cannot leak into the next. */
export function resetAuthorCache(): void {
  for (const walk of authorInflight.values()) walk.controller.abort()
  authorCache.clear()
  authorInflight.clear()
  authorEpochs.clear()
}

/** Drop one repository's author lists. An in-flight walk started earlier
 * still finishes for its caller, but it does not refill the cache. */
export function invalidateAuthorCache(cwd: string): void {
  const scope = resolveAuthorScope(cwd)
  const prefix = `${scope}\0`
  for (const key of authorCache.keys()) if (key.startsWith(prefix)) authorCache.delete(key)
  for (const key of authorInflight.keys()) if (key.startsWith(prefix)) authorInflight.delete(key)
  authorEpochs.set(scope, (authorEpochs.get(scope) ?? 0) + 1)
}

async function run(
  exec: Exec,
  cwd: string,
  args: string[],
  options?: Pick<ExecOptions, 'signal' | 'onStdout' | 'maxBufferBytes'>,
): Promise<string> {
  if (options?.signal?.aborted) throw new HistoryCancelledError()
  const result = await exec('git', args, {
    cwd,
    nonInteractive: true,
    timeoutMs: HISTORY_TIMEOUT_MS,
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
    ...(options?.onStdout === undefined ? {} : { onStdout: options.onStdout }),
    ...(options?.maxBufferBytes === undefined ? {} : { maxBufferBytes: options.maxBufferBytes }),
  })
  if (result.cancelled === true || options?.signal?.aborted) throw new HistoryCancelledError()
  if (result.code !== 0) throw new GitError(args, result.code, result.stderr)
  return result.stdout
}

const REF_BADGE_ORDER: Record<CommitRefBadge['kind'], number> = {
  head: 0,
  local: 1,
  tag: 2,
  remote: 3,
}

/**
 * Parse Git `%D` decoration strings produced with `--decorate=full` (while
 * gracefully handling short names if present) into structured ref badges.
 */
export function parseCommitDecorations(raw: string): CommitRefBadge[] {
  const trimmed = raw.trim()
  if (trimmed === '') return []
  const badges: CommitRefBadge[] = []
  const seen = new Set<string>()
  const pushBadge = (kind: CommitRefBadge['kind'], name: string): void => {
    if (name === '') return
    const key = `${kind}:${name}`
    if (seen.has(key)) return
    seen.add(key)
    badges.push({ kind, name })
  }
  for (const part of trimmed.split(', ')) {
    const token = part.trim()
    if (token === '') continue
    if (token.startsWith('HEAD -> ')) {
      const target = token.slice('HEAD -> '.length).trim()
      const name = target.startsWith('refs/heads/') ? target.slice('refs/heads/'.length) : target
      pushBadge('head', name)
      continue
    }
    if (token === 'HEAD') {
      pushBadge('head', 'HEAD')
      continue
    }
    if (token.startsWith('tag: ')) {
      const target = token.slice('tag: '.length).trim()
      const name = target.startsWith('refs/tags/') ? target.slice('refs/tags/'.length) : target
      pushBadge('tag', name)
      continue
    }
    if (token.startsWith('refs/heads/')) {
      pushBadge('local', token.slice('refs/heads/'.length))
      continue
    }
    if (token.startsWith('refs/remotes/')) {
      const remoteName = token.slice('refs/remotes/'.length)
      if (remoteName.endsWith('/HEAD')) continue
      pushBadge('remote', remoteName)
      continue
    }
    if (token.startsWith('refs/')) {
      // Ignore refs/stash, refs/notes, etc.
      continue
    }
    if (token.endsWith('/HEAD')) continue
    pushBadge('local', token)
  }
  badges.sort((a, b) => REF_BADGE_ORDER[a.kind] - REF_BADGE_ORDER[b.kind] || a.name.localeCompare(b.name))
  return badges
}

function commit(fields: string[]): HistoryCommit {
  const [oid = '', parents = '', author = '', date = '', rawSubject = ''] = fields
  const sep = rawSubject.indexOf('\x1f')
  const subject = sep === -1 ? rawSubject : rawSubject.slice(0, sep)
  const refs = sep === -1 ? [] : parseCommitDecorations(rawSubject.slice(sep + 1))
  return {
    oid,
    parents: parents.split(' ').filter(Boolean),
    author,
    date,
    subject,
    ...(refs.length === 0 ? {} : { refs }),
  }
}

/** Resolve the latest commit OID across all branches (`--all`, excluding `refs/stash`). */
async function resolveAllHistoryTip(
  exec: Exec,
  cwd: string,
  tip?: string,
  signal?: AbortSignal,
): Promise<string | null> {
  if (signal?.aborted) throw new HistoryCancelledError()
  if (tip !== undefined) {
    if (!OID.test(tip)) throw new Error('Invalid history tip')
    return tip
  }
  const result = await exec('git', ['log', '--exclude=refs/stash', '--all', '-1', '--format=%H'], {
    cwd,
    nonInteractive: true,
    timeoutMs: HISTORY_TIMEOUT_MS,
    ...(signal === undefined ? {} : { signal }),
  })
  if (result.cancelled === true || signal?.aborted) throw new HistoryCancelledError()
  if (result.code !== 0) {
    // Empty/unborn repository returns exit 128 on `git log`; treat as empty history.
    if (/does not have any commits yet|your current branch .* does not have any commits/i.test(result.stderr)) {
      return null
    }
    throw new GitError(['log', '--all'], result.code, result.stderr)
  }
  const resolved = result.stdout.trim()
  if (resolved === '') return null
  if (!OID.test(resolved)) throw new Error('Invalid resolved history tip')
  return resolved
}

/** Explicit branch ref or HEAD, pinned to an immutable commit once known. Null is an unborn branch. */
async function resolveHistoryTip(
  exec: Exec,
  cwd: string,
  ref: string,
  tip?: string,
  signal?: AbortSignal,
): Promise<string | null> {
  if (signal?.aborted) throw new HistoryCancelledError()
  if (ref !== 'HEAD' && !/^refs\/(heads|remotes)\/.+/.test(ref)) throw new Error('An explicit branch ref is required')
  if (tip !== undefined && !OID.test(tip)) throw new Error('Invalid history tip')
  if (tip !== undefined) {
    if (ref !== 'HEAD') await run(exec, cwd, ['check-ref-format', ref], signal === undefined ? undefined : { signal })
    return tip
  }
  // Validating the ref and resolving it do not depend on each other. On
  // Windows the spawn itself is most of a local call, so they share one round.
  const format = ref === 'HEAD' ? Promise.resolve('') : run(exec, cwd, ['check-ref-format', ref], signal === undefined ? undefined : { signal })
  const pending = exec('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], {
    cwd,
    nonInteractive: true,
    timeoutMs: HISTORY_TIMEOUT_MS,
    ...(signal === undefined ? {} : { signal }),
  })
  const [, result] = await Promise.all([format, pending])
  if (result.cancelled === true || signal?.aborted) throw new HistoryCancelledError()
  if (result.code !== 0) {
    // An unborn current branch is a useful empty, other missing refs are errors.
    const head = await run(exec, cwd, ['symbolic-ref', '-q', 'HEAD'], signal === undefined ? undefined : { signal }).catch(() => '')
    if (signal?.aborted) throw new HistoryCancelledError()
    if (head.trim() && (ref === 'HEAD' || ref === head.trim())) return null
    throw new GitError(['rev-parse', ref], result.code, result.stderr)
  }
  const resolved = result.stdout.trim()
  if (!OID.test(resolved)) throw new Error('Invalid resolved history tip')
  return resolved
}

function rememberAuthors(key: string, authors: readonly string[]): readonly string[] {
  authorCache.delete(key)
  authorCache.set(key, authors)
  while (authorCache.size > AUTHOR_CACHE_LIMIT) {
    const oldest = authorCache.keys().next().value
    if (oldest === undefined) break
    authorCache.delete(oldest)
  }
  return authors
}

function waitWithSignal<T>(walk: AuthorWalk, signal?: AbortSignal): Promise<T> {
  if (signal === undefined) return walk.promise as Promise<T>
  if (signal.aborted) {
    walk.waiters = Math.max(0, walk.waiters - 1)
    if (walk.waiters === 0) walk.controller.abort()
    return Promise.reject(new HistoryCancelledError())
  }
  return new Promise<T>((resolvePromise, rejectPromise) => {
    let settled = false
    const onAbort = (): void => {
      if (settled) return
      settled = true
      walk.waiters = Math.max(0, walk.waiters - 1)
      if (walk.waiters === 0) walk.controller.abort()
      rejectPromise(new HistoryCancelledError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    walk.promise.then(
      (value) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        walk.waiters = Math.max(0, walk.waiters - 1)
        resolvePromise(value as T)
      },
      (error) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        walk.waiters = Math.max(0, walk.waiters - 1)
        rejectPromise(error)
      },
    )
  })
}

/** Every author name reachable from the branch, not only the loaded page.
 * The same repository scope and tip reuse one in-memory list and share one in-flight walk.
 * `fresh` drops that repository's lists first: fetch, update, and an explicit reload
 * pass it because a branch ref can move, or a shallow history can grow, without the
 * caller knowing the previous tip is stale. */
export async function readAuthors(
  exec: Exec,
  cwd: string,
  ref: string,
  tip?: string,
  fresh = false,
  signal?: AbortSignal,
  all = false,
): Promise<AuthorList> {
  const resolved = all
    ? await resolveAllHistoryTip(exec, cwd, tip, signal)
    : await resolveHistoryTip(exec, cwd, ref, tip, signal)
  if (resolved === null) return { tip: null, authors: [] }
  const scope = resolveAuthorScope(cwd)
  if (fresh) invalidateAuthorCache(scope)
  const key = `${scope}\0${all ? `all:${resolved}` : resolved}`
  const epoch = authorEpochs.get(scope) ?? 0
  const cached = authorCache.get(key)
  if (cached) return { tip: resolved, authors: rememberAuthors(key, cached) }
  let walk = authorInflight.get(key)
  if (!walk) {
    const controller = new AbortController()
    const names = new Set<string>()
    let streamed = false
    let carry = ''
    const walkRef: AuthorWalk = {
      controller,
      waiters: 0,
      promise: Promise.resolve([]),
    }
    const logArgs = all
      ? ['log', '-z', '--no-show-signature', '--encoding=UTF-8', '--format=%an', '--exclude=refs/stash', '--all', '--']
      : ['log', '-z', '--no-show-signature', '--encoding=UTF-8', '--format=%an', resolved, '--']
    const promise = run(exec, cwd, logArgs, {
      signal: controller.signal,
      onStdout: (chunk) => {
        streamed = true
        carry += chunk
        const parts = carry.split('\0')
        carry = parts.pop() ?? ''
        for (const name of parts) if (name) names.add(name)
      },
    }).then(out => {
      if (streamed) {
        if (carry) names.add(carry)
      } else {
        for (const name of out.split('\0')) if (name) names.add(name)
      }
      const sorted = [...names].sort((a, b) => a.localeCompare(b))
      if (authorInflight.get(key) === walkRef) authorInflight.delete(key)
      if ((authorEpochs.get(scope) ?? 0) !== epoch) return sorted
      return rememberAuthors(key, sorted)
    }, error => {
      if (authorInflight.get(key) === walkRef) authorInflight.delete(key)
      throw error
    })
    ;(walkRef as { promise: Promise<readonly string[]> }).promise = promise
    walk = walkRef
    authorInflight.set(key, walk)
  }
  walk.waiters++
  return { tip: resolved, authors: await waitWithSignal<readonly string[]>(walk, signal) }
}

export interface HistoryFilter {
  readonly query?: string
  readonly author?: string
  readonly all?: boolean
}

function escapeExtendedRegex(value: string): string {
  return value.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
}

function parseLogCommits(out: string): HistoryCommit[] {
  const fields = out.split('\0')
  if (fields.at(-1) === '') fields.pop()
  const commits: HistoryCommit[] = []
  for (let i = 0; i + 4 < fields.length; i += 5) commits.push(commit(fields.slice(i, i + 5)))
  return commits
}

/** Resolve only an explicit branch ref or HEAD (or all branches when `filter.all` is true),
 * then use immutable OIDs for paging. Supports optional server-side `query` (subject text or
 * commit hash prefix) and exact `author` filters. */
export async function readHistory(
  exec: Exec,
  cwd: string,
  ref: string,
  tip?: string,
  offset = 0,
  signal?: AbortSignal,
  filter?: HistoryFilter,
): Promise<CommitHistory> {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) throw new Error('Invalid history offset')
  const all = filter?.all === true
  const resolved = all
    ? await resolveAllHistoryTip(exec, cwd, tip, signal)
    : await resolveHistoryTip(exec, cwd, ref, tip, signal)
  if (resolved === null) return { tip: null, commits: [], next: null }
  const query = filter?.query?.trim() ?? ''
  const author = filter?.author?.trim() ?? ''
  const args = ['log', '--topo-order', '--decorate=full', '--no-show-signature', '--encoding=UTF-8', '-z', `--format=${FORMAT}`,
    `--max-count=${HISTORY_PAGE_SIZE + 1}`, `--skip=${offset}`]
  if (author !== '' || query !== '') {
    args.push('--extended-regexp')
  }
  if (author !== '') {
    args.push(`--author=^${escapeExtendedRegex(author)} <`)
  }
  if (query !== '') {
    args.push('--regexp-ignore-case', `--grep=${escapeExtendedRegex(query)}`)
  }
  if (all) {
    args.push('--exclude=refs/stash', '--all', '--')
  } else {
    args.push(resolved, '--')
  }
  const out = await run(exec, cwd, args, signal === undefined ? undefined : { signal })
  let commits = parseLogCommits(out)
  const more = commits.length > HISTORY_PAGE_SIZE
  commits = commits.slice(0, HISTORY_PAGE_SIZE)

  // If the user searched by a hex commit hash prefix on page 0, also check
  // whether that exact commit is reachable from `resolved` (or anywhere in `--all`) and include it first.
  if (offset === 0 && /^[0-9a-f]{4,64}$/i.test(query)) {
    try {
      const targetOid = (await run(exec, cwd, ['rev-parse', '--verify', '--end-of-options', `${query}^{commit}`], signal === undefined ? undefined : { signal })).trim()
      if (OID.test(targetOid) && !commits.some(c => c.oid === targetOid)) {
        let reachable = all
        if (!all) {
          const ancestor = await exec('git', ['merge-base', '--is-ancestor', targetOid, resolved], {
            cwd,
            nonInteractive: true,
            timeoutMs: HISTORY_TIMEOUT_MS,
            ...(signal === undefined ? {} : { signal }),
          })
          reachable = ancestor.code === 0
        }
        if (reachable) {
          const singleOut = await run(exec, cwd, ['log', '-1', '--decorate=full', '--no-show-signature', '--encoding=UTF-8', '-z', `--format=${FORMAT}`, targetOid, '--'], signal === undefined ? undefined : { signal })
          const [matched] = parseLogCommits(singleOut)
          if (matched !== undefined && (author === '' || matched.author === author)) {
            commits = [matched, ...commits]
          }
        }
      }
    } catch {
      // Not a valid/reachable hash prefix — keep grep results as-is.
    }
  }

  return { tip: resolved, commits, next: more ? offset + HISTORY_PAGE_SIZE : null }
}

/** No patches in this response; even a large commit only exposes one file name.
 * Metadata and first-parent numstat come from one `git show`: a second
 * process was another full spawn on top of a diff that show already computed. */
export async function readCommit(exec: Exec, cwd: string, oid: string, signal?: AbortSignal): Promise<CommitDetail> {
  if (!OID.test(oid)) throw new Error('Invalid commit OID')
  const out = await run(exec, cwd, ['show', '--first-parent', '--decorate=full', '--no-show-signature', '--encoding=UTF-8', '--numstat', '--no-renames', '--no-relative', `--format=${FORMAT}%x00%b`, '-z', oid, '--'], signal === undefined ? undefined : { signal })
  const fields = out.split('\0')
  const info = commit(fields)
  let files = 0, added = 0, removed = 0, binaryFiles = 0
  let firstFile: string | null = null
  // The format record ends at the body. Numstat rows follow, each NUL-terminated,
  // with a leading newline on the first row where show separates the message.
  for (const entry of fields.slice(6)) {
    const text = entry.replace(/^\n/, '')
    if (!text) continue
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(text)
    if (!match) continue
    files++
    firstFile ??= match[3] ?? null
    if (match[1] === '-' || match[2] === '-') binaryFiles++
    else { added += Number(match[1]); removed += Number(match[2]) }
  }
  return { ...info, body: (fields[5] ?? '').trimEnd(), files, firstFile, added, removed, binaryFiles }
}
