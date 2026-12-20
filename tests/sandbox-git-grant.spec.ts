import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { lstat, readFile, stat } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import {
  attachLinkedWorktreeGitGrants,
  isRestrictedSandboxPolicy,
  isWindowsWorktreeSandboxWriteRestricted,
  resolveLinkedWorktree,
  type SandboxFsLike,
  type SandboxGitGrantHostLike,
} from '../src/sandbox-git-grant.ts'

const cleanup: string[] = []
afterEach(async () => {
  for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true })
})

function nodeFs(): SandboxFsLike {
  return {
    async lstat(target, { cwd }) {
      const full = isAbsolute(target) ? target : resolve(cwd, target)
      try {
        const info = await lstat(full)
        if (info.isSymbolicLink()) return { type: 'symlink' }
        if (info.isDirectory()) return { type: 'directory' }
        if (info.isFile()) return { type: 'file' }
        return { type: 'other' }
      } catch {
        return undefined
      }
    },
    async stat(target) {
      try {
        const info = await stat(target)
        if (info.isDirectory()) return { type: 'directory' }
        if (info.isFile()) return { type: 'file' }
        return { type: 'other' }
      } catch {
        return undefined
      }
    },
    async resolve(target, { cwd }) {
      const full = isAbsolute(target) ? target : resolve(cwd, target)
      try {
        return await realpath(full)
      } catch {
        return full
      }
    },
    async readBytes(target, _signal, maxBytes) {
      const buf = await readFile(target)
      if (maxBytes !== undefined && buf.byteLength > maxBytes) throw new Error('FS_TOO_LARGE')
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    },
    processPath(target) {
      return target
    },
  }
}

async function createLinkedWorktreeFixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dsh-wt-sandbox-')))
  cleanup.push(root)
  const repo = join(root, 'repo')
  const gitDir = join(repo, '.git')
  const adminDir = join(gitDir, 'worktrees', 'feat')
  const wtDir = join(repo, '.dsh', 'gitworktree', 'feat')
  await mkdir(join(gitDir, 'objects'), { recursive: true })
  await mkdir(join(gitDir, 'refs'), { recursive: true })
  await writeFile(join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')
  await mkdir(adminDir, { recursive: true })
  await mkdir(wtDir, { recursive: true })
  await writeFile(join(wtDir, '.git'), `gitdir: ${adminDir}\n`)
  await writeFile(join(adminDir, 'commondir'), '../..\n')
  await writeFile(join(adminDir, 'gitdir'), `${join(wtDir, '.git')}\n`)
  return { root, repo, gitDir, adminDir, wtDir }
}

function createFakeHost(initialCwds: WeakMap<object, string>, presetRoots: WeakMap<object, string[]> = new WeakMap()) {
  const listeners = new Map<string, Array<(...args: unknown[]) => unknown>>()
  const effects: Array<() => void | Promise<void>> = []
  const registered = new Map<object, string[]>()

  const host: SandboxGitGrantHostLike = {
    fs: nodeFs(),
    workingDirectory: {
      get: session => initialCwds.get(session) ?? '',
    },
    sandboxPolicy: {
      resolve: ({ session }) => ({
        additionalWritableRoots: [...(presetRoots.get(session) ?? []), ...(registered.get(session) ?? [])],
      }),
      registerWritableRoot(session, directory) {
        const list = registered.get(session) ?? []
        list.push(directory)
        registered.set(session, list)
        return () => {
          const cur = registered.get(session)
          if (cur === undefined) return
          const idx = cur.indexOf(directory)
          if (idx >= 0) cur.splice(idx, 1)
        }
      },
    },
    on(event, listener, options) {
      const list = listeners.get(event) ?? []
      if (options?.prepend) list.unshift(listener)
      else list.push(listener)
      listeners.set(event, list)
      return () => {
        const cur = listeners.get(event)
        if (cur === undefined) return
        const idx = cur.indexOf(listener)
        if (idx >= 0) cur.splice(idx, 1)
      }
    },
    effect(cb) {
      const dispose = cb()
      if (typeof dispose === 'function') effects.push(dispose)
    },
  }

  return {
    host,
    registered,
    async emitCreated(agent: { session: object }) {
      for (const fn of listeners.get('agent/created') ?? []) await fn({ agent })
    },
    async emitAccess(agent: { session: object }, dir: string) {
      let next = async () => dir
      for (const fn of [...(listeners.get('working-directory/access') ?? [])].reverse()) {
        const prev = next
        next = async () => await fn({ agent }, prev) as string
      }
      return await next()
    },
    emitSessionEvent(session: object, event: unknown) {
      for (const fn of listeners.get('session/event') ?? []) fn(session, event)
    },
    emitDisposed(agent: { session: object }) {
      for (const fn of listeners.get('agent/disposed') ?? []) fn({ agent })
    },
    async disposeAll() {
      for (const fn of effects.splice(0)) await fn()
    },
  }
}

describe('resolveLinkedWorktree & attachLinkedWorktreeGitGrants', () => {
  it('resolves verified linked worktree common dir and ignores main checkout', async () => {
    const { repo, gitDir, adminDir, wtDir } = await createLinkedWorktreeFixture()
    const fs = nodeFs()
    const controller = new AbortController()
    expect(await resolveLinkedWorktree(fs, wtDir, controller.signal)).toEqual({
      common: gitDir,
      administration: adminDir,
    })
    expect(await resolveLinkedWorktree(fs, repo, controller.signal)).toBeUndefined()
  })

  it('grants <repo>/.git on agent creation, releases on workspace-root/change, and cleans up on dispose', async () => {
    const { repo, gitDir, wtDir } = await createLinkedWorktreeFixture()
    const session = {}
    const agent = { session }
    const cwds = new WeakMap<object, string>([[session, wtDir]])
    const fake = createFakeHost(cwds)

    attachLinkedWorktreeGitGrants(fake.host, 'darwin')
    await fake.emitCreated(agent)
    expect(fake.registered.get(session)).toEqual([gitDir])

    // Moving back to the main checkout releases the grant immediately on session/event.
    cwds.set(session, repo)
    fake.emitSessionEvent(session, { type: 'workspace-root/change', data: { cwd: repo } })
    expect(fake.registered.get(session)).toEqual([])

    // Moving back into the linked worktree re-grants via working-directory/access.
    cwds.set(session, wtDir)
    await fake.emitAccess(agent, wtDir)
    expect(fake.registered.get(session)).toEqual([gitDir])

    // Disposing plugin releases all active grants.
    await fake.disposeAll()
    expect(fake.registered.get(session)).toEqual([])
  })

  it('deduplicates when official sandbox-policy-git has already granted the same .git dir', async () => {
    const { gitDir, wtDir } = await createLinkedWorktreeFixture()
    const session = {}
    const agent = { session }
    const cwds = new WeakMap<object, string>([[session, wtDir]])
    const preset = new WeakMap<object, string[]>([[session, [gitDir]]])
    const fake = createFakeHost(cwds, preset)

    attachLinkedWorktreeGitGrants(fake.host, 'darwin')
    await fake.emitCreated(agent)
    expect(fake.registered.get(session) ?? []).toEqual([])
    await fake.disposeAll()
  })

  it('rejects a forgeable administration directory inside another writable root and skips win32', async () => {
    const { root, wtDir } = await createLinkedWorktreeFixture()
    const session = {}
    const agent = { session }
    const cwds = new WeakMap<object, string>([[session, wtDir]])
    // Root contains `<repo>/.git/worktrees/feat`, so administration pointers could be forged.
    const preset = new WeakMap<object, string[]>([[session, [root]]])
    const fake = createFakeHost(cwds, preset)

    attachLinkedWorktreeGitGrants(fake.host, 'darwin')
    await fake.emitCreated(agent)
    expect(fake.registered.get(session) ?? []).toEqual([])
    await fake.disposeAll()

    const winFake = createFakeHost(cwds)
    attachLinkedWorktreeGitGrants(winFake.host, 'win32')
    await winFake.emitCreated(agent)
    expect(winFake.registered.get(session) ?? []).toEqual([])
  })

  it('guards against out-of-order concurrent reads using per-session epoch and normalizes path comparisons', async () => {
    const { repo, gitDir, wtDir } = await createLinkedWorktreeFixture()
    const session = {}
    const agent = { session }
    const cwds = new WeakMap<object, string>([[session, repo]])
    const fake = createFakeHost(cwds)

    let markEnteredFirstStat!: () => void
    const enteredFirstStat = new Promise<void>((res) => { markEnteredFirstStat = res })
    let releaseFirstStat!: () => void
    const firstStatGate = new Promise<void>((res) => { releaseFirstStat = res })
    let blockedOnce = false
    let registerCalls = 0
    const origStat = fake.host.fs.stat.bind(fake.host.fs)
    const origRegister = fake.host.sandboxPolicy.registerWritableRoot.bind(fake.host.sandboxPolicy)

    fake.host.fs.stat = async (target, signal) => {
      if (!blockedOnce && resolve(target) === resolve(repo)) {
        blockedOnce = true
        markEnteredFirstStat()
        await firstStatGate
      }
      return await origStat(target, signal)
    }
    fake.host.sandboxPolicy.registerWritableRoot = (s, dir) => {
      registerCalls += 1
      return origRegister(s, dir)
    }

    attachLinkedWorktreeGitGrants(fake.host, 'darwin')

    // Start slow read for main checkout, then immediately switch to linked worktree.
    const slowRepoRead = fake.emitAccess(agent, repo)
    await enteredFirstStat
    cwds.set(session, wtDir)
    await fake.emitAccess(agent, `${wtDir}/`)
    expect(fake.registered.get(session)).toEqual([gitDir])
    expect(registerCalls).toBe(1)

    // Completing the stale read must not revoke the newer linked-worktree grant.
    releaseFirstStat()
    await slowRepoRead
    expect(fake.registered.get(session)).toEqual([gitDir])

    // Equivalent unnormalized path must reuse the existing grant without re-registering.
    await fake.emitAccess(agent, join(wtDir, '.'))
    expect(registerCalls).toBe(1)

    await fake.disposeAll()
    expect(fake.registered.get(session)).toEqual([])
  })

  it('invalidates in-flight read when workspace-root/change arrives before fs resolution finishes', async () => {
    const { repo, wtDir } = await createLinkedWorktreeFixture()
    const session = {}
    const agent = { session }
    const cwds = new WeakMap<object, string>([[session, wtDir]])
    const fake = createFakeHost(cwds)

    let markEnteredStat!: () => void
    const enteredStat = new Promise<void>((res) => { markEnteredStat = res })
    let releaseStat!: () => void
    const gate = new Promise<void>((res) => { releaseStat = res })
    const origStat = fake.host.fs.stat.bind(fake.host.fs)
    fake.host.fs.stat = async (target, signal) => {
      if (resolve(target) === resolve(wtDir)) {
        markEnteredStat()
        await gate
      }
      return await origStat(target, signal)
    }

    attachLinkedWorktreeGitGrants(fake.host, 'darwin')
    const inFlight = fake.emitAccess(agent, wtDir)
    await enteredStat

    // Session switches back to repo before the linked-worktree inspection returns.
    cwds.set(session, repo)
    fake.emitSessionEvent(session, { type: 'workspace-root/change', data: { cwd: repo } })

    // Even if cwd happens to point back later, the superseded read epoch stays dead.
    cwds.set(session, wtDir)
    releaseStat()
    await inFlight
    expect(fake.registered.get(session) ?? []).toEqual([])
    await fake.disposeAll()
  })
})

describe('Windows linked-worktree sandbox restriction probe', () => {
  it('recognizes restricted sandbox modes and avoids false positives on unrestricted or unknown policies', () => {
    expect(isRestrictedSandboxPolicy({ mode: 'workspace-write' })).toBe(true)
    expect(isRestrictedSandboxPolicy({ type: 'read-only' })).toBe(true)
    expect(isRestrictedSandboxPolicy({ preset: 'WORKSPACE-WRITE' })).toBe(true)
    expect(isRestrictedSandboxPolicy({ sandboxMode: 'workspace-write' })).toBe(true)

    expect(isRestrictedSandboxPolicy({ mode: 'danger-full-access' })).toBe(false)
    expect(isRestrictedSandboxPolicy({ mode: 'full-access' })).toBe(false)
    expect(isRestrictedSandboxPolicy({ mode: 'none' })).toBe(false)
    expect(isRestrictedSandboxPolicy({ mode: 'workspace-write', enabled: false })).toBe(false)
    expect(isRestrictedSandboxPolicy({ mode: 'workspace-write', fullAccess: true })).toBe(false)
    expect(isRestrictedSandboxPolicy({ mode: 'workspace-write', unrestricted: true })).toBe(false)
    expect(isRestrictedSandboxPolicy({ additionalWritableRoots: [] })).toBe(false)
    expect(isRestrictedSandboxPolicy(null)).toBe(false)
    expect(isRestrictedSandboxPolicy(undefined)).toBe(false)
  })

  it('reports restricted only on win32 with a live session and restricted policy', () => {
    const session = {}
    const restrictedPolicy = { resolve: () => ({ mode: 'workspace-write' }) }
    const fullAccessPolicy = { resolve: () => ({ mode: 'danger-full-access' }) }
    const throwingPolicy = { resolve: () => { throw new Error('boom') } }

    expect(isWindowsWorktreeSandboxWriteRestricted(restrictedPolicy, session, 'win32')).toBe(true)
    expect(isWindowsWorktreeSandboxWriteRestricted(restrictedPolicy, session, 'darwin')).toBe(false)
    expect(isWindowsWorktreeSandboxWriteRestricted(restrictedPolicy, session, 'linux')).toBe(false)
    expect(isWindowsWorktreeSandboxWriteRestricted(fullAccessPolicy, session, 'win32')).toBe(false)
    expect(isWindowsWorktreeSandboxWriteRestricted(throwingPolicy, session, 'win32')).toBe(false)
    expect(isWindowsWorktreeSandboxWriteRestricted(undefined, session, 'win32')).toBe(false)
    expect(isWindowsWorktreeSandboxWriteRestricted(restrictedPolicy, undefined, 'win32')).toBe(false)
  })
})
