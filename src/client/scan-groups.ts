/**
 * The worktree manager's display grouping: scan entries under their
 * repository AND storage origin — project-internal layout first (the current
 * default), the legacy central location behind it (its worktrees stay put
 * and keep working, the badge says why they look different), unrecognized
 * directories trailing as their own group. Pure data — the modal only
 * renders what this returns, and the unit tests read it without pulling the
 * component's CSS chain.
 *
 * @module git-worktree/client/scan-groups
 */

import type { UpdateInProgressOp, WorktreeScanEntry } from '../wire.ts'
import { pathKey } from './worktree-prune.ts'

/** Per-worktree status facts used to prioritize and filter manager rows. */
export interface WorktreeAttentionFact {
  readonly dirty: number
  readonly ahead: number | undefined
  readonly merged?: boolean
  readonly inProgressOp?: UpdateInProgressOp
  readonly conflicted?: boolean
}

export type WorktreeAttentionMap = Readonly<Record<string, WorktreeAttentionFact | undefined>>

/** Lightweight status filter tabs in the worktree manager modal. */
export type WorktreeStatusFilter = 'all' | 'attention' | 'merged'

/**
 * Attention priority rank for sorting worktrees within each repository group
 * (lower = more urgent):
 * 0. Conflict or merge/rebase/cherry-pick/revert in progress
 * 1. Uncommitted working-tree changes (`dirty > 0`)
 * 2. Unpushed commits ahead of upstream (`ahead > 0`)
 * 3. Merged into main HEAD and ready to clean (`merged === true`)
 * 4. Clean / normal
 */
export function worktreeAttentionRank(
  entry: WorktreeScanEntry,
  fact?: WorktreeAttentionFact,
): 0 | 1 | 2 | 3 | 4 {
  if (fact?.conflicted === true || fact?.inProgressOp !== undefined || entry.inProgressOp !== undefined) {
    return 0
  }
  if ((fact?.dirty ?? 0) > 0) return 1
  if ((fact?.ahead ?? 0) > 0) return 2
  if (fact?.merged === true) return 3
  return 4
}

/** Whether a worktree scan entry matches the active manager status filter. */
export function matchesWorktreeStatusFilter(
  entry: WorktreeScanEntry,
  filter: WorktreeStatusFilter,
  fact?: WorktreeAttentionFact,
): boolean {
  if (filter === 'all') return true
  if (entry.repoName === null) return false
  if (filter === 'attention') return worktreeAttentionRank(entry, fact) <= 2
  return fact?.merged === true
}

/** Filter scanned worktree entries by the active status filter. */
export function filterScanEntriesByStatus(
  entries: readonly WorktreeScanEntry[],
  filter: WorktreeStatusFilter,
  inspects?: WorktreeAttentionMap,
): WorktreeScanEntry[] {
  if (filter === 'all') return [...entries]
  return entries.filter(entry => matchesWorktreeStatusFilter(entry, filter, inspects?.[entry.path]))
}

/** Target repository used when scoping the worktree manager modal to one repo. */
export interface RepoScopeFilter {
  readonly repoRoot: string
  readonly repoName: string
}

/**
 * Filter scanned worktree entries to those belonging to one repository.
 * Prefers exact canonical `repoRoot` matching when the host supplies it and
 * falls back to `repoName` for older host responses. Orphan entries (repoName
 * === null) are excluded while scoped.
 */
export function filterScanEntriesByRepo(
  entries: readonly WorktreeScanEntry[],
  repo: RepoScopeFilter,
): WorktreeScanEntry[] {
  const targetRoot = pathKey(repo.repoRoot)
  return entries.filter((entry) => {
    if (entry.repoName === null) return false
    if (entry.repoRoot !== undefined) return pathKey(entry.repoRoot) === targetRoot
    return entry.repoName === repo.repoName
  })
}

/** One display group: `repoName` names the repository; null = the
 * unrecognized (non-git) group, always ordered last. `source` names which
 * storage location the group's rows live in ('orphans' for the trailing
 * group, where rows may come from either location). When multiple distinct
 * `repoRoot` paths share the same `repoName` under one `source`, `repoRoot`
 * and `displayName` are populated to keep the groups separate and legible. */
export interface ScanGroup {
  readonly repoName: string | null
  readonly source: 'legacy' | 'project' | 'official' | 'orphans'
  readonly entries: readonly WorktreeScanEntry[]
  readonly repoRoot?: string
  readonly displayName?: string
}

const SOURCE_ORDER: Record<'project' | 'official' | 'legacy', number> = {
  project: 0,
  official: 1,
  legacy: 2,
}

function splitPathSegments(raw: string): string[] {
  return raw.replace(/\\/g, '/').split('/').filter(Boolean)
}

function disambiguateRepoLabels(
  roots: readonly (string | undefined)[],
  repoName: string,
): Map<string, string> {
  const uniqueRoots = [...new Set(roots.filter((root): root is string => root !== undefined))]
  const result = new Map<string, string>()
  if (uniqueRoots.length === 0) return result
  const split = new Map(uniqueRoots.map(root => [root, splitPathSegments(root)] as const))
  let depth = 2
  const maxDepth = Math.max(2, ...[...split.values()].map(parts => parts.length))
  while (depth <= maxDepth) {
    const labels = new Map<string, string>()
    const counts = new Map<string, number>()
    for (const root of uniqueRoots) {
      const parts = split.get(root) ?? []
      const label = parts.length > 0 ? parts.slice(-depth).join('/') : repoName
      labels.set(root, label)
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    const allUnique = [...counts.values()].every(count => count === 1)
    if (allUnique || depth === maxDepth) {
      for (const [root, label] of labels) result.set(root, label)
      break
    }
    depth += 1
  }
  return result
}

/** Group the scan for display: project groups first, official worktree groups
 * next, legacy groups behind them, repositories alphabetical within a source,
 * rows within a group ordered by attention priority (conflicts/in-progress →
 * dirty → unpushed ahead → merged → clean) and then numeric-aware branch name.
 * Same-named repositories with distinct `repoRoot` paths stay in separate
 * groups with disambiguated `displayName` labels. Grouping is display-order
 * only — the removal flows address rows by path. */
export function groupScanEntries(
  entries: readonly WorktreeScanEntry[],
  inspects?: WorktreeAttentionMap,
): ScanGroup[] {
  const byKey = new Map<string, {
    source: 'legacy' | 'project' | 'official'
    repoName: string
    repoRoot: string | undefined
    list: WorktreeScanEntry[]
  }>()
  const orphans: WorktreeScanEntry[] = []
  for (const entry of entries) {
    if (entry.repoName === null) {
      orphans.push(entry)
      continue
    }
    const rootKey = entry.repoRoot !== undefined ? pathKey(entry.repoRoot) : undefined
    const key = `${entry.source}\u0000${rootKey ?? entry.repoName}`
    const bucket = byKey.get(key)
    if (bucket === undefined) {
      byKey.set(key, {
        source: entry.source,
        repoName: entry.repoName,
        repoRoot: entry.repoRoot,
        list: [entry],
      })
    } else {
      bucket.list.push(entry)
    }
  }

  const bucketsBySourceAndName = new Map<string, Array<{ repoRoot: string | undefined }>>()
  for (const bucket of byKey.values()) {
    const nameKey = `${bucket.source}\u0000${bucket.repoName}`
    const group = bucketsBySourceAndName.get(nameKey)
    if (group === undefined) bucketsBySourceAndName.set(nameKey, [bucket])
    else group.push(bucket)
  }

  const labelByKey = new Map<string, string>()
  for (const [nameKey, group] of bucketsBySourceAndName) {
    if (group.length < 2) continue
    const sep = nameKey.indexOf('\u0000')
    const source = nameKey.slice(0, sep)
    const repoName = nameKey.slice(sep + 1)
    const labels = disambiguateRepoLabels(group.map(item => item.repoRoot), repoName)
    for (const item of group) {
      const rootKey = item.repoRoot !== undefined ? pathKey(item.repoRoot) : undefined
      const key = `${source}\u0000${rootKey ?? repoName}`
      const displayName = item.repoRoot !== undefined ? labels.get(item.repoRoot) : repoName
      if (displayName !== undefined) labelByKey.set(key, displayName)
    }
  }

  const cmp = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true })
  const groups = [...byKey.entries()]
    .sort(([, a], [, b]) => {
      if (a.source !== b.source) return SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source]
      const byName = cmp(a.repoName, b.repoName)
      if (byName !== 0) return byName
      return cmp(a.repoRoot ?? '', b.repoRoot ?? '')
    })
    .map(([key, { source, repoName, repoRoot, list }]) => {
      const displayName = labelByKey.get(key)
      const sortedEntries = list.slice().sort((a, b) => {
        const rankDiff = worktreeAttentionRank(a, inspects?.[a.path]) - worktreeAttentionRank(b, inspects?.[b.path])
        if (rankDiff !== 0) return rankDiff
        const byBranch = cmp(a.branch ?? '', b.branch ?? '')
        if (byBranch !== 0) return byBranch
        return cmp(a.path, b.path)
      })
      if (displayName === undefined) {
        return { repoName, source, entries: sortedEntries }
      }
      return {
        repoName,
        source,
        entries: sortedEntries,
        ...(repoRoot === undefined ? {} : { repoRoot }),
        displayName,
      }
    })
  return orphans.length > 0 ? [...groups, { repoName: null, source: 'orphans' as const, entries: orphans }] : groups
}
