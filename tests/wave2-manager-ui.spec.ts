import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { closeWorktreeAction, openCreateWorktree } from '../src/client/action-bus.ts'
import {
  fetchStatus,
  requestDeleteBranch,
  requestWorktree,
  requestWorktreeCutout,
} from '../src/client/api.ts'
import { peekToast, resetToastsForTest, shiftToast } from '../src/client/toast-bus.ts'
import { WorktreeActionHost } from '../src/client/WorktreeActionHost.tsx'
import {
  collectMergedCleanupCandidates,
  WorktreeManagerModal,
  type WorktreeManagerFace,
} from '../src/client/WorktreeManagerModal.tsx'
import type { WorktreeScanEntry } from '../src/wire.ts'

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
    useSyncExternalStore<T>(_sub: unknown, getSnapshot: () => T) {
      return getSnapshot()
    },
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

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), ...hooks }))
vi.mock('../src/client/api.ts', () => ({
  fetchStatus: vi.fn(),
  requestInspectWorktree: vi.fn(),
  requestWorktree: vi.fn(),
  requestWorktreeCutout: vi.fn(),
  requestDeleteBranch: vi.fn(),
  requestPrContext: vi.fn(),
  requestPrResolve: vi.fn(),
  requestPrCheckout: vi.fn(),
}))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  Checkbox: 'checkbox',
  Modal: 'modal',
  Tag: 'tag',
  Tooltip: 'tooltip',
  MenuItemButton: 'menuitem',
  PathLabel: 'pathlabel',
  IconBranchOutlineRegular: 'svg',
  IconCopyOutlineRegular: 'svg',
  IconFolderCloseRegular: 'svg',
  IconPlusOutlineRegular: 'svg',
  IconRefreshOutlineRegular: 'svg',
  IconRightUpOutlineRegular: 'svg',
  writeClipboard: vi.fn().mockResolvedValue(true),
}))

const t = ((key: string, params?: Record<string, unknown>) =>
  params === undefined ? key : `${key}:${JSON.stringify(params)}`) as PropsLocale<'git-worktree'>['t']

function nodes(output: unknown): React.ReactElement<Record<string, unknown>>[] {
  if (!React.isValidElement(output)) return []
  const element = output as React.ReactElement<Record<string, unknown>>
  return [
    element,
    ...React.Children.toArray(element.props.children as React.ReactNode).flatMap(nodes),
    ...nodes(element.props.footer),
  ]
}

function drainToasts(): string[] {
  const messages: string[] = []
  for (;;) {
    const head = peekToast()
    if (head === undefined) break
    messages.push(head.text)
    shiftToast(head.seq)
  }
  return messages
}

beforeEach(() => {
  vi.stubGlobal('React', React)
  resetToastsForTest()
  vi.mocked(fetchStatus).mockReset()
  vi.mocked(requestWorktree).mockReset()
  vi.mocked(requestWorktreeCutout).mockReset()
  vi.mocked(requestDeleteBranch).mockReset()
})

afterEach(() => {
  hooks.unmount()
  vi.unstubAllGlobals()
  closeWorktreeAction()
  resetToastsForTest()
})

describe('collectMergedCleanupCandidates', () => {
  const entries: WorktreeScanEntry[] = [
    { path: '/wt/merged', repoRoot: '/repo', repoName: 'repo', branch: 'feat/done', source: 'project' },
    { path: '/wt/official', repoRoot: '/repo', repoName: 'repo', branch: 'feat/official', source: 'official' },
    { path: '/wt/orphan', repoName: null, branch: null, source: 'legacy' },
    { path: '/wt/detached', repoRoot: '/repo', repoName: 'repo', branch: null, source: 'project' },
    { path: '/wt/running', repoRoot: '/repo', repoName: 'repo', branch: 'feat/run', source: 'project' },
    { path: '/wt/dirty', repoRoot: '/repo', repoName: 'repo', branch: 'feat/dirty', source: 'project' },
    { path: '/wt/unmerged', repoRoot: '/repo', repoName: 'repo', branch: 'feat/wip', source: 'project' },
    { path: '/wt/mid-rebase', repoRoot: '/repo', repoName: 'repo', branch: 'feat/rebase', source: 'project', inProgressOp: 'rebase' },
    { path: '/wt/conflicted', repoRoot: '/repo', repoName: 'repo', branch: 'feat/conflict', source: 'project' },
  ]

  it('keeps only plugin-managed, clean, idle, non-conflicted merged worktrees with a branch', () => {
    const inspects = {
      '/wt/merged': { dirty: 0, ahead: 0, merged: true },
      '/wt/official': { dirty: 0, ahead: 0, merged: true },
      '/wt/detached': { dirty: 0, ahead: 0, merged: true },
      '/wt/running': { dirty: 0, ahead: 0, merged: true },
      '/wt/dirty': { dirty: 2, ahead: 0, merged: true },
      '/wt/unmerged': { dirty: 0, ahead: 1, merged: false },
      '/wt/mid-rebase': { dirty: 0, ahead: 0, merged: true, inProgressOp: 'rebase' as const },
      '/wt/conflicted': { dirty: 0, ahead: 0, merged: true, conflicted: true },
    }
    const candidates = collectMergedCleanupCandidates(entries, inspects, path => path === '/wt/running')
    expect(candidates.map(e => e.path)).toEqual(['/wt/merged'])
  })
})

describe('WorktreeManagerModal merged badge and batch cleanup', () => {
  function makeFace(overrides: Partial<WorktreeManagerFace> = {}): WorktreeManagerFace {
    return {
      listWorktrees: vi.fn().mockResolvedValue({
        worktrees: [
          { path: '/repo/.dsh/gitworktree/done-1', repoRoot: '/repo', repoName: 'repo', branch: 'feat/done-1', source: 'project' },
          { path: '/repo/.dsh/gitworktree/done-2', repoRoot: '/repo', repoName: 'repo', branch: 'feat/done-2', source: 'project' },
          { path: '/repo/.agents/worktrees/off-1', repoRoot: '/repo', repoName: 'repo', branch: 'feat/off', source: 'official' },
          { path: '/repo/.dsh/gitworktree/wip', repoRoot: '/repo', repoName: 'repo', branch: 'feat/wip', source: 'project' },
        ],
        legacyRoot: '/legacy',
        legacyRootExists: false,
      }),
      describeStorage: vi.fn().mockResolvedValue({ legacyRoot: '/legacy', legacyRootExists: false }),
      inspectWorktree: vi.fn(async (path: string) => {
        if (path.endsWith('/wip')) return { dirty: 0, ahead: 1, merged: false }
        return { dirty: 0, ahead: 0, merged: true }
      }),
      workspaces: () => [
        { workspaceId: 'ws-done-1', path: '/repo/.dsh/gitworktree/done-1', sessionIds: ['s-1'] },
      ],
      sessionById: (id: string) => (id === 's-1' ? { running: false, blank: false, updatedAt: 1 } : undefined),
      archivedSessionIds: () => [],
      removeWorktree: vi.fn().mockResolvedValue(undefined),
      deleteBranch: vi.fn().mockResolvedValue(undefined),
      probeDirectories: vi.fn().mockResolvedValue({ exists: {} }),
      purgeDirectory: vi.fn().mockResolvedValue(undefined),
      archiveSession: vi.fn().mockResolvedValue(undefined),
      deleteWorkspace: vi.fn().mockResolvedValue(undefined),
      onWorktreeRemoved: vi.fn(),
      ...overrides,
    }
  }

  it('requests includeMerged, renders merged badges, and executes batch cleanup with summary toast', async () => {
    const face = makeFace()
    const render = () => WorktreeManagerModal({ open: true, onClose: vi.fn(), face, t })
    let tree = await hooks.flush(render)

    expect(face.inspectWorktree).toHaveBeenCalledWith('/repo/.dsh/gitworktree/done-1', { includeMerged: true })
    const mergedTags = nodes(tree).filter(n => n.type === 'tag' && n.props.children === 'manager.mergedBadge')
    expect(mergedTags).toHaveLength(3)
    expect(mergedTags[0]!.props.tone).toBe('success')

    const cleanBtn = nodes(tree).find(n => n.type === 'button' && nodes(n).some(c => c.props.children === 'manager.cleanMerged'))!
    ;(cleanBtn.props.onClick as () => void)()
    tree = await hooks.flush(render)

    const confirmBtn = nodes(tree).find(n => n.type === 'button' && n.props.children === 'manager.cleanMergedConfirm:{"n":2}')!
    expect(confirmBtn.props.disabled).toBe(false)
    ;(confirmBtn.props.onClick as () => void)()
    await hooks.flush(render)

    expect(face.removeWorktree).toHaveBeenCalledTimes(2)
    expect(face.removeWorktree).toHaveBeenCalledWith('/repo/.dsh/gitworktree/done-1', false)
    expect(face.removeWorktree).toHaveBeenCalledWith('/repo/.dsh/gitworktree/done-2', false)
    expect(face.archiveSession).toHaveBeenCalledWith('s-1')
    expect(face.deleteWorkspace).toHaveBeenCalledWith('ws-done-1')
    expect(face.deleteBranch).toHaveBeenCalledWith('/repo', 'feat/done-1', false)
    expect(face.deleteBranch).toHaveBeenCalledWith('/repo', 'feat/done-2', false)
    expect(face.onWorktreeRemoved).toHaveBeenCalledWith('/repo/.dsh/gitworktree/done-1')
    expect(face.onWorktreeRemoved).toHaveBeenCalledWith('/repo/.dsh/gitworktree/done-2')
    expect(drainToasts()).toEqual(['manager.cleanMergedDone:{"removed":2}'])
  })

  it('reports partial failures and disables confirm when there are no eligible candidates', async () => {
    const partialFace = makeFace({
      deleteBranch: vi.fn(async (_repo: string, name: string) => {
        if (name === 'feat/done-2') throw new Error('branch locked')
      }),
    })
    const renderPartial = () => WorktreeManagerModal({ open: true, onClose: vi.fn(), face: partialFace, t })
    let tree = await hooks.flush(renderPartial)
    const cleanBtn = nodes(tree).find(n => n.type === 'button' && nodes(n).some(c => c.props.children === 'manager.cleanMerged'))!
    ;(cleanBtn.props.onClick as () => void)()
    tree = await hooks.flush(renderPartial)
    const confirmBtn = nodes(tree).find(n => n.type === 'button' && n.props.variant === 'primary')!
    ;(confirmBtn.props.onClick as () => void)()
    await hooks.flush(renderPartial)

    expect(drainToasts()).toEqual(['manager.cleanMergedPartial:{"removed":1,"failed":1}'])

    hooks.unmount()
    const emptyFace = makeFace({
      inspectWorktree: vi.fn().mockResolvedValue({ dirty: 0, ahead: 1, merged: false }),
    })
    const renderEmpty = () => WorktreeManagerModal({ open: true, onClose: vi.fn(), face: emptyFace, t })
    tree = await hooks.flush(renderEmpty)
    const openBtn = nodes(tree).find(n => n.type === 'button' && nodes(n).some(c => c.props.children === 'manager.cleanMerged'))!
    ;(openBtn.props.onClick as () => void)()
    tree = await hooks.flush(renderEmpty)

    expect(nodes(tree).some(n => n.props.children === 'manager.cleanMergedEmpty')).toBe(true)
    const disabledConfirm = nodes(tree).find(n => n.type === 'button' && n.props.variant === 'primary')!
    expect(disabledConfirm.props.disabled).toBe(true)
  })

  it('sorts rows by attention priority, renders conflict/in-progress/ahead/running indicators, and filters via status tabs', async () => {
    const face = makeFace({
      listWorktrees: vi.fn().mockResolvedValue({
        worktrees: [
          { path: '/repo/.dsh/gitworktree/a-clean', repoRoot: '/repo', repoName: 'repo', branch: 'a-clean', source: 'project' },
          { path: '/repo/.dsh/gitworktree/b-merged', repoRoot: '/repo', repoName: 'repo', branch: 'b-merged', source: 'project' },
          { path: '/repo/.dsh/gitworktree/c-ahead', repoRoot: '/repo', repoName: 'repo', branch: 'c-ahead', source: 'project' },
          { path: '/repo/.dsh/gitworktree/d-dirty', repoRoot: '/repo', repoName: 'repo', branch: 'd-dirty', source: 'project' },
          { path: '/repo/.dsh/gitworktree/e-conflict', repoRoot: '/repo', repoName: 'repo', branch: 'e-conflict', source: 'project' },
        ],
        legacyRoot: '/legacy',
        legacyRootExists: false,
      }),
      inspectWorktree: vi.fn(async (path: string) => {
        if (path.endsWith('/e-conflict')) return { dirty: 2, ahead: 0, merged: false, inProgressOp: 'merge' as const, conflicted: true }
        if (path.endsWith('/d-dirty')) return { dirty: 3, ahead: 0, merged: false }
        if (path.endsWith('/c-ahead')) return { dirty: 0, ahead: 2, merged: false }
        if (path.endsWith('/b-merged')) return { dirty: 0, ahead: 0, merged: true }
        return { dirty: 0, ahead: 0, merged: false }
      }),
      workspaces: () => [
        { workspaceId: 'ws-ahead', path: '/repo/.dsh/gitworktree/c-ahead', sessionIds: ['s-run'] },
      ],
      sessionById: (id: string) => (id === 's-run' ? { running: true, blank: false, updatedAt: 100 } : undefined),
    })

    const render = () => WorktreeManagerModal({ open: true, onClose: vi.fn(), face, t })
    let tree = await hooks.flush(render)

    // Default "all" view sorts rows by attention priority within the group.
    const rowPaths = () => nodes(tree)
      .filter(n => typeof n.props['data-worktree-path'] === 'string')
      .map(n => n.props['data-worktree-path'] as string)
    expect(rowPaths()).toEqual([
      '/repo/.dsh/gitworktree/e-conflict',
      '/repo/.dsh/gitworktree/d-dirty',
      '/repo/.dsh/gitworktree/c-ahead',
      '/repo/.dsh/gitworktree/b-merged',
      '/repo/.dsh/gitworktree/a-clean',
    ])

    // Conflict badge, unpushed badge, and running status dot + badge are rendered.
    expect(nodes(tree).some(n => n.props['data-worktree-state'] === 'conflict')).toBe(true)
    expect(nodes(tree).some(n => n.props.children === 'manager.opMergeConflict')).toBe(true)
    expect(nodes(tree).some(n => n.props.children === 'manager.ahead.other:{"n":2}')).toBe(true)
    expect(nodes(tree).some(n => n.props['data-running-dot'] === 'true')).toBe(true)
    expect(nodes(tree).some(n => n.type === 'tag' && n.props.children === 'manager.runningBadge')).toBe(true)

    // Switch to "Needs attention" filter -> keeps conflict, dirty, and ahead only.
    const attentionTab = nodes(tree).find(n => n.type === 'button' && n.props['data-status-filter'] === 'attention')!
    ;(attentionTab.props.onClick as () => void)()
    tree = await hooks.flush(render)
    expect(rowPaths()).toEqual([
      '/repo/.dsh/gitworktree/e-conflict',
      '/repo/.dsh/gitworktree/d-dirty',
      '/repo/.dsh/gitworktree/c-ahead',
    ])

    // Switch to "Merged" filter -> keeps only the merged row.
    const mergedTab = nodes(tree).find(n => n.type === 'button' && n.props['data-status-filter'] === 'merged')!
    ;(mergedTab.props.onClick as () => void)()
    tree = await hooks.flush(render)
    expect(rowPaths()).toEqual(['/repo/.dsh/gitworktree/b-merged'])
  })
})

describe('CreateWorktreeModal carryChanges and empty repo hint', () => {
  function mountCreateModal(extra: Partial<Parameters<typeof WorktreeActionHost>[0]> = {}) {
    openCreateWorktree('/code/app', 'app')
    const baseProps = {
      manager: {} as WorktreeManagerFace,
      adoptWorktree: vi.fn().mockResolvedValue(undefined),
      describeWorktreeRemoval: () => ({ running: false, archiveCount: 0 }),
      removeWorktree: vi.fn().mockResolvedValue(undefined),
      onWorktreeCreated: vi.fn(),
      onWorktreeRemoved: vi.fn(),
      t,
      ...extra,
    }
    const hostEl = WorktreeActionHost(baseProps) as React.ReactElement<Record<string, unknown>>
    const CreateModal = hostEl.type as (props: Record<string, unknown>) => React.ReactNode
    return { CreateModal, createProps: hostEl.props }
  }

  it('defaults carryChanges off, forwards carryChanges on create, and toasts carry/postCreate warnings', async () => {
    vi.mocked(fetchStatus).mockResolvedValue({
      ok: true,
      repo: true,
      repoRoot: '/code/app',
      currentBranch: 'main',
      branches: [
        { kind: 'local', name: 'main' },
        { kind: 'local', name: 'feat/next' },
      ],
      worktrees: [{ path: '/code/app', branch: 'main', main: true }],
    } as Awaited<ReturnType<typeof fetchStatus>>)
    vi.mocked(requestWorktree).mockResolvedValue({
      ok: true,
      path: '/code/app/.dsh/gitworktree/feat-next',
      created: true,
      carryWarning: 'untracked skipped',
      postCreateCommandWarning: 'exit 1',
    })

    const { CreateModal, createProps } = mountCreateModal()
    let tree = await hooks.flush(() => CreateModal(createProps))

    const checkbox = () => nodes(tree).find(n => n.type === 'checkbox')!
    expect(checkbox().props.checked).toBe(false)

    ;(checkbox().props.onChange as (next: boolean) => void)(true)
    tree = await hooks.flush(() => CreateModal(createProps))
    expect(checkbox().props.checked).toBe(true)

    const featBtn = nodes(tree).find(n => n.type === 'button' && n.props.role === 'option' && nodes(n).some(c => c.props.children === 'feat/next'))!
    ;(featBtn.props.onClick as () => void)()
    await hooks.flush(() => CreateModal(createProps))

    expect(requestWorktree).toHaveBeenCalledWith('/code/app', 'feat/next', { carryChanges: true })
    expect(drainToasts()).toEqual([
      'carryWarning:{"message":"untracked skipped"}',
      'postCreateCommandWarning:{"message":"exit 1"}',
    ])
  })

  it('forwards carryChanges in deferred arming mode and cutout creation', async () => {
    vi.mocked(fetchStatus).mockResolvedValue({
      ok: true,
      repo: true,
      repoRoot: '/code/app',
      currentBranch: 'main',
      branches: [
        { kind: 'local', name: 'main' },
        { kind: 'local', name: 'feat/a' },
      ],
      worktrees: [{ path: '/code/app', branch: 'main', main: true }],
    } as Awaited<ReturnType<typeof fetchStatus>>)
    const armDeferredWorktree = vi.fn().mockResolvedValue(undefined)

    const { CreateModal, createProps } = mountCreateModal({
      isSwitchSessionDirectory: () => true,
      armDeferredWorktree,
    })
    let tree = await hooks.flush(() => CreateModal(createProps))
    ;(nodes(tree).find(n => n.type === 'checkbox')!.props.onChange as (next: boolean) => void)(true)
    tree = await hooks.flush(() => CreateModal(createProps))
    const featBtn = nodes(tree).find(n => n.type === 'button' && n.props.role === 'option' && nodes(n).some(c => c.props.children === 'feat/a'))!
    ;(featBtn.props.onClick as () => void)()
    await hooks.flush(() => CreateModal(createProps))

    expect(armDeferredWorktree).toHaveBeenCalledWith(
      { repoPath: '/code/app', branch: 'feat/a', cutout: false, carryChanges: true },
      { repoRoot: '/code/app' },
    )

    // Cutout flow
    hooks.unmount()
    vi.mocked(requestWorktreeCutout).mockResolvedValue({
      ok: true,
      path: '/code/app/.dsh/gitworktree/main-abcd',
      created: true,
    })
    const cutoutMount = mountCreateModal()
    tree = await hooks.flush(() => cutoutMount.CreateModal(cutoutMount.createProps))
    ;(nodes(tree).find(n => n.type === 'checkbox')!.props.onChange as (next: boolean) => void)(true)
    tree = await hooks.flush(() => cutoutMount.CreateModal(cutoutMount.createProps))
    const cutoutRow = nodes(tree).find(n => n.type === 'button' && n.props.role === 'option' && String(nodes(n).map(c => c.props.children).join('')).includes('createModal.cutFromBranch'))!
    ;(cutoutRow.props.onClick as () => void)()
    tree = await hooks.flush(() => cutoutMount.CreateModal(cutoutMount.createProps))
    const confirmBtn = nodes(tree).find(n => n.type === 'button' && n.props.variant === 'primary')!
    ;(confirmBtn.props.onClick as () => void)()
    await hooks.flush(() => cutoutMount.CreateModal(cutoutMount.createProps))

    expect(requestWorktreeCutout).toHaveBeenCalledWith(
      '/code/app',
      'main',
      undefined,
      { random: true, carryChanges: true },
    )
  })

  it('shows empty repo hint and disables search and checkbox when branches list is empty', async () => {
    vi.mocked(fetchStatus).mockResolvedValue({
      ok: true,
      repo: true,
      repoRoot: '/code/empty',
      currentBranch: 'main',
      branches: [],
      worktrees: [{ path: '/code/empty', branch: 'main', main: true }],
    } as Awaited<ReturnType<typeof fetchStatus>>)

    const { CreateModal, createProps } = mountCreateModal()
    const tree = await hooks.flush(() => CreateModal(createProps))

    expect(nodes(tree).some(n => n.props.children === 'emptyRepoWorktreeHint')).toBe(true)
    expect(nodes(tree).some(n => n.props.role === 'option')).toBe(false)
    expect(nodes(tree).find(n => n.type === 'input' && n.props.type === 'text')!.props.disabled).toBe(true)
    expect(nodes(tree).find(n => n.type === 'checkbox')!.props.disabled).toBe(true)
  })
})
