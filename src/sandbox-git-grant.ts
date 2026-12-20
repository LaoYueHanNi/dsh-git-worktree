/**
 * Grants a live Session working inside a linked Git worktree write access to
 * the repository's shared `.git` common directory via
 * `ctx.sandboxPolicy.registerWritableRoot`.
 *
 * In DSH 0.3.0+, `workspace-write` follows the Session's current `cwd`, so a
 * linked worktree cannot run `git add` / `git commit` without write access to
 * `<repo>/.git`. Upstream `@deepseek-ai/dsh-sandbox-policy-git` only loads when
 * the experimental Forge/Worktree bundle is enabled; mounting this compatible
 * grant inside `dsh-git-worktree` ensures Git writes work regardless of whether
 * the official experimental bundle is enabled, while deduplicating when another
 * plugin has already granted the exact same common directory.
 */

import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const GITDIR_POINTER = /^gitdir:[ \t]*(.+?)[ \t\r]*$/m
const POINTER_BYTES = 8192

export interface SandboxFsStatLike {
  readonly type: string
}

export interface SandboxFsLike {
  lstat(path: string, options: { readonly cwd: string }, signal?: AbortSignal): Promise<SandboxFsStatLike | undefined>
  stat(path: string, signal?: AbortSignal): Promise<SandboxFsStatLike | undefined>
  resolve(path: string, options: { readonly cwd: string; readonly signal?: AbortSignal }): Promise<string>
  readBytes(path: string, signal?: AbortSignal, maxBytes?: number): Promise<Uint8Array>
  processPath(path: string): string
}

export interface SandboxPolicyResolveResult {
  readonly additionalWritableRoots?: readonly string[]
  readonly mode?: unknown
  readonly type?: unknown
  readonly kind?: unknown
  readonly preset?: unknown
  readonly sandboxMode?: unknown
  readonly enabled?: unknown
  readonly fullAccess?: unknown
  readonly unrestricted?: unknown
}

export interface SandboxPolicyLike {
  resolve(request: { readonly session: object }): SandboxPolicyResolveResult
  registerWritableRoot(session: object, directory: string): () => void
}

const RESTRICTED_SANDBOX_MODES = new Set([
  'workspace-write',
  'read-only',
])

const UNRESTRICTED_SANDBOX_MODES = new Set([
  'danger-full-access',
  'full-access',
  'unrestricted',
  'none',
  'disabled',
  'off',
])

/**
 * Determine whether a resolved host sandbox policy restricts writes to the
 * session working directory (e.g. `workspace-write` or `read-only`).
 * Conservative by design: unknown or non-restricted shapes return `false` to
 * avoid false-positive UI notices.
 */
export function isRestrictedSandboxPolicy(resolved: unknown): boolean {
  if (typeof resolved !== 'object' || resolved === null) return false
  const policy = resolved as SandboxPolicyResolveResult
  if (policy.enabled === false || policy.fullAccess === true || policy.unrestricted === true) {
    return false
  }
  const candidates = [policy.mode, policy.type, policy.kind, policy.preset, policy.sandboxMode]
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue
    const normalized = candidate.trim().toLowerCase()
    if (RESTRICTED_SANDBOX_MODES.has(normalized)) return true
    if (UNRESTRICTED_SANDBOX_MODES.has(normalized)) return false
  }
  return false
}

/**
 * True only on Windows when the live session's resolved sandbox policy is
 * restricted (meaning linked-worktree writes to `<repo>/.git` cannot be
 * granted via `additionalWritableRoots` under AppContainer).
 */
export function isWindowsWorktreeSandboxWriteRestricted(
  policy: Pick<SandboxPolicyLike, 'resolve'> | undefined,
  session: object | undefined,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform !== 'win32' || policy === undefined || session === undefined) return false
  try {
    return isRestrictedSandboxPolicy(policy.resolve({ session }))
  } catch {
    return false
  }
}

export interface SandboxWorkingDirectoryLike {
  get(session: object): string
}

export interface SandboxAgentLike {
  readonly session: object
}

export interface SandboxGitGrantHostLike {
  readonly fs: SandboxFsLike
  readonly sandboxPolicy: SandboxPolicyLike
  readonly workingDirectory: SandboxWorkingDirectoryLike
  readonly logger?: {
    warn?(message: string): void
    debug?(message: string): void
  }
  on(event: string, listener: (...args: unknown[]) => unknown, options?: { readonly prepend?: boolean }): () => void
  effect(callback: () => (() => void | Promise<void>) | void, label?: string): void
}

export interface LinkedWorktreeDirs {
  readonly common: string
  readonly administration: string
}

interface Grant {
  readonly root: string
  readonly directory: string
  readonly dispose: () => void
}

function samePath(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.length > 0 && b.length > 0 && resolve(a) === resolve(b)
}

function within(root: string, target: string): boolean {
  const rest = relative(root, target)
  return rest === '' || (rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest))
}

async function readPointer(fs: SandboxFsLike, name: string, directory: string, signal: AbortSignal): Promise<string | undefined> {
  if ((await fs.lstat(name, { cwd: directory }, signal))?.type !== 'file') return undefined
  const resolved = await fs.resolve(name, { cwd: directory, signal })
  const bytes = await fs.readBytes(resolved, signal, POINTER_BYTES)
  const text = new TextDecoder().decode(bytes).trim()
  return text.length === 0 ? undefined : text
}

async function directoryAt(fs: SandboxFsLike, target: string, cwd: string, signal: AbortSignal): Promise<string | undefined> {
  const resolved = await fs.resolve(target, { cwd, signal })
  return (await fs.stat(resolved, signal))?.type === 'directory' ? fs.processPath(resolved) : undefined
}

async function isGitDirectory(fs: SandboxFsLike, common: string, signal: AbortSignal): Promise<boolean> {
  const [head, objects, refs] = await Promise.all([
    fs.lstat('HEAD', { cwd: common }, signal),
    fs.lstat('objects', { cwd: common }, signal),
    fs.lstat('refs', { cwd: common }, signal),
  ])
  return head?.type === 'file' && objects?.type === 'directory' && refs?.type === 'directory'
}

/**
 * Verify two-way linked-worktree pointers (`<root>/.git` ↔
 * `<common>/worktrees/<name>`) before trusting `<common>` as the repository
 * Git directory. Main checkouts, subdirectories, and submodules return
 * `undefined`.
 */
export async function resolveLinkedWorktree(
  fs: SandboxFsLike,
  root: string,
  signal: AbortSignal,
): Promise<LinkedWorktreeDirs | undefined> {
  const checkout = await directoryAt(fs, root, root, signal)
  if (checkout === undefined) return undefined
  const target = GITDIR_POINTER.exec(await readPointer(fs, '.git', checkout, signal) ?? '')?.[1]
  if (target === undefined) return undefined
  const administration = await directoryAt(fs, target, checkout, signal)
  if (administration === undefined || basename(dirname(administration)) !== 'worktrees') return undefined
  const common = dirname(dirname(administration))
  const commonPointer = await readPointer(fs, 'commondir', administration, signal)
  if (commonPointer === undefined || !samePath(await directoryAt(fs, commonPointer, administration, signal), common)) return undefined
  const back = await readPointer(fs, 'gitdir', administration, signal)
  if (back === undefined) return undefined
  if (!samePath(fs.processPath(await fs.resolve(back, { cwd: administration, signal })), join(checkout, '.git'))) return undefined
  if (within(common, checkout) || within(checkout, common)) return undefined
  return await isGitDirectory(fs, common, signal) ? { common, administration } : undefined
}

export function isSandboxGitGrantHostLike(value: unknown): value is SandboxGitGrantHostLike {
  if (typeof value !== 'object' || value === null) return false
  const host = value as Record<string, unknown>
  const fs = host['fs'] as Record<string, unknown> | undefined
  const policy = host['sandboxPolicy'] as Record<string, unknown> | undefined
  const wd = host['workingDirectory'] as Record<string, unknown> | undefined
  return typeof host['on'] === 'function'
    && typeof host['effect'] === 'function'
    && typeof fs?.['lstat'] === 'function'
    && typeof fs?.['stat'] === 'function'
    && typeof fs?.['resolve'] === 'function'
    && typeof fs?.['readBytes'] === 'function'
    && typeof fs?.['processPath'] === 'function'
    && typeof policy?.['resolve'] === 'function'
    && typeof policy?.['registerWritableRoot'] === 'function'
    && typeof wd?.['get'] === 'function'
}

/**
 * Attach linked-worktree Git common-dir write grants to a host context.
 * No-op on Windows (where process confinement ignores additional writable roots).
 */
export function attachLinkedWorktreeGitGrants(
  host: SandboxGitGrantHostLike,
  platform: NodeJS.Platform = process.platform,
): void {
  if (platform === 'win32') return

  const grants = new WeakMap<object, Grant>()
  const epochs = new WeakMap<object, number>()
  const activeDisposers = new Set<() => void>()
  const warned = new WeakMap<object, string>()
  const disposedAgents = new WeakSet<object>()
  const reads = new Set<Promise<void>>()
  const lifetime = new AbortController()

  const nextEpoch = (session: object): number => {
    const next = (epochs.get(session) ?? 0) + 1
    epochs.set(session, next)
    return next
  }

  const release = (session: object): void => {
    const existing = grants.get(session)
    if (existing === undefined) return
    grants.delete(session)
    activeDisposers.delete(existing.dispose)
    existing.dispose()
  }

  const checkExistingRoots = async (
    session: object,
    found: LinkedWorktreeDirs,
    signal: AbortSignal,
  ): Promise<'already-granted' | 'forgeable' | 'ok'> => {
    if (samePath(grants.get(session)?.directory, found.common)) return 'ok'
    const roots = host.sandboxPolicy.resolve({ session }).additionalWritableRoots ?? []
    for (const granted of roots) {
      const directory = await directoryAt(host.fs, granted, granted, signal)
      if (directory === undefined) continue
      // Another provider (e.g. official sandbox-policy-git) already granted the exact Git dir.
      if (samePath(directory, found.common)) return 'already-granted'
      if (within(directory, found.administration)) return 'forgeable'
    }
    return 'ok'
  }

  const read = async (agent: SandboxAgentLike, root: string, caller: AbortSignal | undefined): Promise<void> => {
    const session = agent.session
    const epoch = nextEpoch(session)
    if (!samePath(grants.get(session)?.root, root)) release(session)
    const signal = caller === undefined ? lifetime.signal : AbortSignal.any([lifetime.signal, caller])
    let directory: string | undefined
    try {
      const found = await resolveLinkedWorktree(host.fs, root, signal)
      if (epochs.get(session) !== epoch) return
      if (found !== undefined) {
        const status = await checkExistingRoots(session, found, signal)
        if (epochs.get(session) !== epoch) return
        if (status === 'ok') directory = found.common
      }
    } catch (error: unknown) {
      if (signal.aborted || epochs.get(session) !== epoch) return
      if (!samePath(warned.get(session), root)) {
        warned.set(session, root)
        host.logger?.warn?.(`git-worktree: could not inspect Git layout of ${JSON.stringify(root)} for sandbox write grant: ${String(error)}`)
      }
    }
    if (
      signal.aborted
      || disposedAgents.has(agent)
      || epochs.get(session) !== epoch
      || !samePath(host.workingDirectory.get(session), root)
    ) return
    if (samePath(grants.get(session)?.directory, directory)) return
    if (directory === undefined) {
      release(session)
      return
    }
    release(session)
    try {
      const dispose = host.sandboxPolicy.registerWritableRoot(session, directory)
      activeDisposers.add(dispose)
      grants.set(session, { root, directory, dispose })
    } catch (error: unknown) {
      host.logger?.debug?.(`git-worktree: could not register writable root ${JSON.stringify(directory)}: ${String(error)}`)
    }
  }

  const sync = (agent: SandboxAgentLike, root: string, caller: AbortSignal | undefined): Promise<void> => {
    const pending = read(agent, root, caller).finally(() => reads.delete(pending))
    reads.add(pending)
    return pending
  }

  const unsubCreated = host.on('agent/created', async (payload: unknown) => {
    const record = payload as { readonly agent?: SandboxAgentLike; readonly signal?: AbortSignal } | undefined
    if (record?.agent === undefined) return undefined
    await sync(record.agent, host.workingDirectory.get(record.agent.session), record.signal)
    return undefined
  })

  const unsubAccess = host.on('working-directory/access', async (payload: unknown, next: unknown) => {
    const callNext = typeof next === 'function' ? next as () => Promise<string> : async () => ''
    const directory = await callNext()
    const record = payload as { readonly agent?: SandboxAgentLike; readonly signal?: AbortSignal } | undefined
    if (record?.agent !== undefined && directory.length > 0) {
      await sync(record.agent, directory, record.signal)
    }
    return directory
  })

  const unsubEvent = host.on('session/event', (session: unknown, event: unknown) => {
    const ev = event as { readonly type?: string; readonly data?: { readonly cwd?: string } } | undefined
    if (typeof session === 'object' && session !== null && ev?.type === 'workspace-root/change') {
      if (!samePath(grants.get(session)?.root, ev.data?.cwd)) {
        nextEpoch(session)
        release(session)
      }
    }
  }, { prepend: true })

  const unsubDisposed = host.on('agent/disposed', (payload: unknown) => {
    const record = payload as { readonly agent?: SandboxAgentLike } | undefined
    if (record?.agent === undefined) return
    nextEpoch(record.agent.session)
    disposedAgents.add(record.agent)
    release(record.agent.session)
  })

  host.effect(() => async () => {
    unsubCreated()
    unsubAccess()
    unsubEvent()
    unsubDisposed()
    lifetime.abort(new Error('git-worktree sandbox git grant disposed'))
    await Promise.allSettled(reads)
    for (const dispose of activeDisposers) dispose()
    activeDisposers.clear()
  }, 'git-worktree: linked worktree sandbox Git write grants')
}
