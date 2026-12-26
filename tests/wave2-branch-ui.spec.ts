import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  cleanupWorktreeAfterRemoval,
  deleteBranchAfterRemoval,
  runWorktreeRemoval,
} from '../src/client/worktree-remove-flow.ts'
import {
  requestDeleteBranch,
  requestInspectWorktree,
  requestIntegrateBranch,
  requestMergeCleanupWorktree,
  requestRestoreBranch,
  requestSwitch,
  requestWorktree,
  requestWorktreeCutout,
  fetchStatus,
} from '../src/client/api.ts'
import { peekToast, registerToastHost, resetToastsForTest, shiftToast } from '../src/client/toast-bus.ts'
import { RemoveConfirmModal } from '../src/client/RemoveConfirmModal.tsx'
import { BranchChipDock } from '../src/client/BranchChip.tsx'
import { BranchMenu, type BranchMenuProps } from '../src/client/BranchMenu.tsx'
import { SmartCheckoutModal, type SmartCheckoutModalProps } from '../src/client/SmartCheckoutModal.tsx'
import { UpdateSyncModal, type UpdateSyncModalProps } from '../src/client/UpdateSyncModal.tsx'

const hooks = vi.hoisted(() => {
  type Slot = { value?: unknown; deps?: readonly unknown[] | undefined; cleanup?: (() => void) | undefined }
  let slots: Slot[] = []
  let cursor = 0
  let dirty = true
  let effects: Array<() => void> = []
  let output: unknown
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
    a !== undefined && b !== undefined && a.length === b.length && a.every((value, i) => Object.is(value, b[i]))
  function memo<T>(fn: () => T, deps: readonly unknown[]): T {
    const index = cursor++
    if (!slots[index] || !same(slots[index]?.deps, deps)) slots[index] = { value: fn(), deps }
    return slots[index]?.value as T
  }
  function effect(fn: () => (() => void) | void, deps?: readonly unknown[]): void {
    const index = cursor++
    const previous = slots[index]
    if (previous && same(previous.deps, deps)) return
    slots[index] = { deps }
    effects.push(() => {
      previous?.cleanup?.()
      slots[index]!.cleanup = fn() ?? undefined
    })
  }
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
    useMemo: memo,
    useCallback: <T,>(fn: T, deps: readonly unknown[]) => memo(() => fn, deps),
    useEffect: effect,
    useLayoutEffect: effect,
    rerender() { dirty = true },
    async flush(render: () => unknown) {
      for (let i = 0; i < 16; i++) {
        if (dirty) {
          dirty = false
          cursor = 0
          output = render()
          const pending = effects
          effects = []
          pending.forEach(fn => fn())
        }
        await Promise.resolve()
      }
      if (dirty) throw new Error('component did not settle')
      return output
    },
    unmount() {
      for (const slot of slots) slot.cleanup?.()
      slots = []
      effects = []
      cursor = 0
      dirty = true
      output = undefined
    },
  }
})

vi.mock('react', async (importOriginal) => ({ ...await importOriginal<typeof import('react')>(), ...hooks }))
vi.mock('react-dom', () => ({ createPortal: (node: unknown) => node }))
vi.mock('../src/client/api.ts', () => ({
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
  requestWorktree: vi.fn(),
  requestWorktreeCutout: vi.fn(),
  requestPush: vi.fn(),
  requestPushPlan: vi.fn(),
}))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  Checkbox: 'checkbox',
  IconBranchOutlineRegular: 'svg',
  IconCheckOutlineRegular: 'svg',
  IconChevronDownOutlineRegular: 'svg',
  IconChevronRightOutlineRegular: 'svg',
  IconChevronUpOutlineRegular: 'svg',
  IconCopyOutlineRegular: 'svg',
  IconEditOutlineRegular: 'svg',
  IconGoalOutlineRegular: 'svg',
  IconPlusOutlineRegular: 'svg',
  IconProjectAddOutlineRegular: 'svg',
  IconRightUpOutlineRegular: 'svg',
  IconTrashOutlineRegular: 'svg',
  Modal: 'modal',
  Tag: 'tag',
  Toast: 'toast',
  writeClipboard: vi.fn().mockResolvedValue(true),
}))
vi.mock('../src/client/PushDialog.tsx', () => ({ PushDialog: 'push-dialog' }))
vi.mock('../src/client/SyncProgress.tsx', () => ({ SyncProgress: 'sync-progress' }))
vi.mock('../src/client/CommitGraph.tsx', () => ({ CommitGraph: 'commit-graph' }))
vi.mock('../src/client/CheckoutPrModal.tsx', () => ({ PrCheckoutGlyph: 'svg' }))

const t = ((key: string, params?: Record<string, string | number>) => {
  if (!params) return key
  return `${key}:${JSON.stringify(params)}`
}) as unknown as PropsLocale<'git-worktree'>['t']

function collectElements(node: unknown, predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean, out: React.ReactElement<Record<string, unknown>>[] = []): React.ReactElement<Record<string, unknown>>[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return out
  if (Array.isArray(node)) {
    for (const item of node) collectElements(item, predicate, out)
    return out
  }
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<Record<string, unknown>>
    if (predicate(el)) out.push(el)
    if (el.props.children !== undefined) collectElements(el.props.children, predicate, out)
    if (el.props.footer !== undefined) collectElements(el.props.footer, predicate, out)
  }
  return out
}

async function settle(render: () => unknown): Promise<unknown> {
  await hooks.flush(render)
  await hooks.flush(render)
  return hooks.flush(render)
}

describe('worktree-remove-flow wave 2A helpers', () => {
  beforeEach(() => {
    vi.mocked(requestDeleteBranch).mockReset()
  })

  it('classifies deleted, unmerged (with ahead), and failed branch deletions', async () => {
    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({ ok: true, branch: 'feat/a', oid: 'abc123' })
    expect(await deleteBranchAfterRemoval('/repo', 'feat/a', false)).toEqual({ kind: 'deleted', oid: 'abc123' })

    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({
      ok: false,
      error: 'not merged',
      code: 'branch_not_merged',
      params: { branch: 'feat/b', ahead: 3 },
    })
    expect(await deleteBranchAfterRemoval('/repo', 'feat/b', false)).toEqual({
      kind: 'unmerged',
      ahead: 3,
      error: 'not merged',
    })

    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({ ok: false, error: 'git boom' })
    expect(await deleteBranchAfterRemoval('/repo', 'feat/c', true)).toEqual({ kind: 'failed', error: 'git boom' })
  })

  it('cleanupWorktreeAfterRemoval archives sessions and deletes workspace without calling git remove', async () => {
    const archiveSession = vi.fn().mockResolvedValue(undefined)
    const deleteWorkspace = vi.fn().mockResolvedValue(undefined)
    await cleanupWorktreeAfterRemoval(
      { archiveSession, deleteWorkspace },
      { workspaceId: 'ws-1', archiveSessionIds: ['s-1', 's-2'] },
    )
    expect(archiveSession).toHaveBeenCalledTimes(2)
    expect(deleteWorkspace).toHaveBeenCalledWith('ws-1')
  })

  it('runWorktreeRemoval cascades branch deletion only when enabled', async () => {
    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({ ok: true, branch: 'feat/x', oid: 'deadbeef' })
    const removeWorktree = vi.fn().mockResolvedValue(undefined)
    const res = await runWorktreeRemoval(
      {
        removeWorktree,
        probeDirectories: vi.fn(),
        archiveSession: vi.fn().mockResolvedValue(undefined),
        deleteWorkspace: vi.fn().mockResolvedValue(undefined),
      },
      {
        path: '/repo/.dsh/gitworktree/feat-x',
        force: false,
        deleteBranch: true,
        repoRoot: '/repo',
        branch: 'feat/x',
      },
    )
    expect(removeWorktree).toHaveBeenCalledWith('/repo/.dsh/gitworktree/feat-x', false)
    expect(res.branchResult).toEqual({ kind: 'deleted', oid: 'deadbeef' })
  })
})

describe('RemoveConfirmModal delete-branch checkbox', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders checkbox and switches Tag badge when deleteBranch is toggled', () => {
    const onDeleteBranchChange = vi.fn()
    const baseProps = {
      open: true,
      kind: 'git' as const,
      path: '/repo/.dsh/gitworktree/feat-a',
      branch: 'feat/a',
      inspect: { dirty: 0, ahead: 1 },
      archiveCount: 0,
      removing: false,
      removeError: null,
      onConfirm: vi.fn(),
      onClose: vi.fn(),
      t,
    }

    const withoutHandler = RemoveConfirmModal(baseProps)
    expect(collectElements(withoutHandler, el => el.type === 'checkbox')).toHaveLength(0)

    const unchecked = RemoveConfirmModal({ ...baseProps, deleteBranch: false, onDeleteBranchChange })
    expect(collectElements(unchecked, el => el.type === 'checkbox')).toHaveLength(1)
    const uncheckedTag = collectElements(unchecked, el => el.type === 'tag')[0]
    expect(uncheckedTag?.props.children).toBe('worktreeRemove.branchKeptBadge')
    expect(uncheckedTag?.props.tone).toBe('neutral')

    const checked = RemoveConfirmModal({ ...baseProps, deleteBranch: true, onDeleteBranchChange })
    const checkedTag = collectElements(checked, el => el.type === 'tag')[0]
    expect(checkedTag?.props.children).toBe('worktreeRemove.branchDeletedBadge')
    expect(checkedTag?.props.tone).toBe('warning')
  })
})

describe('BranchMenu merge-cleanup context menu entry', () => {
  const anchorRef = {
    current: {
      getBoundingClientRect: () => ({ left: 10, top: 300, right: 90, bottom: 328, width: 80, height: 28 }),
      closest: () => null,
    } as unknown as HTMLElement,
  }

  beforeEach(() => {
    vi.stubGlobal('React', React)
    vi.stubGlobal('window', {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      matchMedia: () => ({ matches: false }),
    })
    vi.stubGlobal('document', {
      body: {},
      documentElement: {},
      activeElement: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { fn(); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
  })

  afterEach(() => {
    hooks.unmount()
    vi.unstubAllGlobals()
  })

  it('shows ctxMergeCleanup only when not inside a linked worktree', async () => {
    const onMergeCleanup = vi.fn()
    const baseProps: BranchMenuProps = {
      open: true,
      repoPath: '/repo',
      anchorRef,
      rows: [
        { name: 'main', kind: 'local' },
        { name: 'feat/wt', kind: 'worktree', path: '/repo/.dsh/gitworktree/feat-wt' },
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
      inWorktree: false,
      onMergeCleanup,
      worktreeRemovalBlocked: () => false,
      onCreate: vi.fn(),
      onRename: vi.fn(),
      onDelete: vi.fn(),
      busy: false,
      onFetch: vi.fn(),
      fetchBusy: false,
      onUpdate: vi.fn(),
      onPush: vi.fn(),
      hasRemotes: false,
      updateBusy: false,
      onClose: vi.fn(),
      t,
    }

    const renderMain = () => BranchMenu(baseProps)
    let tree = await hooks.flush(renderMain)
    const moreBtn = collectElements(tree, el => el.props['data-branch-more'] === 'feat/wt')[0]!
    ;(moreBtn.props.onClick as (e: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ right: 120, top: 80 }) },
    })
    tree = await hooks.flush(renderMain)
    const menuItems = collectElements(tree, el => el.type === 'button' && el.props.role === 'menuitem' && el.props['data-branch'] === undefined)
    expect(menuItems.some(item => JSON.stringify(item.props.children).includes('ctxMergeCleanup'))).toBe(true)

    hooks.unmount()
    const renderInWt = () => BranchMenu({ ...baseProps, inWorktree: true })
    tree = await hooks.flush(renderInWt)
    const moreBtn2 = collectElements(tree, el => el.props['data-branch-more'] === 'feat/wt')[0]!
    ;(moreBtn2.props.onClick as (e: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ right: 120, top: 80 }) },
    })
    tree = await hooks.flush(renderInWt)
    const wtMenuItems = collectElements(tree, el => el.type === 'button' && el.props.role === 'menuitem' && el.props['data-branch'] === undefined)
    expect(wtMenuItems.some(item => JSON.stringify(item.props.children).includes('ctxMergeCleanup'))).toBe(false)
  })
})

describe('BranchChipDock wave 2A flows', () => {
  let unregisterToastHost: (() => void) | undefined
  const removeWorktree = vi.fn<() => Promise<void>>()
  const cleanupWorktreeDsh = vi.fn<() => Promise<void>>()
  const onWorktreeRemoved = vi.fn()
  const adoptWorktree = vi.fn<() => Promise<void>>()

  const props = {
    sessionId: 's-1',
    useSessions: (select: (state: unknown) => unknown) => select({ byId: { 's-1': { cwd: '/repo' } } }),
    useSession: (select: (state: unknown) => unknown) => select({ blank: true }),
    adoptWorktree,
    describeWorktreeRemoval: () => ({ running: false, archiveCount: 1 }),
    removeWorktree,
    cleanupWorktreeDsh,
    onWorktreeRemoved,
    openGraphByDefault: () => false,
    t,
  } as unknown as Parameters<typeof BranchChipDock>[0]

  const render = () => BranchChipDock(props)

  function getMenuProps(output: unknown): BranchMenuProps {
    return collectElements(output, el => el.type === BranchMenu)[0]!.props as unknown as BranchMenuProps
  }

  beforeEach(() => {
    vi.useFakeTimers()
    resetToastsForTest()
    unregisterToastHost = registerToastHost()
    vi.stubGlobal('React', React)
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
    })
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    vi.mocked(fetchStatus).mockReset().mockResolvedValue({
      ok: true,
      repo: true,
      main: true,
      currentBranch: 'main',
      repoRoot: '/repo',
      repoName: 'repo',
      rootDir: '/repo/.dsh/gitworktree',
      branches: [
        { name: 'main', kind: 'local' },
        { name: 'feat/old', kind: 'local' },
        { name: 'feat/wt', kind: 'local' },
      ],
      worktrees: [
        { path: '/repo', branch: 'main', main: true },
        { path: '/repo/.dsh/gitworktree/feat-wt', branch: 'feat/wt', main: false },
      ],
    })
    vi.mocked(requestDeleteBranch).mockReset()
    vi.mocked(requestRestoreBranch).mockReset()
    vi.mocked(requestInspectWorktree).mockReset()
    vi.mocked(requestMergeCleanupWorktree).mockReset()
    vi.mocked(requestWorktree).mockReset()
    vi.mocked(requestWorktreeCutout).mockReset()
    removeWorktree.mockReset().mockResolvedValue(undefined)
    cleanupWorktreeDsh.mockReset().mockResolvedValue(undefined)
    onWorktreeRemoved.mockReset()
    adoptWorktree.mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    unregisterToastHost?.()
    resetToastsForTest()
    hooks.unmount()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('escalates local branch delete to -D confirmation on branch_not_merged and restores via undo toast', async () => {
    let out = await settle(render)
    getMenuProps(out).onDelete('feat/old')
    out = await settle(render)
    expect(getMenuProps(out).confirm?.ask).toContain('deleteBranchAsk')

    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({
      ok: false,
      error: 'not merged',
      code: 'branch_not_merged',
      params: { branch: 'feat/old', ahead: 2 },
    })
    getMenuProps(out).confirm?.onConfirm()
    out = await settle(render)
    expect(getMenuProps(out).confirm?.ask).toContain('deleteBranchForceAsk')
    expect(getMenuProps(out).confirm?.ask).toContain('"n":2')
    expect(getMenuProps(out).confirm?.confirmLabel).toBe('deleteBranchForceConfirm')

    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({
      ok: true,
      branch: 'feat/old',
      oid: 'oid-123',
    })
    getMenuProps(out).confirm?.onConfirm()
    await settle(render)
    expect(requestDeleteBranch).toHaveBeenLastCalledWith('/repo', 'feat/old', true)
    const toast = peekToast()
    expect(toast?.text).toContain('deleteBranchDone')
    expect(toast?.action?.label).toBe('undoAction')

    vi.mocked(requestRestoreBranch).mockResolvedValueOnce({ ok: true, branch: 'feat/old', oid: 'oid-123' })
    await toast!.action!.onClick()
    expect(requestRestoreBranch).toHaveBeenCalledWith('/repo', 'feat/old', 'oid-123')
  })

  it('supports cascade branch delete after worktree removal with force-delete modal for unmerged branch', async () => {
    vi.mocked(requestInspectWorktree).mockResolvedValue({ ok: true, dirty: 0, ahead: 1 })
    let out = await settle(render)
    getMenuProps(out).onRemoveWorktree('/repo/.dsh/gitworktree/feat-wt', 'feat/wt')
    out = await settle(render)

    const cb = collectElements(getMenuProps(out).confirm?.footerOption, el => el.type === 'checkbox')[0]!
    expect(cb.props.checked).toBe(false)
    expect(getMenuProps(out).confirm?.targetBadge).toBe('worktreeRemove.branchKeptBadge')
    ;(cb.props.onChange as (v: boolean) => void)(true)
    out = await settle(render)
    expect(getMenuProps(out).confirm?.targetBadge).toBe('worktreeRemove.branchDeletedBadge')

    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({
      ok: false,
      error: 'not merged',
      code: 'branch_not_merged',
      params: { branch: 'feat/wt', ahead: 4 },
    })
    getMenuProps(out).confirm?.onConfirm()
    out = await settle(render)
    expect(removeWorktree).toHaveBeenCalledWith('/repo/.dsh/gitworktree/feat-wt', false)

    const modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'worktreeRemove.forceBranchTitle')[0]!
    expect(modal).toBeDefined()
    expect(String(modal.props.description)).toContain('"n":4')

    vi.mocked(requestDeleteBranch).mockResolvedValueOnce({ ok: true, branch: 'feat/wt', oid: 'wt-oid' })
    const forceBtn = collectElements(modal.props.footer, el => el.type === 'button' && el.props.children === 'worktreeRemove.forceDeleteBtn')[0]!
    ;(forceBtn.props.onClick as () => void)()
    await settle(render)
    expect(requestDeleteBranch).toHaveBeenLastCalledWith('/repo', 'feat/wt', true)
    expect(peekToast()?.text).toContain('worktreeRemove.removedWithBranch')
    expect(peekToast()?.action?.label).toBe('undoAction')
  })

  it('handles merge-cleanup dirty block, not_fast_forward switch to merge, and clean success with DSH cleanup + undo toast', async () => {
    vi.mocked(requestInspectWorktree).mockResolvedValueOnce({ ok: true, dirty: 2 })
    let out = await settle(render)
    getMenuProps(out).onMergeCleanup?.('/repo/.dsh/gitworktree/feat-wt', 'feat/wt')
    out = await settle(render)

    let modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
    let confirmBtn = collectElements(modal.props.footer, el => el.type === 'button' && el.props.children === 'mergeCleanup.confirm')[0]!
    expect(confirmBtn.props.disabled).toBe(true)
    expect(JSON.stringify(modal.props.children)).toContain('mergeCleanup.dirtyBlocked')

    // Re-open with a clean worktree (no preview fields -> defaults to ff-only).
    ;(modal.props.onClose as () => void)()
    out = await settle(render)
    vi.mocked(requestInspectWorktree).mockResolvedValueOnce({ ok: true, dirty: 0, canFastForward: true })
    getMenuProps(out).onMergeCleanup?.('/repo/.dsh/gitworktree/feat-wt', 'feat/wt')
    out = await settle(render)

    modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
    confirmBtn = collectElements(modal.props.footer, el => el.type === 'button' && el.props.children === 'mergeCleanup.confirm')[0]!
    expect(confirmBtn.props.disabled).toBe(false)

    // First attempt returns not_fast_forward -> ff-only becomes disabled and error prompts switching strategy.
    vi.mocked(requestMergeCleanupWorktree).mockResolvedValueOnce({
      ok: false,
      error: 'cannot ff',
      code: 'not_fast_forward',
    })
    ;(confirmBtn.props.onClick as () => void)()
    out = await settle(render)
    modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
    expect(JSON.stringify(modal.props.children)).toContain('mergeCleanup.notFastForward')
    confirmBtn = collectElements(modal.props.footer, el => el.type === 'button' && el.props.children === 'mergeCleanup.confirm')[0]!
    expect(confirmBtn.props.disabled).toBe(true)

    // Switch strategy to merge (--no-ff) -> confirm re-enables and succeeds with deleted branch OID.
    const mergeRadio = collectElements(modal.props.children, el => el.type === 'input' && el.props.value === 'merge')[0]!
    ;(mergeRadio.props.onChange as () => void)()
    out = await settle(render)

    vi.mocked(requestMergeCleanupWorktree).mockResolvedValueOnce({
      ok: true,
      merged: true,
      strategy: 'merge',
      branch: 'feat/wt',
      targetBranch: 'main',
      path: '/repo/.dsh/gitworktree/feat-wt',
      pruned: false,
      branchDeleted: true,
      branchOid: 'merge-oid',
    })
    modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
    confirmBtn = collectElements(modal.props.footer, el => el.type === 'button' && el.props.children === 'mergeCleanup.confirm')[0]!
    expect(confirmBtn.props.disabled).toBe(false)
    ;(confirmBtn.props.onClick as () => void)()
    await settle(render)

    expect(requestMergeCleanupWorktree).toHaveBeenLastCalledWith('/repo', '/repo/.dsh/gitworktree/feat-wt', 'feat/wt', { strategy: 'merge' })
    expect(cleanupWorktreeDsh).toHaveBeenCalledWith('/repo/.dsh/gitworktree/feat-wt')
    expect(removeWorktree).not.toHaveBeenCalled()
    expect(onWorktreeRemoved).toHaveBeenCalledWith('/repo/.dsh/gitworktree/feat-wt')
    expect(peekToast()?.text).toContain('mergeCleanup.doneMerge')
    expect(peekToast()?.action?.label).toBe('undoAction')
  })

  it('supports diverged preview auto-switch, squash prefill + localStorage preference, and conflict handoff to UpdateSyncModal', async () => {
    const store = new Map<string, string>()
    const win = window as unknown as { localStorage?: unknown }
    const prevStorage = win.localStorage
    win.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
      removeItem: (key: string) => { store.delete(key) },
    }
    try {
      // 1. Diverged preview automatically switches away from ff-only to merge and shows diverged hint.
      vi.mocked(requestInspectWorktree).mockResolvedValueOnce({
        ok: true,
        dirty: 0,
        canFastForward: false,
        pendingCommits: ['feat: alpha', 'feat: beta'],
        pendingCommitCount: 2,
      })
      let out = await settle(render)
      getMenuProps(out).onMergeCleanup?.('/repo/.dsh/gitworktree/feat-wt', 'feat/wt')
      out = await settle(render)

      let modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
      expect(JSON.stringify(modal.props.children)).toContain('mergeCleanup.divergedHint')
      const ffRadio = collectElements(modal.props.children, el => el.type === 'input' && el.props.value === 'ff-only')[0]!
      const mergeRadio = collectElements(modal.props.children, el => el.type === 'input' && el.props.value === 'merge')[0]!
      const squashRadio = collectElements(modal.props.children, el => el.type === 'input' && el.props.value === 'squash')[0]!
      expect(ffRadio.props.disabled).toBe(true)
      expect(mergeRadio.props.checked).toBe(true)

      // 2. Switching to squash persists preference, renders prefilled textarea + -D note, and sends custom message.
      ;(squashRadio.props.onChange as () => void)()
      out = await settle(render)
      expect(store.get('dsh.gitWorktree.mergeCleanupStrategy')).toBe('squash')

      modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
      expect(JSON.stringify(modal.props.children)).toContain('mergeCleanup.squashDeleteNote')
      const textarea = collectElements(modal.props.children, el => el.type === 'textarea')[0]!
      expect(String(textarea.props.value)).toContain('- feat: alpha')
      expect(String(textarea.props.value)).toContain('- feat: beta')
      ;(textarea.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: 'feat: edited squash msg' } })
      out = await settle(render)

      // 3. Conflict on squash closes merge-cleanup modal, opens UpdateSyncModal, and never deletes the worktree.
      vi.mocked(requestMergeCleanupWorktree).mockResolvedValueOnce({
        ok: false,
        error: 'merge conflict',
        code: 'update_conflict',
        update: {
          kind: 'conflict',
          source: 'integrate',
          operation: 'merge',
          branch: 'main',
          upstream: 'feat/wt',
          ahead: 1,
          behind: 2,
          dirty: 1,
          conflictedFiles: ['src/app.ts'],
        },
      })
      modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
      let confirmBtn = collectElements(modal.props.footer, el => el.type === 'button' && el.props.children === 'mergeCleanup.confirm')[0]!
      ;(confirmBtn.props.onClick as () => void)()
      out = await settle(render)

      expect(requestMergeCleanupWorktree).toHaveBeenLastCalledWith('/repo', '/repo/.dsh/gitworktree/feat-wt', 'feat/wt', {
        strategy: 'squash',
        commitMessage: 'feat: edited squash msg',
      })
      expect(collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')).toHaveLength(0)
      const syncModal = collectElements(out, el => el.type === UpdateSyncModal)[0]
      expect(syncModal).toBeDefined()
      expect((syncModal!.props as unknown as UpdateSyncModalProps).details).toMatchObject({
        kind: 'conflict',
        source: 'integrate',
        operation: 'merge',
        upstream: 'feat/wt',
        conflictedFiles: ['src/app.ts'],
      })
      expect(cleanupWorktreeDsh).not.toHaveBeenCalled()
      expect(removeWorktree).not.toHaveBeenCalled()
      expect(onWorktreeRemoved).not.toHaveBeenCalled()

      // 4. Re-opening on a fast-forwardable branch remembers saved 'squash' preference and completes with doneSquash + Undo.
      ;(syncModal!.props as unknown as UpdateSyncModalProps).onClose()
      out = await settle(render)
      vi.mocked(requestInspectWorktree).mockResolvedValueOnce({
        ok: true,
        dirty: 0,
        canFastForward: true,
        pendingCommits: ['feat: single commit'],
        pendingCommitCount: 1,
      })
      getMenuProps(out).onMergeCleanup?.('/repo/.dsh/gitworktree/feat-wt', 'feat/wt')
      out = await settle(render)

      modal = collectElements(out, el => el.type === 'modal' && el.props.title === 'mergeCleanup.title')[0]!
      const savedSquashRadio = collectElements(modal.props.children, el => el.type === 'input' && el.props.value === 'squash')[0]!
      expect(savedSquashRadio.props.checked).toBe(true)
      const prefilledSingle = collectElements(modal.props.children, el => el.type === 'textarea')[0]!
      expect(prefilledSingle.props.value).toBe('feat: single commit')

      vi.mocked(requestMergeCleanupWorktree).mockResolvedValueOnce({
        ok: true,
        merged: true,
        strategy: 'squash',
        branch: 'feat/wt',
        targetBranch: 'main',
        path: '/repo/.dsh/gitworktree/feat-wt',
        pruned: false,
        branchDeleted: true,
        branchOid: 'sq-oid',
      })
      confirmBtn = collectElements(modal.props.footer, el => el.type === 'button' && el.props.children === 'mergeCleanup.confirm')[0]!
      ;(confirmBtn.props.onClick as () => void)()
      await settle(render)

      expect(cleanupWorktreeDsh).toHaveBeenCalledWith('/repo/.dsh/gitworktree/feat-wt')
      expect(peekToast()?.text).toContain('mergeCleanup.doneSquash')
      expect(peekToast()?.action?.label).toBe('undoAction')
    } finally {
      win.localStorage = prevStorage
    }
  })

  it('passes carryChanges option and emits carryWarning & postCreateCommandWarning toasts', async () => {
    let out = await settle(render)
    getMenuProps(out).onCutWorktree('main')
    out = await settle(render)

    const cb = collectElements(getMenuProps(out).confirm?.footerOption, el => el.type === 'checkbox')[0]!
    expect(cb.props.label).toBe('carryChangesLabel')
    ;(cb.props.onChange as (v: boolean) => void)(true)
    out = await settle(render)

    vi.mocked(requestWorktreeCutout).mockResolvedValueOnce({
      ok: true,
      path: '/repo/.dsh/gitworktree/new-wt',
      created: true,
      carryWarning: 'untracked failed',
      postCreateCommandWarning: 'npm exited 1',
    })
    getMenuProps(out).confirm?.onConfirm()
    await settle(render)

    expect(requestWorktreeCutout).toHaveBeenCalledWith('/repo', 'main', undefined, { random: true, carryChanges: true })
    const first = peekToast()
    expect(first?.text).toContain('carryWarning')
    shiftToast(first!.seq)
    expect(peekToast()?.text).toContain('postCreateCommandWarning')
  })

  it('lets users toggle cutout mode inside the worktree confirm dialog and locks it for the current branch', async () => {
    let out = await settle(render)

    // Non-current branch starts in plain worktree mode and can toggle to cutout mode in place.
    getMenuProps(out).onWorktree('feat/old')
    out = await settle(render)
    let toggle = collectElements(getMenuProps(out).confirm?.beforeDraft, el => el.type === 'checkbox')[0]!
    expect(toggle.props.label).toBe('worktreeCutoutOption')
    expect(toggle.props.checked).toBe(false)
    expect(toggle.props.disabled).toBe(false)
    expect(getMenuProps(out).confirm?.onDraftChange).toBeUndefined()

    ;(toggle.props.onChange as (v: boolean) => void)(true)
    out = await settle(render)
    toggle = collectElements(getMenuProps(out).confirm?.beforeDraft, el => el.type === 'checkbox')[0]!
    expect(toggle.props.checked).toBe(true)
    expect(getMenuProps(out).confirm?.onDraftChange).toBeTypeOf('function')
    expect(getMenuProps(out).confirm?.ask).toContain('cutoutFlyAsk')

    vi.mocked(requestWorktreeCutout).mockResolvedValueOnce({
      ok: true,
      path: '/repo/.dsh/gitworktree/custom-cut',
      created: true,
    })
    getMenuProps(out).confirm?.onDraftChange?.('feat/custom-cut')
    out = await settle(render)
    getMenuProps(out).confirm?.onConfirm()
    await settle(render)
    expect(requestWorktreeCutout).toHaveBeenCalledWith('/repo', 'feat/old', 'feat/custom-cut', undefined)

    // Current branch locks cutout mode on with an explanatory hint.
    getMenuProps(out).onCutWorktree('main')
    out = await settle(render)
    const lockedToggle = collectElements(getMenuProps(out).confirm?.beforeDraft, el => el.type === 'checkbox')[0]!
    expect(lockedToggle.props.checked).toBe(true)
    expect(lockedToggle.props.disabled).toBe(true)
    expect(JSON.stringify(getMenuProps(out).confirm?.beforeDraft)).toContain('worktreeCutoutCurrentHint')
  })

  it('opens SmartCheckoutModal on checkout_dirty and transitions to UpdateSyncModal on stash_conflict', async () => {
    let out = await settle(render)
    vi.mocked(requestSwitch).mockResolvedValueOnce({
      ok: false,
      error: 'local changes would be overwritten',
      code: 'checkout_dirty',
      checkout: {
        kind: 'dirty',
        currentBranch: 'main',
        targetBranch: 'feat/old',
        dirty: 2,
        blockedFiles: ['src/app.ts'],
      },
    })

    getMenuProps(out).onSelect('feat/old')
    out = await settle(render)

    const smartEl = collectElements(out, el => el.type === SmartCheckoutModal)[0]
    expect(smartEl).toBeDefined()
    const smartProps = smartEl!.props as unknown as SmartCheckoutModalProps
    expect(smartProps.details.targetBranch).toBe('feat/old')

    // Smart checkout hits a stash pop conflict -> transitions seamlessly to UpdateSyncModal.
    vi.mocked(requestSwitch).mockResolvedValueOnce({
      ok: false,
      error: 'CONFLICT applying stash',
      code: 'update_stash_conflict',
      update: {
        kind: 'stash_conflict',
        source: 'checkout',
        branch: 'feat/old',
        upstream: 'main',
        ahead: 0,
        behind: 0,
        dirty: 1,
        conflictedFiles: ['src/app.ts'],
      },
    })
    smartProps.onExecute('smart')
    out = await settle(render)

    expect(requestSwitch).toHaveBeenLastCalledWith('/repo', 'feat/old', 'smart')
    expect(collectElements(out, el => el.type === SmartCheckoutModal)).toHaveLength(0)
    const updateEl = collectElements(out, el => el.type === UpdateSyncModal)[0]
    expect(updateEl).toBeDefined()
    const updateProps = updateEl!.props as unknown as UpdateSyncModalProps
    expect(updateProps.details.kind).toBe('stash_conflict')
    expect(updateProps.details.source).toBe('checkout')
    expect(updateProps.details.conflictedFiles).toEqual(['src/app.ts'])
  })

  it('integrates another branch via onIntegrate, opens UpdateSyncModal on dirty block, and retries with autostash', async () => {
    let out = await settle(render)
    vi.mocked(requestIntegrateBranch).mockResolvedValueOnce({
      ok: false,
      error: 'dirty working tree',
      code: 'update_dirty',
      update: {
        kind: 'dirty',
        source: 'integrate',
        operation: 'rebase',
        branch: 'main',
        upstream: 'feat/old',
        ahead: 1,
        behind: 2,
        dirty: 1,
      },
    })

    getMenuProps(out).onIntegrate?.('feat/old', 'rebase')
    out = await settle(render)

    expect(requestIntegrateBranch).toHaveBeenCalledWith('/repo', 'feat/old', 'rebase')
    const updateEl = collectElements(out, el => el.type === UpdateSyncModal)[0]
    expect(updateEl).toBeDefined()
    const updateProps = updateEl!.props as unknown as UpdateSyncModalProps
    expect(updateProps.details.source).toBe('integrate')

    vi.mocked(requestIntegrateBranch).mockResolvedValueOnce({
      ok: true,
      branch: 'main',
      target: 'feat/old',
      mode: 'rebase',
      updated: true,
    })
    updateProps.onExecute('rebase', true)
    out = await settle(render)

    expect(requestIntegrateBranch).toHaveBeenLastCalledWith('/repo', 'feat/old', 'rebase', true)
    expect(collectElements(out, el => el.type === UpdateSyncModal)).toHaveLength(0)
    expect(peekToast()?.text).toContain('integrateRebaseDone')
  })
})
