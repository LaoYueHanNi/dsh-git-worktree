import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { resetAuthorCache } from '../src/client/author-cache.ts'
import { fetchAuthors, fetchCommit, fetchHistory } from '../src/client/api.ts'
import { CommitGraph } from '../src/client/CommitGraph.tsx'
import { filterCommits, HISTORY_SCROLL_SLACK, layoutCommits, shouldAutoLoadHistory } from '../src/client/commit-graph.ts'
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
    renderOnly(render: () => unknown) {
      cursor = 0
      effects = []
      output = render()
      return output
    },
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
    rerender() { dirty = true },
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
}))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  IconCloseOutlineRegular: 'svg',
  IconPanelLeftOutlineRegular: 'svg',
  IconRefreshOutlineRegular: 'svg',
}))

function nodes(output: unknown): React.ReactElement<Record<string, unknown>>[] {
  if (!React.isValidElement(output)) return []
  const element = output as React.ReactElement<Record<string, unknown>>
  return [element, ...React.Children.toArray(element.props.children as React.ReactNode).flatMap(nodes)]
}

const t = ((key: string, params?: Record<string, unknown>) =>
  params === undefined ? key : `${key}:${JSON.stringify(params)}`) as PropsLocale<'git-worktree'>['t']

describe('filtered commit selection', () => {
  const commits: HistoryCommit[] = [
    { oid: 'a'.repeat(40), subject: 'Release', author: 'Alice', parents: [], date: '2026-10-18T12:00:00Z' },
    { oid: 'b'.repeat(40), subject: 'Fix graph', author: 'Bob', parents: [], date: '2026-10-17T12:00:00Z' },
    { oid: 'c'.repeat(40), subject: 'Fix filters', author: 'Bob', parents: [], date: '2026-10-16T12:00:00Z' },
  ]

  it('selects the first matching author and retains original graph indexes', () => {
    expect(filterCommits(commits, '', 'Bob', commits[0]!.oid)).toEqual({
      visible: [{ item: commits[1], index: 1 }, { item: commits[2], index: 2 }], selected: commits[1]!.oid,
    })
  })

  it('preserves a visible selection and falls back when searching hides it', () => {
    expect(filterCommits(commits, 'fix', 'Bob', commits[2]!.oid).selected).toBe(commits[2]!.oid)
    expect(filterCommits(commits, ' GRAPH ', '', commits[2]!.oid).selected).toBe(commits[1]!.oid)
    expect(filterCommits(commits, 'BBBB', '', null).selected).toBe(commits[1]!.oid)
  })

  it('clears selection for zero matches and combines author with text or hash', () => {
    expect(filterCommits(commits, 'release', 'Bob', commits[0]!.oid)).toEqual({ visible: [], selected: null })
    expect(filterCommits(commits, 'Alice', '', commits[0]!.oid)).toEqual({ visible: [], selected: null })
    expect(filterCommits([], '', '', commits[0]!.oid)).toEqual({ visible: [], selected: null })
  })
})

describe('scroll-to-end history paging', () => {
  const ready = { loading: false, hasNext: true, failed: false }
  const box = (scrollTop: number, scrollHeight = 1000, clientHeight = 400) => ({ scrollTop, scrollHeight, clientHeight })

  it('loads when the overflowing list is at its end, including a few pixels of slack', () => {
    expect(shouldAutoLoadHistory(box(600), ready)).toBe(true)
    expect(shouldAutoLoadHistory(box(600 - HISTORY_SCROLL_SLACK), ready)).toBe(true)
  })

  it('waits while more rows remain below the fold', () => {
    expect(shouldAutoLoadHistory(box(600 - HISTORY_SCROLL_SLACK - 1), ready)).toBe(false)
    expect(shouldAutoLoadHistory(box(0), ready)).toBe(false)
  })

  it('does not chain pages when the list is not scrollable, busy, failed, or finished', () => {
    expect(shouldAutoLoadHistory(box(0, 400, 400), ready)).toBe(false)
    expect(shouldAutoLoadHistory(box(0, 200, 400), ready)).toBe(false)
    expect(shouldAutoLoadHistory(box(600), { ...ready, loading: true })).toBe(false)
    expect(shouldAutoLoadHistory(box(600), { ...ready, failed: true })).toBe(false)
    expect(shouldAutoLoadHistory(box(600), { ...ready, hasNext: false })).toBe(false)
  })
})

describe('topological commit graph lanes', () => {
  it('connects both merge parents through unrelated rows and rejoins their common ancestor', () => {
    const { rows, lanes } = layoutCommits([
      { oid: 'merge', parents: ['main', 'topic'] },
      { oid: 'main', parents: ['root'] },
      { oid: 'topic', parents: ['root'] },
      { oid: 'root', parents: [] },
    ])
    expect(lanes).toBe(2)
    expect(rows[0]).toEqual({ lane: 0, incoming: false, edges: [
      { from: 0, to: 0, parent: true }, { from: 0, to: 1, parent: true },
    ] })
    expect(rows[1]?.edges).toContainEqual({ from: 1, to: 1, parent: false })
    expect(rows[2]).toMatchObject({ lane: 1, incoming: true, edges: [
      { from: 1, to: 0, parent: true }, { from: 0, to: 0, parent: false },
    ] })
    expect(rows[3]).toEqual({ lane: 0, incoming: true, edges: [] })
  })

  it('keeps earlier rows stable when a page appends missing ancestors', () => {
    const prefix = [{ oid: 'merge', parents: ['main', 'topic'] }, { oid: 'main', parents: ['root'] }]
    expect(layoutCommits([...prefix, { oid: 'topic', parents: ['root'] }, { oid: 'root', parents: [] }]).rows.slice(0, 2))
      .toEqual(layoutCommits(prefix).rows)
    expect(layoutCommits([])).toEqual({ rows: [], lanes: 1 })
  })

  it('reuses empty lanes and preserves all octopus merge edges', () => {
    const { rows, lanes } = layoutCommits([{ oid: 'merge', parents: ['a', 'b', 'c'] },
      { oid: 'a', parents: [] }, { oid: 'b', parents: [] }, { oid: 'c', parents: [] }, { oid: 'orphan', parents: [] }])
    expect(lanes).toBe(3)
    expect(rows[0]?.edges.filter(edge => edge.parent)).toHaveLength(3)
    expect(rows.at(-1)?.lane).toBe(0)
  })
})

describe('CommitGraph side effects and author fetch retry', () => {
  const sampleCommits: HistoryCommit[] = [
    { oid: 'a'.repeat(40), subject: 'Initial commit', author: 'Alice', parents: [], date: '2026-10-18T12:00:00Z' },
  ]

  beforeEach(() => {
    resetAuthorCache()
    vi.stubGlobal('React', React)
    vi.mocked(fetchHistory).mockReset()
    vi.mocked(fetchAuthors).mockReset()
    vi.mocked(fetchCommit).mockReset()
    vi.mocked(fetchHistory).mockResolvedValue({
      ok: true,
      commits: sampleCommits,
      tip: 'a'.repeat(40),
      next: null,
    })
    vi.mocked(fetchCommit).mockResolvedValue({
      ok: true,
      oid: 'a'.repeat(40),
      subject: 'Initial commit',
      author: 'Alice',
      date: '2026-10-18T12:00:00Z',
      body: '',
      files: 0,
      added: 0,
      removed: 0,
      binaryFiles: 0,
      firstFile: null,
    })
  })

  afterEach(() => {
    hooks.unmount()
    vi.unstubAllGlobals()
  })

  it('defers branchEpoch author cache invalidation to useEffect and sends freshAuthors after history reload', async () => {
    vi.mocked(fetchAuthors).mockResolvedValue({ ok: true, tip: 'a'.repeat(40), authors: ['Alice'] })
    const escapeRef = { current: null }
    await hooks.flush(() => CommitGraph({
      repoPath: '/repo',
      branchRef: 'refs/heads/main',
      branch: 'main',
      branchEpoch: 0,
      onClose: () => {},
      escapeRef,
      t,
    }))
    expect(fetchHistory).toHaveBeenCalledTimes(1)
    expect(fetchHistory).toHaveBeenLastCalledWith({ repoPath: '/repo', ref: 'refs/heads/main' }, expect.any(AbortSignal))

    // Render pass with bumped branchEpoch must NOT trigger fetchHistory or mutate state before effects run
    hooks.renderOnly(() => CommitGraph({
      repoPath: '/repo',
      branchRef: 'refs/heads/main',
      branch: 'main',
      branchEpoch: 1,
      onClose: () => {},
      escapeRef,
      t,
    }))
    expect(fetchHistory).toHaveBeenCalledTimes(1)

    // Flushing effects triggers the reload with freshAuthors: true
    hooks.rerender()
    await hooks.flush(() => CommitGraph({
      repoPath: '/repo',
      branchRef: 'refs/heads/main',
      branch: 'main',
      branchEpoch: 1,
      onClose: () => {},
      escapeRef,
      t,
    }))
    expect(fetchHistory).toHaveBeenCalledTimes(2)
    expect(fetchHistory).toHaveBeenLastCalledWith(
      { repoPath: '/repo', ref: 'refs/heads/main', freshAuthors: true },
      expect.any(AbortSignal),
    )
  })

  it('surfaces fetchAuthors failures with a retry button that re-fetches and clears the error', async () => {
    vi.mocked(fetchAuthors)
      .mockResolvedValueOnce({ ok: false, error: 'git shortlog failed' })
      .mockResolvedValueOnce({ ok: true, tip: 'a'.repeat(40), authors: ['Alice', 'Bob'] })

    const escapeRef = { current: null }
    const render = () => CommitGraph({
      repoPath: '/repo',
      branchRef: 'refs/heads/main',
      branch: 'main',
      branchEpoch: 0,
      onClose: () => {},
      escapeRef,
      t,
    })

    let tree = await hooks.flush(render)
    expect(fetchAuthors).toHaveBeenCalledTimes(1)
    const alert = nodes(tree).find(el => el.props.role === 'alert' && el.props.title === 'git shortlog failed')
    expect(alert).toBeDefined()
    expect(nodes(alert).some(el => el.props.children === 'graphAuthorsFailed')).toBe(true)

    const retryBtn = nodes(alert).find(el => el.type === 'button' && el.props.children === 'graphRetry')!
    ;(retryBtn.props.onClick as () => void)()
    tree = await hooks.flush(render)

    expect(fetchAuthors).toHaveBeenCalledTimes(2)
    expect(nodes(tree).some(el => el.props.role === 'alert' && el.props.title === 'git shortlog failed')).toBe(false)
    const options = nodes(tree).filter(el => el.type === 'option').map(el => el.props.children)
    expect(options).toContain('Bob')
  })
})
