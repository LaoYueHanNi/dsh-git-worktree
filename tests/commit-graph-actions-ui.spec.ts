import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { parseCommitDecorations } from '../src/history.ts'
import { en, zh, type GitWorktreeKey } from '../src/client/locales.ts'
import { buildUpdateAgentPrompt } from '../src/client/update-prompt.ts'
import type { HistoryCommit } from '../src/wire.ts'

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
    async flush(render: () => unknown) {
      for (let i = 0; i < 12; i++) {
        if (dirty) {
          dirty = false
          cursor = 0
          effects = []
          output = render()
          for (const run of effects) run()
        }
        await Promise.resolve()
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
vi.mock('../src/client/api.ts', () => ({
  fetchHistory: vi.fn(),
  fetchAuthors: vi.fn(),
  fetchCommit: vi.fn(),
}))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  IconBranchOutlineRegular: 'svg',
  IconCheckOutlineRegular: 'svg',
  IconCloseOutlineRegular: 'svg',
  IconCopyOutlineRegular: 'svg',
  IconPanelLeftOutlineRegular: 'svg',
  IconProjectAddOutlineRegular: 'svg',
  IconRefreshOutlineRegular: 'svg',
  Modal: 'modal',
  writeClipboard: vi.fn(async () => true),
}))

const { fetchAuthors, fetchCommit, fetchHistory } = await import('../src/client/api.ts')
const { CommitGraph } = await import('../src/client/CommitGraph.tsx')
const { CommitResetModal } = await import('../src/client/CommitResetModal.tsx')
const { CreateTagModal } = await import('../src/client/CreateTagModal.tsx')
const { CompactCheckbox } = await import('../src/client/UpdateSyncModal.tsx')
const { resetAuthorCache } = await import('../src/client/author-cache.ts')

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
      if (typeof cur.type === 'function' && (cur.type as { name?: string }).name === 'RefBadges') {
        walk((cur.type as (props: Record<string, unknown>) => unknown)(cur.props))
      } else {
        walk(cur.props.children)
      }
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

describe('parseCommitDecorations & commit conflict prompts', () => {
  it('parses full decorations in stable order and ignores remote HEAD and stash refs', () => {
    const parsed = parseCommitDecorations(
      'HEAD -> refs/heads/main, refs/remotes/origin/main, refs/remotes/origin/HEAD, tag: refs/tags/v1.0.0, refs/heads/feat/ui, refs/stash',
    )
    expect(parsed).toEqual([
      { kind: 'head', name: 'main' },
      { kind: 'local', name: 'feat/ui' },
      { kind: 'tag', name: 'v1.0.0' },
      { kind: 'remote', name: 'origin/main' },
    ])
    expect(parseCommitDecorations('HEAD')).toEqual([{ kind: 'head', name: 'HEAD' }])
  })

  it('builds cherry-pick and revert conflict prompts with matching continue commands', () => {
    const cpPrompt = buildUpdateAgentPrompt({
      kind: 'conflict',
      source: 'commit',
      operation: 'cherry-pick',
      branch: 'main',
      upstream: 'abc1234',
      ahead: 0,
      behind: 0,
      dirty: 1,
      conflictedFiles: ['src/index.ts'],
    }, '/repo', tZh)
    expect(cpPrompt).toContain('拣选')
    expect(cpPrompt).toContain('abc1234')
    expect(cpPrompt).toContain('git cherry-pick --continue')

    const rvPrompt = buildUpdateAgentPrompt({
      kind: 'conflict',
      source: 'commit',
      operation: 'revert',
      branch: 'main',
      upstream: 'def5678',
      ahead: 0,
      behind: 0,
      dirty: 1,
      conflictedFiles: ['src/index.ts'],
    }, '/repo', tEn)
    expect(rvPrompt).toContain('Revert')
    expect(rvPrompt).toContain('git revert --continue')
  })
})

describe('CommitGraph Wave 3 UI (Ref badges, All branches toggle, commit context actions, modals)', () => {
  const headOid = '1'.repeat(40)
  const parentOid = '2'.repeat(40)
  const commits: HistoryCommit[] = [
    {
      oid: headOid,
      parents: [parentOid],
      author: 'Alice',
      date: '2026-12-25T10:00:00Z',
      subject: 'Latest commit',
      refs: [
        { kind: 'head', name: 'main' },
        { kind: 'local', name: 'release/1.0' },
        { kind: 'tag', name: 'v1.0.0' },
        { kind: 'remote', name: 'origin/main' },
      ],
    },
    {
      oid: parentOid,
      parents: [],
      author: 'Bob',
      date: '2026-12-24T10:00:00Z',
      subject: 'Parent commit',
    },
  ]

  beforeEach(() => {
    hooks.reset()
    resetAuthorCache()
    vi.clearAllMocks()
    vi.stubGlobal('React', React)
    vi.stubGlobal('window', {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    vi.stubGlobal('document', {
      body: {},
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    vi.mocked(fetchHistory).mockResolvedValue({ ok: true, tip: headOid, commits, next: null })
    vi.mocked(fetchAuthors).mockResolvedValue({ ok: true, tip: headOid, authors: ['Alice', 'Bob'] })
    vi.mocked(fetchCommit).mockResolvedValue({
      ok: true,
      ...commits[0]!,
      body: '',
      files: 1,
      firstFile: 'a.ts',
      added: 1,
      removed: 0,
      binaryFiles: 0,
    })
  })

  it('renders ref badges with overflow pill, toggles all-branches mode, and splits HEAD vs non-HEAD commit menu actions', async () => {
    const onCherryPickCommit = vi.fn()
    const onRevertCommit = vi.fn()
    const onResetCommit = vi.fn()
    const onUndoCommit = vi.fn()
    const onCreateTag = vi.fn()
    const escapeRef = { current: null }

    const render = () => hooks.flush(() => CommitGraph({
      repoPath: '/repo',
      branchRef: 'refs/heads/main',
      branch: 'main',
      onCherryPickCommit,
      onRevertCommit,
      onResetCommit,
      onUndoCommit,
      onCreateTag,
      onClose: vi.fn(),
      escapeRef,
      t: tZh,
    }))

    let tree = await render()

    // Ref badges: 3 visible + "+1" overflow pill for 4 refs on head commit.
    const refHost = findAll(tree, el => el.props['data-ref-badges'] === '')[0]
    expect(refHost).toBeDefined()
    expect(textOf(refHost)).toContain('main')
    expect(textOf(refHost)).toContain('release/1.0')
    expect(textOf(refHost)).toContain('v1.0.0')
    expect(textOf(refHost)).toContain('+1')

    // Toggle "All branches" button -> refetches history & authors with `all: true`.
    const allBtn = findAll(tree, el => el.type === 'button' && textOf(el) === zh.graphAllBranches)[0]
    expect(allBtn).toBeDefined()
    ;(allBtn!.props.onClick as () => void)()
    tree = await render()
    expect(vi.mocked(fetchHistory)).toHaveBeenLastCalledWith(
      expect.objectContaining({ repoPath: '/repo', all: true }),
      expect.any(AbortSignal),
    )
    expect(vi.mocked(fetchAuthors)).toHaveBeenLastCalledWith(
      expect.objectContaining({ repoPath: '/repo', all: true }),
      expect.any(AbortSignal),
    )

    // Right-click HEAD commit -> shows Undo Commit & New Tag, hides Cherry-Pick & Reset.
    const headRow = findAll(tree, el => el.type === 'button' && el.props['data-oid'] === headOid)[0]!
    ;(headRow.props.onContextMenu as (e: unknown) => void)({ preventDefault: vi.fn(), stopPropagation: vi.fn(), clientX: 200, clientY: 200 })
    tree = await render()
    const headItems = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem')
    const headLabels = headItems.map(textOf)
    expect(headLabels).toContain(zh.graphUndoCommit)
    expect(headLabels).toContain(zh.graphCreateTag)
    expect(headLabels).toContain(zh.graphRevertCommit)
    expect(headLabels).not.toContain(zh.graphCherryPick)
    expect(headLabels).not.toContain(zh.graphResetCurrentHere)
    ;(headItems.find(el => textOf(el) === zh.graphUndoCommit)!.props.onClick as () => void)()
    expect(onUndoCommit).toHaveBeenCalledWith(parentOid)

    // Right-click non-HEAD commit -> shows Cherry-Pick, Revert, Reset, New Tag, hides Undo Commit.
    const parentRow = findAll(tree, el => el.type === 'button' && el.props['data-oid'] === parentOid)[0]!
    ;(parentRow.props.onContextMenu as (e: unknown) => void)({ preventDefault: vi.fn(), stopPropagation: vi.fn(), clientX: 200, clientY: 240 })
    tree = await render()
    const parentItems = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem')
    const parentLabels = parentItems.map(textOf)
    expect(parentLabels).toContain(zh.graphCherryPick)
    expect(parentLabels).toContain(zh.graphRevertCommit)
    expect(parentLabels).toContain(zh.graphResetCurrentHere)
    expect(parentLabels).toContain(zh.graphCreateTag)
    expect(parentLabels).not.toContain(zh.graphUndoCommit)
    expect(findAll(tree, el => el.props.role === 'separator').length).toBeGreaterThanOrEqual(2)
    ;(parentItems.find(el => textOf(el) === zh.graphCherryPick)!.props.onClick as () => void)()
    expect(onCherryPickCommit).toHaveBeenCalledWith(parentOid)
  })

  it('CommitResetModal defaults to mixed and requires explicit acknowledgement for hard reset', async () => {
    const onConfirm = vi.fn()
    const render = () => hooks.flush(() => CommitResetModal({
      repoName: 'demo',
      currentBranch: 'main',
      oid: parentOid,
      subject: 'Parent commit',
      error: null,
      busy: false,
      t: tZh,
      onConfirm,
      onClose: vi.fn(),
    }))
    let tree = await render()

    const defaultBtn = findAll(tree, el => el.type === 'button' && textOf(el) === zh['resetModal.confirm'])[0]!
    ;(defaultBtn.props.onClick as () => void)()
    expect(onConfirm).toHaveBeenCalledWith('mixed')

    const hardRadio = findAll(tree, el => el.type === 'input' && el.props.value === 'hard')[0]!
    ;(hardRadio.props.onChange as () => void)()
    tree = await render()

    const hardBtnDisabled = findAll(tree, el => el.type === 'button' && textOf(el) === zh['resetModal.confirmHard'])[0]!
    expect(hardBtnDisabled.props.disabled).toBe(true)

    const ack = findAll(tree, el => el.type === CompactCheckbox)[0]!
    ;(ack.props.onChange as (v: boolean) => void)(true)
    tree = await render()

    const hardBtnEnabled = findAll(tree, el => el.type === 'button' && textOf(el) === zh['resetModal.confirmHard'])[0]!
    expect(hardBtnEnabled.props.disabled).toBe(false)
    ;(hardBtnEnabled.props.onClick as () => void)()
    expect(onConfirm).toHaveBeenCalledWith('hard')
  })

  it('CreateTagModal validates tag names and submits lightweight or annotated tags', async () => {
    const onConfirm = vi.fn()
    const render = () => hooks.flush(() => CreateTagModal({
      repoName: 'demo',
      oid: headOid,
      subject: 'Latest commit',
      error: null,
      busy: false,
      t: tZh,
      onConfirm,
      onClose: vi.fn(),
    }))
    let tree = await render()

    const submitBefore = findAll(tree, el => el.type === 'button' && textOf(el) === zh['tagModal.confirm'])[0]!
    expect(submitBefore.props.disabled).toBe(true)

    const nameInput = findAll(tree, el => el.type === 'input' && el.props.id === 'dsh-tag-name-input')[0]!
    ;(nameInput.props.onChange as (e: unknown) => void)({ target: { value: 'bad name' } })
    tree = await render()
    expect(textOf(tree)).toContain(zh['tagModal.nameBad'])

    const nameInput2 = findAll(tree, el => el.type === 'input' && el.props.id === 'dsh-tag-name-input')[0]!
    ;(nameInput2.props.onChange as (e: unknown) => void)({ target: { value: 'v2.0.0' } })
    const msgInput = findAll(tree, el => el.type === 'textarea')[0]!
    ;(msgInput.props.onChange as (e: unknown) => void)({ target: { value: 'Release 2.0' } })
    tree = await render()

    const submitBtn = findAll(tree, el => el.type === 'button' && textOf(el) === zh['tagModal.confirm'])[0]!
    expect(submitBtn.props.disabled).toBe(false)
    ;(submitBtn.props.onClick as () => void)()
    expect(onConfirm).toHaveBeenCalledWith('v2.0.0', 'Release 2.0')
  })

  it('shows Open commit in browser in context menu for supported remotes and hides it when absent or unsafe', async () => {
    const openSpy = vi.fn()
    vi.stubGlobal('window', {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      open: openSpy,
    })

    // 1. Supported GitLab remote -> opens <webBase>/-/commit/<oid> with noopener,noreferrer
    vi.mocked(fetchHistory).mockResolvedValue({
      ok: true,
      tip: headOid,
      commits,
      next: null,
      commitWebTarget: { provider: 'gitlab', webBase: 'https://gitlab.example.com/group/sub/app' },
    })
    const escapeRef = { current: null }
    const render = () => hooks.flush(() => CommitGraph({
      repoPath: '/repo',
      branchRef: 'refs/heads/main',
      branch: 'main',
      onClose: vi.fn(),
      escapeRef,
      t: tZh,
    }))
    let tree = await render()
    const headRow = findAll(tree, el => el.type === 'button' && el.props['data-oid'] === headOid)[0]!
    ;(headRow.props.onContextMenu as (e: unknown) => void)({ preventDefault: vi.fn(), stopPropagation: vi.fn(), clientX: 200, clientY: 200 })
    tree = await render()
    const openItem = findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem' && textOf(el) === zh.graphOpenCommitInBrowser)[0]
    expect(openItem).toBeDefined()
    ;(openItem!.props.onClick as () => void)()
    expect(openSpy).toHaveBeenCalledWith(
      `https://gitlab.example.com/group/sub/app/-/commit/${headOid}`,
      '_blank',
      'noopener,noreferrer',
    )

    // 2. No supported remote -> menu item is hidden
    hooks.reset()
    vi.mocked(fetchHistory).mockResolvedValue({ ok: true, tip: headOid, commits, next: null })
    tree = await render()
    const rowNoRemote = findAll(tree, el => el.type === 'button' && el.props['data-oid'] === headOid)[0]!
    ;(rowNoRemote.props.onContextMenu as (e: unknown) => void)({ preventDefault: vi.fn(), stopPropagation: vi.fn(), clientX: 200, clientY: 200 })
    tree = await render()
    expect(
      findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem' && textOf(el) === zh.graphOpenCommitInBrowser),
    ).toHaveLength(0)

    // 3. Unsafe non-http(s) webBase -> blocked & hidden
    hooks.reset()
    vi.mocked(fetchHistory).mockResolvedValue({
      ok: true,
      tip: headOid,
      commits,
      next: null,
      commitWebTarget: { provider: 'github', webBase: 'javascript:alert(1)' },
    })
    tree = await render()
    const rowUnsafe = findAll(tree, el => el.type === 'button' && el.props['data-oid'] === headOid)[0]!
    ;(rowUnsafe.props.onContextMenu as (e: unknown) => void)({ preventDefault: vi.fn(), stopPropagation: vi.fn(), clientX: 200, clientY: 200 })
    tree = await render()
    expect(
      findAll(tree, el => el.type === 'button' && el.props.role === 'menuitem' && textOf(el) === zh.graphOpenCommitInBrowser),
    ).toHaveLength(0)
  })
})
