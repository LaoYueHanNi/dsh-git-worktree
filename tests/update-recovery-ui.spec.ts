import { describe, expect, it, vi } from 'vitest'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { ROUTE_SESSION_CWD, type UpdateFailureDetails } from '../src/wire.ts'
import { en, zh, type GitWorktreeKey } from '../src/client/locales.ts'
import { buildUpdateAgentPrompt } from '../src/client/update-prompt.ts'
import { apply } from '../src/client/index.ts'
import type { SectionValue } from '../src/client/card-form.ts'
import type { BranchChipInjected } from '../src/client/slots.ts'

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

describe('buildUpdateAgentPrompt', () => {
  const tZh = makeTranslator(zh)
  const tEn = makeTranslator(en)

  it('builds a structured conflict prompt with files and continue command', () => {
    const details: UpdateFailureDetails = {
      kind: 'conflict',
      branch: 'feat/sync',
      upstream: 'origin/feat/sync',
      ahead: 2,
      behind: 3,
      dirty: 2,
      operation: 'rebase',
      conflictedFiles: ['src/routes.ts', 'src/client/BranchChip.tsx'],
    }
    const promptZh = buildUpdateAgentPrompt(details, 'E:/repo', tZh)
    expect(promptZh).toContain('变基')
    expect(promptZh).toContain('E:/repo')
    expect(promptZh).toContain('feat/sync')
    expect(promptZh).toContain('origin/feat/sync')
    expect(promptZh).toContain('src/routes.ts')
    expect(promptZh).toContain('src/client/BranchChip.tsx')
    expect(promptZh).toContain('git rebase --continue')

    const promptEn = buildUpdateAgentPrompt({ ...details, operation: 'merge' }, '/repo', tEn)
    expect(promptEn).toContain('Merge')
    expect(promptEn).toContain('git commit')
  })

  it('builds prompts for diverged (clean & dirty), dirty-only, and stash_conflict states', () => {
    const diverged = buildUpdateAgentPrompt({
      kind: 'diverged',
      branch: 'main',
      upstream: 'origin/main',
      ahead: 2,
      behind: 5,
      dirty: 3,
    }, '/repo', tZh)
    expect(diverged).toContain('本地领先 2 个提交，远程领先 5 个提交')
    expect(diverged).toContain('3 处未提交改动')

    const dirty = buildUpdateAgentPrompt({
      kind: 'dirty',
      branch: 'main',
      upstream: 'origin/main',
      ahead: 0,
      behind: 4,
      dirty: 2,
    }, '/repo', tZh)
    expect(dirty).toContain('落后 4 个提交')
    expect(dirty).toContain('2 处未提交改动')

    const stashConflict = buildUpdateAgentPrompt({
      kind: 'stash_conflict',
      branch: 'main',
      upstream: 'origin/main',
      ahead: 0,
      behind: 0,
      dirty: 1,
      conflictedFiles: ['README.md'],
    }, '/repo', tZh)
    expect(stashConflict).toContain('--autostash')
    expect(stashConflict).toContain('README.md')
    expect(stashConflict).toContain('git stash list')
  })
})

function buildMockClientCtx(options: {
  switchSessionDirectory: boolean
  workspaces: Array<{ workspaceId: string; path: string; sessionIds: string[] }>
  sessionsById?: Record<string, { id: string; blank: boolean; cwd?: string; projectionValues?: { workingDirectory?: string } }>
}) {
  let capturedChipInject: (() => BranchChipInjected) | undefined
  const startSession = vi.fn()
  const openSession = vi.fn()
  const createSession = vi.fn(async () => 'session-new')
  const createWorkspace = vi.fn(async ({ path }: { path: string }) => ({
    workspaceId: `ws-created:${path}`,
    path,
    sessionIds: [],
  }))
  const requestDraftInitialization = vi.fn(() => 'applied' as const)
  const binding = vi.fn((sessionId: string) => ({ sessionId, ctx: {} }))

  const formSnapshot: ConfigFormSnapshot<SectionValue> = {
    status: 'ready',
    value: { switchSessionDirectory: options.switchSessionDirectory },
    defaultValue: {},
    dirty: false,
    saving: false,
    error: undefined,
  } as unknown as ConfigFormSnapshot<SectionValue>

  const form: ConfigForm<SectionValue> = {
    getSnapshot: () => formSnapshot,
    subscribe: () => () => {},
    set: vi.fn(),
    save: vi.fn(),
    reset: vi.fn(),
  } as unknown as ConfigForm<SectionValue>

  const ctx = {
    effect: vi.fn(),
    get: vi.fn((name: string) => name === 'conversation' ? { input: { requestDraftInitialization } } : undefined),
    locale: { register: vi.fn(() => () => {}), bind: vi.fn(() => makeTranslator(zh)) },
    configForms: {
      get: vi.fn(() => form),
      describe: vi.fn(() => ({
        getSnapshot: () => ({ status: 'ready', sections: [] }),
        subscribe: () => () => {},
        ensure: vi.fn(async () => {}),
      })),
    },
    workspaces: {
      list: {
        getSnapshot: () => ({ items: options.workspaces, archivedSessionIds: [] }),
        subscribe: () => () => {},
      },
      create: createWorkspace,
      archiveSession: vi.fn(),
      delete: vi.fn(),
    },
    sessions: {
      list: {
        getSnapshot: () => ({ ids: Object.keys(options.sessionsById ?? {}), byId: options.sessionsById ?? {} }),
        subscribe: () => () => {},
      },
      create: createSession,
      binding,
      refreshProjections: vi.fn(async () => {}),
    },
    uiWorkspace: {
      startSession,
      openSession,
      connectWorkspace: vi.fn(),
    },
    slots: {
      inject: vi.fn((_name: string, fn: () => () => void) => fn()),
      register: vi.fn((reg: { name?: string; id?: string; inject?: () => BranchChipInjected }) => {
        if (reg.name === 'conversation.input.left' && reg.id === 'git-worktree' && reg.inject !== undefined) {
          capturedChipInject = reg.inject
        }
        return () => {}
      }),
    },
    connection: {},
    remote: {},
  }

  apply(ctx as never, {
    switchSessionDirectory: { get: () => options.switchSessionDirectory, subscribe: () => () => {} },
  })
  return {
    injected: capturedChipInject!(),
    startSession,
    openSession,
    createSession,
    createWorkspace,
    requestDraftInitialization,
    binding,
  }
}

describe('openSessionWithPrompt (1A prefill new session)', () => {
  it('opens a new session with prefilled draft on a matching standalone workspace', async () => {
    const harness = buildMockClientCtx({
      switchSessionDirectory: false,
      workspaces: [{ workspaceId: 'ws-main', path: '/repo', sessionIds: ['s1'] }],
    })

    const result = await harness.injected.openSessionWithPrompt!('/repo', 'resolve conflict prompt', { repoRoot: '/repo' })
    expect(result).toBe('prefilled')
    expect(harness.startSession).toHaveBeenCalledWith('ws-main', {
      prompt: 'resolve conflict prompt',
      whenDraftExists: 'append',
    })
  })

  it('creates a session switched to the linked worktree cwd and prefills draft in shared-workspace mode', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === ROUTE_SESSION_CWD) {
        return new Response(JSON.stringify({ sessionId: 'session-new', path: '/repo/.dsh/gitworktree/feat-a' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ facts: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      const harness = buildMockClientCtx({
        switchSessionDirectory: true,
        workspaces: [{ workspaceId: 'ws-parent', path: '/repo', sessionIds: ['s-old'] }],
        sessionsById: {
          's-old': { id: 's-old', blank: false, cwd: '/repo/.dsh/gitworktree/feat-a' },
        },
      })

      const result = await harness.injected.openSessionWithPrompt!(
        '/repo/.dsh/gitworktree/feat-a',
        'fix linked worktree conflict',
        { repoRoot: '/repo' },
      )
      expect(result).toBe('prefilled')
      expect(harness.createSession).toHaveBeenCalledWith({ workspaceId: 'ws-parent' })
      expect(fetchMock).toHaveBeenCalledWith(ROUTE_SESSION_CWD, expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ sessionId: 'session-new', path: '/repo/.dsh/gitworktree/feat-a' }),
      }))
      expect(harness.openSession).toHaveBeenCalledWith('session-new')
      expect(harness.requestDraftInitialization).toHaveBeenCalledWith(
        { sessionId: 'session-new', ctx: {} },
        { prompt: 'fix linked worktree conflict', whenDraftExists: 'append' },
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
