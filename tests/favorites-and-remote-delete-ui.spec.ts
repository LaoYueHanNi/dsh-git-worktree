import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  FAVORITE_BRANCHES_STORAGE_KEY,
  getFavoriteBranches,
  isFavoriteBranch,
  normalizeFavoriteRepoKey,
  removeFavoriteBranch,
  renameFavoriteBranch,
  resetFavoriteBranchesForTest,
  subscribeFavoriteBranches,
  toggleFavoriteBranch,
} from '../src/client/favorite-branches.ts'
import { zh } from '../src/client/locales.ts'
import type { BranchMenuProps } from '../src/client/BranchMenu.tsx'

const hooks = vi.hoisted(() => {
  type Slot = { value?: unknown; deps?: readonly unknown[] | undefined; cleanup?: (() => void) | undefined }
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
    a !== undefined && b !== undefined && a.length === b.length && a.every((value, i) => Object.is(value, b[i]))
  function makeRunner() {
    let slots: Slot[] = []
    let cursor = 0
    let dirty = true
    let effects: Array<() => void> = []
    let output: unknown
    return {
      useState<T>(initial: T | (() => T)) {
        const index = cursor++
        slots[index] ??= { value: typeof initial === 'function' ? (initial as () => T)() : initial }
        return [slots[index]!.value as T, (next: T | ((previous: T) => T)) => {
          const value = typeof next === 'function' ? (next as (previous: T) => T)(slots[index]!.value as T) : next
          if (!Object.is(value, slots[index]!.value)) {
            slots[index]!.value = value
            dirty = true
          }
        }] as const
      },
      useRef<T>(initial: T) {
        const index = cursor++
        slots[index] ??= { value: { current: initial } }
        return slots[index]!.value as { current: T }
      },
      useMemo<T>(fn: () => T, deps: readonly unknown[]): T {
        const index = cursor++
        if (!slots[index] || !same(slots[index]?.deps, deps)) slots[index] = { value: fn(), deps }
        return slots[index]?.value as T
      },
      useCallback<T>(fn: T, deps: readonly unknown[]): T {
        const index = cursor++
        if (!slots[index] || !same(slots[index]?.deps, deps)) slots[index] = { value: fn, deps }
        return slots[index]?.value as T
      },
      useEffect(fn: () => (() => void) | void, deps?: readonly unknown[]): void {
        const index = cursor++
        const previous = slots[index]
        if (previous && same(previous.deps, deps)) return
        slots[index] = { deps }
        effects.push(() => {
          previous?.cleanup?.()
          slots[index]!.cleanup = fn() ?? undefined
        })
      },
      useLayoutEffect(fn: () => (() => void) | void, deps?: readonly unknown[]): void {
        const index = cursor++
        const previous = slots[index]
        if (previous && same(previous.deps, deps)) return
        slots[index] = { deps }
        effects.push(() => {
          previous?.cleanup?.()
          slots[index]!.cleanup = fn() ?? undefined
        })
      },
      rerender() { dirty = true },
      flush(render: () => unknown) {
        let guard = 0
        while (dirty) {
          if (++guard > 20) throw new Error('render loop')
          dirty = false
          cursor = 0
          effects = []
          output = render()
          for (const run of effects) run()
        }
        return output
      },
      async flushAsync(render: () => unknown) {
        for (let i = 0; i < 16; i++) {
          if (dirty) {
            dirty = false
            cursor = 0
            effects = []
            output = render()
            for (const run of effects) run()
          }
          await Promise.resolve()
        }
        if (dirty) throw new Error('component did not settle')
        return output
      },
      reset() {
        for (const slot of slots) slot.cleanup?.()
        slots = []
        cursor = 0
        dirty = true
        effects = []
        output = undefined
      },
    }
  }
  const primary = makeRunner()
  let active = primary
  return {
    useState: (<T,>(initial: T | (() => T)) => active.useState(initial)) as typeof primary.useState,
    useRef: (<T,>(initial: T) => active.useRef(initial)) as typeof primary.useRef,
    useMemo: (<T,>(fn: () => T, deps: readonly unknown[]) => active.useMemo(fn, deps)) as typeof primary.useMemo,
    useCallback: (<T,>(fn: T, deps: readonly unknown[]) => active.useCallback(fn, deps)) as typeof primary.useCallback,
    useEffect: (fn: () => (() => void) | void, deps?: readonly unknown[]) => active.useEffect(fn, deps),
    useLayoutEffect: (fn: () => (() => void) | void, deps?: readonly unknown[]) => active.useLayoutEffect(fn, deps),
    flush: (render: () => unknown) => primary.flush(render),
    flushAsync: (render: () => unknown) => primary.flushAsync(render),
    reset: () => { active = primary; primary.reset() },
    makeRunner,
    withRunner<T>(runner: ReturnType<typeof makeRunner>, fn: () => T): T {
      const prev = active
      active = runner
      try { return fn() } finally { active = prev }
    },
  }
})

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useState: hooks.useState,
  useRef: hooks.useRef,
  useMemo: hooks.useMemo,
  useCallback: hooks.useCallback,
  useEffect: hooks.useEffect,
  useLayoutEffect: hooks.useLayoutEffect,
}))
vi.mock('react-dom', () => ({ createPortal: (node: React.ReactNode) => node }))

const apiMocks = vi.hoisted(() => ({
  fetchStatus: vi.fn(),
  fetchHead: vi.fn(),
  requestCreateBranch: vi.fn(),
  requestCreateTag: vi.fn(),
  requestCherryPickCommit: vi.fn(),
  requestDeleteBranch: vi.fn(),
  requestDeleteRemoteBranch: vi.fn(),
  requestFetch: vi.fn(),
  requestInspectWorktree: vi.fn(),
  requestIntegrateBranch: vi.fn(),
  requestMergeCleanupWorktree: vi.fn(),
  requestRenameBranch: vi.fn(),
  requestResetCommit: vi.fn(),
  requestRestoreBranch: vi.fn(),
  requestRevertCommit: vi.fn(),
  requestSwitch: vi.fn(),
  requestUpdate: vi.fn(),
  requestUpdateAbort: vi.fn(),
  requestUpdateContinue: vi.fn(),
  requestUpdateResolve: vi.fn(),
  requestWorktree: vi.fn(),
  requestWorktreeCutout: vi.fn(),
  requestPush: vi.fn(),
  requestPushPlan: vi.fn(),
}))
vi.mock('../src/client/api.ts', () => apiMocks)
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  Checkbox: (props: Record<string, unknown>) => React.createElement('input', { type: 'checkbox', ...props }),
  IconBranchOutlineRegular: () => null,
  IconCheckOutlineRegular: () => null,
  IconChevronDownOutlineRegular: () => null,
  IconChevronRightOutlineRegular: () => null,
  IconChevronUpOutlineRegular: () => null,
  IconCopyOutlineRegular: () => null,
  IconEditOutlineRegular: () => null,
  IconGoalOutlineRegular: () => null,
  IconPlusOutlineRegular: () => null,
  IconProjectAddOutlineRegular: () => null,
  IconRightUpOutlineRegular: () => null,
  IconTrashOutlineRegular: () => null,
  Modal: 'modal',
  Tag: ({ children }: { children?: React.ReactNode }) => React.createElement('span', { 'data-tag': true }, children),
  Toast: ({ text }: { text: string }) => React.createElement('span', { 'data-toast': text }, text),
  writeClipboard: vi.fn().mockResolvedValue(true),
}))
vi.mock('../src/client/CommitGraph.tsx', () => ({ CommitGraph: () => null }))
vi.mock('../src/client/CheckoutPrModal.tsx', () => ({ PrCheckoutGlyph: () => null }))
vi.mock('../src/client/PushDialog.tsx', () => ({ PushDialog: () => null }))
vi.mock('../src/client/SyncProgress.tsx', () => ({ SyncProgress: () => null }))
vi.mock('../src/client/SmartCheckoutModal.tsx', () => ({ SmartCheckoutModal: () => null }))
vi.mock('../src/client/UpdateSyncModal.tsx', () => ({ UpdateSyncModal: () => null }))
vi.mock('../src/client/CommitResetModal.tsx', () => ({ CommitResetModal: () => null }))
vi.mock('../src/client/CreateTagModal.tsx', () => ({ CreateTagModal: () => null }))

const { BranchMenu } = await import('../src/client/BranchMenu.tsx')
const { BranchChipDock } = await import('../src/client/BranchChip.tsx')
const { peekToast, registerToastHost, resetToastsForTest, shiftToast } = await import('../src/client/toast-bus.ts')

function findAll(node: unknown, pred: (el: React.ReactElement<Record<string, unknown>>) => boolean): Array<React.ReactElement<Record<string, unknown>>> {
  const out: Array<React.ReactElement<Record<string, unknown>>> = []
  const walk = (cur: unknown): void => {
    if (cur == null || typeof cur === 'boolean' || typeof cur === 'string' || typeof cur === 'number') return
    if (Array.isArray(cur)) {
      for (const item of cur) walk(item)
      return
    }
    if (React.isValidElement<Record<string, unknown>>(cur)) {
      if (pred(cur)) out.push(cur)
      walk(cur.props.children)
    }
  }
  walk(node)
  return out
}

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (React.isValidElement<Record<string, unknown>>(node)) return textOf(node.props.children)
  return ''
}

const t: PropsLocale<'git-worktree'>['t'] = ((key: string, params?: Record<string, string | number>) => {
  let msg = (zh as Record<string, string>)[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) msg = msg.replaceAll(`{${k}}`, String(v))
  }
  return msg
}) as PropsLocale<'git-worktree'>['t']

function makeMenuProps(overrides: Partial<BranchMenuProps> = {}): BranchMenuProps {
  const anchorEl = {
    getBoundingClientRect: () => ({ left: 40, top: 600, right: 160, bottom: 628, width: 120, height: 28 }),
    contains: () => false,
    closest: () => null,
  } as unknown as HTMLButtonElement
  return {
    open: true,
    repoPath: '/repo',
    repoRoot: '/repo',
    anchorRef: { current: anchorEl },
    rows: [
      { kind: 'local', name: 'main' },
      { kind: 'local', name: 'feat/login' },
      { kind: 'remote', name: 'origin/release/v1' },
    ],
    currentBranch: 'main',
    confirm: null,
    onSelect: vi.fn(),
    canCreate: true,
    canAdopt: true,
    canWorktree: true,
    onWorktree: vi.fn(),
    onCutWorktree: vi.fn(),
    onRemoveWorktree: vi.fn(),
    worktreeRemovalBlocked: () => false,
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onDeleteRemote: vi.fn(),
    busy: false,
    onFetch: vi.fn(),
    fetchBusy: false,
    onUpdate: vi.fn(),
    onPush: vi.fn(),
    hasRemotes: true,
    updateBusy: false,
    onClose: vi.fn(),
    t,
    ...overrides,
  }
}

describe('favorite-branches store', () => {
  const storage = new Map<string, string>()

  beforeEach(() => {
    storage.clear()
    resetFavoriteBranchesForTest()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
      removeItem: (key: string) => { storage.delete(key) },
    })
  })

  afterEach(() => {
    resetFavoriteBranchesForTest()
    vi.unstubAllGlobals()
  })

  it('persists per repoRoot, normalizes trailing slashes, migrates renames, and notifies listeners', () => {
    const onChange = vi.fn()
    const unsub = subscribeFavoriteBranches(onChange)

    expect(normalizeFavoriteRepoKey('/repo///')).toBe('/repo')
    expect(toggleFavoriteBranch('/repo/', 'main')).toBe(true)
    expect(toggleFavoriteBranch('/repo', 'origin/release/v1')).toBe(true)
    expect(toggleFavoriteBranch('/other', 'dev')).toBe(true)

    expect(getFavoriteBranches('/repo')).toEqual(['main', 'origin/release/v1'])
    expect(isFavoriteBranch('/repo', 'main')).toBe(true)
    expect(getFavoriteBranches('/other')).toEqual(['dev'])
    expect(onChange).toHaveBeenCalledTimes(3)

    // Rename preserves ordering and persistence.
    renameFavoriteBranch('/repo', 'main', 'trunk')
    expect(getFavoriteBranches('/repo')).toEqual(['trunk', 'origin/release/v1'])

    // Reload from localStorage directly.
    resetFavoriteBranchesForTest()
    expect(getFavoriteBranches('/repo')).toEqual(['trunk', 'origin/release/v1'])

    removeFavoriteBranch('/repo', 'origin/release/v1')
    expect(getFavoriteBranches('/repo')).toEqual(['trunk'])
    expect(toggleFavoriteBranch('/repo', 'trunk')).toBe(false)
    expect(getFavoriteBranches('/repo')).toEqual([])
    expect(JSON.parse(storage.get(FAVORITE_BRANCHES_STORAGE_KEY) ?? '{}')).toEqual({ '/other': ['dev'] })
    unsub()
  })

  it('tolerates corrupt JSON in localStorage without throwing', () => {
    storage.set(FAVORITE_BRANCHES_STORAGE_KEY, '{not-json')
    expect(getFavoriteBranches('/repo')).toEqual([])
  })
})

describe('BranchMenu favorites section, star toggles & remote branch delete action', () => {
  const storage = new Map<string, string>()

  beforeEach(() => {
    storage.clear()
    resetFavoriteBranchesForTest()
    resetToastsForTest()
    vi.stubGlobal('React', React)
    vi.stubGlobal('window', {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      requestAnimationFrame: vi.fn(() => 1),
      cancelAnimationFrame: vi.fn(),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
    })
    vi.stubGlobal('document', {
      body: {},
      documentElement: {},
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelector: vi.fn(() => null),
      activeElement: null,
    })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
      removeItem: (key: string) => { storage.delete(key) },
    })
  })

  afterEach(() => {
    hooks.reset()
    resetFavoriteBranchesForTest()
    resetToastsForTest()
    vi.unstubAllGlobals()
  })

  it('pins starred local & remote branches in a collapsible Favorites group and syncs across mounted instances', () => {
    const runnerB = hooks.makeRunner()
    const props = makeMenuProps()

    let treeA = hooks.flush(() => BranchMenu(props))
    let treeB = hooks.withRunner(runnerB, () => runnerB.flush(() => BranchMenu(props)))
    // No favorites group initially.
    expect(findAll(treeA, el => el.props['data-favorite-row'] === 'true')).toHaveLength(0)

    // Star the remote branch (single remote strips display prefix, canonical key keeps `origin/release/v1`).
    const remoteStar = findAll(treeA, el => el.type === 'button' && el.props['data-branch-star'] === 'origin/release/v1')[0]!
    const stopPropagation = vi.fn()
    ;(remoteStar.props.onClick as (ev: { stopPropagation: () => void }) => void)({ stopPropagation })
    expect(stopPropagation).toHaveBeenCalledTimes(1)

    treeA = hooks.flush(() => BranchMenu(props))
    treeB = hooks.withRunner(runnerB, () => runnerB.flush(() => BranchMenu(props)))

    const favRowsA = findAll(treeA, el => el.props['data-favorite-row'] === 'true')
    const favRowsB = findAll(treeB, el => el.props['data-favorite-row'] === 'true')
    expect(favRowsA).toHaveLength(1)
    expect(favRowsB).toHaveLength(1)
    // Displays canonical remote name inside Favorites while keeping display name in data-branch for pick/context menu.
    const favBtn = findAll(favRowsA[0], el => el.type === 'button' && el.props.role === 'menuitem')[0]!
    expect(textOf(favBtn)).toContain('origin/release/v1')
    expect(favBtn.props['data-branch']).toBe('release/v1')

    // Favorites header appears above Local branches header.
    const groupLabels = findAll(
      treeA,
      el => el.type === 'button' && typeof el.props['aria-expanded'] === 'boolean' && el.props['data-branch-more'] === undefined,
    ).map(textOf)
    expect(groupLabels[0]).toContain(zh.menuFavorites)
    expect(groupLabels[1]).toContain(zh.menuLocalBranches)

    runnerB.reset()
  })

  it('shows favorite toggle and danger Delete remote branch… in remote row context menu with canonical full name', () => {
    const onDeleteRemote = vi.fn()
    const props = makeMenuProps({ onDeleteRemote })

    let tree = hooks.flush(() => BranchMenu(props))
    const remoteMore = findAll(tree, el => el.type === 'button' && el.props['data-branch-more'] === 'release/v1')[0]!
    ;(remoteMore.props.onClick as (ev: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ left: 260, top: 320, right: 284, bottom: 344, width: 24, height: 24 }) },
    })

    tree = hooks.flush(() => BranchMenu(props))
    const ctxMenu = findAll(tree, el => el.props.role === 'menu' && el.props['aria-label'] === 'release/v1')[0]!
    const items = findAll(ctxMenu, el => el.type === 'button' && el.props.role === 'menuitem')
    const labels = items.map(textOf)
    expect(labels).toContain(zh.ctxFavorite)
    expect(labels[labels.length - 1]).toBe(zh.ctxDeleteRemote)

    // Toggle favorite from context menu.
    const favItem = items.find(el => textOf(el) === zh.ctxFavorite)!
    ;(favItem.props.onClick as () => void)()
    expect(isFavoriteBranch('/repo', 'origin/release/v1')).toBe(true)

    // Reopen menu: now shows Remove from favorites and clicking Delete remote branch… forwards full `origin/release/v1`.
    tree = hooks.flush(() => BranchMenu(props))
    const remoteMore2 = findAll(tree, el => el.type === 'button' && el.props['data-branch-more'] === 'release/v1')[0]!
    ;(remoteMore2.props.onClick as (ev: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ left: 260, top: 320, right: 284, bottom: 344, width: 24, height: 24 }) },
    })
    tree = hooks.flush(() => BranchMenu(props))
    const ctxMenu2 = findAll(tree, el => el.props.role === 'menu' && el.props['aria-label'] === 'release/v1')[0]!
    const items2 = findAll(ctxMenu2, el => el.type === 'button' && el.props.role === 'menuitem')
    expect(items2.map(textOf)).toContain(zh.ctxUnfavorite)
    const delItem = items2.find(el => textOf(el) === zh.ctxDeleteRemote)!
    ;(delItem.props.onClick as () => void)()
    expect(onDeleteRemote).toHaveBeenCalledWith('origin/release/v1')
  })

  it('orchestrates remote branch delete confirmation, favorite cleanup, and friendly failure toasts in BranchChipDock', async () => {
    const unregisterToast = registerToastHost()
    toggleFavoriteBranch('/repo', 'origin/release/v1')
    apiMocks.fetchStatus.mockResolvedValue({
      ok: true,
      repo: true,
      repoName: 'repo',
      repoRoot: '/repo',
      main: true,
      currentBranch: 'main',
      branches: [
        { name: 'main', kind: 'local' },
        { name: 'origin/release/v1', kind: 'remote' },
      ],
      worktrees: [{ path: '/repo', branch: 'main', main: true }],
      rootDir: '/wt',
    })
    apiMocks.requestDeleteRemoteBranch.mockResolvedValueOnce({
      ok: true,
      remote: 'origin',
      branch: 'release/v1',
      fullName: 'origin/release/v1',
    })

    const renderDock = () => BranchChipDock({
      sessionId: 's-1',
      useSessions: ((sel: (state: unknown) => unknown) => sel({
        byId: { 's-1': { cwd: '/repo' } },
      })) as never,
      useSession: ((sel: (state: { blank: boolean }) => unknown) => sel({ blank: true })) as never,
      adoptWorktree: vi.fn(async () => {}),
      describeWorktreeRemoval: () => ({ running: false, archiveCount: 0 }),
      removeWorktree: vi.fn(async () => {}),
      openGraphByDefault: () => false,
      t,
    })

    let tree = await hooks.flushAsync(renderDock)
    const getMenuProps = (node: unknown): BranchMenuProps =>
      findAll(node, el => el.type === BranchMenu)[0]!.props as unknown as BranchMenuProps

    // Trigger remote branch delete from BranchMenu prop (equivalent to clicking Delete remote branch… in context menu).
    const menuProps1 = getMenuProps(tree)
    expect(menuProps1.repoRoot).toBe('/repo')
    menuProps1.onDeleteRemote?.('origin/release/v1')
    tree = await hooks.flushAsync(renderDock)

    // Danger confirm bundle is wired with remote badge, irreversible warning, and danger tone.
    const confirm1 = getMenuProps(tree).confirm
    expect(confirm1).not.toBeNull()
    expect(confirm1!.ask).toBe(zh.deleteRemoteBranchAsk)
    expect(confirm1!.targetBranch).toBe('origin/release/v1')
    expect(confirm1!.targetBadge).toBe(zh.deleteRemoteBranchBadge)
    expect(confirm1!.danger).toBe(true)
    expect(confirm1!.confirmLabel).toBe(zh.deleteRemoteBranchConfirm)

    confirm1!.onConfirm()
    await hooks.flushAsync(renderDock)

    expect(apiMocks.requestDeleteRemoteBranch).toHaveBeenCalledWith('/repo', 'origin/release/v1')
    expect(isFavoriteBranch('/repo', 'origin/release/v1')).toBe(false)
    expect(peekToast()?.text).toBe(t('deleteRemoteBranchDone', { branch: 'origin/release/v1' }))
    shiftToast(peekToast()!.seq)

    // Protected-branch refusal maps to localized refusal toast.
    apiMocks.requestDeleteRemoteBranch.mockResolvedValueOnce({
      ok: false,
      error: 'git push --delete origin refs/heads/release/v1 failed (exit 1): ! [remote rejected] release/v1 (protected branch hook declined)',
    })
    tree = await hooks.flushAsync(renderDock)
    getMenuProps(tree).onDeleteRemote?.('origin/release/v1')
    tree = await hooks.flushAsync(renderDock)
    getMenuProps(tree).confirm!.onConfirm()
    await hooks.flushAsync(renderDock)

    expect(peekToast()?.text).toContain('远程仓库拒绝删除该分支')
    shiftToast(peekToast()!.seq)

    // Auth failure maps to localized auth toast.
    apiMocks.requestDeleteRemoteBranch.mockResolvedValueOnce({
      ok: false,
      error: 'git push --delete origin refs/heads/release/v1 failed (exit 128): fatal: Authentication failed for https://example.invalid/repo.git',
    })
    tree = await hooks.flushAsync(renderDock)
    getMenuProps(tree).confirm!.onConfirm()
    await hooks.flushAsync(renderDock)

    expect(peekToast()?.text).toBe(zh.pushFailAuth)
    unregisterToast()
  })
})
