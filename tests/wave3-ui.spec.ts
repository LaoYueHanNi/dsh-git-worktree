import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { formatCommitDate } from '../src/client/commit-graph.ts'
import { formatBranchChatRef, formatCommitChatRef, sendReferenceToChat } from '../src/client/composer-insert.ts'
import { emitToast, peekToast, resetToastsForTest, shiftToast } from '../src/client/toast-bus.ts'
import { PushDialog, type PushDialogProps } from '../src/client/PushDialog.tsx'
import { fetchAuthors, fetchCommit, fetchHistory, requestPushPlan, requestPushPreview } from '../src/client/api.ts'
import { CommitGraph } from '../src/client/CommitGraph.tsx'
import { resetAuthorCache } from '../src/client/author-cache.ts'
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'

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
    async flush(render: () => unknown) {
      for (let i = 0; i < 12; i++) {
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
      cursor = 0
      dirty = true
      effects = []
      output = undefined
    },
  }
})

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), ...hooks }))
vi.mock('../src/client/api.ts', () => ({
  fetchHistory: vi.fn(),
  fetchAuthors: vi.fn(),
  fetchCommit: vi.fn(),
  requestPushPlan: vi.fn(),
  requestPushPreview: vi.fn(),
}))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  Checkbox: 'checkbox',
  Menu: 'menu',
  Modal: 'modal',
  Tag: 'tag',
  IconBranchOutlineRegular: 'svg',
  IconChevronDownOutlineRegular: 'svg',
  IconCloseOutlineRegular: 'svg',
  IconCopyOutlineRegular: 'svg',
  IconPanelLeftOutlineRegular: 'svg',
  IconProjectAddOutlineRegular: 'svg',
  IconRefreshOutlineRegular: 'svg',
  IconRightUpOutlineRegular: 'svg',
  writeClipboard: vi.fn().mockResolvedValue(true),
}))

const t = ((key: string, params?: Record<string, unknown>) =>
  params === undefined ? key : `${key}:${JSON.stringify(params)}`) as PropsLocale<'git-worktree'>['t']

function nodes(output: unknown): React.ReactElement<Record<string, unknown>>[] {
  if (!React.isValidElement(output)) return []
  const element = output as React.ReactElement<Record<string, unknown>>
  return [element, ...React.Children.toArray(element.props.children as React.ReactNode).flatMap(nodes)]
}

describe('Wave 3 helpers: formatCommitDate, composer-insert, toast dedup', () => {
  it('formats same-year dates as MM-DD and older years as YY-MM', () => {
    const now = new Date('2026-12-20T12:00:00Z')
    expect(formatCommitDate('2026-03-08T12:00:00Z', now)).toBe('03-08')
    expect(formatCommitDate('2025-11-15T12:00:00Z', now)).toBe('25-11')
  })

  it('formats commit and branch references cleanly and falls back to clipboard without DOM', async () => {
    expect(formatCommitChatRef('1234567890abcdef', 'fix "quote" bug')).toBe('git commit 1234567 "fix \\"quote\\" bug"')
    expect(formatBranchChatRef('feat/checkout')).toBe('git branch feat/checkout')
    vi.mocked(writeClipboard).mockResolvedValueOnce(true)
    const outcome = await sendReferenceToChat('git branch feat/checkout')
    expect(outcome).toBe('copied')
    expect(writeClipboard).toHaveBeenCalledWith('git branch feat/checkout')
  })

  it('deduplicates immediate identical toasts without action', () => {
    resetToastsForTest()
    emitToast('Duplicate toast', 'success')
    emitToast('Duplicate toast', 'success')
    emitToast('Different toast', 'success')
    const first = peekToast()
    expect(first?.text).toBe('Duplicate toast')
    shiftToast(first!.seq)
    const second = peekToast()
    expect(second?.text).toBe('Different toast')
    shiftToast(second!.seq)
    expect(peekToast()).toBeUndefined()
    resetToastsForTest()
  })
})

describe('Wave 3 CommitGraph server-side query & author filtering', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetAuthorCache()
    vi.stubGlobal('React', React)
    vi.mocked(fetchHistory).mockReset().mockResolvedValue({
      ok: true,
      tip: 'a'.repeat(40),
      commits: [{ oid: 'a'.repeat(40), subject: 'Initial commit', author: 'Alice', parents: [], date: '2026-10-18T12:00:00Z' }],
      next: null,
    })
    vi.mocked(fetchAuthors).mockReset().mockResolvedValue({ ok: true, tip: 'a'.repeat(40), authors: ['Alice', 'Bob'] })
    vi.mocked(fetchCommit).mockReset().mockResolvedValue({
      ok: true,
      oid: 'a'.repeat(40),
      subject: 'Initial commit',
      author: 'Alice',
      date: '2026-10-18T12:00:00Z',
      body: 'Body line',
      files: 1,
      added: 3,
      removed: 1,
      binaryFiles: 0,
      firstFile: 'a.ts',
    })
  })

  afterEach(() => {
    hooks.unmount()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('debounces search query and forwards query + author to fetchHistory', async () => {
    const escapeRef = { current: null }
    const render = () => CommitGraph({
      repoPath: '/repo',
      branchRef: 'refs/heads/main',
      branch: 'main',
      onClose: () => {},
      escapeRef,
      t,
    })
    let tree = await hooks.flush(render)
    expect(fetchHistory).toHaveBeenCalledTimes(1)

    // Change author -> immediately fetches with author
    const select = nodes(tree).find(el => el.type === 'select')!
    ;(select.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Bob' } })
    tree = await hooks.flush(render)
    expect(fetchHistory).toHaveBeenLastCalledWith(
      { repoPath: '/repo', ref: 'refs/heads/main', author: 'Bob' },
      expect.any(AbortSignal),
    )

    // Type search query -> debounced 260ms before calling fetchHistory
    const input = nodes(tree).find(el => el.type === 'input')!
    ;(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'hotfix' } })
    tree = await hooks.flush(render)
    expect(fetchHistory).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(270)
    await hooks.flush(render)
    expect(fetchHistory).toHaveBeenLastCalledWith(
      { repoPath: '/repo', ref: 'refs/heads/main', query: 'hotfix', author: 'Bob' },
      expect.any(AbortSignal),
    )
  })
})

describe('Wave 3 PushDialog apply button & Escape submenu priority', () => {
  beforeEach(() => {
    vi.stubGlobal('React', React)
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
    vi.mocked(requestPushPlan).mockReset().mockResolvedValue({
      ok: true,
      branch: 'feat/demo',
      remote: 'origin',
      target: 'feat/demo',
      remotes: ['origin', 'upstream'],
      confirm: false,
    })
    vi.mocked(requestPushPreview).mockReset().mockResolvedValue({
      ok: true,
      remote: 'origin',
      target: 'feat/demo',
      sourceOid: 'a'.repeat(40),
      targetOid: 'b'.repeat(40),
      total: 1,
      commits: [{ oid: 'a'.repeat(40), subject: 'Demo commit' }],
      truncated: false,
    })
  })

  afterEach(() => {
    hooks.unmount()
    vi.unstubAllGlobals()
  })

  it('closes an open dropdown menu on Escape before closing the dialog, and applies target via explicit Apply button', async () => {
    const onClose = vi.fn()
    const props: PushDialogProps = {
      repoPath: '/repo',
      repoName: 'repo',
      branch: 'feat/demo',
      busy: false,
      t,
      onClose,
      onPush: vi.fn().mockResolvedValue(undefined),
    }
    let tree = await hooks.flush(() => PushDialog(props))

    // Open remote dropdown menu via anchor click
    const remoteMenu = nodes(tree).find(el => el.type === 'menu' && el.props.selectedId === 'origin')!
    const anchor = remoteMenu.props.anchor as React.ReactElement<Record<string, unknown>>
    ;(anchor.props.onClick as () => void)()
    tree = await hooks.flush(() => PushDialog(props))

    const modal = nodes(tree).find(el => el.type === 'modal')!
    const preventDefault = vi.fn()
    const stopPropagation = vi.fn()
    ;(modal.props.onKeyDownCapture as (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void)({
      key: 'Escape',
      preventDefault,
      stopPropagation,
    })
    tree = await hooks.flush(() => PushDialog(props))
    expect(preventDefault).toHaveBeenCalled()
    expect(stopPropagation).toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Open target editor and click Apply button
    const targetBtn = nodes(tree).find(el => el.type === 'button' && el.props.title === 'pushEditTarget')!
    ;(targetBtn.props.onClick as () => void)()
    tree = await hooks.flush(() => PushDialog(props))
    const targetInput = nodes(tree).find(el => el.type === 'input' && el.props.id === 'git-worktree-push-target')!
    ;(targetInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'feat/renamed' } })
    tree = await hooks.flush(() => PushDialog(props))
    const applyBtn = nodes(tree).find(el => el.type === 'button' && el.props.children === 'pushApply')!
    expect(applyBtn.props.disabled).toBe(false)
    ;(applyBtn.props.onClick as () => void)()
    tree = await hooks.flush(() => PushDialog(props))
    expect(requestPushPreview).toHaveBeenCalledWith(expect.objectContaining({ target: 'feat/renamed' }))
  })
})
