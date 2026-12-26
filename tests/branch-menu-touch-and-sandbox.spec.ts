import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  BranchMenu,
  WIN_SANDBOX_NOTICE_DISMISSED_KEY,
  resetSandboxNoticeDismissedForTest,
  type BranchMenuProps,
} from '../src/client/BranchMenu.tsx'
import { zh } from '../src/client/locales.ts'

const hooks = vi.hoisted(() => {
  type Slot = { value?: unknown; deps?: readonly unknown[] | undefined; cleanup?: (() => void) | undefined }
  let slots: Slot[] = []
  let cursor = 0
  let dirty = true
  let effects: Array<() => void> = []
  let output: unknown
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
    rerender: () => primary.rerender(),
    flush: (render: () => unknown) => primary.flush(render),
    reset: () => { active = primary; primary.reset() },
    makeRunner,
    withRunner<T>(runner: ReturnType<typeof makeRunner>, fn: () => T): T {
      const prev = active
      active = runner
      try {
        return fn()
      } finally {
        active = prev
      }
    },
  }
})

vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useState: hooks.useState,
  useRef: hooks.useRef,
  useMemo: hooks.useMemo,
  useCallback: hooks.useCallback,
  useEffect: hooks.useEffect,
  useLayoutEffect: hooks.useLayoutEffect,
}))

vi.mock('react-dom', () => ({
  createPortal: (node: React.ReactNode) => node,
}))

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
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
  Tag: () => null,
  Toast: () => null,
  writeClipboard: vi.fn(),
}))

vi.mock('../src/client/CommitGraph.tsx', () => ({
  CommitGraph: () => null,
}))

vi.mock('../src/client/CheckoutPrModal.tsx', () => ({
  PrCheckoutGlyph: () => null,
}))

function findAll(node: unknown, pred: (el: React.ReactElement<Record<string, unknown>>) => boolean): Array<React.ReactElement<Record<string, unknown>>> {
  const out: Array<React.ReactElement<Record<string, unknown>>> = []
  const walk = (cur: unknown): void => {
    if (cur === null || cur === undefined || typeof cur === 'boolean' || typeof cur === 'string' || typeof cur === 'number') return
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

const t: PropsLocale<'git-worktree'>['t'] = (key => (zh as Record<string, string>)[String(key)] ?? String(key)) as PropsLocale<'git-worktree'>['t']

function makeProps(overrides: Partial<BranchMenuProps> = {}): BranchMenuProps {
  const anchorEl = {
    getBoundingClientRect: () => ({ left: 40, top: 600, right: 160, bottom: 628, width: 120, height: 28 }),
    contains: () => false,
    closest: () => null,
  } as unknown as HTMLButtonElement
  return {
    open: true,
    repoPath: '/repo',
    anchorRef: { current: anchorEl },
    rows: [
      { kind: 'local', name: 'main' },
      { kind: 'local', name: 'feat/demo' },
      { kind: 'worktree', name: 'wt-1', path: '/wt/wt-1' },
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
    busy: false,
    onFetch: vi.fn(),
    fetchBusy: false,
    onUpdate: vi.fn(),
    onPush: vi.fn(),
    hasRemotes: false,
    updateBusy: false,
    onClose: vi.fn(),
    t,
    ...overrides,
  }
}

describe('BranchMenu trailing more button & Windows sandbox notice', () => {
  const storage = new Map<string, string>()

  beforeEach(() => {
    storage.clear()
    resetSandboxNoticeDismissedForTest()
    vi.stubGlobal('React', React)
    vi.stubGlobal('window', {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      requestAnimationFrame: vi.fn(() => 1),
      cancelAnimationFrame: vi.fn(),
    })
    vi.stubGlobal('document', {
      body: {},
      documentElement: {},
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
    resetSandboxNoticeDismissedForTest()
    vi.unstubAllGlobals()
  })

  it('shows the Windows sandbox notice only when restricted and persists dismissal', () => {
    const props = makeProps({ sandboxGitWriteRestricted: true })
    const tree = hooks.flush(() => BranchMenu(props))
    const notices = findAll(tree, el => el.props['data-sandbox-notice'] === true)
    expect(notices).toHaveLength(1)
    expect(textOf(notices[0])).toContain('Windows 沙箱模式')

    const closeBtn = findAll(notices[0], el => el.type === 'button')[0]
    expect(closeBtn).toBeDefined()
    ;(closeBtn!.props.onClick as () => void)()

    const afterDismiss = hooks.flush(() => BranchMenu(props))
    expect(findAll(afterDismiss, el => el.props['data-sandbox-notice'] === true)).toHaveLength(0)
    expect(storage.get(WIN_SANDBOX_NOTICE_DISMISSED_KEY)).toBe('1')

    // Remounting reads persisted dismissal from localStorage.
    hooks.reset()
    const remounted = hooks.flush(() => BranchMenu(props))
    expect(findAll(remounted, el => el.props['data-sandbox-notice'] === true)).toHaveLength(0)
  })

  it('omits the Windows sandbox notice when not restricted', () => {
    const props = makeProps({ sandboxGitWriteRestricted: false })
    const tree = hooks.flush(() => BranchMenu(props))
    expect(findAll(tree, el => el.props['data-sandbox-notice'] === true)).toHaveLength(0)
  })

  it('syncs Windows sandbox notice dismissal immediately across mounted instances in the same window', () => {
    const runnerB = hooks.makeRunner()
    const propsA = makeProps({ sandboxGitWriteRestricted: true })
    const propsB = makeProps({ repoPath: '/other-repo', sandboxGitWriteRestricted: true })

    // Both instances initially show the sandbox notice
    const treeA = hooks.flush(() => BranchMenu(propsA))
    expect(findAll(treeA, el => el.props['data-sandbox-notice'] === true)).toHaveLength(1)
    const treeB = hooks.withRunner(runnerB, () => runnerB.flush(() => BranchMenu(propsB)))
    expect(findAll(treeB, el => el.props['data-sandbox-notice'] === true)).toHaveLength(1)

    // Dismissing in instance A notifies instance B immediately
    const noticeA = findAll(treeA, el => el.props['data-sandbox-notice'] === true)[0]!
    const closeBtnA = findAll(noticeA, el => el.type === 'button')[0]!
    ;(closeBtnA.props.onClick as () => void)()

    const treeAAfter = hooks.flush(() => BranchMenu(propsA))
    expect(findAll(treeAAfter, el => el.props['data-sandbox-notice'] === true)).toHaveLength(0)

    // Instance B was marked dirty by the synchronous module listener and hides the notice on flush
    const treeBAfter = hooks.withRunner(runnerB, () => runnerB.flush(() => BranchMenu(propsB)))
    expect(findAll(treeBAfter, el => el.props['data-sandbox-notice'] === true)).toHaveLength(0)

    runnerB.reset()
  })

  it('renders a sibling trailing more button per row and toggles the shared context menu', () => {
    const props = makeProps({ canWorktree: true })
    const tree = hooks.flush(() => BranchMenu(props))

    const moreButtons = findAll(tree, el => el.type === 'button' && typeof el.props['data-branch-more'] === 'string')
    expect(moreButtons.map(b => b.props['data-branch-more'])).toEqual(['feat/demo', 'main', 'wt-1'])

    // Verify no menuitem button wraps a nested button.
    const rowButtons = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem' && typeof el.props['data-branch'] === 'string')
    for (const rowBtn of rowButtons) {
      const nestedButtons = findAll(rowBtn.props.children, el => el.type === 'button')
      expect(nestedButtons).toHaveLength(0)
    }

    const featMore = moreButtons.find(b => b.props['data-branch-more'] === 'feat/demo')!
    const clickEvent = {
      stopPropagation: vi.fn(),
      currentTarget: {
        getBoundingClientRect: () => ({ left: 260, top: 320, right: 284, bottom: 344, width: 24, height: 24 }),
      },
    }
    ;(featMore.props.onClick as (ev: typeof clickEvent) => void)(clickEvent)
    expect(clickEvent.stopPropagation).toHaveBeenCalledTimes(1)

    const opened = hooks.flush(() => BranchMenu(props))
    const ctxMenus = findAll(opened, el => el.props.role === 'menu' && el.props['aria-label'] === 'feat/demo')
    expect(ctxMenus).toHaveLength(1)
    const itemLabels = findAll(ctxMenus[0], el => el.type === 'button' && el.props.role === 'menuitem').map(textOf)
    expect(itemLabels).toEqual([
      zh.ctxCheckout,
      zh.ctxCreate,
      zh.ctxWorktree,
      zh.ctxPush,
      zh.ctxFavorite,
      zh.ctxCopyName,
      zh.ctxSendToChat,
      zh.ctxRename,
      zh.ctxDelete,
    ])
    // Semantic groups are separated by dividers and destructive Delete sits last.
    const separators = findAll(ctxMenus[0], el => el.props.role === 'separator')
    expect(separators).toHaveLength(4)

    // Clicking the same row's more button again closes the menu.
    const featMoreAgain = findAll(opened, el => el.type === 'button' && el.props['data-branch-more'] === 'feat/demo')[0]!
    ;(featMoreAgain.props.onClick as (ev: typeof clickEvent) => void)(clickEvent)
    const closed = hooks.flush(() => BranchMenu(props))
    expect(findAll(closed, el => el.props.role === 'menu' && el.props['aria-label'] === 'feat/demo')).toHaveLength(0)
  })

  it('merges New branch and checkout toggle into the create flyout with checkout checked by default', () => {
    const onCreate = vi.fn()
    const props = makeProps({ onCreate })
    const tree = hooks.flush(() => BranchMenu(props))
    const featMore = findAll(tree, el => el.type === 'button' && el.props['data-branch-more'] === 'feat/demo')[0]!
    ;(featMore.props.onClick as (ev: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ left: 260, top: 320, right: 284, bottom: 344, width: 24, height: 24 }) },
    })

    const opened = hooks.flush(() => BranchMenu(props))
    const ctxMenu = findAll(opened, el => el.props.role === 'menu' && el.props['aria-label'] === 'feat/demo')[0]!
    const createBtn = findAll(ctxMenu, el => el.type === 'button' && textOf(el) === zh.ctxCreate)[0]!
    ;(createBtn.props.onClick as () => void)()

    let dialogTree = hooks.flush(() => BranchMenu(props))
    const createDialog = () => findAll(dialogTree, el => el.props.role === 'dialog')[0]!
    const nameInput = findAll(createDialog(), el => el.type === 'input' && el.props.type === 'text')[0]!
    ;(nameInput.props.onChange as (ev: { target: { value: string } }) => void)({ target: { value: 'feat/next' } })
    dialogTree = hooks.flush(() => BranchMenu(props))

    // Checkout checkbox defaults to true and primary button shows "新建并检出".
    let checkbox = findAll(createDialog(), el => el.props.label === zh.createCheckoutLabel)[0]!
    expect(checkbox.props.checked).toBe(true)
    expect(findAll(createDialog(), el => el.type === 'button').map(textOf)).toContain(zh.createCheckoutConfirm)

    // Unchecking switches confirm label to "新建" and passes checkout=false.
    ;(checkbox.props.onChange as (checked: boolean) => void)(false)
    dialogTree = hooks.flush(() => BranchMenu(props))
    checkbox = findAll(createDialog(), el => el.props.label === zh.createCheckoutLabel)[0]!
    expect(checkbox.props.checked).toBe(false)
    const submitBtn = findAll(createDialog(), el => el.type === 'button' && textOf(el) === zh.createBranchConfirm)[0]!
    ;(submitBtn.props.onClick as () => void)()
    expect(onCreate).toHaveBeenCalledWith('feat/next', 'feat/demo', false, expect.any(Function))
  })

  it('routes unified Create worktree verb to onWorktree for non-current branch and onCutWorktree for current branch', () => {
    const onWorktree = vi.fn()
    const onCutWorktree = vi.fn()
    const props = makeProps({ canWorktree: true, onWorktree, onCutWorktree })

    let tree = hooks.flush(() => BranchMenu(props))
    const featMore = findAll(tree, el => el.type === 'button' && el.props['data-branch-more'] === 'feat/demo')[0]!
    ;(featMore.props.onClick as (ev: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ left: 260, top: 320, right: 284, bottom: 344, width: 24, height: 24 }) },
    })
    tree = hooks.flush(() => BranchMenu(props))
    const featMenu = findAll(tree, el => el.props.role === 'menu' && el.props['aria-label'] === 'feat/demo')[0]!
    const featWtBtn = findAll(featMenu, el => el.type === 'button' && textOf(el) === zh.ctxWorktree)[0]!
    ;(featWtBtn.props.onClick as () => void)()
    expect(onWorktree).toHaveBeenCalledWith('feat/demo')

    tree = hooks.flush(() => BranchMenu(props))
    const mainMore = findAll(tree, el => el.type === 'button' && el.props['data-branch-more'] === 'main')[0]!
    ;(mainMore.props.onClick as (ev: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ left: 260, top: 300, right: 284, bottom: 324, width: 24, height: 24 }) },
    })
    tree = hooks.flush(() => BranchMenu(props))
    const mainMenu = findAll(tree, el => el.props.role === 'menu' && el.props['aria-label'] === 'main')[0]!
    const mainWtBtn = findAll(mainMenu, el => el.type === 'button' && textOf(el) === zh.ctxWorktree)[0]!
    ;(mainWtBtn.props.onClick as () => void)()
    expect(onCutWorktree).toHaveBeenCalledWith('main')
  })

  it('hides worktree creation verb in the more-button menu when the session has already started', () => {
    const props = makeProps({ canWorktree: false })
    const tree = hooks.flush(() => BranchMenu(props))
    const featMore = findAll(tree, el => el.type === 'button' && el.props['data-branch-more'] === 'feat/demo')[0]!
    ;(featMore.props.onClick as (ev: unknown) => void)({
      stopPropagation: vi.fn(),
      currentTarget: {
        getBoundingClientRect: () => ({ left: 260, top: 320, right: 284, bottom: 344, width: 24, height: 24 }),
      },
    })
    const opened = hooks.flush(() => BranchMenu(props))
    const ctxMenu = findAll(opened, el => el.props.role === 'menu' && el.props['aria-label'] === 'feat/demo')[0]!
    const itemLabels = findAll(ctxMenu, el => el.type === 'button' && el.props.role === 'menuitem').map(textOf)
    expect(itemLabels).toContain(zh.ctxCheckout)
    expect(itemLabels).not.toContain(zh.ctxWorktree)
  })

  it('renders a minimal running status dot only on worktree rows with an active session', () => {
    const props = makeProps({
      canAdopt: true,
      rows: [
        { name: 'main', kind: 'local' },
        { name: 'wt/busy', kind: 'worktree', path: '/repo/.dsh/gitworktree/wt-busy' },
        { name: 'wt/idle', kind: 'worktree', path: '/repo/.dsh/gitworktree/wt-idle' },
      ],
      worktreeRemovalBlocked: (path) => path === '/repo/.dsh/gitworktree/wt-busy',
    })
    const tree = hooks.flush(() => BranchMenu(props))
    const busyRow = findAll(tree, el => el.type === 'button' && el.props['data-branch'] === 'wt/busy')[0]!
    const idleRow = findAll(tree, el => el.type === 'button' && el.props['data-branch'] === 'wt/idle')[0]!
    expect(findAll(busyRow, el => el.props['data-worktree-running'] === 'true')).toHaveLength(1)
    expect(findAll(idleRow, el => el.props['data-worktree-running'] === 'true')).toHaveLength(0)
  })
})
