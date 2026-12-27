import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { DeferredWorktreeCoordinator, type DeferredAgentLike } from '../src/deferred-worktree.ts'
import { CancelledError } from '../src/git.ts'
import {
  executeCreateWorktree,
  handleArmDeferredWorktree,
  handleDeferredWorktreeAction,
  handleGetDeferredWorktree,
  type RouteDeps,
} from '../src/routes.ts'
import { ROUTE_DEFERRED, ROUTE_DEFERRED_ACTION, ROUTE_DEFERRED_ARM, ROUTE_SESSION_CWD, type DeferredWorktreeSnapshot } from '../src/wire.ts'
import type { SectionValue } from '../src/client/card-form.ts'
import { apply } from '../src/client/index.ts'
import type { BranchChipInjected } from '../src/client/slots.ts'

describe('DeferredWorktreeCoordinator', () => {
  it('arms without touching git and cancels cleanly before any message arrives', () => {
    const createWorktree = vi.fn()
    const setWorkingDirectory = vi.fn()
    const coordinator = new DeferredWorktreeCoordinator({ createWorktree, setWorkingDirectory })
    const snapshots: DeferredWorktreeSnapshot[] = []
    coordinator.subscribe('s-1', snap => snapshots.push(snap))

    const spec = { repoPath: resolve('/repo'), branch: 'main', cutout: true, random: true }
    const armed = coordinator.arm('s-1', spec)
    expect(armed).toEqual({ kind: 'armed', spec })
    expect(coordinator.get('s-1')).toEqual(armed)
    expect(createWorktree).not.toHaveBeenCalled()

    expect(coordinator.cancel('s-1')).toBe(true)
    expect(coordinator.get('s-1')).toBeNull()
    expect(createWorktree).not.toHaveBeenCalled()
    expect(snapshots).toEqual([{ state: armed }, { state: null }])
  })

  it('holds the first inbox turn in maintenance, streams phases, switches cwd, and emits completed', async () => {
    const snapshots: DeferredWorktreeSnapshot[] = []
    const createdPath = resolve('/repo/.dsh/gitworktree/main-1a2b')
    const createWorktree = vi.fn(async (_spec, onPhase) => {
      onPhase('fetch')
      onPhase('create', 'main-1a2b')
      onPhase('copy', 'main-1a2b')
      return { path: createdPath, branch: 'main-1a2b', created: true, copyWarning: 'partial' }
    })
    const setWorkingDirectory = vi.fn(async (_agent, path) => path)
    const coordinator = new DeferredWorktreeCoordinator({ createWorktree, setWorkingDirectory })
    coordinator.subscribe('s-1', snap => snapshots.push(snap))

    coordinator.arm('s-1', { repoPath: resolve('/repo'), branch: 'main', cutout: true, random: true })

    let maintenancePromise: Promise<void> | undefined
    const agent: DeferredAgentLike = {
      session: { id: 's-1' },
      inbox: { nextTurn: [{ id: 'msg-1' }] },
      runMaintenance: (task) => {
        const controller = new AbortController()
        maintenancePromise = task(controller.signal)
        return maintenancePromise
      },
    }

    // Internal non-nextTurn message must be ignored.
    coordinator.onInboxInserted(agent, { id: 'internal-notice' })
    expect(maintenancePromise).toBeUndefined()

    coordinator.onInboxInserted(agent, { id: 'msg-1' })
    expect(maintenancePromise).toBeDefined()
    await maintenancePromise

    expect(createWorktree).toHaveBeenCalledTimes(1)
    expect(setWorkingDirectory).toHaveBeenCalledWith(agent, createdPath, expect.any(AbortSignal))
    expect(coordinator.get('s-1')).toBeNull()

    const phases = snapshots
      .filter(snap => snap.state?.kind === 'running')
      .map(snap => snap.state?.kind === 'running' ? snap.state.phase : undefined)
    expect(phases).toContain('fetch')
    expect(phases).toContain('create')
    expect(phases).toContain('copy')
    expect(phases).toContain('switch')

    const last = snapshots[snapshots.length - 1]
    expect(last).toEqual({
      state: null,
      completed: {
        path: createdPath,
        branch: 'main-1a2b',
        created: true,
        copyWarning: 'partial',
      },
    })
  })

  it('transitions to failed on error, waits in maintenance, and succeeds after retry', async () => {
    let attempt = 0
    const createdPath = resolve('/repo/.dsh/gitworktree/feat-x')
    const createWorktree = vi.fn(async (_spec, onPhase) => {
      attempt += 1
      onPhase('create', 'feat-x')
      if (attempt === 1) throw new Error('lock failed')
      return { path: createdPath, branch: 'feat-x', created: true }
    })
    const setWorkingDirectory = vi.fn(async (_agent, path) => path)
    const coordinator = new DeferredWorktreeCoordinator({ createWorktree, setWorkingDirectory })

    let markFailed!: () => void
    const failedReached = new Promise<void>((res) => { markFailed = res })
    coordinator.subscribe('s-2', (snap) => {
      if (snap.state?.kind === 'failed') markFailed()
    })

    coordinator.arm('s-2', { repoPath: resolve('/repo'), branch: 'main', cutout: true, name: 'feat-x' })

    let maintenancePromise: Promise<void> | undefined
    const agent: DeferredAgentLike = {
      session: { id: 's-2' },
      inbox: { nextTurn: [{ id: 'm-1' }] },
      runMaintenance: (task) => {
        maintenancePromise = task(new AbortController().signal)
        return maintenancePromise
      },
    }

    coordinator.onInboxInserted(agent, { id: 'm-1' })
    await failedReached

    expect(coordinator.get('s-2')).toMatchObject({
      kind: 'failed',
      phase: 'create',
      message: 'lock failed',
      resolvedBranch: 'feat-x',
    })
    expect(coordinator.retry('s-2')).toBe(true)
    await maintenancePromise

    expect(attempt).toBe(2)
    expect(coordinator.get('s-2')).toBeNull()
    expect(setWorkingDirectory).toHaveBeenCalledWith(agent, createdPath, expect.any(AbortSignal))
  })

  it('retries only the directory switch when the worktree was already created', async () => {
    const createdPath = resolve('/repo/.dsh/gitworktree/main-1a2b')
    const createWorktree = vi.fn(async (_spec, onPhase) => {
      onPhase('create', 'main-1a2b')
      return { path: createdPath, branch: 'main-1a2b', created: true }
    })
    let switchAttempt = 0
    const setWorkingDirectory = vi.fn(async (_agent, path) => {
      switchAttempt += 1
      if (switchAttempt === 1) throw new Error('directory busy')
      return path
    })
    const coordinator = new DeferredWorktreeCoordinator({ createWorktree, setWorkingDirectory })

    let markFailed!: () => void
    const failedReached = new Promise<void>((res) => { markFailed = res })
    const snapshots: DeferredWorktreeSnapshot[] = []
    coordinator.subscribe('s-6', (snap) => {
      snapshots.push(snap)
      if (snap.state?.kind === 'failed') markFailed()
    })

    coordinator.arm('s-6', { repoPath: resolve('/repo'), branch: 'main', cutout: true, random: true })

    let maintenancePromise: Promise<void> | undefined
    const agent: DeferredAgentLike = {
      session: { id: 's-6' },
      inbox: { nextTurn: [{ id: 'm-1' }] },
      runMaintenance: (task) => {
        maintenancePromise = task(new AbortController().signal)
        return maintenancePromise
      },
    }

    coordinator.onInboxInserted(agent, { id: 'm-1' })
    await failedReached

    expect(coordinator.get('s-6')).toMatchObject({
      kind: 'failed',
      phase: 'switch',
      message: 'directory busy',
      resolvedBranch: 'main-1a2b',
    })
    expect(coordinator.retry('s-6')).toBe(true)
    await maintenancePromise

    expect(createWorktree).toHaveBeenCalledTimes(1)
    expect(setWorkingDirectory).toHaveBeenCalledTimes(2)
    expect(snapshots[snapshots.length - 1]).toEqual({
      state: null,
      completed: { path: createdPath, branch: 'main-1a2b', created: true },
    })
  })

  it('allows withdrawing a failed creation so the waiting message proceeds without a worktree', async () => {
    const createWorktree = vi.fn(async () => { throw new Error('disk full') })
    const setWorkingDirectory = vi.fn()
    const coordinator = new DeferredWorktreeCoordinator({ createWorktree, setWorkingDirectory })

    let markFailed!: () => void
    const failedReached = new Promise<void>((res) => { markFailed = res })
    coordinator.subscribe('s-3', (snap) => {
      if (snap.state?.kind === 'failed') markFailed()
    })
    coordinator.arm('s-3', { repoPath: resolve('/repo'), branch: 'dev', cutout: false })

    let maintenancePromise: Promise<void> | undefined
    const agent: DeferredAgentLike = {
      session: { id: 's-3' },
      inbox: { nextTurn: [{ id: 'm-1' }] },
      runMaintenance: (task) => {
        maintenancePromise = task(new AbortController().signal)
        return maintenancePromise
      },
    }

    coordinator.onInboxInserted(agent, { id: 'm-1' })
    await failedReached
    expect(coordinator.withdraw('s-3')).toBe(true)
    await maintenancePromise

    expect(coordinator.get('s-3')).toBeNull()
    expect(setWorkingDirectory).not.toHaveBeenCalled()
  })

  it('supports pre-step fallback on step 1 and releases waiting locks on dispose', async () => {
    const createdPath = resolve('/repo/.dsh/gitworktree/hotfix')
    const createWorktree = vi.fn(async () => ({ path: createdPath, branch: 'hotfix', created: true }))
    const setWorkingDirectory = vi.fn(async (_agent, path) => path)
    const coordinator = new DeferredWorktreeCoordinator({ createWorktree, setWorkingDirectory })

    coordinator.arm('s-4', { repoPath: resolve('/repo'), branch: 'hotfix', cutout: false })
    const agent: DeferredAgentLike = { session: { id: 's-4' } }

    // Step > 1 is ignored.
    expect(await coordinator.onPreStep(agent, 2)).toBe(false)
    expect(createWorktree).not.toHaveBeenCalled()

    expect(await coordinator.onPreStep(agent, 1)).toBe(true)
    expect(createWorktree).toHaveBeenCalledTimes(1)
    expect(setWorkingDirectory).toHaveBeenCalledWith(agent, createdPath, expect.any(AbortSignal))
    expect(coordinator.get('s-4')).toBeNull()

    // Unarmed session returns false so pre-step listener does not touch inbox notices.
    expect(await coordinator.onPreStep(agent, 1)).toBe(false)

    // Dispose clears any remaining armed slots.
    coordinator.arm('s-5', { repoPath: resolve('/repo'), branch: 'main', cutout: true })
    await coordinator.dispose()
    expect(coordinator.get('s-5')).toBeNull()
  })

  it('clears the slot when pre-step fallback fails and rejects re-arming while a failed hold waits for decision', async () => {
    const createWorktree = vi.fn(async () => { throw new Error('git boom') })
    const setWorkingDirectory = vi.fn()
    const coordinator = new DeferredWorktreeCoordinator({ createWorktree, setWorkingDirectory })

    // 1. Pre-step fallback failure must not leave the session stuck in `running`.
    coordinator.arm('s-pre-fail', { repoPath: resolve('/repo'), branch: 'main', cutout: false })
    await expect(coordinator.onPreStep({ session: { id: 's-pre-fail' } }, 1)).rejects.toThrow('git boom')
    expect(coordinator.get('s-pre-fail')).toBeNull()
    expect(() => coordinator.arm('s-pre-fail', { repoPath: resolve('/repo'), branch: 'main', cutout: false })).not.toThrow()

    // 2. While holding a failed first turn in maintenance, re-arming is rejected with 409.
    let markFailed!: () => void
    const failedReached = new Promise<void>((res) => { markFailed = res })
    coordinator.subscribe('s-hold', (snap) => {
      if (snap.state?.kind === 'failed') markFailed()
    })
    coordinator.arm('s-hold', { repoPath: resolve('/repo'), branch: 'main', cutout: false })
    let maintenancePromise: Promise<void> | undefined
    const agent: DeferredAgentLike = {
      session: { id: 's-hold' },
      inbox: { nextTurn: [{ id: 'm-1' }] },
      runMaintenance: (task) => {
        maintenancePromise = task(new AbortController().signal)
        return maintenancePromise
      },
    }
    coordinator.onInboxInserted(agent, { id: 'm-1' })
    await failedReached
    expect(() => coordinator.arm('s-hold', { repoPath: resolve('/repo'), branch: 'other', cutout: false })).toThrow(/already in progress/)
    expect(coordinator.withdraw('s-hold')).toBe(true)
    await maintenancePromise
  })

  it('preserves full local slash branch names in executeCreateWorktree without mistaking them for remotes', async () => {
    const repoRoot = resolve('/repo')
    const phases: Array<{ phase: string; branch: string | undefined }> = []
    const deps: RouteDeps = {
      exec: async (_cwd, args) => {
        const joined = args.join(' ')
        if (joined.startsWith('rev-parse --show-toplevel')) {
          return { code: 0, stdout: `${repoRoot}\n${resolve(repoRoot, '.git')}\nmain\n`, stderr: '' }
        }
        if (joined.startsWith('for-each-ref refs/heads')) return { code: 0, stdout: 'main\nfeature/worktree-remove\n', stderr: '' }
        if (joined.startsWith('for-each-ref refs/remotes')) return { code: 0, stdout: '', stderr: '' }
        if (joined === 'worktree list --porcelain') {
          return { code: 0, stdout: `worktree ${repoRoot}\nbranch refs/heads/main\n\n`, stderr: '' }
        }
        if (joined.startsWith('worktree add ')) return { code: 0, stdout: '', stderr: '' }
        return { code: 0, stdout: '', stderr: '' }
      },
      dirExists: () => false,
      sectionRootDir: () => undefined,
      sectionFetchBeforeCreate: () => false,
      home: () => '/home/u',
      envHome: () => undefined,
      mkdirRecursive: async () => {},
      excludeSeams: {
        readFile: async () => '/.dsh/gitworktree/\n',
        mkdir: async () => {},
        appendFile: async () => {},
      },
    }
    const outcome = await executeCreateWorktree(
      deps,
      { repoPath: repoRoot, branch: 'feature/worktree-remove', cutout: false },
      (phase, branch) => { phases.push({ phase, branch }) },
    )
    expect(outcome.branch).toBe('feature/worktree-remove')
    expect(phases).toContainEqual({ phase: 'create', branch: 'feature/worktree-remove' })
    expect(phases).toContainEqual({ phase: 'copy', branch: 'feature/worktree-remove' })
  })

  it('buffers the latest completed event for getSnapshot until first consumption or TTL expiry', async () => {
    let clock = 1_000
    const createdPath = resolve('/repo/.dsh/gitworktree/buf-wt')
    const coordinator = new DeferredWorktreeCoordinator({
      createWorktree: async () => ({ path: createdPath, branch: 'buf-wt', created: true }),
      setWorkingDirectory: async (_agent, path) => path,
      now: () => clock,
    })

    // 1. First getSnapshot consumes the buffered completion; second returns state only.
    coordinator.arm('s-buf', { repoPath: resolve('/repo'), branch: 'main', cutout: true, name: 'buf-wt' })
    await coordinator.onPreStep({ session: { id: 's-buf' } }, 1)

    const deps: RouteDeps = {
      exec: async () => ({ code: 0, stdout: '', stderr: '' }),
      sectionRootDir: () => undefined,
      sectionFetchBeforeCreate: () => false,
      home: () => '/home/u',
      envHome: () => undefined,
      deferredWorktrees: coordinator,
    }
    expect(await handleGetDeferredWorktree(deps, 's-buf')).toEqual({
      status: 200,
      body: {
        state: null,
        completed: { path: createdPath, branch: 'buf-wt', created: true },
      },
    })
    expect(await handleGetDeferredWorktree(deps, 's-buf')).toEqual({
      status: 200,
      body: { state: null },
    })

    // 2. Expired completion (> 60s TTL) is discarded.
    coordinator.arm('s-buf', { repoPath: resolve('/repo'), branch: 'main', cutout: true, name: 'buf-wt' })
    await coordinator.onPreStep({ session: { id: 's-buf' } }, 1)
    clock += 60_000
    expect(coordinator.getSnapshot('s-buf')).toEqual({ state: null })

    // 3. Re-arming clears any unconsumed completion from the prior cycle.
    coordinator.arm('s-buf', { repoPath: resolve('/repo'), branch: 'main', cutout: true, name: 'buf-wt' })
    await coordinator.onPreStep({ session: { id: 's-buf' } }, 1)
    coordinator.arm('s-buf', { repoPath: resolve('/repo'), branch: 'dev', cutout: false })
    expect(coordinator.getSnapshot('s-buf')).toEqual({
      state: { kind: 'armed', spec: { repoPath: resolve('/repo'), branch: 'dev', cutout: false } },
    })
  })

  it('invokes onWithdrawCreated when withdrawing after worktree creation succeeded and switch failed', async () => {
    const createdPath = resolve('/repo/.dsh/gitworktree/orphan-wt')
    const onWithdrawCreated = vi.fn(async () => { throw new Error('log failed') })
    const coordinator = new DeferredWorktreeCoordinator({
      createWorktree: async () => ({ path: createdPath, branch: 'orphan-wt', created: true }),
      setWorkingDirectory: async () => { throw new Error('switch denied') },
      onWithdrawCreated,
    })

    let markFailed!: () => void
    const failedReached = new Promise<void>((res) => { markFailed = res })
    coordinator.subscribe('s-orphan', (snap) => {
      if (snap.state?.kind === 'failed') markFailed()
    })
    coordinator.arm('s-orphan', { repoPath: resolve('/repo'), branch: 'main', cutout: true, name: 'orphan-wt' })

    let maintenancePromise: Promise<void> | undefined
    const agent: DeferredAgentLike = {
      session: { id: 's-orphan' },
      inbox: { nextTurn: [{ id: 'm-1' }] },
      runMaintenance: (task) => {
        maintenancePromise = task(new AbortController().signal)
        return maintenancePromise
      },
    }
    coordinator.onInboxInserted(agent, { id: 'm-1' })
    await failedReached

    expect(coordinator.withdraw('s-orphan')).toBe(true)
    await maintenancePromise

    expect(onWithdrawCreated).toHaveBeenCalledWith(
      { path: createdPath, branch: 'orphan-wt', created: true },
      's-orphan',
    )
    expect(coordinator.get('s-orphan')).toBeNull()
  })

  it('propagates abort signal to fetchAll and stops executeCreateWorktree with CancelledError', async () => {
    const repoRoot = resolve('/repo')
    const controller = new AbortController()
    let seenSignal: AbortSignal | undefined
    const deps: RouteDeps = {
      exec: async (file, args, options) => {
        const joined = args.join(' ')
        if (file === 'git' && joined.startsWith('rev-parse --show-toplevel')) {
          return { code: 0, stdout: `${repoRoot}\n${resolve(repoRoot, '.git')}\nmain\n`, stderr: '' }
        }
        if (joined.startsWith('for-each-ref refs/heads')) return { code: 0, stdout: 'main\n', stderr: '' }
        if (joined.startsWith('for-each-ref refs/remotes')) return { code: 0, stdout: 'origin/feat\n', stderr: '' }
        if (joined === 'remote') return { code: 0, stdout: 'origin\n', stderr: '' }
        if (args[0] === 'fetch') {
          seenSignal = options.signal
          controller.abort()
          return { code: 130, stdout: '', stderr: '', cancelled: true }
        }
        return { code: 0, stdout: '', stderr: '' }
      },
      dirExists: () => false,
      sectionRootDir: () => undefined,
      sectionFetchBeforeCreate: () => true,
      home: () => '/home/u',
      envHome: () => undefined,
      excludeSeams: {
        readFile: async () => '/.dsh/gitworktree/\n',
        mkdir: async () => {},
        appendFile: async () => {},
      },
    }

    await expect(executeCreateWorktree(
      deps,
      { repoPath: repoRoot, branch: 'origin/feat', cutout: false },
      undefined,
      controller.signal,
    )).rejects.toBeInstanceOf(CancelledError)
    expect(seenSignal).toBe(controller.signal)

    const preAborted = new AbortController()
    preAborted.abort()
    await expect(executeCreateWorktree(
      deps,
      { repoPath: repoRoot, branch: 'main', cutout: false },
      undefined,
      preAborted.signal,
    )).rejects.toBeInstanceOf(CancelledError)
  })

  it('does not regress PR phase from copy back to create after handlePrCheckout resolves', async () => {
    const repoRoot = resolve('/repo')
    const phases: string[] = []
    const deps: RouteDeps = {
      exec: async (_file, args) => {
        const joined = args.join(' ')
        if (joined.startsWith('rev-parse --show-toplevel')) {
          return { code: 0, stdout: `${repoRoot}\n${resolve(repoRoot, '.git')}\nmain\n`, stderr: '' }
        }
        if (joined === 'remote -v') return { code: 0, stdout: 'origin\thttps://github.com/org/repo.git (fetch)\n', stderr: '' }
        if (joined.startsWith('ls-remote')) return { code: 0, stdout: 'abc123\trefs/pull/42/head\n', stderr: '' }
        if (joined === 'worktree list --porcelain') return { code: 0, stdout: `worktree ${repoRoot}\nbranch refs/heads/main\n\n`, stderr: '' }
        if (joined.startsWith('show-ref')) return { code: 1, stdout: '', stderr: '' }
        if (joined.startsWith('fetch ')) return { code: 0, stdout: '', stderr: '' }
        if (joined.startsWith('rev-parse ') && joined.includes('refs/dsh-pr-tmp/')) return { code: 0, stdout: 'abc123def456\n', stderr: '' }
        if (joined.startsWith('worktree add ')) return { code: 0, stdout: '', stderr: '' }
        return { code: 0, stdout: '', stderr: '' }
      },
      dirExists: () => false,
      sectionRootDir: () => undefined,
      sectionFetchBeforeCreate: () => false,
      home: () => '/home/u',
      envHome: () => undefined,
      mkdirRecursive: async () => {},
      excludeSeams: {
        readFile: async () => '/.dsh/gitworktree/\n',
        mkdir: async () => {},
        appendFile: async () => {},
      },
    }

    const outcome = await executeCreateWorktree(
      deps,
      {
        repoPath: repoRoot,
        branch: 'github-pr-42',
        cutout: false,
        pr: { input: '42', remote: 'origin', provider: 'github' },
      },
      (phase) => { phases.push(phase) },
    )
    expect(outcome.branch).toBe('github-pr-42')
    const lastCopyIndex = phases.lastIndexOf('copy')
    const lastCreateIndex = phases.lastIndexOf('create')
    expect(lastCopyIndex).toBeGreaterThan(-1)
    expect(lastCreateIndex).toBeLessThan(lastCopyIndex)
  })
})

describe('deferred worktree HTTP route handlers', () => {
  const baseDeps = (over: Partial<RouteDeps> = {}): RouteDeps => ({
    exec: async () => ({ code: 0, stdout: '', stderr: '' }),
    sectionRootDir: () => undefined,
    sectionFetchBeforeCreate: () => false,
    home: () => '/home/u',
    envHome: () => undefined,
    ...over,
  })

  it('returns 501 for arm/action and null snapshot for get when coordinator is unavailable', async () => {
    const deps = baseDeps()
    expect(await handleGetDeferredWorktree(deps, 's-1')).toEqual({ status: 200, body: { state: null } })
    expect((await handleArmDeferredWorktree(deps, { sessionId: 's-1', repoPath: resolve('/repo'), branch: 'main' })).status).toBe(501)
    expect((await handleDeferredWorktreeAction(deps, { sessionId: 's-1', action: 'cancel' })).status).toBe(501)
  })

  it('validates parameters and executes arm -> get -> cancel lifecycle', async () => {
    const coordinator = new DeferredWorktreeCoordinator({
      createWorktree: async () => ({ path: resolve('/repo/.dsh/gitworktree/feat'), branch: 'feat', created: true }),
      setWorkingDirectory: async (_a, p) => p,
    })
    const deps = baseDeps({ deferredWorktrees: coordinator })

    expect((await handleGetDeferredWorktree(deps, '')).status).toBe(400)
    expect((await handleArmDeferredWorktree(deps, { sessionId: ' ', repoPath: resolve('/repo'), branch: 'main' })).status).toBe(400)
    expect((await handleArmDeferredWorktree(deps, { sessionId: 's-1', repoPath: 'relative', branch: 'main' })).status).toBe(400)
    expect((await handleArmDeferredWorktree(deps, { sessionId: 's-1', repoPath: resolve('/repo'), branch: 'main', cutout: true, name: '-bad' })).status).toBe(400)
    expect((await handleDeferredWorktreeAction(deps, { sessionId: 's-1', action: 'bogus' })).status).toBe(400)

    const armRes = await handleArmDeferredWorktree(deps, {
      sessionId: 's-1',
      repoPath: resolve('/repo'),
      branch: 'main',
      cutout: true,
      random: true,
    })
    expect(armRes.status).toBe(200)
    expect(armRes.body).toEqual({
      state: {
        kind: 'armed',
        spec: { repoPath: resolve('/repo'), branch: 'main', cutout: true, random: true },
      },
    })

    const getRes = await handleGetDeferredWorktree(deps, 's-1')
    expect(getRes.status).toBe(200)
    expect((getRes.body as DeferredWorktreeSnapshot).state?.kind).toBe('armed')

    const cancelRes = await handleDeferredWorktreeAction(deps, { sessionId: 's-1', action: 'cancel' })
    expect(cancelRes).toEqual({ status: 200, body: { state: null } })
  })
})

describe('client apply() deferred worktree integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function setupClientHarness(initialSection: SectionValue) {
    const registered: Array<{ name: string; id?: string; inject?: () => Record<string, unknown> }> = []
    let sectionSnap: ConfigFormSnapshot<SectionValue> = { status: 'ready', value: initialSection }
    const form: ConfigForm<SectionValue> = {
      getSnapshot: () => sectionSnap,
      subscribe: () => () => {},
      ensure: async () => {},
      setField: async () => {},
      unsetField: async () => {},
    }
    const createdSessions: Array<{ workspaceId?: string }> = []
    const openedSessions: string[] = []
    const cancelledOfficial: string[] = []
    const repoPath = resolve('/repo')
    const fetchCalls: Array<{ url: string; body?: unknown }> = []

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      const parsedBody = init?.body === undefined ? undefined : JSON.parse(init.body)
      fetchCalls.push({ url, body: parsedBody })
      if (url === ROUTE_DEFERRED_ARM) {
        return { ok: true, status: 200, json: async () => ({ state: { kind: 'armed', spec: parsedBody } }) }
      }
      if (url === ROUTE_DEFERRED_ACTION) {
        return { ok: true, status: 200, json: async () => ({ handled: true, state: null }) }
      }
      if (url.startsWith(`${ROUTE_DEFERRED}?`)) {
        return { ok: true, status: 200, json: async () => ({ state: null }) }
      }
      if (url === ROUTE_SESSION_CWD) {
        const body = parsedBody as { sessionId: string; path: string }
        return { ok: true, status: 200, json: async () => ({ sessionId: body.sessionId, path: body.path }) }
      }
      return { ok: true, status: 200, json: async () => ({ facts: {} }) }
    }))

    const ctx = {
      effect: () => () => {},
      inject: (deps: readonly string[], cb: (scope: unknown) => void) => {
        if (deps.length === 1 && deps[0] === 'remote.forgePanel') {
          cb({
            remote: {
              forgePanel: {
                cancelWorktree: async (sid: string) => { cancelledOfficial.push(sid) },
              },
            },
            effect: () => () => {},
          })
        }
      },
      locale: { register: () => () => {}, bind: () => (key: string) => key },
      configForms: {
        get: () => form,
        describe: () => ({
          getSnapshot: () => ({ status: 'ready', view: { namespaces: [{ ns: 'git-worktree' }] } }),
          subscribe: () => () => {},
          ensure: async () => {},
        }),
      },
      workspaces: {
        list: {
          getSnapshot: () => ({
            items: [{ workspaceId: 'ws-main', path: repoPath, sessionIds: ['s-blank'] }],
            archivedSessionIds: [],
          }),
          subscribe: () => () => {},
        },
        create: async ({ path }: { path: string }) => ({ workspaceId: `ws:${path}`, path, sessionIds: [] }),
        archiveSession: async () => {},
        delete: async () => {},
      },
      sessions: {
        list: {
          getSnapshot: () => ({
            byId: { 's-blank': { running: false, blank: true, cwd: repoPath, updatedAt: 100 } },
            projectionsBySession: {},
          }),
          subscribe: () => () => {},
        },
        create: async (opts?: { workspaceId?: string }) => {
          createdSessions.push(opts ?? {})
          return `s-new-${createdSessions.length}`
        },
        refreshProjections: async () => {},
      },
      uiWorkspace: {
        startSession: () => {},
        openSession: (sid: string) => { openedSessions.push(sid) },
      },
      slots: {
        inject: (_name: string, fn: () => (() => void)) => fn(),
        register: (meta: { name: string; id?: string; inject?: () => Record<string, unknown> }) => {
          registered.push(meta)
          return () => {}
        },
      },
      connection: {},
      remote: {},
    }

    apply(ctx as never, {
      switchSessionDirectory: { get: () => initialSection.switchSessionDirectory, subscribe: () => () => {} },
    })
    const chipEntry = registered.find(entry => entry.name === 'conversation.input.left' && entry.id === 'git-worktree')
    const dockEntry = registered.find(entry => entry.name === 'conversation.input.dock' && entry.id === 'git-worktree-deferred')
    const chip = chipEntry?.inject?.() as unknown as BranchChipInjected
    return { chip, dockEntry, createdSessions, openedSessions, cancelledOfficial, fetchCalls, repoPath }
  }

  it('registers the composer-top dock slot and arms blank sessions in place without creating extra sessions', async () => {
    const h = setupClientHarness({ switchSessionDirectory: true })
    expect(h.dockEntry).toBeDefined()
    expect(h.chip.isSwitchSessionDirectory?.()).toBe(true)

    await h.chip.armDeferredWorktree?.(
      { repoPath: h.repoPath, branch: 'main', cutout: true, random: true },
      { reuseBlankSessionId: 's-blank', repoRoot: h.repoPath },
    )

    expect(h.createdSessions).toEqual([])
    expect(h.cancelledOfficial).toEqual(['s-blank'])
    expect(h.fetchCalls.some(c => c.url === ROUTE_DEFERRED_ARM && (c.body as { sessionId?: string }).sessionId === 's-blank')).toBe(true)
  })

  it('creates a new blank session under the parent repo workspace when armed from sidebar without reuseBlankSessionId', async () => {
    const h = setupClientHarness({ switchSessionDirectory: true })

    await h.chip.armDeferredWorktree?.(
      { repoPath: h.repoPath, branch: 'main', cutout: true, name: 'feat-a' },
      { repoRoot: h.repoPath },
    )

    expect(h.createdSessions).toEqual([{ workspaceId: 'ws-main' }])
    expect(h.cancelledOfficial).toEqual(['s-new-1'])
    expect(h.openedSessions).toEqual(['s-new-1'])
    expect(h.fetchCalls.some(c => c.url === ROUTE_DEFERRED_ARM && (c.body as { sessionId?: string }).sessionId === 's-new-1')).toBe(true)
  })

  it('cancels any armed deferred worktree before immediately switching a blank session directory', async () => {
    const h = setupClientHarness({ switchSessionDirectory: true })
    const existingWt = resolve('/repo/.dsh/gitworktree/existing')

    await h.chip.adoptWorktree(existingWt, { reuseBlankSessionId: 's-blank', repoRoot: h.repoPath })

    expect(h.fetchCalls.some(c =>
      c.url === ROUTE_DEFERRED_ACTION
      && (c.body as { sessionId?: string; action?: string }).sessionId === 's-blank'
      && (c.body as { action?: string }).action === 'cancel')).toBe(true)
    expect(h.fetchCalls.some(c => c.url === ROUTE_SESSION_CWD)).toBe(true)
  })

  it('reuses the active unarmed main-repo blank session when armed from sidebar without reuseBlankSessionId', async () => {
    const h = setupClientHarness({ switchSessionDirectory: true })
    // Simulate s-blank currently retained by mainView on the parent repo root.
    const repoPath = h.repoPath
    const registered: Array<{ name: string; inject?: () => unknown }> = []
    const createdSessions: unknown[] = []
    const armedPayloads: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.startsWith(`${ROUTE_DEFERRED}?`)) {
        return { ok: true, status: 200, json: async () => ({ state: null }) }
      }
      if (url === ROUTE_DEFERRED_ARM) {
        const body = JSON.parse(init?.body ?? '{}')
        armedPayloads.push(body)
        return { ok: true, status: 200, json: async () => ({ state: { kind: 'armed', spec: body } }) }
      }
      return { ok: true, status: 200, json: async () => ({ facts: {} }) }
    }))
    const form: ConfigForm<SectionValue> = {
      getSnapshot: () => ({ status: 'ready', writable: true, value: { switchSessionDirectory: true } }),
      subscribe: () => () => {},
      ensure: async () => {},
      setField: async () => {},
      unsetField: async () => {},
    }
    apply({
      effect: () => () => {},
      locale: { register: () => () => {}, bind: () => (k: string) => k },
      configForms: {
        get: () => form,
        describe: () => ({ getSnapshot: () => ({ status: 'ready', view: { namespaces: [] } }), subscribe: () => () => {}, ensure: async () => {} }),
      },
      workspaces: {
        list: {
          getSnapshot: () => ({ items: [{ workspaceId: 'ws-main', path: repoPath, sessionIds: ['s-active-blank'] }], archivedSessionIds: [] }),
          subscribe: () => () => {},
        },
        create: async () => ({ workspaceId: 'ws-main', path: repoPath, sessionIds: [] }),
        archiveSession: async () => {},
        delete: async () => {},
      },
      sessions: {
        list: {
          getSnapshot: () => ({
            byId: { 's-active-blank': { running: false, blank: true, cwd: repoPath, updatedAt: 100, retainedBy: { mainView: 1 } } },
            projectionsBySession: {},
          }),
          subscribe: () => () => {},
        },
        create: async (opts: unknown) => { createdSessions.push(opts); return 's-extra' },
        refreshProjections: async () => {},
      },
      uiWorkspace: { startSession: () => {}, openSession: () => {} },
      slots: {
        inject: (_name: string, fn: () => (() => void)) => fn(),
        register: (meta: { name: string; inject?: () => unknown }) => { registered.push(meta); return () => {} },
      },
      connection: {},
      remote: {},
    } as never, {
      switchSessionDirectory: { get: () => true, subscribe: () => () => {} },
    })

    const chip = registered.find(r => r.name === 'conversation.input.left')?.inject?.() as BranchChipInjected
    await chip.armDeferredWorktree?.({ repoPath, branch: 'main', cutout: true, random: true }, { repoRoot: repoPath })

    expect(createdSessions).toEqual([])
    expect(armedPayloads).toMatchObject([{ sessionId: 's-active-blank', repoPath, branch: 'main', cutout: true, random: true }])
  })

  it('arms and executes a deferred PR checkout through DeferredWorktreeCoordinator with trackPrUrl propagation', async () => {
    const snapshots: DeferredWorktreeSnapshot[] = []
    const prWtPath = resolve('/repo/.dsh/gitworktree/github-pr-10')
    const armDeps: RouteDeps = {
      exec: async () => ({ code: 0, stdout: '', stderr: '' }),
      sectionRootDir: () => undefined,
      sectionFetchBeforeCreate: () => undefined,
      home: () => '/home/test',
      envHome: () => undefined,
      deferredWorktrees: new DeferredWorktreeCoordinator({
        createWorktree: async (_spec, onPhase) => {
          onPhase('fetch', 'github-pr-10')
          onPhase('create', 'github-pr-10')
          onPhase('copy', 'github-pr-10')
          return {
            path: prWtPath,
            branch: 'github-pr-10',
            created: true,
            trackPrUrl: 'https://github.com/org/repo/pull/10',
          }
        },
        setWorkingDirectory: async (_agent, targetPath) => targetPath,
      }),
    }

    const armedOutcome = await handleArmDeferredWorktree(armDeps, {
      sessionId: 's-pr-1',
      repoPath: resolve('/repo'),
      branch: 'github-pr-10',
      cutout: false,
      pr: {
        input: '10',
        remote: 'origin',
        provider: 'github',
        canonicalUrl: 'https://github.com/org/repo/pull/10',
      },
    })
    expect(armedOutcome.status).toBe(200)

    armDeps.deferredWorktrees!.subscribe('s-pr-1', snap => snapshots.push(snap))
    let maintenancePromise: Promise<void> | undefined
    const agent: DeferredAgentLike = {
      session: { id: 's-pr-1' },
      inbox: { nextTurn: [{ id: 'msg-pr-1' }] },
      runMaintenance: (task) => {
        maintenancePromise = task(new AbortController().signal)
        return maintenancePromise
      },
    }
    armDeps.deferredWorktrees!.onInboxInserted(agent, { id: 'msg-pr-1' })
    expect(maintenancePromise).toBeDefined()
    await maintenancePromise

    const last = snapshots[snapshots.length - 1]
    expect(last).toEqual({
      state: null,
      completed: {
        path: prWtPath,
        branch: 'github-pr-10',
        created: true,
        trackPrUrl: 'https://github.com/org/repo/pull/10',
      },
    })

    // Validation rejects malformed nested pr specs cleanly
    const badPr = await handleArmDeferredWorktree(armDeps, {
      sessionId: 's-pr-bad',
      repoPath: resolve('/repo'),
      branch: 'github-pr-10',
      pr: { input: '' },
    })
    expect(badPr.status).toBe(400)
  })

  it('probes deferred state for valid sessionIds even when switchSessionDirectory is turned off', () => {
    const h = setupClientHarness({ switchSessionDirectory: false })
    const dock = h.dockEntry?.inject?.() as { shouldProbeDeferred?: (sessionId: string) => boolean } | undefined
    expect(dock?.shouldProbeDeferred?.('s-blank')).toBe(true)
    expect(dock?.shouldProbeDeferred?.('   ')).toBe(false)
  })

  it('allows handling the same completion path again after re-arming the session', async () => {
    const h = setupClientHarness({ switchSessionDirectory: true })
    const dock = h.dockEntry?.inject?.() as {
      onDeferredCompleted?: (sessionId: string, completed: { path: string; branch: string; created: boolean }) => void
    } | undefined
    const targetPath = resolve('/repo/.dsh/gitworktree/feat-dup')
    const payload = { path: targetPath, branch: 'feat-dup', created: true }

    const beforeFirst = h.fetchCalls.length
    dock?.onDeferredCompleted?.('s-blank', payload)
    dock?.onDeferredCompleted?.('s-blank', payload)
    await Promise.resolve()
    const firstBatch = h.fetchCalls.slice(beforeFirst).filter(c => c.url !== ROUTE_DEFERRED_ARM)
    expect(firstBatch.length).toBe(1)

    await h.chip.armDeferredWorktree?.(
      { repoPath: h.repoPath, branch: 'feat-dup', cutout: false },
      { reuseBlankSessionId: 's-blank', repoRoot: h.repoPath },
    )
    const beforeSecond = h.fetchCalls.length
    dock?.onDeferredCompleted?.('s-blank', payload)
    await Promise.resolve()
    const secondBatch = h.fetchCalls.slice(beforeSecond)
    expect(secondBatch.length).toBe(1)
  })

  it('cancels plugin deferred state when adoptWorktree reuses an existing blank session in target worktree', async () => {
    const repoPath = resolve('/repo')
    const targetWt = resolve('/repo/.dsh/gitworktree/feat-reuse')
    const registered: Array<{ name: string; inject?: () => unknown }> = []
    const fetchCalls: Array<{ url: string; body?: unknown }> = []
    const cancelledOfficial: string[] = []
    const openedSessions: string[] = []

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      const parsedBody = init?.body === undefined ? undefined : JSON.parse(init.body)
      fetchCalls.push({ url, body: parsedBody })
      if (url === ROUTE_DEFERRED_ACTION) {
        return { ok: true, status: 200, json: async () => ({ state: null }) }
      }
      return { ok: true, status: 200, json: async () => ({ facts: {} }) }
    }))

    const form: ConfigForm<SectionValue> = {
      getSnapshot: () => ({ status: 'ready', writable: true, value: { switchSessionDirectory: true } }),
      subscribe: () => () => {},
      ensure: async () => {},
      setField: async () => {},
      unsetField: async () => {},
    }

    apply({
      effect: () => () => {},
      inject: (deps: readonly string[], cb: (scope: unknown) => void) => {
        if (deps.length === 1 && deps[0] === 'remote.forgePanel') {
          cb({
            remote: {
              forgePanel: {
                cancelWorktree: async (sid: string) => { cancelledOfficial.push(sid) },
              },
            },
            effect: () => () => {},
          })
        }
      },
      locale: { register: () => () => {}, bind: () => (k: string) => k },
      configForms: {
        get: () => form,
        describe: () => ({ getSnapshot: () => ({ status: 'ready', view: { namespaces: [] } }), subscribe: () => () => {}, ensure: async () => {} }),
      },
      workspaces: {
        list: {
          getSnapshot: () => ({
            items: [{ workspaceId: 'ws-main', path: repoPath, sessionIds: ['s-wt-blank'] }],
            archivedSessionIds: [],
          }),
          subscribe: () => () => {},
        },
        create: async () => ({ workspaceId: 'ws-main', path: repoPath, sessionIds: [] }),
        archiveSession: async () => {},
        delete: async () => {},
      },
      sessions: {
        list: {
          getSnapshot: () => ({
            byId: { 's-wt-blank': { running: false, blank: true, cwd: targetWt, updatedAt: 100 } },
            projectionsBySession: { 's-wt-blank': { workingDirectory: { path: targetWt } } },
          }),
          subscribe: () => () => {},
        },
        create: async () => 's-new',
        refreshProjections: async () => {},
      },
      uiWorkspace: {
        startSession: () => {},
        openSession: (sid: string) => { openedSessions.push(sid) },
      },
      slots: {
        inject: (_name: string, fn: () => (() => void)) => fn(),
        register: (meta: { name: string; inject?: () => unknown }) => { registered.push(meta); return () => {} },
      },
      connection: {},
      remote: {},
    } as never, {
      switchSessionDirectory: { get: () => true, subscribe: () => () => {} },
    })

    const chip = registered.find(r => r.name === 'conversation.input.left')?.inject?.() as BranchChipInjected
    await chip.adoptWorktree(targetWt, { repoRoot: repoPath })

    expect(cancelledOfficial).toEqual(['s-wt-blank'])
    expect(openedSessions).toEqual(['s-wt-blank'])
    expect(fetchCalls.some(c =>
      c.url === ROUTE_DEFERRED_ACTION
      && (c.body as { sessionId?: string; action?: string }).sessionId === 's-wt-blank'
      && (c.body as { action?: string }).action === 'cancel')).toBe(true)
  })
})
