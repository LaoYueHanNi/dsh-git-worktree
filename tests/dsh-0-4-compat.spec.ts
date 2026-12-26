import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply as applyHost } from '../src/index.ts'
import {
  composeForgeService,
  fetchPrMeta,
  loadPrContext,
  resolvePrTarget,
  type ForgeServiceLike,
  type ForgeStatusSubserviceLike,
  type ForgeViewerSubserviceLike,
} from '../src/pr.ts'
import { apply as applyClient } from '../src/client/index.ts'
import { CONTEXT_MENU_ORDER } from '../src/client/context-menus.ts'
import {
  collectWorkspaceDirectoryPaths,
  collectWorktreeOwnership,
  hasForgeManagedWorktree,
} from '../src/client/session-directory.ts'
import type { BranchChipInjected } from '../src/client/slots.ts'
import { cleanupWorktreeAfterRemoval } from '../src/client/worktree-remove-flow.ts'
import { ROUTE_DEFERRED_ACTION, ROUTE_GROUP, ROUTE_REMOVE, ROUTE_SESSION_CWD, ROUTE_WORKTREES_ALL } from '../src/wire.ts'

describe('DSH 0.4.0 Forge split sub-services dual compatibility', () => {
  it('composes 0.4.0 forge:status and forge:viewer without touching un-injected properties on base', async () => {
    const base: ForgeServiceLike = {
      repositoryFromRemote: () => ({ forge: 'github', host: 'github.com', owner: 'org', name: 'app' }),
      changeRequestFromUrl: () => undefined,
      changeRequestUrl: ref => `https://github.com/${ref.repository.owner}/${ref.repository.name}/pull/${ref.number}`,
      readiness: async () => ({ state: 'ready', message: null, signIn: null }),
    }
    // Simulate Cordis 0.4.0 ReflectService throwing when accessing un-injected sub-services on `base`.
    Object.defineProperty(base, 'status', {
      configurable: true,
      get() { throw new Error('cannot get property "forge:status" without inject') },
    })
    Object.defineProperty(base, 'viewer', {
      configurable: true,
      get() { throw new Error('cannot get property "forge:viewer" without inject') },
    })

    const status: ForgeStatusSubserviceLike = {
      latest: () => ({
        snapshot: {
          url: 'https://github.com/org/app/pull/42',
          title: 'PR from forge:status.latest',
          state: 'open',
          draft: false,
          author: 'alice',
          headBranch: 'feat/x',
          baseBranch: 'main',
        },
      }),
      fetchChecks: async () => ({
        url: 'https://github.com/org/app/pull/99',
        title: 'PR from forge:status.fetchChecks',
        state: 'open',
        draft: true,
        author: 'bob',
        headBranch: 'feat/y',
        baseBranch: 'main',
      }),
    }
    const viewer: ForgeViewerSubserviceLike = {
      sources: () => [{
        forge: 'github',
        hosts: ['github.com'],
        filters: new Set(['review-requested']),
        maxItems: 25,
      }],
      list: async (_forge, query) => ({
        viewer: 'me',
        total: 1,
        items: [{
          ref: { repository: { forge: 'github', host: query.host, owner: 'org', name: 'app' }, number: 42 },
          url: 'https://github.com/org/app/pull/42',
          title: 'PR from forge:viewer.list',
          draft: false,
          author: { login: 'alice' },
          checksRollup: 'success',
          reviewDecision: 'approved',
          updatedAt: '2026-12-26T08:00:00Z',
        }],
      }),
    }

    const composed = composeForgeService(base, { status, viewer })
    expect(composed).toBeDefined()

    const ctxResult = await loadPrContext({
      repoRoot: '/repo',
      repoName: 'app',
      rawRemotes: [{ name: 'origin', url: 'https://github.com/org/app.git' }],
      worktrees: [{ path: '/repo', branch: 'main', main: true }],
      forge: composed,
    })
    expect(ctxResult.forge).toEqual({ available: true, readiness: 'ready' })
    expect(ctxResult.candidates).toHaveLength(1)
    expect(ctxResult.candidates[0]?.title).toBe('PR from forge:viewer.list')

    const resolved = resolvePrTarget({
      repoRoot: '/repo',
      input: '42',
      remotes: ctxResult.remotes,
      worktrees: [{ path: '/repo', branch: 'main', main: true }],
      localBranches: ['main'],
      forge: composed,
    })
    expect(resolved.meta?.title).toBe('PR from forge:status.latest')

    const fetched = await fetchPrMeta(composed, ctxResult.remotes[0], 'github', 99)
    expect(fetched?.title).toBe('PR from forge:status.fetchChecks')
  })

  it('registers separate optional inject scopes for forge, forge:status, and forge:viewer in host apply', () => {
    const requestedDeps: Array<readonly string[]> = []
    const fakeHostCtx = {
      inject(deps: readonly string[], cb: (scope: unknown) => void) {
        requestedDeps.push([...deps])
        if (deps.includes('forge') && deps.includes('forge:status')) {
          cb({
            forge: { status: { latest: () => undefined } },
            effect: (fn: () => unknown) => { fn(); return () => {} },
          })
        } else if (deps.includes('forge') && deps.includes('forge:viewer')) {
          cb({
            forge: { viewer: { sources: () => [], list: async () => ({ viewer: 'u', items: [], total: 0 }) } },
            effect: (fn: () => unknown) => { fn(); return () => {} },
          })
        } else if (deps.length === 1 && deps[0] === 'forge') {
          const strictBase = {
            repositoryFromRemote: () => undefined,
            changeRequestFromUrl: () => undefined,
            changeRequestUrl: () => '',
            readiness: async () => ({ state: 'ready', message: null }),
          }
          Object.defineProperty(strictBase, 'status', {
            get() { throw new Error('must not read status in forge-only scope') },
          })
          Object.defineProperty(strictBase, 'viewer', {
            get() { throw new Error('must not read viewer in forge-only scope') },
          })
          cb({
            forge: strictBase,
            effect: (fn: () => unknown) => { fn(); return () => {} },
          })
        }
      },
      effect: () => () => {},
    }

    expect(() => applyHost(fakeHostCtx as never, {})).not.toThrow()
    expect(requestedDeps).toContainEqual(['forge'])
    expect(requestedDeps).toContainEqual(['forge', 'forge:status'])
    expect(requestedDeps).toContainEqual(['forge', 'forge:viewer'])
  })
})

describe('DSH 0.4.0 Worktree split & multi-folder workspace client compatibility', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('recognizes both 0.3.x forgeWorktree and 0.4.0 sessionWorktree projections', () => {
    const state = {
      byId: {
        's-legacy': { cwd: '/repo', projectionValues: { forgeWorktree: { path: '/repo/.agents/worktrees/a' } } },
        's-v4-summary': { cwd: '/repo', projectionValues: { sessionWorktree: { path: '/repo/.agents/worktrees/b', branch: 'dsh-b' } } },
        's-v4-proj': { cwd: '/repo' },
        's-plugin': { cwd: '/repo', projectionValues: { sessionWorktree: null, forgeWorktree: null } },
      },
      projectionsBySession: {
        's-v4-proj': { values: { sessionWorktree: { path: '/repo/.agents/worktrees/c', branch: 'dsh-c' } } },
      },
    }
    expect(hasForgeManagedWorktree(state, 's-legacy')).toBe(true)
    expect(hasForgeManagedWorktree(state, 's-v4-summary')).toBe(true)
    expect(hasForgeManagedWorktree(state, 's-v4-proj')).toBe(true)
    expect(hasForgeManagedWorktree(state, 's-plugin')).toBe(false)
  })

  it('collects unique directory paths across Workspace main paths and 0.4.0 Environment resources', () => {
    const paths = collectWorkspaceDirectoryPaths(
      [
        { path: '/repos/app-a' },
        { path: '/repos/app-a/' },
      ],
      [
        {
          environmentId: 'env-1',
          resources: [
            { kind: 'dir', path: '/repos/app-a' },
            { kind: 'dir', path: '/repos/app-b' },
            { kind: 'file', path: '/repos/ignore-file.txt' },
          ],
        },
        {
          environmentId: 'env-2',
          resources: [
            { kind: 'dir', path: '/repos/app-c' },
          ],
        },
      ],
    )
    expect(paths).toEqual(['/repos/app-a', '/repos/app-b', '/repos/app-c'])
  })

  it('tracks and deletes all standalone Workspaces sharing the same removed worktree path', async () => {
    const workspaces = [
      { workspaceId: 'ws-main', path: '/repo', sessionIds: ['s-main'] },
      { workspaceId: 'ws-wt-1', path: '/repo/.dsh/gitworktree/feat', sessionIds: ['s-a'] },
      { workspaceId: 'ws-wt-2', path: '/repo/.dsh/gitworktree/feat', sessionIds: ['s-b'] },
    ]
    const sessions = {
      byId: {
        's-main': { cwd: '/repo', running: false, blank: false, updatedAt: 10 },
        's-a': { running: false, blank: false, updatedAt: 20 },
        's-b': { running: false, blank: false, updatedAt: 30 },
      },
    }
    const owned = collectWorktreeOwnership('/repo/.dsh/gitworktree/feat', workspaces, sessions, [])
    expect(owned.workspaceId).toBe('ws-wt-1')
    expect(owned.workspaceIds).toEqual(['ws-wt-1', 'ws-wt-2'])
    expect(owned.archiveIds.sort()).toEqual(['s-a', 's-b'])

    const archived: string[] = []
    const deleted: string[] = []
    await cleanupWorktreeAfterRemoval(
      {
        archiveSession: async (id) => { archived.push(id) },
        deleteWorkspace: async (id) => { deleted.push(id) },
      },
      {
        workspaceId: owned.workspaceId,
        workspaceIds: owned.workspaceIds,
        archiveSessionIds: owned.archiveIds,
      },
    )
    expect(archived.sort()).toEqual(['s-a', 's-b'])
    expect(deleted).toEqual(['ws-wt-1', 'ws-wt-2'])
  })

  it('positions workspace context menu after 0.4.0 archiveAllSessions (250) and before delete (300)', () => {
    expect(CONTEXT_MENU_ORDER.workspace).toBeGreaterThan(250)
    expect(CONTEXT_MENU_ORDER.workspace).toBeLessThan(300)
  })

  it('shadows both forge-panel.worktree and worktree-ui.option, bridges remote:worktreeUi, syncs environment folders, and honors preferredWorkspaceId', async () => {
    const registered: Array<{ options: Record<string, unknown>; component: unknown; disposed: boolean }> = []
    const cancelledWorktreeUi: string[] = []
    const startedWorkspaces: string[] = []
    const deletedWorkspaces: string[] = []
    const groupRequests: string[][] = []
    const scanRequests: string[][] = []
    let hideOfficial = true
    const hideListeners = new Set<() => void>()
    let envs = [{ environmentId: 'env-1', resources: [{ kind: 'dir', path: '/repo' }, { kind: 'dir', path: '/extra-repo' }] }]
    const envListeners = new Set<() => void>()

    vi.stubGlobal('fetch', async (url: string, init?: { body?: string }): Promise<Response> => {
      const body = init?.body === undefined ? {} : JSON.parse(init.body) as Record<string, unknown>
      if (url === ROUTE_GROUP) {
        groupRequests.push((body.paths as string[]) ?? [])
        return new Response(JSON.stringify({ facts: {} }), { status: 200 })
      }
      if (url === ROUTE_WORKTREES_ALL) {
        scanRequests.push((body.workspaces as string[]) ?? [])
        return new Response(JSON.stringify({ worktrees: [], legacyRoot: '/legacy', legacyRootExists: false }), { status: 200 })
      }
      if (url === ROUTE_SESSION_CWD) {
        return new Response(JSON.stringify({ sessionId: body.sessionId, path: body.path }), { status: 200 })
      }
      if (url === ROUTE_DEFERRED_ACTION) {
        return new Response(JSON.stringify({ state: null }), { status: 200 })
      }
      if (url === ROUTE_REMOVE) {
        return new Response(JSON.stringify({ path: body.path, pruned: false }), { status: 200 })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    })

    const strictRemote: Record<string, unknown> = { $host: { home: '/home/u', isLoopback: true } }
    Object.defineProperty(strictRemote, 'worktreeUi', {
      configurable: true,
      get() { throw new Error('cannot read remote.worktreeUi without inject') },
    })

    const ctx = {
      locale: { register: () => () => {} },
      effect: (fn: () => unknown) => { fn(); return () => {} },
      remote: strictRemote,
      inject(deps: readonly string[], cb: (scope: unknown) => void) {
        if (deps.includes('remote:worktreeUi')) {
          cb({
            remote: {
              worktreeUi: {
                cancelWorktree: async (sessionId: string) => { cancelledWorktreeUi.push(sessionId) },
              },
            },
            effect: () => () => {},
          })
        }
      },
      workspaces: {
        list: {
          getSnapshot: () => ({
            items: [
              { workspaceId: 'ws-a', path: '/repo', sessionIds: [] },
              { workspaceId: 'ws-b', path: '/repo', sessionIds: [] },
              { workspaceId: 'ws-wt-1', path: '/repo/.dsh/gitworktree/f', sessionIds: [] },
              { workspaceId: 'ws-wt-2', path: '/repo/.dsh/gitworktree/f', sessionIds: [] },
            ],
            archivedSessionIds: [],
          }),
          subscribe: () => () => {},
        },
        environments: {
          getSnapshot: () => envs,
          subscribe: (fn: () => void) => { envListeners.add(fn); return () => { envListeners.delete(fn) } },
        },
        create: async (input: { path: string }) => ({ workspaceId: `new:${input.path}` }),
        archiveSession: async () => {},
        delete: async (wsId: string) => { deletedWorkspaces.push(wsId) },
      },
      sessions: {
        list: {
          getSnapshot: () => ({ byId: {} }),
          subscribe: () => () => {},
        },
      },
      uiWorkspace: {
        startSession: (wsId: string) => { startedWorkspaces.push(wsId) },
      },
      slots: {
        inject: (_name: string, factory: () => unknown) => {
          const dispose = factory()
          return typeof dispose === 'function' ? dispose as () => void : () => {}
        },
        register: (options: Record<string, unknown>, component: unknown) => {
          const entry = { options, component, disposed: false }
          registered.push(entry)
          return () => { entry.disposed = true }
        },
      },
      configForms: {
        get: () => ({
          getSnapshot: () => ({ status: 'ready', value: {}, user: undefined, writable: true }),
          subscribe: () => () => {},
        }),
        describe: () => ({
          getSnapshot: () => ({ status: 'ready', view: { namespaces: [{ ns: 'git-worktree' }] } }),
          subscribe: () => () => {},
          ensure: async () => {},
        }),
      },
    }

    applyClient(ctx as never, {
      hideOfficialWorktreeEntry: {
        get: () => hideOfficial,
        subscribe: (fn) => { hideListeners.add(fn); return () => { hideListeners.delete(fn) } },
      },
      switchSessionDirectory: {
        get: () => true,
        subscribe: () => () => {},
      },
    })

    // 1. Both 0.3.x and 0.4.0 hero worktree entries are shadowed at priority -10.
    const heroOverrides = registered.filter(r => r.options.name === 'conversation.hero.options' && !r.disposed)
    expect(heroOverrides.map(r => r.options.id)).toEqual(['forge-panel.worktree', 'worktree-ui.option'])
    expect(heroOverrides.every(r => r.options.priority === -10)).toBe(true)

    // 2. Deferred dock sits at order 6 (distinct from official worktree-ui.progress at order 5).
    const deferredDock = registered.find(r => r.options.name === 'conversation.input.dock' && r.options.id === 'git-worktree-deferred')
    expect(deferredDock?.options.order).toBe(6)

    // 3. Initial git cache sync includes extra directory from 0.4.0 Workspace Environments.
    expect(groupRequests.some(paths => paths.includes('/repo') && paths.includes('/extra-repo'))).toBe(true)

    // 4. Environment update triggers re-sync with newly added folder.
    envs = [{ environmentId: 'env-1', resources: [{ kind: 'dir', path: '/repo' }, { kind: 'dir', path: '/added-repo' }] }]
    for (const fn of envListeners) fn()
    expect(groupRequests.some(paths => paths.includes('/added-repo'))).toBe(true)

    // 5. Manager listWorktrees passes all environment directories too.
    const cardReg = registered.find(r => r.options.name === 'plugins.bundle.config')!
    const manager = (cardReg.options.inject as () => { manager: { listWorktrees: () => Promise<unknown> } })().manager
    await manager.listWorktrees()
    expect(scanRequests.at(-1)).toContain('/added-repo')

    // 6. adoptWorktree honors preferredWorkspaceId when multiple Workspaces share `/repo`.
    const chipReg = registered.find(r => r.options.name === 'conversation.input.left')!
    const chip = (chipReg.options.inject as () => BranchChipInjected)()
    await chip.adoptWorktree('/repo', { preferredWorkspaceId: 'ws-b' })
    expect(startedWorkspaces).toEqual(['ws-b'])

    // 7. Reusing a blank session calls 0.4.0 remote.worktreeUi.cancelWorktree.
    await chip.adoptWorktree('/repo/.dsh/gitworktree/new-wt', {
      reuseBlankSessionId: 'blank-42',
      repoRoot: '/repo',
    })
    expect(cancelledWorktreeUi).toContain('blank-42')

    // 8. Removing a worktree with two standalone Workspaces deletes both without touching `/repo`.
    await chip.removeWorktree('/repo/.dsh/gitworktree/f', false)
    expect(deletedWorkspaces).toEqual(['ws-wt-1', 'ws-wt-2'])

    // 9. Toggling hideOfficialWorktreeEntry off disposes both hero overrides.
    hideOfficial = false
    for (const fn of hideListeners) fn()
    expect(registered.filter(r => r.options.name === 'conversation.hero.options' && !r.disposed)).toEqual([])
  })
})
