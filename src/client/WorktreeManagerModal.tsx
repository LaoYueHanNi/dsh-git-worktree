/**
 * WorktreeManagerModal: the settings card's second-level dialog listing EVERY
 * direct child of the worktree storage root — across repositories, orphan
 * directories included.
 *
 * @module git-worktree/client/WorktreeManagerModal
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconCopyOutlineRegular,
  IconFolderCloseRegular,
  IconRefreshOutlineRegular,
  IconRightUpOutlineRegular,
  Modal,
  PathLabel,
  Tag,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { UpdateInProgressOp, WorktreeScanEntry } from '../wire.ts'
import { requestDeleteBranch, requestRestoreBranch } from './api.ts'
import { timeLabel } from './relative-time.ts'
import { mapLimit } from './concurrency.ts'
import {
  filterScanEntriesByRepo,
  filterScanEntriesByStatus,
  groupScanEntries,
  type RepoScopeFilter,
  type WorktreeAttentionFact,
  type WorktreeStatusFilter,
} from './scan-groups.ts'
import { RemoveConfirmModal } from './RemoveConfirmModal.tsx'
import { emitToast } from './toast-bus.ts'
import { deleteBranchAfterRemoval, removeWorktreeFully } from './worktree-remove-flow.ts'
import { freshestUpdatedAt, pathKey } from './worktree-prune.ts'
import css from './WorktreeManagerModal.module.css'

/** Structural minimums of the browser facts the dialog reads; the slot
 * entry injects these from the framework snapshots. */
export interface WorktreeManagerFace {
  readonly listWorktrees: () => Promise<{
    worktrees: WorktreeScanEntry[]
    legacyRoot: string
    legacyRootExists: boolean
    truncated?: boolean
  }>
  readonly describeStorage: () => Promise<{ legacyRoot: string; legacyRootExists: boolean }>
  readonly inspectWorktree: (
    path: string,
    options?: { readonly includeMerged?: boolean },
  ) => Promise<WorktreeAttentionFact>
  readonly workspaces: () => ReadonlyArray<{ workspaceId: string; path: string; sessionIds: readonly string[] }>
  readonly sessionById: (sessionId: string) => { running: boolean; blank: boolean; origin?: 'subagent'; updatedAt: number } | undefined
  readonly archivedSessionIds: () => readonly string[]
  readonly removeWorktree: (path: string, force: boolean) => Promise<void>
  readonly deleteBranch?: (repoPath: string, name: string, force?: boolean) => Promise<void>
  readonly probeDirectories: (paths: readonly string[]) =>
    Promise<{ exists: Readonly<Record<string, boolean>> } | undefined>
  readonly purgeDirectory: (path: string) => Promise<void>
  readonly archiveSession: (sessionId: string) => Promise<unknown>
  readonly deleteWorkspace: (workspaceId: string) => Promise<unknown>
  /**
   * Optional dual-mode ownership resolver (standalone workspace + shared
   * session-directory mode). When provided, running checks, activity timestamps,
   * archive sets, and workspace deletion all ride this unified resolver.
   */
  readonly describeWorktreeOwnership?: (path: string) => {
    readonly running: boolean
    readonly workspaceId?: string | undefined
    readonly workspaceIds?: readonly string[] | undefined
    readonly archiveIds: readonly string[]
    readonly activity: number
    readonly mode?: 'standalone' | 'session' | 'none' | undefined
  }
  /** Register the directory as a workspace (or switch session cwd in shared mode) and open a session in it. */
  readonly openWorktree?: (path: string, repoRoot?: string) => Promise<void>
  /** Optional live subscription for workspace/session running-state updates. */
  readonly subscribe?: (listener: () => void) => () => void
  /** Optional notification after a worktree or orphan folder is removed. */
  readonly onWorktreeRemoved?: (path: string) => void
}

export interface WorktreeManagerModalProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly face: WorktreeManagerFace
  readonly t: PropsLocale<'git-worktree'>['t']
  /** When opened from a workspace context menu, default to showing only this repository's worktrees. */
  readonly initialRepoFilter?: RepoScopeFilter | undefined
}

type ScanState =
  | { status: 'loading' }
  | { status: 'ready'; entries: WorktreeScanEntry[]; truncated: boolean }
  | { status: 'error'; error: string }

/** Per-directory pre-delete facts, probed for every valid row up front. */
type InspectFact = WorktreeAttentionFact
type InspectMap = Readonly<Record<string, InspectFact>>
type InspectErrorMap = Readonly<Record<string, string>>

function opBadgeKey(op: UpdateInProgressOp | undefined, conflicted: boolean): Parameters<PropsLocale<'git-worktree'>['t']>[0] | null {
  if (conflicted) {
    if (op === 'merge') return 'manager.opMergeConflict'
    if (op === 'rebase') return 'manager.opRebaseConflict'
    if (op === 'cherry-pick') return 'manager.opCherryPickConflict'
    if (op === 'revert') return 'manager.opRevertConflict'
    return 'manager.conflictedBadge'
  }
  if (op === 'merge') return 'manager.opMerge'
  if (op === 'rebase') return 'manager.opRebase'
  if (op === 'cherry-pick') return 'manager.opCherryPick'
  if (op === 'revert') return 'manager.opRevert'
  return null
}

/** Filter worktrees that are safe to batch-clean: plugin-managed, clean, idle, not mid-operation/conflicted, and merged into main HEAD. */
export function collectMergedCleanupCandidates(
  entries: readonly WorktreeScanEntry[],
  inspects: InspectMap,
  isRunning: (path: string) => boolean,
): WorktreeScanEntry[] {
  return entries.filter((entry) => {
    if (entry.source === 'official') return false
    if (entry.repoName === null || entry.branch === null) return false
    if (entry.inProgressOp !== undefined) return false
    if (isRunning(entry.path)) return false
    const fact = inspects[entry.path]
    return fact !== undefined
      && fact.dirty === 0
      && fact.merged === true
      && fact.conflicted !== true
      && fact.inProgressOp === undefined
  })
}

/** Concurrent inspects while the dialog loads. */
const INSPECT_CONCURRENCY = 8
/** Fallback poll interval (ms) for live session running state when no subscribe hook is injected. */
const RUNNING_POLL_MS = 1000

/** Read the current set of normalized paths that hold a running session. */
function collectRunningPaths(face: WorktreeManagerFace, entries: readonly WorktreeScanEntry[]): ReadonlySet<string> {
  const running = new Set<string>()
  if (face.describeWorktreeOwnership !== undefined) {
    for (const entry of entries) {
      if (face.describeWorktreeOwnership(entry.path).running) running.add(pathKey(entry.path))
    }
    return running
  }
  for (const workspace of face.workspaces()) {
    for (const sessionId of workspace.sessionIds) {
      if (face.sessionById(sessionId)?.running === true) {
        running.add(pathKey(workspace.path))
        break
      }
    }
  }
  return running
}

/** Check whether a single directory currently holds a running session. */
function isPathRunning(face: WorktreeManagerFace, targetPath: string): boolean {
  if (face.describeWorktreeOwnership !== undefined) {
    return face.describeWorktreeOwnership(targetPath).running
  }
  const key = pathKey(targetPath)
  for (const workspace of face.workspaces()) {
    if (pathKey(workspace.path) !== key) continue
    for (const sessionId of workspace.sessionIds) {
      if (face.sessionById(sessionId)?.running === true) return true
    }
  }
  return false
}

interface RemoveTarget {
  readonly path: string
  readonly branch: string | null
  readonly repoRoot?: string | undefined
  readonly kind: 'git' | 'orphan'
}

interface ForceDeleteBranchPrompt {
  readonly repoRoot: string
  readonly branch: string
  readonly ahead?: number
}

/** The sessions of `workspace.sessionIds` the removal flow will archive. */
function archiveIdsFor(face: WorktreeManagerFace, sessionIds: readonly string[]): string[] {
  const archived = new Set(face.archivedSessionIds())
  const ids: string[] = []
  for (const sessionId of sessionIds) {
    const summary = face.sessionById(sessionId)
    if (summary === undefined) continue
    if (summary.blank || summary.origin === 'subagent') continue
    if (!archived.has(sessionId)) ids.push(sessionId)
  }
  return ids
}

/** Build the hover tooltip for the open-session action button on a manager row. */
export function openWorktreeTooltip(
  source: WorktreeScanEntry['source'],
  t: PropsLocale<'git-worktree'>['t'],
): string {
  const base = t('manager.openSession')
  return source === 'official' ? `${base}\n${t('manager.openSessionOfficialHint')}` : base
}

export function WorktreeManagerModal({ open, onClose, face, t, initialRepoFilter }: WorktreeManagerModalProps) {
  const [scan, setScan] = useState<ScanState>({ status: 'loading' })
  const [refreshing, setRefreshing] = useState(false)
  const [openingPath, setOpeningPath] = useState<string | null>(null)
  const [inspects, setInspects] = useState<InspectMap>({})
  const [inspectErrors, setInspectErrors] = useState<InspectErrorMap>({})
  const [, setLiveTick] = useState(0)
  const [removeTarget, setRemoveTarget] = useState<RemoveTarget | null>(null)
  const [removeDeleteBranch, setRemoveDeleteBranch] = useState(false)
  const [forceBranchPrompt, setForceBranchPrompt] = useState<ForceDeleteBranchPrompt | null>(null)
  const [forcingBranch, setForcingBranch] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [cleanModalOpen, setCleanModalOpen] = useState(false)
  const [cleaningMerged, setCleaningMerged] = useState(false)
  const [scopedToRepo, setScopedToRepo] = useState<boolean>(initialRepoFilter !== undefined)
  const [statusFilter, setStatusFilter] = useState<WorktreeStatusFilter>('all')
  const [now, setNow] = useState(() => Date.now())
  const scanGenRef = useRef(0)

  const workspaceAt = useMemo(() => {
    const byPath = new Map(face.workspaces().map(ws => [pathKey(ws.path), ws] as const))
    return (path: string) => byPath.get(pathKey(path))
  }, [face, scan, now])

  const loadWorktrees = useCallback((showLoadingState: boolean): void => {
    const gen = ++scanGenRef.current
    setNow(Date.now())
    if (showLoadingState) {
      setScan({ status: 'loading' })
      setInspects({})
      setInspectErrors({})
    }
    setRefreshing(true)
    void face.listWorktrees().then(
      async ({ worktrees: entries, truncated }) => {
        if (scanGenRef.current !== gen) return
        setScan({ status: 'ready', entries, truncated: truncated === true })
        const valid = entries.filter(entry => entry.repoName !== null)
        const facts = await mapLimit(valid, INSPECT_CONCURRENCY, async (entry) => {
          try {
            return { path: entry.path, fact: await face.inspectWorktree(entry.path, { includeMerged: true }) }
          } catch (reason: unknown) {
            return { path: entry.path, error: reason instanceof Error ? reason.message : String(reason) }
          }
        })
        if (scanGenRef.current !== gen) return
        const nextInspects: Record<string, InspectFact> = {}
        const nextErrors: Record<string, string> = {}
        for (const item of facts) {
          if ('fact' in item) nextInspects[item.path] = item.fact
          else nextErrors[item.path] = item.error
        }
        setInspects(nextInspects)
        setInspectErrors(nextErrors)
        setRefreshing(false)
      },
      (reason: unknown) => {
        if (scanGenRef.current !== gen) return
        setRefreshing(false)
        setScan({ status: 'error', error: reason instanceof Error ? reason.message : String(reason) })
      },
    )
  }, [face])

  useEffect(() => {
    if (!open) {
      scanGenRef.current += 1
      return
    }
    setRemoveTarget(null)
    setRemoveDeleteBranch(false)
    setForceBranchPrompt(null)
    setForcingBranch(false)
    setRemoveError(null)
    setCleanModalOpen(false)
    setCleaningMerged(false)
    setOpeningPath(null)
    setScopedToRepo(initialRepoFilter !== undefined)
    setStatusFilter('all')
    loadWorktrees(true)
    return () => { scanGenRef.current += 1 }
  }, [open, loadWorktrees, initialRepoFilter?.repoRoot])

  useEffect(() => {
    if (!open || scan.status !== 'ready') return
    if (face.subscribe !== undefined) {
      return face.subscribe(() => { setLiveTick(value => value + 1) })
    }
    const timer = setInterval(() => { setLiveTick(value => value + 1) }, RUNNING_POLL_MS)
    return () => { clearInterval(timer) }
  }, [open, scan.status, face])

  const runningPaths = scan.status === 'ready'
    ? collectRunningPaths(face, scan.entries)
    : new Set<string>()
  const removeTargetRunning = removeTarget !== null && removeTarget.kind === 'git'
    ? isPathRunning(face, removeTarget.path)
    : false

  const closeRemove = (): void => {
    if (removing) return
    setRemoveTarget(null)
    setRemoveDeleteBranch(false)
    setRemoveError(null)
  }

  const emitDeletedBranchUndoToast = (text: string, repoRoot: string, branch: string, oid?: string): void => {
    emitToast(
      text,
      'success',
      oid === undefined
        ? undefined
        : {
            label: t('undoAction'),
            onClick: async () => {
              const restored = await requestRestoreBranch(repoRoot, branch, oid)
              if (restored.ok) {
                emitToast(t('restoreBranchDone', { branch }), 'success')
              } else {
                emitToast(t('restoreBranchFailed', { branch, message: restored.error }))
              }
            },
          },
    )
  }

  const handleOpenWorktree = (path: string, repoRoot?: string): void => {
    if (face.openWorktree === undefined || openingPath !== null) return
    setOpeningPath(path)
    void face.openWorktree(path, repoRoot).then(
      () => {
        setOpeningPath(null)
        onClose()
      },
      (reason: unknown) => {
        setOpeningPath(null)
        const message = reason instanceof Error ? reason.message : String(reason)
        emitToast(t('manager.openFailed', { message }))
      },
    )
  }

  const handleCopyPath = (path: string): void => {
    void writeClipboard(path).then((ok) => {
      if (ok) emitToast(t('hover.copied'), 'success')
    })
  }

  const confirmRemove = (): void => {
    if (removing || removeTarget === null) return
    const target = removeTarget
    if (target.kind === 'git' && isPathRunning(face, target.path)) {
      setRemoveError(t('manager.running'))
      return
    }
    setRemoving(true)
    setRemoveError(null)
    const ownership = face.describeWorktreeOwnership?.(target.path)
    const workspace = workspaceAt(target.path)
    const targetWorkspaceId = ownership !== undefined ? ownership.workspaceId : workspace?.workspaceId
    const targetWorkspaceIds = ownership?.workspaceIds !== undefined && ownership.workspaceIds.length > 0
      ? ownership.workspaceIds
      : (targetWorkspaceId === undefined ? [] : [targetWorkspaceId])
    const targetArchiveIds = ownership !== undefined
      ? [...ownership.archiveIds]
      : (workspace === undefined ? [] : archiveIdsFor(face, workspace.sessionIds))
    const work = target.kind === 'orphan'
      ? (async () => {
          await face.purgeDirectory(target.path)
          for (const sessionId of targetArchiveIds) {
            await face.archiveSession(sessionId).catch((reason: unknown) => {
              console.warn('session archive rejected during folder purge:', reason)
            })
          }
          for (const wsId of new Set(targetWorkspaceIds)) {
            await face.deleteWorkspace(wsId)
          }
        })()
      : removeWorktreeFully(
          {
            removeWorktree: face.removeWorktree,
            probeDirectories: face.probeDirectories,
            archiveSession: face.archiveSession,
            deleteWorkspace: face.deleteWorkspace,
          },
          {
            path: target.path,
            force: (inspects[target.path]?.dirty ?? 0) > 0,
            ...(targetWorkspaceId === undefined ? {} : { workspaceId: targetWorkspaceId }),
            ...(targetWorkspaceIds.length > 0 ? { workspaceIds: targetWorkspaceIds } : {}),
            archiveSessionIds: targetArchiveIds,
          },
        )
    const shouldDeleteBranch = target.kind === 'git' && removeDeleteBranch && target.branch !== null && target.repoRoot !== undefined
    void work.then(
      async () => {
        setRemoving(false)
        setRemoveTarget(null)
        setRemoveDeleteBranch(false)
        face.onWorktreeRemoved?.(target.path)
        if (shouldDeleteBranch && target.branch !== null && target.repoRoot !== undefined) {
          const outcome = await deleteBranchAfterRemoval(target.repoRoot, target.branch, false)
          if (outcome.kind === 'deleted') {
            emitDeletedBranchUndoToast(
              t('worktreeRemove.removedWithBranch', { branch: target.branch }),
              target.repoRoot,
              target.branch,
              outcome.oid,
            )
          } else if (outcome.kind === 'unmerged') {
            setForceBranchPrompt({
              repoRoot: target.repoRoot,
              branch: target.branch,
              ...(outcome.ahead === undefined ? {} : { ahead: outcome.ahead }),
            })
          } else {
            emitToast(t('errorGeneric', { message: outcome.error }))
          }
        }
        // Re-scan entries, inspect facts, and running paths together so no stale state lingers.
        loadWorktrees(false)
      },
      (reason: unknown) => {
        setRemoving(false)
        setRemoveError(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }

  const activityOf = (path: string): number => {
    if (face.describeWorktreeOwnership !== undefined) {
      return face.describeWorktreeOwnership(path).activity
    }
    const workspace = workspaceAt(path)
    if (workspace === undefined) return 0
    return freshestUpdatedAt(workspace.sessionIds.map(id => face.sessionById(id)))
  }

  const activeScope = scopedToRepo ? initialRepoFilter : undefined
  const visibleEntries = scan.status === 'ready'
    ? (activeScope === undefined ? scan.entries : filterScanEntriesByRepo(scan.entries, activeScope))
    : []
  const attentionCount = filterScanEntriesByStatus(visibleEntries, 'attention', inspects).length
  const mergedFilterCount = filterScanEntriesByStatus(visibleEntries, 'merged', inspects).length
  const filteredEntries = filterScanEntriesByStatus(visibleEntries, statusFilter, inspects)
  const validCount = visibleEntries.filter(entry => entry.repoName !== null).length
  const orphanCount = visibleEntries.length - validCount
  const totalCount = scan.status === 'ready' ? scan.entries.length : 0
  const mergedCandidates = collectMergedCleanupCandidates(
    visibleEntries,
    inspects,
    path => isPathRunning(face, path),
  )

  const closeCleanModal = (): void => {
    if (cleaningMerged) return
    setCleanModalOpen(false)
  }

  const confirmCleanMerged = (): void => {
    if (cleaningMerged || mergedCandidates.length === 0) return
    const targets = [...mergedCandidates]
    setCleaningMerged(true)
    void (async () => {
      let removed = 0
      let failed = 0
      for (const entry of targets) {
        if (entry.branch === null || isPathRunning(face, entry.path)) {
          failed += 1
          continue
        }
        const ownership = face.describeWorktreeOwnership?.(entry.path)
        const workspace = workspaceAt(entry.path)
        const targetWorkspaceId = ownership !== undefined ? ownership.workspaceId : workspace?.workspaceId
        const targetWorkspaceIds = ownership?.workspaceIds !== undefined && ownership.workspaceIds.length > 0
          ? ownership.workspaceIds
          : (targetWorkspaceId === undefined ? [] : [targetWorkspaceId])
        const targetArchiveIds = ownership !== undefined
          ? [...ownership.archiveIds]
          : (workspace === undefined ? [] : archiveIdsFor(face, workspace.sessionIds))
        try {
          await removeWorktreeFully(
            {
              removeWorktree: (targetPath) => face.removeWorktree(targetPath, false),
              probeDirectories: face.probeDirectories,
              archiveSession: face.archiveSession,
              deleteWorkspace: face.deleteWorkspace,
            },
            {
              path: entry.path,
              force: false,
              ...(targetWorkspaceId === undefined ? {} : { workspaceId: targetWorkspaceId }),
              ...(targetWorkspaceIds.length > 0 ? { workspaceIds: targetWorkspaceIds } : {}),
              archiveSessionIds: targetArchiveIds,
            },
          )
          face.onWorktreeRemoved?.(entry.path)
          const branchRepo = entry.repoRoot ?? entry.path
          if (face.deleteBranch !== undefined) {
            await face.deleteBranch(branchRepo, entry.branch, false)
          } else {
            const deleted = await requestDeleteBranch(branchRepo, entry.branch, false)
            if (!deleted.ok) throw new Error(deleted.error)
          }
          removed += 1
        } catch {
          failed += 1
        }
      }
      setCleaningMerged(false)
      setCleanModalOpen(false)
      loadWorktrees(false)
      if (failed > 0) emitToast(t('manager.cleanMergedPartial', { removed, failed }))
      else emitToast(t('manager.cleanMergedDone', { removed }), 'success')
    })()
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        closeLabel={t('close')}
        title={t('manager.title')}
        className={css.dialog ?? ''}
      >
        {scan.status === 'loading' && <div className={css.status} role="status">{t('manager.loading')}</div>}
        {scan.status === 'error' && (
          <div className={css.body}>
            <div className={css.error} role="alert">{t('manager.loadFailed', { message: scan.error })}</div>
            <div className={css.toolbar}>
              <Button size="sm" variant="outline" disabled={refreshing} onClick={() => { loadWorktrees(true) }}>
                {t('manager.refresh')}
              </Button>
            </div>
          </div>
        )}
        {scan.status === 'ready' && (
          <div className={css.body}>
            {initialRepoFilter !== undefined && (
              <div className={css.scopeBar}>
                <span className={css.scopeInfo}>
                  {activeScope !== undefined ? (
                    <>
                      <span>{t('manager.scopeRepo')}</span>
                      <span className={css.scopeName}>{initialRepoFilter.repoName}</span>
                    </>
                  ) : (
                    <span>{t('manager.showAllRepos')}</span>
                  )}
                </span>
                <button
                  type="button"
                  className={css.scopeToggle}
                  onClick={() => {
                    setScopedToRepo(prev => !prev)
                    setStatusFilter('all')
                  }}
                >
                  {activeScope !== undefined
                    ? t('manager.showAllRepos')
                    : t('manager.scopeBack', { repo: initialRepoFilter.repoName })}
                </button>
              </div>
            )}
            <div className={css.toolbar}>
              <div className={css.count} role="status">
                {t('manager.count', { n: validCount })}
                {orphanCount > 0 && t('manager.countOrphans', { n: orphanCount })}
              </div>
              <div className={css.toolbarActions}>
                <button
                  type="button"
                  className={css.refresh}
                  disabled={refreshing || cleaningMerged}
                  onClick={() => { setCleanModalOpen(true) }}
                >
                  <span>{t('manager.cleanMerged')}</span>
                </button>
                <button
                  type="button"
                  className={css.refresh}
                  disabled={refreshing || cleaningMerged}
                  title={t('manager.refresh')}
                  aria-label={t('manager.refresh')}
                  onClick={() => { loadWorktrees(false) }}
                >
                  <IconRefreshOutlineRegular size={13} />
                  <span>{t('manager.refresh')}</span>
                </button>
              </div>
            </div>
            {visibleEntries.length > 0 && (
              <div className={css.filterBar} role="group" aria-label={t('manager.title')}>
                {([
                  { id: 'all' as const, label: t('manager.filterAll'), count: visibleEntries.length },
                  { id: 'attention' as const, label: t('manager.filterAttention'), count: attentionCount },
                  { id: 'merged' as const, label: t('manager.filterMerged'), count: mergedFilterCount },
                ]).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    data-status-filter={tab.id}
                    aria-pressed={statusFilter === tab.id}
                    className={`${css.filterTab} ${statusFilter === tab.id ? css.filterTabActive : ''}`}
                    onClick={() => { setStatusFilter(tab.id) }}
                  >
                    <span>{tab.label}</span>
                    <span className={css.filterCount}>{tab.count}</span>
                  </button>
                ))}
              </div>
            )}
            {scan.truncated && <div className={css.warn} role="status">{t('manager.truncated')}</div>}
            {visibleEntries.length === 0 && (
              <div className={css.empty}>
                {activeScope !== undefined ? (
                  <>
                    <span>{t('manager.emptyScoped', { repo: activeScope.repoName })}</span>
                    {totalCount > 0 && (
                      <button
                        type="button"
                        className={`${css.scopeToggle} ${css.emptyAction}`}
                        onClick={() => {
                          setScopedToRepo(false)
                          setStatusFilter('all')
                        }}
                      >
                        {t('manager.showAllRepos')}
                      </button>
                    )}
                  </>
                ) : t('manager.empty')}
              </div>
            )}
            {visibleEntries.length > 0 && filteredEntries.length === 0 && (
              <div className={css.empty}>
                <span>{t('manager.filterEmpty')}</span>
                <button
                  type="button"
                  className={`${css.scopeToggle} ${css.emptyAction}`}
                  onClick={() => { setStatusFilter('all') }}
                >
                  {t('manager.filterReset')}
                </button>
              </div>
            )}
            <div className={css.list}>
              {groupScanEntries(filteredEntries, inspects).map(group => (
                <div key={`${group.source}:${group.repoRoot ?? group.repoName ?? '<orphans>'}`} className={css.group}>
                  <div className={css.groupHead} role="presentation">
                    <span className={css.groupIcon} aria-hidden="true"><IconFolderCloseRegular size={13} /></span>
                    <span className={css.groupName} title={group.repoRoot}>{group.displayName ?? group.repoName ?? t('manager.orphans')}</span>
                    {group.repoName !== null && (
                      <Tag tone="neutral">
                        {t(
                          group.source === 'legacy'
                            ? 'manager.sourceLegacy'
                            : group.source === 'official'
                              ? 'manager.sourceOfficial'
                              : 'manager.sourceProject',
                        )}
                      </Tag>
                    )}
                    {group.repoName !== null && (
                      <span className={css.groupCount}>{t('manager.count', { n: group.entries.length })}</span>
                    )}
                  </div>
                  {group.entries.map((entry) => {
                    const unknown = entry.repoName === null
                    const ownership = unknown ? undefined : face.describeWorktreeOwnership?.(entry.path)
                    const activity = unknown ? 0 : (ownership !== undefined ? ownership.activity : activityOf(entry.path))
                    const bindingMode = unknown
                      ? 'none'
                      : (ownership?.mode ?? (workspaceAt(entry.path) !== undefined ? 'standalone' : 'none'))
                    const running = !unknown && runningPaths.has(pathKey(entry.path))
                    const inspect = inspects[entry.path]
                    const dirty = inspect?.dirty ?? 0
                    const ahead = inspect?.ahead ?? 0
                    const merged = !unknown && inspect?.merged === true
                    const inProgressOp = unknown ? undefined : (inspect?.inProgressOp ?? entry.inProgressOp)
                    const conflicted = !unknown && inspect?.conflicted === true
                    const opKey = unknown ? null : opBadgeKey(inProgressOp, conflicted)
                    return (
                      <div
                        key={entry.path}
                        className={`${css.row} ${running ? css.rowRunning : ''}`}
                        data-worktree-path={entry.path}
                        {...(running ? { 'data-running': 'true' } : {})}
                      >
                        <div className={css.rowMain}>
                          <div className={css.rowHead}>
                            {running && (
                              <span
                                className={css.rowRunningDot}
                                data-running-dot="true"
                                title={t('manager.runningBadge')}
                                aria-hidden="true"
                              />
                            )}
                            <span className={css.rowBranch}>{entry.branch ?? '—'}</span>
                            {bindingMode === 'standalone' && (
                              <Tag tone="neutral">{t('manager.modeStandalone')}</Tag>
                            )}
                            {bindingMode === 'session' && (
                              <Tag tone="neutral">{t('manager.modeSession')}</Tag>
                            )}
                            {opKey !== null && (
                              <span
                                className={conflicted ? css.rowConflict : css.rowInProgress}
                                data-worktree-state={conflicted ? 'conflict' : inProgressOp}
                                role="status"
                              >
                                <span className={conflicted ? css.rowDirtyDot : css.rowInProgressDot} aria-hidden="true" />
                                <span>{t(opKey)}</span>
                              </span>
                            )}
                            {merged && (
                              <Tag tone="success">{t('manager.mergedBadge')}</Tag>
                            )}
                            {running && (
                              <Tag tone="info">{t('manager.runningBadge')}</Tag>
                            )}
                            {!unknown && dirty > 0 && (
                              <span className={css.rowDirty} role="status">
                                <span className={css.rowDirtyDot} aria-hidden="true" />
                                <span>{t(dirty === 1 ? 'manager.dirty.one' : 'manager.dirty.other', { n: dirty })}</span>
                              </span>
                            )}
                            {!unknown && ahead > 0 && (
                              <span className={css.rowAhead} role="status">
                                <span>{t(ahead === 1 ? 'manager.ahead.one' : 'manager.ahead.other', { n: ahead })}</span>
                              </span>
                            )}
                            {!unknown && (
                              <span className={css.rowActivity}>
                                {activity > 0 ? timeLabel(activity, now, t) : t('manager.activityNever')}
                              </span>
                            )}
                          </div>
                          <PathLabel path={entry.path} className={css.rowPath ?? ''} />
                        </div>
                        <div className={css.rowActions}>
                          {!unknown && face.openWorktree !== undefined && (
                            <button
                              type="button"
                              className={css.rowAction}
                              disabled={openingPath !== null}
                              title={openWorktreeTooltip(entry.source, t)}
                              aria-label={t('manager.openSession')}
                              onClick={() => { handleOpenWorktree(entry.path, entry.repoRoot) }}
                            >
                              <IconRightUpOutlineRegular size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            className={css.rowAction}
                            title={t('manager.copyPath')}
                            aria-label={t('manager.copyPath')}
                            onClick={() => { handleCopyPath(entry.path) }}
                          >
                            <IconCopyOutlineRegular size={14} />
                          </button>
                          {!unknown ? (
                            <button
                              type="button"
                              className={css.remove}
                              disabled={running}
                              title={running ? t('manager.running') : t('manager.removeAria', { path: entry.path })}
                              aria-label={t('manager.removeAria', { path: entry.path })}
                              onClick={() => {
                                setRemoveTarget({ path: entry.path, branch: entry.branch, repoRoot: entry.repoRoot, kind: 'git' })
                                setRemoveDeleteBranch(false)
                                setRemoveError(null)
                              }}
                            >
                              {t('worktreeRemove.menu')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={css.remove}
                              disabled={running}
                              title={running ? t('manager.running') : t('manager.purgeAria', { path: entry.path })}
                              aria-label={t('manager.purgeAria', { path: entry.path })}
                              onClick={() => {
                                setRemoveTarget({ path: entry.path, branch: null, kind: 'orphan' })
                                setRemoveError(null)
                              }}
                            >
                              {t('manager.purgeMenu')}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
      <RemoveConfirmModal
        open={removeTarget !== null}
        kind={removeTarget?.kind === 'orphan' ? 'orphan' : 'git'}
        path={removeTarget?.path ?? ''}
        branch={removeTarget?.kind === 'git' ? removeTarget.branch : null}
        running={removeTargetRunning}
        inspect={removeTarget?.kind === 'git' ? inspects[removeTarget.path] : undefined}
        inspectError={removeTarget?.kind === 'git' ? (inspectErrors[removeTarget.path] ?? null) : null}
        archiveCount={removeTarget === null ? 0 : (
          face.describeWorktreeOwnership !== undefined
            ? face.describeWorktreeOwnership(removeTarget.path).archiveIds.length
            : (() => {
                const workspace = workspaceAt(removeTarget.path)
                return workspace === undefined ? 0 : archiveIdsFor(face, workspace.sessionIds).length
              })()
        )}
        removing={removing}
        removeError={removeError}
        {...(removeTarget?.kind === 'git' && removeTarget.branch !== null && removeTarget.repoRoot !== undefined
          ? { deleteBranch: removeDeleteBranch, onDeleteBranchChange: setRemoveDeleteBranch }
          : {})}
        onConfirm={confirmRemove}
        onClose={closeRemove}
        t={t}
      />
      {forceBranchPrompt !== null && (
        <Modal
          open
          onClose={() => {
            if (forcingBranch) return
            emitToast(t('worktreeRemove.removedBranchKept', { branch: forceBranchPrompt.branch }))
            setForceBranchPrompt(null)
          }}
          closeLabel={t('close')}
          title={t('worktreeRemove.forceBranchTitle')}
          description={forceBranchPrompt.ahead !== undefined
            ? t('worktreeRemove.forceBranchAhead', { branch: forceBranchPrompt.branch, n: forceBranchPrompt.ahead })
            : t('worktreeRemove.forceBranchDesc', { branch: forceBranchPrompt.branch })}
          footer={(
            <>
              <Button
                variant="outline"
                disabled={forcingBranch}
                onClick={() => {
                  emitToast(t('worktreeRemove.removedBranchKept', { branch: forceBranchPrompt.branch }))
                  setForceBranchPrompt(null)
                }}
              >
                {t('worktreeRemove.keepBranchBtn')}
              </Button>
              <Button
                variant="outline"
                disabled={forcingBranch}
                onClick={() => {
                  setForcingBranch(true)
                  const prompt = forceBranchPrompt
                  void deleteBranchAfterRemoval(prompt.repoRoot, prompt.branch, true).then((outcome) => {
                    setForcingBranch(false)
                    setForceBranchPrompt(null)
                    if (outcome.kind === 'deleted') {
                      emitDeletedBranchUndoToast(
                        t('worktreeRemove.removedWithBranch', { branch: prompt.branch }),
                        prompt.repoRoot,
                        prompt.branch,
                        outcome.oid,
                      )
                    } else {
                      emitToast(t('errorGeneric', { message: outcome.error }))
                    }
                  })
                }}
              >
                {t('worktreeRemove.forceDeleteBtn')}
              </Button>
            </>
          )}
        >
          <div />
        </Modal>
      )}
      {cleanModalOpen && (
        <Modal
          open
          onClose={closeCleanModal}
          closeLabel={t('close')}
          title={t('manager.cleanMergedTitle')}
          className={css.cleanDialog ?? ''}
          footer={(
            <>
              <Button variant="outline" disabled={cleaningMerged} onClick={closeCleanModal}>{t('cancel')}</Button>
              <Button
                variant="primary"
                disabled={cleaningMerged || mergedCandidates.length === 0}
                onClick={confirmCleanMerged}
              >
                {cleaningMerged
                  ? t('manager.cleanMergedBusy')
                  : t('manager.cleanMergedConfirm', { n: mergedCandidates.length })}
              </Button>
            </>
          )}
        >
          <div className={css.cleanBody}>
            <p className={css.cleanDesc}>{t('manager.cleanMergedDesc')}</p>
            {mergedCandidates.length === 0 ? (
              <div className={css.empty}>{t('manager.cleanMergedEmpty')}</div>
            ) : (
              <ul className={css.cleanList}>
                {mergedCandidates.map(entry => (
                  <li key={entry.path} className={css.cleanItem}>
                    <div className={css.cleanItemHead}>
                      <span className={css.cleanRepo}>{entry.repoName}</span>
                      <span className={css.cleanSep}>/</span>
                      <span className={css.cleanBranch}>{entry.branch}</span>
                    </div>
                    <PathLabel path={entry.path} className={css.rowPath ?? ''} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
