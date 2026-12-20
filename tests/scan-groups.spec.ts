import { describe, expect, it } from 'vitest'
import type { WorktreeScanEntry } from '../src/wire.ts'
import { filterScanEntriesByRepo, groupScanEntries } from '../src/client/scan-groups.ts'

describe('scan-groups repository scoping', () => {
  it('filters by canonical repoRoot when supplied, distinguishing same-basename repositories', () => {
    const entries: WorktreeScanEntry[] = [
      { path: '/work/a/app/.dsh/gitworktree/feat-1', repoRoot: '/work/a/app', repoName: 'app', branch: 'feat-1', source: 'project' },
      { path: '/work/b/app/.dsh/gitworktree/feat-2', repoRoot: '/work/b/app', repoName: 'app', branch: 'feat-2', source: 'project' },
      { path: '/legacy/orphan', repoName: null, branch: null, source: 'legacy' },
    ]

    const scoped = filterScanEntriesByRepo(entries, { repoRoot: '/work/a/app', repoName: 'app' })
    expect(scoped).toEqual([entries[0]])
    expect(groupScanEntries(scoped)).toEqual([
      { repoName: 'app', source: 'project', entries: [entries[0]] },
    ])
  })

  it('falls back to repoName matching when an older host omits repoRoot', () => {
    const entries: WorktreeScanEntry[] = [
      { path: '/legacy/app-feat', repoName: 'app', branch: 'feat', source: 'legacy' },
      { path: '/legacy/other-fix', repoName: 'other', branch: 'fix', source: 'legacy' },
    ]

    const scoped = filterScanEntriesByRepo(entries, { repoRoot: '/code/app', repoName: 'app' })
    expect(scoped).toEqual([entries[0]])
  })

  it('orders groups as project -> official -> legacy -> orphans', () => {
    const entries: WorktreeScanEntry[] = [
      { path: '/legacy/orphan', repoName: null, branch: null, source: 'legacy' },
      { path: '/legacy/app-old', repoRoot: '/code/app', repoName: 'app', branch: 'old', source: 'legacy' },
      { path: '/code/app/.agents/worktrees/dsh-1', repoRoot: '/code/app', repoName: 'app', branch: 'dsh-1', source: 'official' },
      { path: '/code/app/.dsh/gitworktree/feat-1', repoRoot: '/code/app', repoName: 'app', branch: 'feat-1', source: 'project' },
    ]
    expect(groupScanEntries(entries).map(group => group.source)).toEqual([
      'project',
      'official',
      'legacy',
      'orphans',
    ])
  })

  it('keeps same-named repositories with distinct repoRoots in separate groups with disambiguated displayNames', () => {
    const entries: WorktreeScanEntry[] = [
      { path: '/work/b/app/.dsh/gitworktree/feat-2', repoRoot: '/work/b/app', repoName: 'app', branch: 'feat-2', source: 'project' },
      { path: '/work/a/app/.dsh/gitworktree/feat-1', repoRoot: '/work/a/app', repoName: 'app', branch: 'feat-1', source: 'project' },
    ]
    const groups = groupScanEntries(entries)
    expect(groups).toHaveLength(2)
    expect(groups[0]).toEqual({
      repoName: 'app',
      repoRoot: '/work/a/app',
      displayName: 'a/app',
      source: 'project',
      entries: [entries[1]],
    })
    expect(groups[1]).toEqual({
      repoName: 'app',
      repoRoot: '/work/b/app',
      displayName: 'b/app',
      source: 'project',
      entries: [entries[0]],
    })
  })

  it('expands parent directory segments until same-named repo displayNames are unique', () => {
    const entries: WorktreeScanEntry[] = [
      { path: '/x/team/app/.dsh/gitworktree/main', repoRoot: '/x/team/app', repoName: 'app', branch: 'main', source: 'project' },
      { path: '/y/team/app/.dsh/gitworktree/dev', repoRoot: '/y/team/app', repoName: 'app', branch: 'dev', source: 'project' },
    ]
    const groups = groupScanEntries(entries)
    expect(groups.map(group => group.displayName)).toEqual(['x/team/app', 'y/team/app'])
    expect(groups.map(group => group.repoRoot)).toEqual(['/x/team/app', '/y/team/app'])
  })
})
