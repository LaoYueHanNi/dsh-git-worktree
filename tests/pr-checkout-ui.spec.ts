import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { closeWorktreeAction, getWorktreeAction, openCreateWorktree } from '../src/client/action-bus.ts'
import { fetchStatus, requestInspectWorktree, requestPrCheckout, requestPrContext, requestPrResolve } from '../src/client/api.ts'
import { CheckoutPrModal, filterPrCandidates, looksLikePrTarget, type CheckoutPrModalProps } from '../src/client/CheckoutPrModal.tsx'
import { formatPrError } from '../src/client/pr-error.ts'
import { ForgeCardCheckoutButton, ForgeDiffToolbarCheckoutButton } from '../src/client/ForgeIntegration.tsx'
import { RemoveConfirmModal } from '../src/client/RemoveConfirmModal.tsx'
import { SidebarWorktreeHover, SidebarWorktreeTrailing } from '../src/client/SidebarWorktreeBadge.tsx'
import { WorktreeActionHost } from '../src/client/WorktreeActionHost.tsx'
import { WorktreeManagerModal, type WorktreeManagerFace } from '../src/client/WorktreeManagerModal.tsx'
import { createWorkspaceGitCache } from '../src/client/workspace-git-cache.ts'
import type { PrCandidateItem, PrContextResult, PrResolveResult } from '../src/wire.ts'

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
      effects = []
      cursor = 0
      dirty = true
      output = undefined
    },
  }
})

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), ...hooks }))
vi.mock('../src/client/api.ts', () => ({
  requestPrContext: vi.fn(),
  requestPrResolve: vi.fn(),
  requestPrCheckout: vi.fn(),
  fetchStatus: vi.fn(),
  requestInspectWorktree: vi.fn(),
  requestWorktree: vi.fn(),
  requestWorktreeCutout: vi.fn(),
  requestDeleteBranch: vi.fn(),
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

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('React', React)
  vi.mocked(requestPrContext).mockReset()
  vi.mocked(requestPrResolve).mockReset()
  vi.mocked(requestPrCheckout).mockReset()
  vi.mocked(fetchStatus).mockReset()
  vi.mocked(requestInspectWorktree).mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  hooks.unmount()
  vi.unstubAllGlobals()
  closeWorktreeAction()
})

describe('filterPrCandidates', () => {
  const sample: PrCandidateItem[] = [
    {
      provider: 'github',
      host: 'github.com',
      owner: 'org',
      repo: 'app',
      number: 412,
      url: 'https://github.com/org/app/pull/412',
      title: 'Add fork PR flow',
      author: 'alice',
      draft: false,
      checksRollup: 'success',
      reviewDecision: 'review-required',
      filter: 'review-requested',
      updatedAt: '2026-11-26T00:00:00Z',
      remote: 'origin',
      localBranch: 'github-pr-412',
    },
    {
      provider: 'github',
      host: 'github.com',
      owner: 'org',
      repo: 'app',
      number: 398,
      url: 'https://github.com/org/app/pull/398',
      title: 'Refactor menus',
      author: 'bob',
      draft: true,
      checksRollup: 'pending',
      reviewDecision: 'none',
      filter: 'authored',
      updatedAt: '2026-11-25T00:00:00Z',
      remote: 'origin',
      localBranch: 'github-pr-398',
    },
  ]

  it('filters by active tab when query is empty and searches across tabs when query is given', () => {
    expect(filterPrCandidates(sample, 'all', '').map(i => i.number)).toEqual([412, 398])
    expect(filterPrCandidates(sample, 'review-requested', '').map(i => i.number)).toEqual([412])
    expect(filterPrCandidates(sample, 'authored', '').map(i => i.number)).toEqual([398])
    expect(filterPrCandidates(sample, 'review-requested', '#398').map(i => i.number)).toEqual([398])
    expect(filterPrCandidates(sample, 'authored', 'alice').map(i => i.number)).toEqual([412])
  })
})

describe('CheckoutPrModal', () => {
  it('keeps all candidates visible on open & click, reuses blank session, and triggers checkout + auto-track', async () => {
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: true, readiness: 'ready' },
      candidates: [
        {
          provider: 'github',
          host: 'github.com',
          owner: 'org',
          repo: 'app',
          number: 412,
          url: 'https://github.com/org/app/pull/412',
          title: 'Add fork PR flow',
          author: 'alice',
          draft: false,
          checksRollup: 'success',
          reviewDecision: 'review-required',
          filter: 'review-requested',
          updatedAt: '2026-11-26T00:00:00Z',
          remote: 'origin',
          localBranch: 'github-pr-412',
        },
        {
          provider: 'github',
          host: 'github.com',
          owner: 'org',
          repo: 'app',
          number: 415,
          url: 'https://github.com/org/app/pull/415',
          title: 'Second open PR',
          author: 'bob',
          draft: true,
          checksRollup: 'pending',
          reviewDecision: 'none',
          filter: 'review-requested',
          updatedAt: '2026-11-25T00:00:00Z',
          remote: 'origin',
          localBranch: 'github-pr-415',
        },
      ],
    })
    vi.mocked(requestPrResolve).mockResolvedValue({
      ok: true,
      provider: 'github',
      number: 412,
      remote: 'origin',
      refSpec: 'refs/pull/412/head',
      localBranch: 'github-pr-412',
      targetPath: '/repo/.dsh/gitworktree/github-pr-412',
      canonicalUrl: 'https://github.com/org/app/pull/412',
    })
    vi.mocked(requestPrCheckout).mockResolvedValue({
      ok: true,
      path: '/repo/.dsh/gitworktree/github-pr-412',
      created: true,
      branch: 'github-pr-412',
      provider: 'github',
      number: 412,
      canonicalUrl: 'https://github.com/org/app/pull/412',
    })

    const adoptWorktree = vi.fn().mockResolvedValue(undefined)
    const onCreated = vi.fn()
    const onClose = vi.fn()
    const props: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      reuseBlankSessionId: 'blank-s1',
      forgeTrackAvailable: true,
      adoptWorktree,
      onCreated,
      onClose,
      t,
    }

    let tree = await hooks.flush(() => CheckoutPrModal(props))
    // Both candidates remain visible on initial open (input is NOT prefilled with URL).
    let optionButtons = nodes(tree).filter(el => el.props.role === 'option')
    expect(optionButtons).toHaveLength(2)

    // Clicking candidate #412 resolves it WITHOUT filtering out candidate #415, and skips redundant remote ls-remote.
    ;(optionButtons[0]!.props.onClick as () => void)()
    await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(props))
    expect(requestPrResolve).toHaveBeenCalledWith(
      expect.objectContaining({ input: 'https://github.com/org/app/pull/412', verifyRemote: false }),
      expect.any(AbortSignal),
    )
    optionButtons = nodes(tree).filter(el => el.props.role === 'option')
    expect(optionButtons).toHaveLength(2)

    // Preview shows structured key-value labels (fetch ref, local branch, folder)
    const dts = nodes(tree).filter(el => el.type === 'dt').map(el => el.props.children)
    expect(dts).toEqual(['prModal.labelRef', 'prModal.labelBranch', 'prModal.labelPath'])

    const all = nodes(tree)
    const submitBtn = all.find(el => el.type === 'button' && el.props.variant === 'primary')
    expect(submitBtn).toBeDefined()
    expect(submitBtn!.props.disabled).toBe(false)

    ;(submitBtn!.props.onClick as () => void)()
    await vi.advanceTimersByTimeAsync(0)
    await hooks.flush(() => CheckoutPrModal(props))

    expect(onCreated).toHaveBeenCalledWith('/repo/.dsh/gitworktree/github-pr-412')
    expect(adoptWorktree).toHaveBeenCalledWith('/repo/.dsh/gitworktree/github-pr-412', {
      reuseBlankSessionId: 'blank-s1',
      repoRoot: '/repo',
      trackPrUrl: 'https://github.com/org/app/pull/412',
    })
    expect(onClose).toHaveBeenCalled()
  })

  it('sends default github provider for unrecognized self-hosted remote when numeric ID is typed', async () => {
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'ssh://git@git.corp.internal/team/app.git', provider: null, host: 'git.corp.internal', owner: 'team', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: false, readiness: 'unsupported' },
      candidates: [],
    })
    vi.mocked(requestPrResolve).mockResolvedValue({
      ok: true,
      provider: 'github',
      number: 42,
      remote: 'origin',
      refSpec: 'refs/pull/42/head',
      localBranch: 'github-pr-42',
      targetPath: '/repo/.dsh/gitworktree/github-pr-42',
      canonicalUrl: 'https://git.corp.internal/team/app/pull/42',
    })

    const props: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      forgeTrackAvailable: false,
      adoptWorktree: vi.fn().mockResolvedValue(undefined),
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(props))
    const input = nodes(tree).find(el => el.type === 'input' && el.props.type === 'text')!
    ;(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '42' } })
    tree = await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    await hooks.flush(() => CheckoutPrModal(props))

    expect(requestPrResolve).toHaveBeenCalledWith(
      { repoPath: '/repo', input: '42', remote: 'origin', provider: 'github' },
      expect.any(AbortSignal),
    )
  })

  it('shows diverged confirmation and sends reset on confirm', async () => {
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: false, readiness: 'unsupported' },
      candidates: [],
    })
    vi.mocked(requestPrResolve).mockResolvedValue({
      ok: true,
      provider: 'github',
      number: 42,
      remote: 'origin',
      refSpec: 'refs/pull/42/head',
      localBranch: 'github-pr-42',
      targetPath: '/repo/.dsh/gitworktree/github-pr-42',
      canonicalUrl: 'https://github.com/org/app/pull/42',
      existingWorktreePath: '/repo/.dsh/gitworktree/github-pr-42',
      existingBranch: true,
    })
    vi.mocked(requestPrCheckout)
      .mockResolvedValueOnce({ ok: false, error: 'diverged', code: 'worktree_diverged' })
      .mockResolvedValueOnce({
        ok: true,
        path: '/repo/.dsh/gitworktree/github-pr-42',
        created: false,
        updated: true,
        reset: true,
        branch: 'github-pr-42',
        provider: 'github',
        number: 42,
        canonicalUrl: 'https://github.com/org/app/pull/42',
      })

    const adoptWorktree = vi.fn().mockResolvedValue(undefined)
    const props: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      initialInput: '42',
      initialIfExists: 'update',
      forgeTrackAvailable: false,
      adoptWorktree,
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(props))

    const submitBtn = nodes(tree).find(el => el.type === 'button' && el.props.variant === 'primary')!
    ;(submitBtn.props.onClick as () => void)()
    await vi.advanceTimersByTimeAsync(0)
    tree = await hooks.flush(() => CheckoutPrModal(props))

    // Diverged confirmation offers soft danger outline reset button
    const resetBtn = nodes(tree).find(el => el.type === 'button' && el.props.children === 'prModal.divergedReset')
    expect(resetBtn).toBeDefined()
    expect(resetBtn!.props.variant).toBe('outline')
    ;(resetBtn!.props.onClick as () => void)()
    await vi.advanceTimersByTimeAsync(0)
    await hooks.flush(() => CheckoutPrModal(props))

    expect(requestPrCheckout).toHaveBeenLastCalledWith(
      expect.objectContaining({ ifExists: 'reset' }),
      expect.any(Object),
    )
    expect(adoptWorktree).toHaveBeenCalled()
  })

  it('reloads candidates when switching remote and classifies target-like vs keyword input', async () => {
    expect(looksLikePrTarget('42')).toBe(true)
    expect(looksLikePrTarget('!17')).toBe(true)
    expect(looksLikePrTarget('https://github.com/a/b/pull/1')).toBe(true)
    expect(looksLikePrTarget('alice')).toBe(false)

    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [
        { name: 'upstream', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' },
        { name: 'origin', url: 'https://github.com/fork/app.git', provider: 'github', host: 'github.com', owner: 'fork', repo: 'app' },
      ],
      defaultRemote: 'upstream',
      forge: { available: true, readiness: 'ready' },
      candidates: [],
    })
    const props: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      forgeTrackAvailable: false,
      adoptWorktree: vi.fn().mockResolvedValue(undefined),
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    const tree = await hooks.flush(() => CheckoutPrModal(props))
    const remoteSelect = nodes(tree).find(el => el.type === 'select')!
    ;(remoteSelect.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'origin' } })
    await hooks.flush(() => CheckoutPrModal(props))

    expect(requestPrContext).toHaveBeenLastCalledWith('/repo', expect.objectContaining({ remote: 'origin' }))
  })

  it('clears stale preview while verifying a new PR number, blocks submit when remote ref is missing, and shows merged tag when present', async () => {
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: false, readiness: 'unsupported' },
      candidates: [],
    })
    let finishSecondResolve!: (value: Awaited<ReturnType<typeof requestPrResolve>>) => void
    vi.mocked(requestPrResolve)
      .mockResolvedValueOnce({
        ok: true,
        provider: 'github',
        number: 10,
        remote: 'origin',
        refSpec: 'refs/pull/10/head',
        localBranch: 'github-pr-10',
        targetPath: '/repo/.dsh/gitworktree/github-pr-10',
        canonicalUrl: 'https://github.com/org/app/pull/10',
        meta: {
          title: 'Shipped PR',
          author: 'alice',
          state: 'merged',
          draft: false,
          headBranch: 'feat/shipped',
          baseBranch: 'main',
        },
      })
      .mockImplementationOnce(() => new Promise((resolvePromise) => {
        finishSecondResolve = resolvePromise
      }))

    const props: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      forgeTrackAvailable: false,
      adoptWorktree: vi.fn().mockResolvedValue(undefined),
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(props))
    const input = () => nodes(tree).find(el => el.type === 'input' && el.props.type === 'text')!
    ;(input().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '10' } })
    await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(props))

    // Valid PR #10 renders merged tag and enables submit
    expect(nodes(tree).some(el => el.type === 'tag' && el.props.children === 'prModal.tagMerged')).toBe(true)
    expect(nodes(tree).find(el => el.type === 'button' && el.props.variant === 'primary')!.props.disabled).toBe(false)

    // Typing nonexistent PR #1999 immediately clears stale preview and disables submit while checking remote
    ;(input().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '1999' } })
    tree = await hooks.flush(() => CheckoutPrModal(props))
    expect(nodes(tree).some(el => el.type === 'dl')).toBe(false)
    expect(nodes(tree).find(el => el.type === 'button' && el.props.variant === 'primary')!.props.disabled).toBe(true)

    await vi.advanceTimersByTimeAsync(350)
    await hooks.flush(() => CheckoutPrModal(props))
    finishSecondResolve({
      ok: false,
      error: 'Could not find ref "refs/pull/1999/head" on remote "origin".',
      code: 'pr_ref_not_found',
      params: { ref: 'refs/pull/1999/head', remote: 'origin' },
    })
    tree = await hooks.flush(() => CheckoutPrModal(props))

    expect(nodes(tree).some(el => el.props.role === 'alert' && String(el.props.children).includes('prModal.errPrRefNotFound'))).toBe(true)
    expect(nodes(tree).find(el => el.type === 'button' && el.props.variant === 'primary')!.props.disabled).toBe(true)
  })

  it('shows empty candidate section when forge is ready with 0 open PRs, and shows banner when forge is unavailable', async () => {
    vi.mocked(requestPrContext).mockResolvedValueOnce({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: true, readiness: 'ready' },
      candidates: [],
    })
    const props: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      forgeTrackAvailable: true,
      adoptWorktree: vi.fn().mockResolvedValue(undefined),
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    const readyTree = await hooks.flush(() => CheckoutPrModal(props))
    const readyNodes = nodes(readyTree)
    expect(readyNodes.some(el => el.props.role === 'tablist')).toBe(true)
    expect(readyNodes.some(el => el.props.role === 'tab' && String(el.props.children).includes('prModal.filterAll'))).toBe(true)
    expect(readyNodes.some(el => el.props.children === 'prModal.emptyRepoCandidates')).toBe(true)

    hooks.unmount()
    vi.mocked(requestPrContext).mockResolvedValueOnce({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: true, readiness: 'unavailable', message: 'offline' },
      candidates: [],
    })
    const unavailTree = await hooks.flush(() => CheckoutPrModal(props))
    const unavailNodes = nodes(unavailTree)
    expect(unavailNodes.some(el => el.props.role === 'tablist')).toBe(false)
    expect(unavailNodes.some(el => String(el.props.children).includes('prModal.forgeUnavailableWithReason'))).toBe(true)

    hooks.unmount()
    vi.mocked(requestPrContext).mockResolvedValueOnce({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: true, readiness: 'unavailable', listUnsupported: true },
      candidates: [],
    })
    const unsupportedTree = await hooks.flush(() => CheckoutPrModal(props))
    const unsupportedNodes = nodes(unsupportedTree)
    expect(unsupportedNodes.some(el => el.props.children === 'prModal.forgeListUnsupported')).toBe(true)
  })

  it('syncs in-place without switching sessions when already inside the target PR worktree, and respects Rule A for existing standalone workspaces', async () => {
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: true, readiness: 'ready' },
      candidates: [],
    })
    vi.mocked(requestPrResolve).mockResolvedValue({
      ok: true,
      provider: 'github',
      number: 99,
      remote: 'origin',
      refSpec: 'refs/pull/99/head',
      localBranch: 'github-pr-99',
      targetPath: '/repo/.dsh/gitworktree/github-pr-99',
      canonicalUrl: 'https://github.com/org/app/pull/99',
      existingWorktreePath: '/repo/.dsh/gitworktree/github-pr-99',
      existingBranch: true,
    })
    vi.mocked(requestPrCheckout).mockResolvedValue({
      ok: true,
      path: '/repo/.dsh/gitworktree/github-pr-99',
      created: false,
      updated: true,
      branch: 'github-pr-99',
      provider: 'github',
      number: 99,
      canonicalUrl: 'https://github.com/org/app/pull/99',
    })

    // Case 1: already inside the target PR worktree -> sync in-place, never call adoptWorktree or armDeferredWorktree
    const adoptWorktree = vi.fn().mockResolvedValue(undefined)
    const armDeferredWorktree = vi.fn().mockResolvedValue(undefined)
    const trackCurrentSessionPr = vi.fn()
    const onCreated = vi.fn()
    const onClose = vi.fn()
    const inPlaceProps: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      initialInput: 'https://github.com/org/app/pull/99',
      initialIfExists: 'update',
      forgeTrackAvailable: true,
      adoptWorktree,
      isSwitchSessionDirectory: () => true,
      armDeferredWorktree,
      currentSessionPath: () => '/repo/.dsh/gitworktree/github-pr-99',
      trackCurrentSessionPr,
      onCreated,
      onClose,
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(inPlaceProps))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(inPlaceProps))
    const syncBtn = nodes(tree).find(el => el.type === 'button' && el.props.variant === 'primary')!
    ;(syncBtn.props.onClick as () => void)()
    await vi.advanceTimersByTimeAsync(0)
    await hooks.flush(() => CheckoutPrModal(inPlaceProps))

    expect(onCreated).toHaveBeenCalledWith('/repo/.dsh/gitworktree/github-pr-99')
    expect(adoptWorktree).not.toHaveBeenCalled()
    expect(armDeferredWorktree).not.toHaveBeenCalled()
    expect(trackCurrentSessionPr).toHaveBeenCalledWith('https://github.com/org/app/pull/99')
    expect(onClose).toHaveBeenCalled()

    // Case 2: switchSessionDirectory is on, but existing worktree already has a standalone workspace -> Rule A bypasses deferred arming
    hooks.unmount()
    adoptWorktree.mockClear()
    armDeferredWorktree.mockClear()
    onClose.mockClear()
    const ruleAProps: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      initialInput: '99',
      initialIfExists: 'reuse',
      forgeTrackAvailable: false,
      adoptWorktree,
      isSwitchSessionDirectory: () => true,
      armDeferredWorktree,
      currentSessionPath: () => '/repo',
      hasStandaloneWorkspace: p => p === '/repo/.dsh/gitworktree/github-pr-99',
      onCreated: vi.fn(),
      onClose,
      t,
    }
    tree = await hooks.flush(() => CheckoutPrModal(ruleAProps))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(ruleAProps))
    const openBtn = nodes(tree).find(el => el.type === 'button' && el.props.variant === 'primary')!
    ;(openBtn.props.onClick as () => void)()
    await vi.advanceTimersByTimeAsync(0)
    await hooks.flush(() => CheckoutPrModal(ruleAProps))

    expect(armDeferredWorktree).not.toHaveBeenCalled()
    expect(adoptWorktree).toHaveBeenCalledWith('/repo/.dsh/gitworktree/github-pr-99', { repoRoot: '/repo' })
    expect(onClose).toHaveBeenCalled()

    // Formatters cover timeout & network codes cleanly
    expect(formatPrError('raw timeout', 'pr_timeout', { remote: 'origin' }, t)).toContain('prModal.errPrTimeout')
    expect(formatPrError('raw net', 'pr_network_failed', { remote: 'origin' }, t)).toContain('prModal.errPrNetworkFailed')
  })

  it('degrades cleanly when forge is unavailable and hides auto-track checkbox', async () => {
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/repo',
      repoName: 'repo',
      remotes: [{ name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' }],
      defaultRemote: 'origin',
      forge: { available: false, readiness: 'unsupported' },
      candidates: [],
    })

    const props: CheckoutPrModalProps = {
      repoPath: '/repo',
      repoName: 'repo',
      forgeTrackAvailable: false,
      adoptWorktree: vi.fn().mockResolvedValue(undefined),
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    const tree = await hooks.flush(() => CheckoutPrModal(props))
    const all = nodes(tree)
    expect(all.some(el => el.type === 'input' && el.props.type === 'checkbox')).toBe(false)
    expect(all.some(el => el.props.role === 'tablist')).toBe(false)
  })
})

describe('Forge slot integration & sidebar badge coexistence', () => {
  it('opens prefilled CheckoutPrModal from Forge card and diff toolbar slots', async () => {
    const cache = createWorkspaceGitCache(async () => ({
      ok: true,
      facts: {
        '/code/app': { repoRoot: '/code/app', repoName: 'app', branch: 'main', main: true },
      },
    }))
    await cache.syncPaths(['/code/app'])

    const cardEl = await hooks.flush(() => ForgeCardCheckoutButton({
      sessionId: 's-1',
      url: 'https://github.com/org/app/pull/99',
      gitCache: cache,
      resolveSessionPath: () => '/code/app',
      t,
    }))
    expect(cardEl).not.toBeNull()
    const cardBtn = nodes(cardEl).find(n => n.type === 'button')!
    ;(cardBtn.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: () => {} })
    expect(getWorktreeAction()).toEqual({
      kind: 'checkout-pr',
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: 'https://github.com/org/app/pull/99',
    })
    closeWorktreeAction()
    hooks.unmount()

    // Local changes view returns null
    expect(await hooks.flush(() => ForgeDiffToolbarCheckoutButton({
      target: { sessionId: 's-1', source: { kind: 'local' } },
      form: 'bar',
      close: () => {},
      gitCache: cache,
      resolveSessionPath: () => '/code/app',
      t,
    }))).toBeNull()
    hooks.unmount()

    // Change request view in folded menu form calls close() and opens prefilled modal
    const closeSpy = vi.fn()
    const menuEl = await hooks.flush(() => ForgeDiffToolbarCheckoutButton({
      target: { sessionId: 's-1', source: { kind: 'change', url: 'https://github.com/org/app/pull/101' } },
      form: 'menu',
      close: closeSpy,
      gitCache: cache,
      resolveSessionPath: () => '/code/app',
      t,
    }))
    const menuBtn = nodes(menuEl).find(n => n.type === 'menuitem')!
    ;(menuBtn.props.onSelect as () => void)()
    expect(closeSpy).toHaveBeenCalled()
    expect(getWorktreeAction()).toEqual({
      kind: 'checkout-pr',
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: 'https://github.com/org/app/pull/101',
    })
  })

  it('switches Forge slot button to sync mode with update default when already inside the target PR worktree', async () => {
    const cache = createWorkspaceGitCache(async () => ({
      ok: true,
      facts: {
        '/code/app/.dsh/gitworktree/github-pr-99': {
          repoRoot: '/code/app',
          repoName: 'app',
          branch: 'github-pr-99',
          main: false,
          baseBranch: 'PR #99 → main',
        },
      },
    }))
    await cache.syncPaths(['/code/app/.dsh/gitworktree/github-pr-99'])

    const cardEl = await hooks.flush(() => ForgeCardCheckoutButton({
      sessionId: 's-pr',
      url: 'https://github.com/org/app/pull/99',
      gitCache: cache,
      resolveSessionPath: () => '/code/app/.dsh/gitworktree/github-pr-99',
      t,
    }))
    const cardBtn = nodes(cardEl).find(n => n.type === 'button')!
    expect(cardBtn.props['aria-label']).toBe('forgeSlot.syncTooltip')
    ;(cardBtn.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: () => {} })
    expect(getWorktreeAction()).toEqual({
      kind: 'checkout-pr',
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: 'https://github.com/org/app/pull/99',
      initialIfExists: 'update',
    })
    closeWorktreeAction()

    const hoverEl = SidebarWorktreeHover({
      sessionId: 's-pr',
      gitCache: cache,
      resolveSessionPath: () => '/code/app/.dsh/gitworktree/github-pr-99',
      shouldDecorateSession: () => true,
      t,
    })
    expect(JSON.stringify(hoverEl)).toContain('sidebar.worktreeHoverPr')
    expect(JSON.stringify(hoverEl)).toContain('PR #99 → main')
  })

  it('yields sidebar trailing & hover badges when session is managed by forgeWorktree', async () => {
    const cache = createWorkspaceGitCache(async () => ({
      ok: true,
      facts: {
        '/code/app/.agents/worktrees/dsh-1': { repoRoot: '/code/app', repoName: 'app', branch: 'dsh-1', main: false },
      },
    }))
    await cache.syncPaths(['/code/app/.agents/worktrees/dsh-1'])

    const trailingHidden = SidebarWorktreeTrailing({
      sessionId: 's-forge',
      gitCache: cache,
      resolveSessionPath: () => '/code/app/.agents/worktrees/dsh-1',
      shouldDecorateSession: () => false,
      t,
    })
    expect(trailingHidden).toBeNull()

    const hoverHidden = SidebarWorktreeHover({
      sessionId: 's-forge',
      gitCache: cache,
      resolveSessionPath: () => '/code/app/.agents/worktrees/dsh-1',
      shouldDecorateSession: () => false,
      t,
    })
    expect(hoverHidden).toBeNull()

    const trailingVisible = SidebarWorktreeTrailing({
      sessionId: 's-ours',
      gitCache: cache,
      resolveSessionPath: () => '/code/app/.agents/worktrees/dsh-1',
      shouldDecorateSession: () => true,
      t,
    })
    expect(trailingVisible).not.toBeNull()
  })

  it('clears providerOverride when switching from an unrecognized remote to a recognized GitHub remote and infers gitlab for !42', async () => {
    vi.useFakeTimers()
    const multiContext: PrContextResult & { ok: true } = {
      ok: true,
      repoRoot: '/code/app',
      repoName: 'app',
      remotes: [
        { name: 'corp', url: 'https://git.corp.local/team/app.git', provider: null, host: 'git.corp.local', owner: 'team', repo: 'app' },
        { name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' },
      ],
      defaultRemote: 'corp',
      forge: { available: false, readiness: 'unavailable' },
      candidates: [],
    }
    vi.mocked(requestPrContext).mockResolvedValue(multiContext)
    vi.mocked(requestPrResolve).mockImplementation(async (body): Promise<PrResolveResult & { ok: true }> => ({
      ok: true,
      provider: body.provider ?? 'github',
      number: 42,
      remote: body.remote ?? 'origin',
      refSpec: (body.provider ?? 'github') === 'gitlab' ? 'refs/merge-requests/42/head' : 'refs/pull/42/head',
      localBranch: (body.provider ?? 'github') === 'gitlab' ? 'gitlab-mr-42' : 'github-pr-42',
      targetPath: '/code/app/.dsh/gitworktree/pr-42',
      canonicalUrl: null,
      existingBranch: false,
    }))

    const props: CheckoutPrModalProps = {
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: '!42',
      forgeTrackAvailable: false,
      adoptWorktree: vi.fn(async () => {}),
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(props))

    // `!42` on an unrecognized self-hosted remote defaults provider picker to `gitlab`
    expect(vi.mocked(requestPrResolve).mock.calls.at(-1)?.[0]).toMatchObject({ remote: 'corp', provider: 'gitlab' })

    // Explicitly switch provider to GitLab MR while on unrecognized remote `corp`
    const providerSelect = nodes(tree).find(n => n.type === 'select' && n.props['aria-label'] === 'prModal.providerLabel')!
    ;(providerSelect.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'gitlab' } })
    tree = await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(props))
    expect(vi.mocked(requestPrResolve).mock.calls.at(-1)?.[0]).toMatchObject({ remote: 'corp', provider: 'gitlab' })

    // Switch remote to recognized GitHub `origin` -> providerOverride must NOT leak as `gitlab`
    const remoteSelect = nodes(tree).find(n => n.type === 'select' && n.props['aria-label'] === 'prModal.remoteLabel')!
    ;(remoteSelect.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'origin' } })
    tree = await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(props))
    const lastResolve = vi.mocked(requestPrResolve).mock.calls.at(-1)?.[0]
    expect(lastResolve?.remote).toBe('origin')
    expect(lastResolve?.provider).toBeUndefined()
  })

  it('does not reset modal context or user-selected ifExists=update when t reference changes, and formats worktree_diverged', async () => {
    vi.useFakeTimers()
    const ctxResult: PrContextResult & { ok: true } = {
      ok: true,
      repoRoot: '/code/app',
      repoName: 'app',
      remotes: [
        { name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' },
      ],
      defaultRemote: 'origin',
      forge: { available: false, readiness: 'unavailable' },
      candidates: [],
    }
    const resolveResult: PrResolveResult & { ok: true } = {
      ok: true,
      provider: 'github',
      number: 55,
      remote: 'origin',
      refSpec: 'refs/pull/55/head',
      localBranch: 'github-pr-55',
      targetPath: '/code/app/.dsh/gitworktree/github-pr-55',
      canonicalUrl: 'https://github.com/org/app/pull/55',
      existingWorktreePath: '/code/app/.dsh/gitworktree/github-pr-55',
      existingBranch: true,
    }
    vi.mocked(requestPrContext).mockResolvedValue(ctxResult)
    vi.mocked(requestPrResolve).mockResolvedValue(resolveResult)

    const baseProps: CheckoutPrModalProps = {
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: '55',
      forgeTrackAvailable: false,
      adoptWorktree: vi.fn(async () => {}),
      onCreated: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(baseProps))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(baseProps))
    expect(vi.mocked(requestPrContext)).toHaveBeenCalledTimes(1)

    // User switches radio from reuse -> update
    const radios = nodes(tree).filter(n => n.type === 'input' && n.props.type === 'radio')
    expect(radios).toHaveLength(2)
    ;(radios[1]!.props.onChange as () => void)()
    tree = await hooks.flush(() => CheckoutPrModal(baseProps))
    expect(nodes(tree).filter(n => n.type === 'input' && n.props.type === 'radio')[1]!.props.checked).toBe(true)

    // Re-render with a fresh `t` callback reference -> must NOT re-fetch context or reset ifExists
    const t2: PropsLocale<'git-worktree'>['t'] = (key, params) => t(key, params)
    tree = await hooks.flush(() => CheckoutPrModal({ ...baseProps, t: t2 }))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal({ ...baseProps, t: t2 }))
    expect(vi.mocked(requestPrContext)).toHaveBeenCalledTimes(1)
    expect(nodes(tree).filter(n => n.type === 'input' && n.props.type === 'radio')[1]!.props.checked).toBe(true)

    // formatPrError fallback handles worktree_diverged explicitly
    expect(formatPrError('raw', 'worktree_diverged', { branch: 'github-pr-55' }, t))
      .toBe('prModal.divergedTitle:{"branch":"github-pr-55"}')
  })

  it('defers PR checkout & reuse on first turn in shared-workspace mode to keep Ctrl+N blank session on main', async () => {
    vi.useFakeTimers()
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/code/app',
      repoName: 'app',
      remotes: [
        { name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' },
      ],
      defaultRemote: 'origin',
      forge: { available: false, readiness: 'unavailable' },
      candidates: [],
    })
    vi.mocked(requestPrResolve).mockResolvedValue({
      ok: true,
      provider: 'github',
      number: 10,
      remote: 'origin',
      refSpec: 'refs/pull/10/head',
      localBranch: 'github-pr-10',
      targetPath: '/code/app/.dsh/gitworktree/github-pr-10',
      canonicalUrl: 'https://github.com/org/app/pull/10',
      existingBranch: false,
    })

    const adoptWorktree = vi.fn(async () => {})
    const armDeferredWorktree = vi.fn(async () => {})
    const onClose = vi.fn()
    const props: CheckoutPrModalProps = {
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: '10',
      reuseBlankSessionId: 's-main-blank',
      forgeTrackAvailable: true,
      adoptWorktree,
      isSwitchSessionDirectory: () => true,
      armDeferredWorktree,
      currentSessionPath: () => '/code/app',
      onCreated: vi.fn(),
      onClose,
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(props))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(props))

    const submit = nodes(tree).find(n => n.type === 'button' && n.props.children === 'prModal.submitCreate')!
    ;(submit.props.onClick as () => void)()
    await hooks.flush(() => CheckoutPrModal(props))

    expect(vi.mocked(requestPrCheckout)).not.toHaveBeenCalled()
    expect(adoptWorktree).not.toHaveBeenCalled()
    expect(armDeferredWorktree).toHaveBeenCalledWith(
      {
        repoPath: '/code/app',
        branch: 'github-pr-10',
        cutout: false,
        pr: {
          input: '10',
          remote: 'origin',
          provider: 'github',
          canonicalUrl: 'https://github.com/org/app/pull/10',
        },
      },
      {
        reuseBlankSessionId: 's-main-blank',
        repoRoot: '/code/app',
      },
    )
    expect(onClose).toHaveBeenCalled()

    // When updating an already-existing PR worktree while on main checkout, update runs first, then switch defers to first message
    armDeferredWorktree.mockClear()
    vi.mocked(requestPrCheckout).mockClear()
    vi.mocked(requestPrResolve).mockResolvedValue({
      ok: true,
      provider: 'github',
      number: 10,
      remote: 'origin',
      refSpec: 'refs/pull/10/head',
      localBranch: 'github-pr-10',
      targetPath: '/code/app/.dsh/gitworktree/github-pr-10',
      canonicalUrl: 'https://github.com/org/app/pull/10',
      existingWorktreePath: '/code/app/.dsh/gitworktree/github-pr-10',
      existingBranch: true,
    })
    vi.mocked(requestPrCheckout).mockResolvedValue({
      ok: true,
      path: '/code/app/.dsh/gitworktree/github-pr-10',
      created: false,
      updated: true,
      branch: 'github-pr-10',
      provider: 'github',
      number: 10,
      canonicalUrl: 'https://github.com/org/app/pull/10',
    })
    hooks.unmount()
    const updateProps: CheckoutPrModalProps = {
      ...props,
      initialIfExists: 'update',
    }
    tree = await hooks.flush(() => CheckoutPrModal(updateProps))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(updateProps))

    const updateBtn = nodes(tree).find(n => n.type === 'button' && n.props.children === 'prModal.submitUpdate')!
    ;(updateBtn.props.onClick as () => void)()
    await hooks.flush(() => CheckoutPrModal(updateProps))

    expect(vi.mocked(requestPrCheckout)).toHaveBeenCalledWith(
      expect.objectContaining({ input: '10', ifExists: 'update' }),
      expect.any(Object),
    )
    expect(adoptWorktree).not.toHaveBeenCalled()
    expect(armDeferredWorktree).toHaveBeenCalledWith(
      expect.objectContaining({
        branch: 'github-pr-10',
        pr: expect.objectContaining({ ifExists: 'reuse' }),
      }),
      { reuseBlankSessionId: 's-main-blank', repoRoot: '/code/app' },
    )
  })

  it('refuses close and disables cancel during non-interruptible armPrDeferred/adoptWorktree phases and swallows prune rejections', async () => {
    vi.useFakeTimers()
    vi.mocked(requestPrContext).mockResolvedValue({
      ok: true,
      repoRoot: '/code/app',
      repoName: 'app',
      remotes: [
        { name: 'origin', url: 'https://github.com/org/app.git', provider: 'github', host: 'github.com', owner: 'org', repo: 'app' },
      ],
      defaultRemote: 'origin',
      forge: { available: false, readiness: 'unavailable' },
      candidates: [],
    })
    vi.mocked(requestPrResolve).mockResolvedValue({
      ok: true,
      provider: 'github',
      number: 77,
      remote: 'origin',
      refSpec: 'refs/pull/77/head',
      localBranch: 'github-pr-77',
      targetPath: '/code/app/.dsh/gitworktree/github-pr-77',
      canonicalUrl: 'https://github.com/org/app/pull/77',
      existingBranch: false,
    })

    // Phase 1: deferred arming (abortRef.current is null while busy)
    let resolveArm!: () => void
    const armDeferredWorktree = vi.fn(() => new Promise<void>((resolve) => { resolveArm = resolve }))
    const onClose = vi.fn()
    const deferProps: CheckoutPrModalProps = {
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: '77',
      forgeTrackAvailable: false,
      adoptWorktree: vi.fn(async () => {}),
      isSwitchSessionDirectory: () => true,
      armDeferredWorktree,
      onCreated: vi.fn(),
      onClose,
      t,
    }
    let tree = await hooks.flush(() => CheckoutPrModal(deferProps))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(deferProps))
    const submitBtn = nodes(tree).find(n => n.type === 'button' && n.props.variant === 'primary')!
    ;(submitBtn.props.onClick as () => void)()
    tree = await hooks.flush(() => CheckoutPrModal(deferProps))

    const modal = nodes(tree).find(n => n.type === 'modal')!
    const cancelBtn = nodes(tree).find(n => n.type === 'button' && n.props.children === 'cancel')!
    expect(cancelBtn.props.disabled).toBe(true)
    ;(modal.props.onClose as () => void)()
    ;(cancelBtn.props.onClick as () => void)()
    expect(onClose).not.toHaveBeenCalled()

    resolveArm()
    await hooks.flush(() => CheckoutPrModal(deferProps))
    expect(onClose).toHaveBeenCalledTimes(1)

    // Phase 2: adoptWorktree finalizing after requestPrCheckout resolved + pruneWorktrees rejection swallowed
    hooks.unmount()
    onClose.mockClear()
    vi.mocked(requestPrCheckout).mockResolvedValue({
      ok: true,
      path: '/code/app/.dsh/gitworktree/github-pr-77',
      created: true,
      branch: 'github-pr-77',
      provider: 'github',
      number: 77,
      canonicalUrl: 'https://github.com/org/app/pull/77',
    })
    let resolveAdopt!: () => void
    const adoptWorktree = vi.fn(() => new Promise<void>((resolve) => { resolveAdopt = resolve }))
    const pruneWorktrees = vi.fn().mockRejectedValue(new Error('prune boom'))
    const adoptProps: CheckoutPrModalProps = {
      repoPath: '/code/app',
      repoName: 'app',
      initialInput: '77',
      forgeTrackAvailable: false,
      adoptWorktree,
      pruneWorktrees,
      onCreated: vi.fn(),
      onClose,
      t,
    }
    tree = await hooks.flush(() => CheckoutPrModal(adoptProps))
    await vi.advanceTimersByTimeAsync(350)
    tree = await hooks.flush(() => CheckoutPrModal(adoptProps))
    ;(nodes(tree).find(n => n.type === 'button' && n.props.variant === 'primary')!.props.onClick as () => void)()
    tree = await hooks.flush(() => CheckoutPrModal(adoptProps))

    const adoptModal = nodes(tree).find(n => n.type === 'modal')!
    const adoptCancel = nodes(tree).find(n => n.type === 'button' && n.props.children === 'cancel')!
    expect(adoptCancel.props.disabled).toBe(true)
    ;(adoptModal.props.onClose as () => void)()
    expect(onClose).not.toHaveBeenCalled()

    resolveAdopt()
    await hooks.flush(() => CheckoutPrModal(adoptProps))
    expect(pruneWorktrees).toHaveBeenCalledWith('/code/app/.dsh/gitworktree/github-pr-77')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('RemoveConfirmModal, WorktreeManagerModal & CreateWorktreeModal guards', () => {
  it('disables confirm button in RemoveConfirmModal while git worktree inspect is still pending', () => {
    const base = {
      open: true,
      kind: 'git' as const,
      path: '/code/app/.dsh/gitworktree/feat',
      branch: 'feat',
      archiveCount: 0,
      removing: false,
      removeError: null,
      onConfirm: vi.fn(),
      onClose: vi.fn(),
      t,
    }
    const pendingTree = RemoveConfirmModal({ ...base, inspect: undefined, inspectError: null })
    const pendingConfirm = nodes(pendingTree).find(n => n.type === 'button' && n.props.children === 'worktreeRemove.menu')!
    expect(pendingConfirm.props.disabled).toBe(true)

    const readyTree = RemoveConfirmModal({ ...base, inspect: { dirty: 0, ahead: 0 }, inspectError: null })
    const readyConfirm = nodes(readyTree).find(n => n.type === 'button' && n.props.children === 'worktreeRemove.menu')!
    expect(readyConfirm.props.disabled).toBe(false)

    const errorTree = RemoveConfirmModal({ ...base, inspect: null, inspectError: 'inspect failed' })
    const errorConfirm = nodes(errorTree).find(n => n.type === 'button' && n.props.children === 'worktreeRemove.menu')!
    expect(errorConfirm.props.disabled).toBe(false)

    const orphanTree = RemoveConfirmModal({ ...base, kind: 'orphan', inspect: undefined, inspectError: null })
    const orphanConfirm = nodes(orphanTree).find(n => n.type === 'button' && n.props.children === 'manager.purgeMenu')!
    expect(orphanConfirm.props.disabled).toBe(false)
  })

  it('tracks live running state in WorktreeManagerModal and passes running + inspectError to RemoveConfirmModal', async () => {
    let isRunning = false
    const listeners = new Set<() => void>()
    const face: WorktreeManagerFace = {
      listWorktrees: vi.fn().mockResolvedValue({
        worktrees: [
          { path: '/code/app/.dsh/gitworktree/feat', repoRoot: '/code/app', repoName: 'app', branch: 'feat', source: 'project' },
          { path: '/code/app/.dsh/gitworktree/broken', repoRoot: '/code/app', repoName: 'app', branch: 'broken', source: 'project' },
        ],
        legacyRoot: '/legacy',
        legacyRootExists: false,
      }),
      describeStorage: vi.fn().mockResolvedValue({ legacyRoot: '/legacy', legacyRootExists: false }),
      inspectWorktree: vi.fn(async (path: string) => {
        if (path.endsWith('/broken')) throw new Error('git status failed')
        return { dirty: 0, ahead: 0 }
      }),
      workspaces: () => [{ workspaceId: 'ws-1', path: '/code/app/.dsh/gitworktree/feat', sessionIds: ['s-1'] }],
      sessionById: (id: string) => (id === 's-1' ? { running: isRunning, blank: false, updatedAt: 1 } : undefined),
      archivedSessionIds: () => [],
      removeWorktree: vi.fn().mockResolvedValue(undefined),
      probeDirectories: vi.fn().mockResolvedValue({ exists: {} }),
      purgeDirectory: vi.fn().mockResolvedValue(undefined),
      archiveSession: vi.fn().mockResolvedValue(undefined),
      deleteWorkspace: vi.fn().mockResolvedValue(undefined),
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    }

    const render = () => WorktreeManagerModal({ open: true, onClose: vi.fn(), face, t })
    let tree = await hooks.flush(render)

    // Initially idle -> row remove button enabled
    const featRemove = () => nodes(tree).find(n => n.type === 'button' && n.props['aria-label'] === 'manager.removeAria:{"path":"/code/app/.dsh/gitworktree/feat"}')!
    expect(featRemove().props.disabled).toBe(false)

    // Open confirm modal for broken worktree -> inspectError passed so confirm button is not stuck disabled
    const brokenRemove = nodes(tree).find(n => n.type === 'button' && n.props['aria-label'] === 'manager.removeAria:{"path":"/code/app/.dsh/gitworktree/broken"}')!
    ;(brokenRemove.props.onClick as () => void)()
    tree = await hooks.flush(render)
    const brokenConfirmEl = nodes(tree).find(n => n.type === RemoveConfirmModal)!
    expect(brokenConfirmEl.props.open).toBe(true)
    expect(brokenConfirmEl.props.inspect).toBeUndefined()
    expect(brokenConfirmEl.props.inspectError).toBe('git status failed')
    ;(brokenConfirmEl.props.onClose as () => void)()
    tree = await hooks.flush(render)

    // Open confirm modal for feat while idle, then flip running -> true and emit subscription update
    ;(featRemove().props.onClick as () => void)()
    tree = await hooks.flush(render)
    expect(nodes(tree).find(n => n.type === RemoveConfirmModal)!.props.running).toBe(false)

    isRunning = true
    for (const listener of listeners) listener()
    tree = await hooks.flush(render)

    expect(featRemove().props.disabled).toBe(true)
    const featConfirmEl = nodes(tree).find(n => n.type === RemoveConfirmModal)!
    expect(featConfirmEl.props.open).toBe(true)
    expect(featConfirmEl.props.running).toBe(true)
  })

  it('preserves CreateWorktreeModal search query when t reference changes on locale switch', async () => {
    vi.mocked(fetchStatus).mockResolvedValue({
      ok: true,
      repo: true,
      repoRoot: '/code/app',
      currentBranch: 'main',
      branches: [
        { kind: 'local', name: 'main' },
        { kind: 'local', name: 'feat/search-me' },
      ],
      worktrees: [{ path: '/code/app', branch: 'main', main: true }],
    } as Awaited<ReturnType<typeof fetchStatus>>)

    openCreateWorktree('/code/app', 'app')
    const manager = {} as WorktreeManagerFace
    const baseProps = {
      manager,
      adoptWorktree: vi.fn().mockResolvedValue(undefined),
      describeWorktreeRemoval: () => ({ running: false, archiveCount: 0 }),
      removeWorktree: vi.fn().mockResolvedValue(undefined),
      onWorktreeCreated: vi.fn(),
      onWorktreeRemoved: vi.fn(),
      t,
    }

    const hostEl = WorktreeActionHost(baseProps) as React.ReactElement<Record<string, unknown>>
    const CreateModal = hostEl.type as (props: Record<string, unknown>) => React.ReactNode
    const createProps = hostEl.props

    let tree = await hooks.flush(() => CreateModal(createProps))
    expect(fetchStatus).toHaveBeenCalledTimes(1)
    const searchInput = () => nodes(tree).find(n => n.type === 'input' && n.props.type === 'text')!
    ;(searchInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'search-me' } })
    tree = await hooks.flush(() => CreateModal(createProps))
    expect(searchInput().props.value).toBe('search-me')

    // Re-render with a fresh `t` callback reference -> must NOT re-fetch status or wipe search query
    const t2: PropsLocale<'git-worktree'>['t'] = (key, params) => t(key, params)
    tree = await hooks.flush(() => CreateModal({ ...createProps, t: t2 }))
    expect(fetchStatus).toHaveBeenCalledTimes(1)
    expect(searchInput().props.value).toBe('search-me')
  })
})
