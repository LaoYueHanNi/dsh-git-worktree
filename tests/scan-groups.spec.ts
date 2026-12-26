import { describe, expect, it } from 'vitest'
import type { WorktreeScanEntry } from '../src/wire.ts'
import {
  filterScanEntriesByRepo,
  filterScanEntriesByStatus,
  groupScanEntries,
  matchesWorktreeStatusFilter,
  worktreeAttentionRank,
  type WorktreeAttentionMap,
} from '../src/client/scan-groups.ts'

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

  it('orders worktrees within each repo group by attention priority then numeric branch name', () => {
    const entries: WorktreeScanEntry[] = [
      { path: '/wt/clean-a', repoRoot: '/code/app', repoName: 'app', branch: 'alpha-clean', source: 'project' },
      { path: '/wt/merged', repoRoot: '/code/app', repoName: 'app', branch: 'beta-merged', source: 'project' },
      { path: '/wt/ahead', repoRoot: '/code/app', repoName: 'app', branch: 'gamma-ahead', source: 'project' },
      { path: '/wt/dirty-2', repoRoot: '/code/app', repoName: 'app', branch: 'feat/v10', source: 'project' },
      { path: '/wt/dirty-1', repoRoot: '/code/app', repoName: 'app', branch: 'feat/v2', source: 'project' },
      { path: '/wt/rebase', repoRoot: '/code/app', repoName: 'app', branch: 'zeta-rebase', source: 'project', inProgressOp: 'rebase' },
      { path: '/wt/conflict', repoRoot: '/code/app', repoName: 'app', branch: 'delta-conflict', source: 'project' },
    ]
    const inspects: WorktreeAttentionMap = {
      '/wt/clean-a': { dirty: 0, ahead: 0, merged: false },
      '/wt/merged': { dirty: 0, ahead: 0, merged: true },
      '/wt/ahead': { dirty: 0, ahead: 3, merged: false },
      '/wt/dirty-2': { dirty: 1, ahead: 0, merged: true },
      '/wt/dirty-1': { dirty: 2, ahead: 0, merged: false },
      '/wt/rebase': { dirty: 0, ahead: 0, merged: false },
      '/wt/conflict': { dirty: 4, ahead: 1, merged: false, conflicted: true, inProgressOp: 'merge' },
    }

    expect(worktreeAttentionRank(entries[6]!, inspects['/wt/conflict'])).toBe(0)
    expect(worktreeAttentionRank(entries[5]!, inspects['/wt/rebase'])).toBe(0)
    expect(worktreeAttentionRank(entries[4]!, inspects['/wt/dirty-1'])).toBe(1)
    expect(worktreeAttentionRank(entries[2]!, inspects['/wt/ahead'])).toBe(2)
    expect(worktreeAttentionRank(entries[1]!, inspects['/wt/merged'])).toBe(3)
    expect(worktreeAttentionRank(entries[0]!, inspects['/wt/clean-a'])).toBe(4)

    const groups = groupScanEntries(entries, inspects)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.entries.map(e => e.branch)).toEqual([
      'delta-conflict',
      'zeta-rebase',
      'feat/v2',
      'feat/v10',
      'gamma-ahead',
      'beta-merged',
      'alpha-clean',
    ])
  })

  it('filters entries by status (all / attention / merged) cleanly', () => {
    const entries: WorktreeScanEntry[] = [
      { path: '/wt/conflict', repoRoot: '/code/app', repoName: 'app', branch: 'fix/conflict', source: 'project' },
      { path: '/wt/dirty', repoRoot: '/code/app', repoName: 'app', branch: 'feat/dirty', source: 'project' },
      { path: '/wt/ahead', repoRoot: '/code/app', repoName: 'app', branch: 'feat/ahead', source: 'project' },
      { path: '/wt/merged', repoRoot: '/code/app', repoName: 'app', branch: 'feat/merged', source: 'project' },
      { path: '/wt/clean', repoRoot: '/code/app', repoName: 'app', branch: 'feat/clean', source: 'project' },
      { path: '/wt/orphan', repoName: null, branch: null, source: 'legacy' },
    ]
    const inspects: WorktreeAttentionMap = {
      '/wt/conflict': { dirty: 1, ahead: 0, conflicted: true },
      '/wt/dirty': { dirty: 2, ahead: 0, merged: false },
      '/wt/ahead': { dirty: 0, ahead: 2, merged: false },
      '/wt/merged': { dirty: 0, ahead: 0, merged: true },
      '/wt/clean': { dirty: 0, ahead: 0, merged: false },
    }

    expect(filterScanEntriesByStatus(entries, 'all', inspects)).toHaveLength(6)
    expect(filterScanEntriesByStatus(entries, 'attention', inspects).map(e => e.branch)).toEqual([
      'fix/conflict',
      'feat/dirty',
      'feat/ahead',
    ])
    expect(filterScanEntriesByStatus(entries, 'merged', inspects).map(e => e.branch)).toEqual([
      'feat/merged',
    ])
    expect(matchesWorktreeStatusFilter(entries[5]!, 'attention')).toBe(false)
    expect(matchesWorktreeStatusFilter(entries[5]!, 'merged')).toBe(false)
  })
})
