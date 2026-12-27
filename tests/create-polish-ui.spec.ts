import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { ReactNode } from 'react'

;(globalThis as unknown as { React: typeof React }).React = React

type HookEntry = { state?: unknown; ref?: { current: unknown }; deps?: readonly unknown[]; cleanup?: (() => void) | void }

const hookRuntime = vi.hoisted(() => {
  let entries: HookEntry[] = []
  let cursor = 0
  let pendingEffects: Array<() => void> = []

  const depsChanged = (prev?: readonly unknown[], next?: readonly unknown[]): boolean => {
    if (prev === undefined || next === undefined || prev.length !== next.length) return true
    return prev.some((v, i) => !Object.is(v, next[i]))
  }

  const runUseEffect = (effect: () => (() => void) | void, deps?: readonly unknown[]) => {
    const idx = cursor++
    const prev = entries[idx]
    if (prev === undefined || depsChanged(prev.deps, deps)) {
      entries[idx] = { deps, cleanup: prev?.cleanup }
      pendingEffects.push(() => {
        if (typeof entries[idx]?.cleanup === 'function') entries[idx]!.cleanup!()
        entries[idx]!.cleanup = effect()
      })
    }
  }

  return {
    reset() {
      for (const entry of entries) {
        if (typeof entry.cleanup === 'function') entry.cleanup()
      }
      entries = []
      cursor = 0
      pendingEffects = []
    },
    render<T>(fn: () => T): T {
      cursor = 0
      pendingEffects = []
      const out = fn()
      for (const eff of pendingEffects.splice(0)) eff()
      return out
    },
    async flush<T>(fn: () => T): Promise<T> {
      let out = this.render(fn)
      await Promise.resolve()
      await Promise.resolve()
      out = this.render(fn)
      return out
    },
    useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
      const idx = cursor++
      if (entries[idx] === undefined) {
        entries[idx] = { state: typeof initial === 'function' ? (initial as () => T)() : initial }
      }
      const entry = entries[idx]!
      const setter = (next: T | ((prev: T) => T)) => {
        entry.state = typeof next === 'function' ? (next as (prev: T) => T)(entry.state as T) : next
      }
      return [entry.state as T, setter]
    },
    useRef<T>(initial: T): { current: T } {
      const idx = cursor++
      if (entries[idx] === undefined) entries[idx] = { ref: { current: initial } }
      return entries[idx]!.ref as { current: T }
    },
    useMemo<T>(factory: () => T, deps: readonly unknown[]): T {
      const idx = cursor++
      const prev = entries[idx]
      if (prev === undefined || depsChanged(prev.deps, deps)) {
        const value = factory()
        entries[idx] = { state: value, deps }
        return value
      }
      return prev.state as T
    },
    useCallback<T extends (...args: never[]) => unknown>(fn: T): T {
      return fn
    },
    useEffect: runUseEffect,
    useLayoutEffect: runUseEffect,
    useSyncExternalStore<T>(_sub: unknown, getSnapshot: () => T): T {
      return getSnapshot()
    },
  }
})

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react')
  const runUseEffect = (effect: () => (() => void) | void, deps?: readonly unknown[]) => {
    const idx = cursor++
    const prev = entries[idx]
    if (prev === undefined || depsChanged(prev.deps, deps)) {
      entries[idx] = { deps, cleanup: prev?.cleanup }
      pendingEffects.push(() => {
        if (typeof entries[idx]?.cleanup === 'function') entries[idx]!.cleanup!()
        entries[idx]!.cleanup = effect()
      })
    }
  }

  return {
    ...actual,
    useState: hookRuntime.useState,
    useRef: hookRuntime.useRef,
    useMemo: hookRuntime.useMemo,
    useCallback: hookRuntime.useCallback,
    useEffect: hookRuntime.useEffect,
    useLayoutEffect: hookRuntime.useLayoutEffect,
    useSyncExternalStore: hookRuntime.useSyncExternalStore,
  }
})

vi.mock('react-dom', () => ({
  createPortal: (node: unknown) => node,
}))

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: (props: Record<string, unknown>) => ({ type: 'button', props }),
  Checkbox: (props: Record<string, unknown>) => ({ type: 'checkbox', props }),
  IconBranchOutlineRegular: () => null,
  IconCheckOutlineRegular: () => null,
  IconChevronDownOutlineRegular: () => null,
  IconChevronRightOutlineRegular: () => null,
  IconChevronUpOutlineRegular: () => null,
  IconCopyOutlineRegular: () => null,
  IconEditOutlineRegular: () => null,
  IconFolderCloseRegular: () => null,
  IconGoalOutlineRegular: () => null,
  IconPlusOutlineRegular: () => null,
  IconProjectAddOutlineRegular: () => null,
  IconRightUpOutlineRegular: () => null,
  IconTrashOutlineRegular: () => null,
  Modal: (props: Record<string, unknown>) => ({ type: 'modal', props }),
  Tag: (props: Record<string, unknown>) => ({ type: 'tag', props }),
  Toast: (props: Record<string, unknown>) => ({ type: 'toast', props }),
  writeClipboard: vi.fn(async () => true),
}))

vi.mock('../src/client/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../src/client/api.ts')>('../src/client/api.ts')
  const runUseEffect = (effect: () => (() => void) | void, deps?: readonly unknown[]) => {
    const idx = cursor++
    const prev = entries[idx]
    if (prev === undefined || depsChanged(prev.deps, deps)) {
      entries[idx] = { deps, cleanup: prev?.cleanup }
      pendingEffects.push(() => {
        if (typeof entries[idx]?.cleanup === 'function') entries[idx]!.cleanup!()
        entries[idx]!.cleanup = effect()
      })
    }
  }

  return {
    ...actual,
    fetchStatus: vi.fn(),
    requestInitialCommit: vi.fn(),
    requestWorktree: vi.fn(),
    requestWorktreeCutout: vi.fn(),
    requestSetSessionDirectory: vi.fn(async (sessionId: string, path: string) => ({ ok: true, sessionId, path })),
    requestGroupWorktrees: vi.fn(async () => ({ ok: true, facts: {} })),
    requestDeferredWorktreeAction: vi.fn(async () => ({ ok: true, state: null })),
  }
})

import {
  ComposerDraftCarry,
  composerDraftCarry,
  deliverPendingDraftToComposer,
  PENDING_DRAFT_TTL_MS,
} from '../src/client/composer-draft.ts'
import { branchHasRemoteBase } from '../src/client/branch-tree.ts'
import { apply } from '../src/client/index.ts'
import { BranchMenu } from '../src/client/BranchMenu.tsx'
import { WorktreeActionHost, type WorktreeActionHostProps } from '../src/client/WorktreeActionHost.tsx'
import { closeWorktreeAction, openCreateWorktree } from '../src/client/action-bus.ts'
import {
  fetchStatus,
  requestInitialCommit,
  requestWorktree,
  requestWorktreeCutout,
} from '../src/client/api.ts'
import type { BranchChipInjected } from '../src/client/slots.ts'

interface VNode {
  type: unknown
  props: Record<string, unknown>
}

function collectNodes(root: unknown): VNode[] {
  const out: VNode[] = []
  const walk = (node: unknown): void => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const item of node) walk(item)
      return
    }
    const vnode = node as VNode
    if (typeof vnode.type === 'function') {
      walk((vnode.type as (p: Record<string, unknown>) => unknown)(vnode.props ?? {}))
      return
    }
    out.push(vnode)
    if (vnode.props !== undefined) {
      walk(vnode.props.children)
      walk(vnode.props.footer)
    }
  }
  walk(root)
  return out
}

const t = ((key: string, params?: Record<string, unknown>) => {
  if (params === undefined) return key
  return `${key}:${JSON.stringify(params)}`
}) as WorktreeActionHostProps['t']

describe('ComposerDraftCarry pure state machine & delivery', () => {
  it('stages, matches by sessionId or normalized path, consumes once, and prunes expired drafts', () => {
    const store = new ComposerDraftCarry()
    const t0 = 1_000_000

    // Blank/whitespace draft is ignored and clears existing entries.
    expect(store.stage('   \n\t  ', { targetPath: '/repo/wt' }, t0)).toBeNull()

    const staged = store.stage('fix login race condition', { targetPath: '/Repo/.dsh/gitworktree/feat-a/' }, t0)
    expect(staged).not.toBeNull()
    expect(staged!.expiresAt).toBe(t0 + PENDING_DRAFT_TTL_MS)

    // Non-matching path does not consume the draft.
    expect(store.consume({ cwd: '/repo/.dsh/gitworktree/other' }, t0 + 500)).toBeNull()
    expect(store.peek(t0 + 500)?.text).toBe('fix login race condition')

    // Matching path consumes once.
    const hit = store.consume({ cwd: '/Repo/.dsh/gitworktree/feat-a' }, t0 + 1_000)
    expect(hit?.text).toBe('fix login race condition')
    expect(store.consume({ cwd: '/Repo/.dsh/gitworktree/feat-a' }, t0 + 1_000)).toBeNull()

    // Session-scoped draft matches only that exact sessionId.
    store.stage('session draft', { targetPath: '/repo/wt', targetSessionId: 'sess-2' }, t0, 5_000)
    expect(store.consume({ sessionId: 'sess-1', cwd: '/repo/wt' }, t0 + 100)).toBeNull()
    expect(store.consume({ sessionId: 'sess-2', cwd: '/anywhere' }, t0 + 200)?.text).toBe('session draft')

    // Expired draft is pruned automatically.
    store.stage('stale draft', { targetPath: '/repo/wt' }, t0, 3_000)
    expect(store.peek(t0 + 2_999)?.text).toBe('stale draft')
    expect(store.consume({ cwd: '/repo/wt' }, t0 + 3_000)).toBeNull()
    expect(store.peek(t0 + 3_000)).toBeNull()
  })

  it('retries until composer mounts and never overwrites existing content', () => {
    const queue: Array<() => void> = []
    const schedule = (fn: () => void) => {
      queue.push(fn)
      return queue.length
    }
    const settled: string[] = []

    // Retries while missing, then applies once mounted.
    let calls = 0
    deliverPendingDraftToComposer('hello worktree', {
      maxAttempts: 5,
      schedule,
      cancel: () => {},
      apply: () => {
        calls += 1
        return calls < 3 ? 'missing' : 'applied'
      },
      onSettled: outcome => settled.push(outcome),
    })
    while (queue.length > 0) queue.shift()!()
    expect(calls).toBe(3)
    expect(settled).toEqual(['applied'])

    // Stops immediately when destination composer already has user content.
    const settledPreserve: string[] = []
    let preserveCalls = 0
    deliverPendingDraftToComposer('should not overwrite', {
      maxAttempts: 5,
      schedule,
      cancel: () => {},
      apply: () => {
        preserveCalls += 1
        return 'preserved'
      },
      onSettled: outcome => settledPreserve.push(outcome),
    })
    while (queue.length > 0) queue.shift()!()
    expect(preserveCalls).toBe(1)
    expect(settledPreserve).toEqual(['preserved'])

    // Respects cancellation disposer cleanly.
    const cancelled: unknown[] = []
    const stop = deliverPendingDraftToComposer('cancelled draft', {
      maxAttempts: 5,
      schedule,
      cancel: handle => cancelled.push(handle),
      apply: () => 'missing',
    })
    stop()
    expect(cancelled.length).toBe(1)
  })
})

describe('branchHasRemoteBase helper', () => {
  it('detects remote branches and tracked local branches, rejecting pure-local and gone upstreams', () => {
    const branches = [
      { name: 'main', kind: 'local' as const, upstream: 'origin/main' },
      { name: 'local-only', kind: 'local' as const },
      { name: 'gone-branch', kind: 'local' as const, upstream: 'origin/gone', upstreamGone: true as const },
      { name: 'origin/feat/remote', kind: 'remote' as const },
    ]
    expect(branchHasRemoteBase(branches, 'main')).toBe(true)
    expect(branchHasRemoteBase(branches, 'origin/feat/remote')).toBe(true)
    expect(branchHasRemoteBase(branches, 'local-only')).toBe(false)
    expect(branchHasRemoteBase(branches, 'gone-branch')).toBe(false)
    expect(branchHasRemoteBase(branches, 'missing')).toBe(false)
  })
})

describe('adoptWorktree draft carry across standalone and session-directory modes', () => {
  beforeEach(() => {
    composerDraftCarry.clear()
  })

  function mountClient(switchSessionDirectory: boolean, withDraftInit: boolean) {
    let injectedChip: BranchChipInjected | undefined
    const startSession = vi.fn()
    const openSession = vi.fn()
    const createSession = vi.fn(async () => 'sess-new')
    const requestDraftInitialization = vi.fn(() => 'applied' as const)
    const createWorkspace = vi.fn(async ({ path }: { path: string }) => ({ workspaceId: `ws:${path}`, path, sessionIds: [] }))

    const ctx = {
      locale: { register: vi.fn(() => () => {}), bind: () => (k: string) => k },
      slots: {
        inject: (_name: string, factory: () => () => void) => factory(),
        register: (desc: { name: string; id?: string; inject?: () => unknown }) => {
          if (desc.name === 'conversation.input.left' && desc.id === 'git-worktree' && desc.inject !== undefined) {
            injectedChip = desc.inject() as BranchChipInjected
          }
          return () => {}
        },
      },
      workspaces: {
        list: {
          getSnapshot: () => ({
            items: [{ workspaceId: 'ws-parent', path: '/repo', sessionIds: ['s-old'] }],
            archivedSessionIds: [],
          }),
          subscribe: () => () => {},
        },
        create: createWorkspace,
        archiveSession: vi.fn(),
        delete: vi.fn(),
      },
      sessions: {
        list: {
          getSnapshot: () => ({
            byId: { 's-old': { id: 's-old', blank: false, cwd: '/repo', retainedBy: { mainView: 1 } } },
          }),
          subscribe: () => () => {},
        },
        create: createSession,
        binding: (id: string) => ({ sessionId: id }),
        refreshProjections: vi.fn(async () => {}),
      },
      uiWorkspace: { startSession, openSession },
      remote: { $host: { home: '/home/u', isLoopback: true } },
      configForms: {
        get: () => ({
          getSnapshot: () => ({ status: 'ready', value: { switchSessionDirectory }, writable: true }),
          subscribe: () => () => {},
          set: async () => true,
          unset: async () => true,
        }),
        describe: () => ({
          getSnapshot: () => ({ status: 'ready', view: { namespaces: [] } }),
          subscribe: () => () => {},
          ensure: async () => {},
        }),
      },
      get: (name: string) => name === 'conversation' && withDraftInit ? { input: { requestDraftInitialization } } : undefined,
      effect: () => {},
    }

    apply(ctx as never, {
      switchSessionDirectory: { get: () => switchSessionDirectory, subscribe: () => () => {} },
    })
    const runUseEffect = (effect: () => (() => void) | void, deps?: readonly unknown[]) => {
    const idx = cursor++
    const prev = entries[idx]
    if (prev === undefined || depsChanged(prev.deps, deps)) {
      entries[idx] = { deps, cleanup: prev?.cleanup }
      pendingEffects.push(() => {
        if (typeof entries[idx]?.cleanup === 'function') entries[idx]!.cleanup!()
        entries[idx]!.cleanup = effect()
      })
    }
  }

  return { injectedChip: injectedChip!, startSession, openSession, createSession, requestDraftInitialization }
  }

  it('passes whenDraftExists=keep and stages fallback in standalone workspace mode', async () => {
    const { injectedChip, startSession } = mountClient(false, false)
    await injectedChip.adoptWorktree('/repo/.dsh/gitworktree/feat-a', {
      repoRoot: '/repo',
      initialDraft: 'draft from blank session',
    })
    expect(startSession).toHaveBeenCalledWith('ws:/repo/.dsh/gitworktree/feat-a', {
      prompt: 'draft from blank session',
      whenDraftExists: 'keep',
    })
    expect(composerDraftCarry.peek()?.text).toBe('draft from blank session')
    expect(composerDraftCarry.peek()?.targetPath).toBe('/repo/.dsh/gitworktree/feat-a')
  })

  it('uses native requestDraftInitialization(keep) or falls back to staged carry in session-directory mode', async () => {
    const withNative = mountClient(true, true)
    await withNative.injectedChip.adoptWorktree('/repo/.dsh/gitworktree/feat-b', {
      repoRoot: '/repo',
      initialDraft: 'carry into session mode',
    })
    expect(withNative.openSession).toHaveBeenCalledWith('sess-new')
    expect(withNative.requestDraftInitialization).toHaveBeenCalledWith(
      { sessionId: 'sess-new' },
      { prompt: 'carry into session mode', whenDraftExists: 'keep' },
    )
    expect(composerDraftCarry.peek()).toBeNull()

    const withoutNative = mountClient(true, false)
    await withoutNative.injectedChip.adoptWorktree('/repo/.dsh/gitworktree/feat-c', {
      repoRoot: '/repo',
      initialDraft: 'fallback session draft',
    })
    expect(composerDraftCarry.peek()).toMatchObject({
      text: 'fallback session draft',
      targetSessionId: 'sess-new',
    })
  })
})

describe('CreateWorktreeModal UI — fetchBase switch & empty-repo initial commit confirmation', () => {
  beforeEach(() => {
    hookRuntime.reset()
    vi.clearAllMocks()
    closeWorktreeAction()
  })

  afterEach(() => {
    closeWorktreeAction()
    hookRuntime.reset()
  })

  function mountHost(overrides: Partial<WorktreeActionHostProps> = {}) {
    openCreateWorktree('/code/app', 'app')
    const props: WorktreeActionHostProps = {
      manager: {} as WorktreeActionHostProps['manager'],
      adoptWorktree: vi.fn(async () => {}),
      describeWorktreeRemoval: () => ({ running: false, archiveCount: 0 }),
      removeWorktree: vi.fn(async () => {}),
      onWorktreeCreated: vi.fn(),
      onWorktreeRemoved: vi.fn(),
      captureBlankSessionDraft: vi.fn(() => 'blank draft text'),
      t,
      ...overrides,
    }
    const hostTree = hookRuntime.render(() => WorktreeActionHost(props)) as VNode
    const CreateModal = hostTree.type as (p: Record<string, unknown>) => ReactNode
    const createProps = hostTree.props
    hookRuntime.reset()
    const render = () => CreateModal(createProps)
    const runUseEffect = (effect: () => (() => void) | void, deps?: readonly unknown[]) => {
    const idx = cursor++
    const prev = entries[idx]
    if (prev === undefined || depsChanged(prev.deps, deps)) {
      entries[idx] = { deps, cleanup: prev?.cleanup }
      pendingEffects.push(() => {
        if (typeof entries[idx]?.cleanup === 'function') entries[idx]!.cleanup!()
        entries[idx]!.cleanup = effect()
      })
    }
  }

  return { props, render }
  }

  it('renders fetchBase checkbox default-off, sends fetchBase=true when checked, and forwards captured draft', async () => {
    vi.mocked(fetchStatus).mockResolvedValue({
      ok: true,
      repo: true,
      repoName: 'app',
      repoRoot: '/code/app',
      main: true,
      currentBranch: 'main',
      rootDir: '/code/app/.dsh/gitworktree',
      branches: [
        { name: 'main', kind: 'local', upstream: 'origin/main' },
        { name: 'origin/feat/new', kind: 'remote' },
      ],
      worktrees: [{ path: '/code/app', branch: 'main', main: true }],
    })
    vi.mocked(requestWorktree).mockResolvedValue({
      ok: true,
      path: '/code/app/.dsh/gitworktree/origin-feat-new',
      created: true,
    })

    const adoptWorktree = vi.fn(async () => {})
    const { render } = mountHost({ adoptWorktree })
    let tree = await hookRuntime.flush(render)

    const checkboxes = collectNodes(tree).filter(n => n.type === 'checkbox')
    const fetchBox = checkboxes.find(c => c.props.label === 'fetchBaseLabel')
    expect(fetchBox).toBeDefined()
    expect(fetchBox!.props.checked).toBe(false)

    // Toggle fetchBase on, then pick remote branch.
    ;(fetchBox!.props.onChange as (next: boolean) => void)(true)
    tree = await hookRuntime.flush(render)

    const remoteBtn = collectNodes(tree).find(
      n => n.type === 'button' && n.props.role === 'option' && JSON.stringify(n.props.children).includes('origin/feat/new'),
    )
    expect(remoteBtn).toBeDefined()
    ;(remoteBtn!.props.onClick as () => void)()
    await hookRuntime.flush(render)

    expect(requestWorktree).toHaveBeenCalledWith('/code/app', 'origin/feat/new', { fetchBase: true })
    expect(adoptWorktree).toHaveBeenCalledWith('/code/app/.dsh/gitworktree/origin-feat-new', {
      repoRoot: '/code/app',
      initialDraft: 'blank draft text',
    })
  })

  it('requires explicit confirmation before creating initial empty commit and refreshes branches on success', async () => {
    vi.mocked(fetchStatus)
      .mockResolvedValueOnce({
        ok: true,
        repo: true,
        repoName: 'empty-app',
        repoRoot: '/code/empty',
        main: true,
        unborn: true,
        currentBranch: 'main',
        rootDir: '/code/empty/.dsh/gitworktree',
        branches: [],
        worktrees: [{ path: '/code/empty', branch: 'main', main: true }],
      })
      .mockResolvedValueOnce({
        ok: true,
        repo: true,
        repoName: 'empty-app',
        repoRoot: '/code/empty',
        main: true,
        currentBranch: 'main',
        rootDir: '/code/empty/.dsh/gitworktree',
        branches: [{ name: 'main', kind: 'local' }],
        worktrees: [{ path: '/code/empty', branch: 'main', main: true }],
      })
    vi.mocked(requestInitialCommit).mockResolvedValue({
      ok: true,
      branch: 'main',
      oid: 'a'.repeat(40),
    })

    const { render } = mountHost()
    let tree = await hookRuntime.flush(render)

    // Step 1: shows empty repo hint + trigger button, has NOT called requestInitialCommit yet.
    const triggerBtn = collectNodes(tree).find(
      n => n.type === 'button' && n.props.children === 'emptyRepoInitTrigger',
    )
    expect(triggerBtn).toBeDefined()
    expect(requestInitialCommit).not.toHaveBeenCalled()

    // Step 2: click trigger reveals explicit confirmation warning + confirm button.
    ;(triggerBtn!.props.onClick as () => void)()
    tree = await hookRuntime.flush(render)
    expect(collectNodes(tree).some(n => n.props.children === 'emptyRepoInitConfirmNote')).toBe(true)
    expect(requestInitialCommit).not.toHaveBeenCalled()

    // Step 3: explicit confirm runs requestInitialCommit and triggers fresh fetchStatus.
    const confirmBtn = collectNodes(tree).find(
      n => n.type === 'button' && n.props.children === 'emptyRepoInitConfirmBtn',
    )
    expect(confirmBtn).toBeDefined()
    ;(confirmBtn!.props.onClick as () => void)()
    await hookRuntime.flush(render)
    tree = await hookRuntime.flush(render)

    expect(requestInitialCommit).toHaveBeenCalledWith('/code/app')
    expect(fetchStatus).toHaveBeenCalledTimes(2)
    expect(collectNodes(tree).some(n => n.props.role === 'option')).toBe(true)
  })

  it('sends fetchBase=true on cutout from tracked local branch when enabled', async () => {
    vi.mocked(fetchStatus).mockResolvedValue({
      ok: true,
      repo: true,
      repoName: 'app',
      repoRoot: '/code/app',
      main: true,
      currentBranch: 'main',
      rootDir: '/code/app/.dsh/gitworktree',
      branches: [{ name: 'main', kind: 'local', upstream: 'origin/main' }],
      worktrees: [{ path: '/code/app', branch: 'main', main: true }],
    })
    vi.mocked(requestWorktreeCutout).mockResolvedValue({
      ok: true,
      path: '/code/app/.dsh/gitworktree/main-abcd',
      created: true,
    })

    const { render } = mountHost()
    let tree = await hookRuntime.flush(render)

    const fetchBox = collectNodes(tree).find(n => n.type === 'checkbox' && n.props.label === 'fetchBaseLabel')
    ;(fetchBox!.props.onChange as (next: boolean) => void)(true)
    tree = await hookRuntime.flush(render)

    const cutoutRow = collectNodes(tree).find(
      n => n.type === 'button' && n.props.role === 'option' && JSON.stringify(n.props.children).includes('createModal.cutFromBranch'),
    )
    ;(cutoutRow!.props.onClick as () => void)()
    tree = await hookRuntime.flush(render)

    const submitBtn = collectNodes(tree).find(n => n.type === 'button' && n.props.variant === 'primary')
    ;(submitBtn!.props.onClick as () => void)()
    await hookRuntime.flush(render)

    expect(requestWorktreeCutout).toHaveBeenCalledWith('/code/app', 'main', undefined, {
      random: true,
      fetchBase: true,
    })
  })
})

describe('BranchMenu UI — empty repo unborn HEAD guide & explicit confirmation', () => {
  beforeEach(() => {
    hookRuntime.reset()
    vi.clearAllMocks()
    vi.stubGlobal('window', {
      innerWidth: 1200,
      innerHeight: 800,
      addEventListener: () => {},
      removeEventListener: () => {},
      matchMedia: () => ({ matches: true }),
    })
    vi.stubGlobal('document', {
      documentElement: {},
      body: {},
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
  })

  afterEach(() => {
    hookRuntime.reset()
    vi.unstubAllGlobals()
  })

  it('shows empty repo guide and requires explicit confirmation before invoking onInitialCommit', async () => {
    const onInitialCommit = vi.fn(async () => undefined)
    const anchorEl = {
      getBoundingClientRect: () => ({ left: 100, top: 600, right: 180, bottom: 628, width: 80, height: 28 }),
      closest: () => null,
      contains: () => false,
    } as unknown as HTMLElement
    const render = () => BranchMenu({
      open: true,
      repoPath: '/code/empty',
      repoRoot: '/code/empty',
      anchorRef: { current: anchorEl },
      rows: [],
      currentBranch: 'main',
      confirm: null,
      onSelect: () => {},
      canCreate: true,
      canAdopt: true,
      canWorktree: true,
      onWorktree: () => {},
      onCutWorktree: () => {},
      onRemoveWorktree: () => {},
      worktreeRemovalBlocked: () => false,
      onCreate: () => {},
      onRename: () => {},
      onDelete: () => {},
      busy: false,
      onFetch: () => {},
      fetchBusy: false,
      onUpdate: () => {},
      onPush: () => {},
      hasRemotes: false,
      updateBusy: false,
      onClose: () => {},
      isEmptyRepo: true,
      onInitialCommit,
      t,
    })

    let tree = await hookRuntime.flush(render)
    expect(collectNodes(tree).some(n => n.props.children === 'emptyRepoMenuGuide')).toBe(true)
    const triggerBtn = collectNodes(tree).find(
      n => n.type === 'button' && n.props.children === 'emptyRepoInitTrigger',
    )
    expect(triggerBtn).toBeDefined()
    expect(onInitialCommit).not.toHaveBeenCalled()

    // Click trigger -> shows confirm note without calling onInitialCommit yet.
    ;(triggerBtn!.props.onClick as () => void)()
    tree = await hookRuntime.flush(render)
    expect(collectNodes(tree).some(n => n.props.children === 'emptyRepoInitConfirmNote')).toBe(true)
    expect(onInitialCommit).not.toHaveBeenCalled()

    // Click confirm -> invokes onInitialCommit once.
    const confirmBtn = collectNodes(tree).find(
      n => n.type === 'button' && n.props.children === 'emptyRepoInitConfirmBtn',
    )
    expect(confirmBtn).toBeDefined()
    ;(confirmBtn!.props.onClick as () => void)()
    await hookRuntime.flush(render)
    expect(onInitialCommit).toHaveBeenCalledTimes(1)
  })
})
