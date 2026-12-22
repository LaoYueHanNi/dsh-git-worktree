import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { en, zh, type GitWorktreeKey } from '../src/client/locales.ts'
import { buildSmartCheckoutAgentPrompt, buildUpdateAgentPrompt } from '../src/client/update-prompt.ts'
import type { BranchMenuProps } from '../src/client/BranchMenu.tsx'

const hooks = vi.hoisted(() => {
  type Slot = { value?: unknown; deps?: readonly unknown[] | undefined; cleanup?: (() => void) | undefined }
  let slots: Slot[] = []
  let cursor = 0
  let dirty = true
  let effects: Array<() => void> = []
  let output: unknown
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
    a !== undefined && b !== undefined && a.length === b.length && a.every((value, i) => Object.is(value, b[i]))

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
})

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  ...hooks,
}))
vi.mock('react-dom', () => ({ createPortal: (node: unknown) => node }))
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
  IconCloseOutlineRegular: 'svg',
  Modal: 'modal',
  Tag: 'span',
  Toast: 'span',
  writeClipboard: vi.fn(async () => true),
}))
vi.mock('../src/client/CommitGraph.tsx', () => ({ CommitGraph: () => null }))
vi.mock('../src/client/CheckoutPrModal.tsx', () => ({ PrCheckoutGlyph: () => null }))

const { BranchMenu } = await import('../src/client/BranchMenu.tsx')
const { SmartCheckoutModal } = await import('../src/client/SmartCheckoutModal.tsx')
const { CompactCheckbox, UpdateSyncModal } = await import('../src/client/UpdateSyncModal.tsx')

function makeTranslator(dict: Record<GitWorktreeKey, string>): PropsLocale<'git-worktree'>['t'] {
  return ((key: GitWorktreeKey, params?: Record<string, string | number>) => {
    let text = dict[key]
    if (params !== undefined) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replaceAll(`{${k}}`, String(v))
      }
    }
    return text
  }) as PropsLocale<'git-worktree'>['t']
}

const tZh = makeTranslator(zh)
const tEn = makeTranslator(en)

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

describe('Smart Checkout & Branch Integration Agent prompts', () => {
  it('builds localized Smart Checkout dirty prompts including blocking files', () => {
    const promptZh = buildSmartCheckoutAgentPrompt({
      kind: 'dirty',
      currentBranch: 'main',
      targetBranch: 'feat/pay',
      dirty: 2,
      blockedFiles: ['src/pay.ts', 'README.md'],
    }, 'E:/repo', tZh)
    expect(promptZh).toContain('main → feat/pay')
    expect(promptZh).toContain('src/pay.ts')
    expect(promptZh).toContain('README.md')
    expect(promptZh).toContain('2 处未提交改动')

    const promptEn = buildSmartCheckoutAgentPrompt({
      kind: 'dirty',
      currentBranch: 'main',
      targetBranch: 'feat/pay',
      dirty: 1,
    }, '/repo', tEn)
    expect(promptEn).toContain('main → feat/pay')
    expect(promptEn).toContain('feat/pay')
  })

  it('builds specialized update prompts for integrate conflict/dirty and checkout stash_conflict', () => {
    const integrateConflict = buildUpdateAgentPrompt({
      kind: 'conflict',
      source: 'integrate',
      operation: 'merge',
      branch: 'main',
      upstream: 'feat/login',
      ahead: 1,
      behind: 2,
      dirty: 1,
      conflictedFiles: ['src/auth.ts'],
    }, '/repo', tZh)
    expect(integrateConflict).toContain('分支间 Git 合并冲突')
    expect(integrateConflict).toContain('当前分支 main ← 目标分支 feat/login')
    expect(integrateConflict).toContain('src/auth.ts')
    expect(integrateConflict).toContain('git commit')

    const integrateDirty = buildUpdateAgentPrompt({
      kind: 'dirty',
      source: 'integrate',
      operation: 'rebase',
      branch: 'feat/login',
      upstream: 'main',
      ahead: 2,
      behind: 1,
      dirty: 3,
    }, '/repo', tZh)
    expect(integrateDirty).toContain('分支间变基')
    expect(integrateDirty).toContain('3 处未提交改动')

    const checkoutStash = buildUpdateAgentPrompt({
      kind: 'stash_conflict',
      source: 'checkout',
      branch: 'feat/pay',
      upstream: 'main',
      ahead: 0,
      behind: 0,
      dirty: 1,
      conflictedFiles: ['src/pay.ts'],
    }, '/repo', tZh)
    expect(checkoutStash).toContain('Smart Checkout')
    expect(checkoutStash).toContain('main → feat/pay')
    expect(checkoutStash).toContain('src/pay.ts')
  })
})

describe('BranchMenu integration actions & modal components', () => {
  beforeEach(() => {
    hooks.reset()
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
  })

  it('shows Merge/Rebase group on non-current local and remote rows with full remote ref and hides on current/worktree rows', () => {
    const onIntegrate = vi.fn()
    const anchorEl = {
      getBoundingClientRect: () => ({ left: 40, top: 600, right: 160, bottom: 628, width: 120, height: 28 }),
      contains: () => false,
      closest: () => null,
    } as unknown as HTMLButtonElement
    const props: BranchMenuProps = {
      open: true,
      repoPath: '/repo',
      anchorRef: { current: anchorEl },
      rows: [
        { kind: 'local', name: 'main' },
        { kind: 'local', name: 'feat/demo' },
        { kind: 'remote', name: 'origin/release' },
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
      onIntegrate,
      busy: false,
      onFetch: vi.fn(),
      fetchBusy: false,
      onUpdate: vi.fn(),
      onPush: vi.fn(),
      hasRemotes: true,
      updateBusy: false,
      onClose: vi.fn(),
      t: tZh,
    }

    const render = () => hooks.flush(() => BranchMenu(props))
    let tree = render()

    const openMenuFor = (rowName: string) => {
      const moreButtons = findAll(tree, el => el.type === 'button' && typeof el.props['data-branch-more'] === 'string')
      const btn = moreButtons.find(b => b.props['data-branch-more'] === rowName)
      expect(btn).toBeDefined()
      ;(btn!.props.onClick as (e: unknown) => void)({
        stopPropagation: vi.fn(),
        currentTarget: { getBoundingClientRect: () => ({ left: 200, right: 224, top: 300, bottom: 324 }) },
      })
      tree = render()
    }

    // Open context menu on local non-current branch `feat/demo`.
    openMenuFor('feat/demo')
    const menuItems = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem')
    const labels = menuItems.map(el => textOf(el))
    expect(labels).toContain(zh.ctxMergeIntoCurrent)
    expect(labels).toContain(zh.ctxRebaseOntoBranch)
    const mergeBtn = menuItems.find(el => textOf(el) === zh.ctxMergeIntoCurrent)!
    const rebaseBtn = menuItems.find(el => textOf(el) === zh.ctxRebaseOntoBranch)!
    expect(mergeBtn.props.title).toBe('将 feat/demo 合并到 main')
    expect(rebaseBtn.props.title).toBe('将 main 变基到 feat/demo')
    ;(mergeBtn.props.onClick as () => void)()
    tree = render()
    expect(onIntegrate).toHaveBeenCalledWith('feat/demo', 'merge')

    // Remote row strips `origin/` in display under single remote, but must pass `origin/release` to onIntegrate.
    openMenuFor('release')
    const remoteMenuItems = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem')
    const remoteRebaseBtn = remoteMenuItems.find(el => textOf(el) === zh.ctxRebaseOntoBranch)!
    expect(remoteRebaseBtn.props.title).toBe('将 main 变基到 origin/release')
    ;(remoteRebaseBtn.props.onClick as () => void)()
    tree = render()
    expect(onIntegrate).toHaveBeenCalledWith('origin/release', 'rebase')

    // Current branch and worktree rows must NOT show integrate verbs.
    openMenuFor('main')
    const mainLabels = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem').map(textOf)
    expect(mainLabels).not.toContain(zh.ctxMergeIntoCurrent)
    expect(mainLabels).not.toContain(zh.ctxRebaseOntoBranch)

    openMenuFor('wt-1')
    const wtLabels = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem').map(textOf)
    expect(wtLabels).not.toContain(zh.ctxMergeIntoCurrent)
    expect(wtLabels).not.toContain(zh.ctxRebaseOntoBranch)
  })

  it('SmartCheckoutModal runs smart checkout by default, supports Agent handoff, and gates force checkout behind acknowledgement', () => {
    const onExecute = vi.fn()
    const onHandoffAgent = vi.fn()
    const render = () => hooks.flush(() => SmartCheckoutModal({
      cwd: '/repo',
      repoName: 'demo',
      details: {
        kind: 'dirty',
        currentBranch: 'main',
        targetBranch: 'feat/next',
        dirty: 2,
        blockedFiles: ['src/a.ts', 'src/b.ts'],
      },
      error: null,
      busy: false,
      t: tZh,
      onExecute,
      onHandoffAgent,
      onClose: vi.fn(),
    }))
    let tree = render()

    expect(textOf(tree)).toContain('src/a.ts, src/b.ts')

    // Primary button defaults to Smart Checkout.
    const smartBtn = findAll(tree, el => el.type === 'button' && textOf(el) === zh['smartCheckoutModal.submitSmart'])[0]
    expect(smartBtn).toBeDefined()
    ;(smartBtn!.props.onClick as () => void)()
    expect(onExecute).toHaveBeenCalledWith('smart')

    // Switch radio to Agent handoff.
    const agentRadio = findAll(tree, el => el.type === 'input' && el.props.value === 'agent')[0]
    expect(agentRadio).toBeDefined()
    ;(agentRadio!.props.onChange as () => void)()
    tree = render()
    const handoffBtn = findAll(tree, el => el.type === 'button' && textOf(el) === zh['smartCheckoutModal.submitAgent'])[0]
    expect(handoffBtn).toBeDefined()
    ;(handoffBtn!.props.onClick as () => void)()
    expect(onHandoffAgent).toHaveBeenCalledTimes(1)
    expect(onHandoffAgent.mock.calls[0]?.[0]).toContain('main → feat/next')

    // Expand danger disclosure: force button stays disabled until ack checkbox is checked.
    const dangerToggle = findAll(tree, el => el.type === 'button' && textOf(el).includes(zh['smartCheckoutModal.dangerToggle']))[0]
    ;(dangerToggle!.props.onClick as () => void)()
    tree = render()
    const forceBtnDisabled = findAll(tree, el => el.type === 'button' && textOf(el) === zh['smartCheckoutModal.forceConfirm'])[0]
    expect(forceBtnDisabled?.props.disabled).toBe(true)

    const ackCheckbox = findAll(tree, el => el.type === CompactCheckbox)[0]
    expect(ackCheckbox).toBeDefined()
    ;(ackCheckbox!.props.onChange as (next: boolean) => void)(true)
    tree = render()
    const forceBtnEnabled = findAll(tree, el => el.type === 'button' && textOf(el) === zh['smartCheckoutModal.forceConfirm'])[0]
    expect(forceBtnEnabled?.props.disabled).toBe(false)
    ;(forceBtnEnabled!.props.onClick as () => void)()
    expect(onExecute).toHaveBeenCalledWith('force')
  })

  it('UpdateSyncModal adapts dirty view for branch integration without showing reset --hard', () => {
    const onExecute = vi.fn()
    const tree = hooks.flush(() => UpdateSyncModal({
      cwd: '/repo',
      repoName: 'demo',
      details: {
        kind: 'dirty',
        source: 'integrate',
        operation: 'rebase',
        branch: 'feat/work',
        upstream: 'main',
        ahead: 1,
        behind: 2,
        dirty: 1,
      },
      error: null,
      busy: false,
      t: tZh,
      onExecute,
      onResolveFiles: vi.fn(),
      onContinue: vi.fn(),
      onAbort: vi.fn(),
      onHandoffAgent: vi.fn(),
      onClose: vi.fn(),
    }))

    const fullText = textOf(tree)
    expect(fullText).toContain(zh['updateModal.titleIntegrateRebase'])
    expect(fullText).toContain(zh['updateModal.optionDirtyIntegrateRebase'])
    expect(fullText).not.toContain('reset --hard')

    const submitBtn = findAll(tree, el => el.type === 'button' && textOf(el) === zh['updateModal.submitDirtyIntegrateRebase'])[0]
    expect(submitBtn).toBeDefined()
    ;(submitBtn!.props.onClick as () => void)()
    expect(onExecute).toHaveBeenCalledWith('rebase', true)
  })
})
