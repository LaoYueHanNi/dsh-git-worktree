/**
 * Root `shell.overlay` host for worktree dialogs triggered from native sidebar
 * or header context menus (`manage`, `create`, `remove`).
 *
 * Mounting here decouples modal lifecycles from any single composer `BranchChip`
 * so actions work for background workspaces, archived/inactive sessions, and
 * non-conversation routes alike.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button,
  Checkbox,
  IconBranchOutlineRegular,
  IconPlusOutlineRegular,
  Modal,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { BranchEntry, DeferredWorktreeSpec, RepoStatus } from '../wire.ts'
import { branchNameIssue } from '../normalize.ts'
import { closeWorktreeAction, getWorktreeAction, subscribeWorktreeAction } from './action-bus.ts'
import { fetchStatus, requestGroupWorktrees, requestInitialCommit, requestInspectWorktree, requestRestoreBranch, requestWorktree, requestWorktreeCutout } from './api.ts'
import { branchHasRemoteBase } from './branch-tree.ts'
import { deleteBranchAfterRemoval } from './worktree-remove-flow.ts'
import { CheckoutPrModal } from './CheckoutPrModal.tsx'
import { explainFetchFailure, type FetchFailureKind } from './fetch-error.ts'
import { explainGitOpFailure } from './git-error.ts'
import type { GitWorktreeKey } from './locales.ts'
import { RemoveConfirmModal } from './RemoveConfirmModal.tsx'
import type { AdoptWorktreeOptions } from './slots.ts'
import { emitToast } from './toast-bus.ts'
import { WorktreeManagerModal, type WorktreeManagerFace } from './WorktreeManagerModal.tsx'
import css from './WorktreeActionHost.module.css'

export interface PruneSummaryLike {
  readonly removed: readonly string[]
  readonly skippedDirty: readonly string[]
  readonly failed: readonly unknown[]
}

export interface WorktreeActionHostInjected {
  readonly manager: WorktreeManagerFace
  readonly adoptWorktree: (path: string, options?: AdoptWorktreeOptions) => Promise<void>
  readonly isSwitchSessionDirectory?: (() => boolean) | undefined
  readonly armDeferredWorktree?: ((spec: DeferredWorktreeSpec, options?: AdoptWorktreeOptions) => Promise<void>) | undefined
  readonly captureBlankSessionDraft?: (() => string | undefined) | undefined
  readonly currentSessionPath?: (() => string | undefined) | undefined
  readonly hasStandaloneWorkspace?: ((path: string) => boolean) | undefined
  readonly trackCurrentSessionPr?: ((url: string) => void) | undefined
  readonly forgeTrackAvailable?: boolean | (() => boolean)
  readonly describeWorktreeRemoval: (path: string) => { running: boolean; archiveCount: number }
  readonly removeWorktree: (path: string, force: boolean) => Promise<void>
  readonly pruneWorktrees?: ((createdPath: string) => Promise<PruneSummaryLike | undefined>) | undefined
  readonly onWorktreeCreated: (path: string) => void
  readonly onWorktreeRemoved: (path: string) => void
}

const FETCH_FAIL = {
  remotePathMissing: 'fetchFailRemotePathMissing',
  remoteNotFound: 'fetchFailRemoteNotFound',
  remoteAuthFailed: 'fetchFailRemoteAuthFailed',
  remoteUnreachable: 'fetchFailRemoteUnreachable',
  remoteUnknown: 'fetchFailRemoteUnknown',
} as const satisfies Record<FetchFailureKind, GitWorktreeKey>

function describeWorktreeError(raw: string, fallbackBranch: string, t: PropsLocale<'git-worktree'>['t']): string {
  const fetchFailure = explainFetchFailure(raw)
  if (fetchFailure !== null) {
    return t(FETCH_FAIL[fetchFailure.kind], {
      remote: fetchFailure.remote ?? t('fetchFailRemoteUnnamed'),
      path: fetchFailure.path ?? '',
      url: fetchFailure.url ?? '',
    })
  }
  const failure = explainGitOpFailure(raw)
  if (failure?.kind === 'worktreeOccupied') {
    return t('gitFailWorktreeOccupied', { branch: failure.branch ?? fallbackBranch })
  }
  if (failure?.kind === 'worktreePathExists') {
    return t('gitFailWorktreePathExists')
  }
  return t('errorGeneric', { message: raw })
}

export type WorktreeActionHostProps = WorktreeActionHostInjected & PropsLocale<'git-worktree'>

interface RemoveModalProps {
  readonly path: string
  readonly branch: string | null
  readonly describeWorktreeRemoval: (path: string) => { running: boolean; archiveCount: number }
  readonly removeWorktree: (path: string, force: boolean) => Promise<void>
  readonly onRemoved: (path: string) => void
  readonly onClose: () => void
  readonly t: PropsLocale<'git-worktree'>['t']
}

function RemoveWorktreeModal({
  path,
  branch,
  describeWorktreeRemoval,
  removeWorktree,
  onRemoved,
  onClose,
  t,
}: RemoveModalProps) {
  const [inspect, setInspect] = useState<{ dirty: number; ahead: number | undefined } | null>(null)
  const [inspectError, setInspectError] = useState<string | null>(null)
  const [repoRoot, setRepoRoot] = useState<string | null>(null)
  const [deleteBranch, setDeleteBranch] = useState(false)
  const [forceBranchPrompt, setForceBranchPrompt] = useState<{ repoRoot: string; branch: string; ahead?: number } | null>(null)
  const [forcingBranch, setForcingBranch] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const facts = describeWorktreeRemoval(path)

  useEffect(() => {
    let active = true
    setInspect(null)
    setInspectError(null)
    setRepoRoot(null)
    setDeleteBranch(false)
    setForceBranchPrompt(null)
    setForcingBranch(false)
    setRemoveError(null)
    void requestInspectWorktree(path).then((result) => {
      if (!active) return
      if (result.ok) setInspect({ dirty: result.dirty, ahead: result.ahead })
      else setInspectError(result.error)
    })
    void requestGroupWorktrees([path]).then((result) => {
      if (!active || !result.ok) return
      const found = result.facts[path]
      if (found?.repoRoot) setRepoRoot(found.repoRoot)
    })
    return () => { active = false }
  }, [path])

  const handleClose = (): void => {
    if (removing || forcingBranch) return
    onClose()
  }

  const emitUndoBranchToast = (text: string, targetRoot: string, targetBranch: string, oid?: string): void => {
    emitToast(
      text,
      'success',
      oid === undefined
        ? undefined
        : {
            label: t('undoAction'),
            onClick: async () => {
              const restored = await requestRestoreBranch(targetRoot, targetBranch, oid)
              if (restored.ok) emitToast(t('restoreBranchDone', { branch: targetBranch }), 'success')
              else emitToast(t('restoreBranchFailed', { branch: targetBranch, message: restored.error }))
            },
          },
    )
  }

  const handleConfirm = (): void => {
    if (removing || facts.running) return
    setRemoving(true)
    setRemoveError(null)
    const force = (inspect?.dirty ?? 0) > 0
    const shouldDeleteBranch = deleteBranch && branch !== null && repoRoot !== null
    const targetRoot = repoRoot
    void removeWorktree(path, force).then(
      async () => {
        setRemoving(false)
        onRemoved(path)
        if (shouldDeleteBranch && branch !== null && targetRoot !== null) {
          const outcome = await deleteBranchAfterRemoval(targetRoot, branch, false)
          if (outcome.kind === 'deleted') {
            emitUndoBranchToast(t('worktreeRemove.removedWithBranch', { branch }), targetRoot, branch, outcome.oid)
            onClose()
            return
          }
          if (outcome.kind === 'unmerged') {
            setForceBranchPrompt({
              repoRoot: targetRoot,
              branch,
              ...(outcome.ahead === undefined ? {} : { ahead: outcome.ahead }),
            })
            return
          }
          emitToast(t('errorGeneric', { message: outcome.error }))
          onClose()
          return
        }
        emitToast(t('contextMenu.removeDone'), 'success')
        onClose()
      },
      (reason: unknown) => {
        setRemoving(false)
        setRemoveError(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }

  if (forceBranchPrompt !== null) {
    return (
      <Modal
        open
        onClose={() => {
          if (forcingBranch) return
          emitToast(t('worktreeRemove.removedBranchKept', { branch: forceBranchPrompt.branch }))
          onClose()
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
                onClose()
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
                  if (outcome.kind === 'deleted') {
                    emitUndoBranchToast(
                      t('worktreeRemove.removedWithBranch', { branch: prompt.branch }),
                      prompt.repoRoot,
                      prompt.branch,
                      outcome.oid,
                    )
                  } else {
                    emitToast(t('errorGeneric', { message: outcome.error }))
                  }
                  onClose()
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
    )
  }

  return (
    <RemoveConfirmModal
      open
      kind="git"
      path={path}
      branch={branch}
      running={facts.running}
      inspect={inspectError === null ? (inspect ?? undefined) : null}
      inspectError={inspectError}
      archiveCount={facts.archiveCount}
      removing={removing}
      removeError={removeError}
      {...(branch !== null && repoRoot !== null ? { deleteBranch, onDeleteBranchChange: setDeleteBranch } : {})}
      onConfirm={handleConfirm}
      onClose={handleClose}
      t={t}
    />
  )
}

type RepoReady = Extract<RepoStatus, { repo: true }>

interface CreateModalProps {
  readonly repoPath: string
  readonly repoName: string
  readonly workspaceId?: string
  readonly adoptWorktree: (path: string, options?: AdoptWorktreeOptions) => Promise<void>
  readonly isSwitchSessionDirectory?: (() => boolean) | undefined
  readonly armDeferredWorktree?: ((spec: DeferredWorktreeSpec, options?: AdoptWorktreeOptions) => Promise<void>) | undefined
  readonly captureBlankSessionDraft?: (() => string | undefined) | undefined
  readonly pruneWorktrees?: ((createdPath: string) => Promise<PruneSummaryLike | undefined>) | undefined
  readonly onCreated: (path: string) => void
  readonly onClose: () => void
  readonly t: PropsLocale<'git-worktree'>['t']
}

/**
 * Validate an optional new branch name typed in the cutout-from-branch dialog.
 * Blank input is valid and triggers host-side random `<base>-<4hex>` naming.
 */
export function validateCutoutBranchDraft(
  draft: string,
  existingLocals: ReadonlySet<string>,
): 'duplicate' | 'invalid' | null {
  if (draft.trim() === '') return null
  if (branchNameIssue(draft) !== null) return 'invalid'
  if (existingLocals.has(draft)) return 'duplicate'
  return null
}

function CreateWorktreeModal({
  repoPath,
  repoName,
  workspaceId,
  adoptWorktree,
  isSwitchSessionDirectory,
  armDeferredWorktree,
  captureBlankSessionDraft,
  pruneWorktrees,
  onCreated,
  onClose,
  t,
}: CreateModalProps) {
  const [status, setStatus] = useState<RepoReady | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [cutoutBase, setCutoutBase] = useState<string | null>(null)
  const [cutoutDraft, setCutoutDraft] = useState('')
  const [carryChanges, setCarryChanges] = useState(false)
  const [fetchBase, setFetchBase] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [confirmInitCommit, setConfirmInitCommit] = useState(false)
  const [initBusy, setInitBusy] = useState(false)
  const [initError, setInitError] = useState<string | null>(null)
  const [statusReloadTick, setStatusReloadTick] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const cutoutInputRef = useRef<HTMLInputElement>(null)
  const capturedDraftRef = useRef<string | undefined>(undefined)
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    capturedDraftRef.current = captureBlankSessionDraft?.()
  }, [captureBlankSessionDraft, repoPath])

  useEffect(() => {
    let active = true
    setStatus(null)
    setLoadError(null)
    setCreateError(null)
    setCutoutBase(null)
    setCutoutDraft('')
    setCarryChanges(false)
    setFetchBase(false)
    setConfirmInitCommit(false)
    setInitBusy(false)
    setInitError(null)
    setQuery('')
    void fetchStatus(repoPath).then((result) => {
      if (!active) return
      if (!result.ok) {
        setLoadError(result.error)
        return
      }
      if (!result.repo) {
        setLoadError(tRef.current('createModal.loadFailed', { message: 'not a git repository' }))
        return
      }
      setStatus(result)
    })
    return () => { active = false }
  }, [repoPath, statusReloadTick])

  useEffect(() => {
    if (status !== null && cutoutBase === null) inputRef.current?.focus()
  }, [status, cutoutBase])

  useEffect(() => {
    if (cutoutBase !== null) cutoutInputRef.current?.focus()
  }, [cutoutBase])

  const trimmed = query.trim()
  const lower = trimmed.toLowerCase()

  const worktreeByBranch = useMemo(() => {
    const map = new Map<string, string>()
    if (status === null) return map
    for (const wt of status.worktrees) {
      if (!wt.main && wt.branch !== null && wt.branch !== undefined) map.set(wt.branch, wt.path)
    }
    return map
  }, [status])

  const localBranchSet = useMemo(() => {
    const set = new Set<string>()
    if (status === null) return set
    for (const entry of status.branches) {
      if (entry.kind === 'local') set.add(entry.name)
    }
    return set
  }, [status])

  const filteredBranches = useMemo<readonly BranchEntry[]>(() => {
    if (status === null) return []
    if (lower === '') return status.branches
    return status.branches.filter(entry => entry.name.toLowerCase().includes(lower))
  }, [status, lower])

  const isEmptyRepo = status !== null && status.branches.length === 0
  const repoHasAnyRemoteBase = useMemo(() => {
    if (status === null) return false
    return status.branches.some(entry =>
      entry.kind === 'remote'
      || (entry.kind === 'local' && entry.upstream !== undefined && entry.upstream.trim() !== '' && entry.upstreamGone !== true),
    )
  }, [status])
  const cutoutHasRemoteBase = status !== null && cutoutBase !== null && branchHasRemoteBase(status.branches, cutoutBase)
  const hasCutoutRow = !isEmptyRepo && trimmed === ''
  const totalOptions = (hasCutoutRow ? 1 : 0) + filteredBranches.length

  const resolveInitialDraft = (): string | undefined => {
    const live = captureBlankSessionDraft?.()
    if (live !== undefined && live.trim() !== '') return live
    const cached = capturedDraftRef.current
    return cached !== undefined && cached.trim() !== '' ? cached : undefined
  }

  useEffect(() => {
    setActiveIndex(0)
  }, [query, status])

  const cutoutDraftError = cutoutBase === null ? null : validateCutoutBranchDraft(cutoutDraft, localBranchSet)
  const cutoutDraftHint = cutoutDraftError === 'duplicate'
    ? t('menuNewBranchExists')
    : cutoutDraftError === 'invalid'
      ? t('menuNewBranchBad')
      : undefined

  const finishWorktree = async (
    targetPath: string,
    warnings?: {
      fetchWarning?: string
      excludeWarning?: string
      copyWarning?: string
      carryWarning?: string
      postCreateCommandWarning?: string
    },
    initialDraft?: string,
  ): Promise<void> => {
    onCreated(targetPath)
    const adoptOpts: AdoptWorktreeOptions = {
      ...(status === null ? {} : { repoRoot: status.repoRoot }),
      ...(workspaceId === undefined ? {} : { preferredWorkspaceId: workspaceId }),
      ...(initialDraft === undefined ? {} : { initialDraft }),
    }
    await adoptWorktree(targetPath, Object.keys(adoptOpts).length === 0 ? undefined : adoptOpts)
    if (warnings?.fetchWarning !== undefined) emitToast(t('fetchWarning', { message: warnings.fetchWarning }))
    if (warnings?.excludeWarning !== undefined) emitToast(t('excludeWarning', { message: warnings.excludeWarning }))
    if (warnings?.copyWarning !== undefined) emitToast(t('copyWarning', { message: warnings.copyWarning }))
    if (warnings?.carryWarning !== undefined) emitToast(t('carryWarning', { message: warnings.carryWarning }))
    if (warnings?.postCreateCommandWarning !== undefined) emitToast(t('postCreateCommandWarning', { message: warnings.postCreateCommandWarning }))
    if (pruneWorktrees !== undefined) {
      void pruneWorktrees(targetPath).then((report) => {
        if (report === undefined) return
        if (report.removed.length > 0) emitToast(t('pruneDone', { n: report.removed.length }))
        if (report.failed.length > 0) emitToast(t('pruneFailed', { n: report.failed.length }))
      })
    }
    onClose()
  }

  const armDeferred = (spec: DeferredWorktreeSpec, initialDraft?: string): void => {
    if (armDeferredWorktree === undefined || status === null) return
    void armDeferredWorktree(spec, {
      repoRoot: status.repoRoot,
      ...(workspaceId === undefined ? {} : { preferredWorkspaceId: workspaceId }),
      ...(initialDraft === undefined ? {} : { initialDraft }),
    }).then(
      () => {
        setCreating(false)
        onClose()
      },
      (reason: unknown) => {
        setCreating(false)
        setCreateError(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }

  const submitInitialCommit = (): void => {
    if (initBusy || creating) return
    setInitBusy(true)
    setInitError(null)
    void requestInitialCommit(repoPath).then(
      (result) => {
        setInitBusy(false)
        if (!result.ok) {
          setInitError(result.error)
          return
        }
        setConfirmInitCommit(false)
        emitToast(t('emptyRepoInitDone'), 'success')
        setStatusReloadTick(tick => tick + 1)
      },
      (reason: unknown) => {
        setInitBusy(false)
        setInitError(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }

  const openCutoutPrompt = (base: string): void => {
    if (creating) return
    setCreateError(null)
    setCutoutDraft('')
    setCutoutBase(base)
  }

  const closeCutoutPrompt = (): void => {
    if (creating) return
    setCreateError(null)
    setCutoutBase(null)
    setCutoutDraft('')
  }

  const submitCutout = (): void => {
    if (creating || status === null || isEmptyRepo || cutoutBase === null || cutoutDraftError !== null) return
    const custom = cutoutDraft.trim()
    const initialDraft = resolveInitialDraft()
    const shouldFetchBase = fetchBase && branchHasRemoteBase(status.branches, cutoutBase)
    setCreating(true)
    setCreateError(null)
    if (isSwitchSessionDirectory?.() === true && armDeferredWorktree !== undefined) {
      armDeferred(
        custom === ''
          ? {
              repoPath,
              branch: cutoutBase,
              cutout: true,
              random: true,
              ...(carryChanges ? { carryChanges: true } : {}),
              ...(shouldFetchBase ? { fetchBase: true } : {}),
            }
          : {
              repoPath,
              branch: cutoutBase,
              cutout: true,
              name: custom,
              ...(carryChanges ? { carryChanges: true } : {}),
              ...(shouldFetchBase ? { fetchBase: true } : {}),
            },
        initialDraft,
      )
      return
    }
    const createOpts = {
      ...(carryChanges ? { carryChanges: true } : {}),
      ...(shouldFetchBase ? { fetchBase: true } : {}),
    }
    const hasCreateOpts = Object.keys(createOpts).length > 0
    const call = custom === ''
      ? requestWorktreeCutout(repoPath, cutoutBase, undefined, { random: true, ...createOpts })
      : requestWorktreeCutout(repoPath, cutoutBase, custom, hasCreateOpts ? createOpts : undefined)
    void call.then(
      async (result) => {
        if (!result.ok) {
          setCreating(false)
          setCreateError(describeWorktreeError(result.error, custom === '' ? cutoutBase : custom, t))
          return
        }
        try {
          await finishWorktree(result.path, result, initialDraft)
        } catch (reason: unknown) {
          setCreating(false)
          setCreateError(reason instanceof Error ? reason.message : String(reason))
        }
      },
      (reason: unknown) => {
        setCreating(false)
        setCreateError(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }

  const pickBranch = (entry: BranchEntry): void => {
    if (creating || status === null || isEmptyRepo) return
    setCreateError(null)
    const initialDraft = resolveInitialDraft()
    const existingWt = worktreeByBranch.get(entry.name)
    if (existingWt !== undefined) {
      setCreating(true)
      void finishWorktree(existingWt, undefined, initialDraft).catch((reason: unknown) => {
        setCreating(false)
        setCreateError(reason instanceof Error ? reason.message : String(reason))
      })
      return
    }
    const isMainOccupied = entry.kind === 'local'
      && status.worktrees.some(wt => wt.main && wt.branch === entry.name)
    if (isMainOccupied) {
      openCutoutPrompt(entry.name)
      return
    }
    const shouldFetchBase = fetchBase && branchHasRemoteBase(status.branches, entry.name)
    setCreating(true)
    if (isSwitchSessionDirectory?.() === true && armDeferredWorktree !== undefined) {
      armDeferred({
        repoPath,
        branch: entry.name,
        cutout: false,
        ...(carryChanges ? { carryChanges: true } : {}),
        ...(shouldFetchBase ? { fetchBase: true } : {}),
      }, initialDraft)
      return
    }
    const createOpts = {
      ...(carryChanges ? { carryChanges: true } : {}),
      ...(shouldFetchBase ? { fetchBase: true } : {}),
    }
    const hasCreateOpts = Object.keys(createOpts).length > 0
    void requestWorktree(repoPath, entry.name, hasCreateOpts ? createOpts : undefined).then(
      async (result) => {
        if (!result.ok) {
          setCreating(false)
          setCreateError(describeWorktreeError(result.error, entry.name, t))
          return
        }
        try {
          await finishWorktree(result.path, result, initialDraft)
        } catch (reason: unknown) {
          setCreating(false)
          setCreateError(reason instanceof Error ? reason.message : String(reason))
        }
      },
      (reason: unknown) => {
        setCreating(false)
        setCreateError(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }

  const handleClose = (): void => {
    if (creating || initBusy) return
    onClose()
  }

  return (
    <>
      <Modal
        open
        onClose={handleClose}
        closeLabel={t('close')}
        title={t('createModal.title', { repo: repoName })}
        className={css.createDialog ?? ''}
      >
        <div className={css.body}>
          {status === null && loadError === null && (
            <div className={css.status} role="status">{t('createModal.loading')}</div>
          )}
          {loadError !== null && (
            <div className={css.error} role="alert">{t('createModal.loadFailed', { message: loadError })}</div>
          )}
          {status !== null && (
            <>
              <input
                ref={inputRef}
                type="text"
                className={css.searchInput}
                value={query}
                disabled={creating || isEmptyRepo}
                placeholder={t('createModal.searchPlaceholder')}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setCreateError(null)
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || totalOptions === 0 || creating || isEmptyRepo) return
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setActiveIndex((prev) => {
                      const next = event.key === 'ArrowDown'
                        ? (prev + 1) % totalOptions
                        : (prev <= 0 ? totalOptions - 1 : prev - 1)
                      const row = listRef.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]')[next]
                      row?.scrollIntoView({ block: 'nearest' })
                      return next
                    })
                    return
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (hasCutoutRow && activeIndex === 0) {
                      openCutoutPrompt(status.currentBranch)
                      return
                    }
                    const branchIdx = hasCutoutRow ? activeIndex - 1 : activeIndex
                    const picked = filteredBranches[branchIdx]
                    if (picked !== undefined) pickBranch(picked)
                  }
                }}
              />
              {creating && cutoutBase === null && <div className={css.status} role="status">{t('createModal.creating')}</div>}
              {createError !== null && cutoutBase === null && <div className={css.error} role="alert">{createError}</div>}
              {isEmptyRepo ? (
                <div className={css.emptyRepo} role="status">
                  <div>{t('emptyRepoWorktreeHint')}</div>
                  {confirmInitCommit ? (
                    <div className={css.emptyRepoConfirm}>
                      <p className={css.emptyRepoNote}>{t('emptyRepoInitConfirmNote')}</p>
                      <div className={css.emptyRepoActions}>
                        <Button
                          variant="outline"
                          disabled={initBusy}
                          onClick={() => {
                            setConfirmInitCommit(false)
                            setInitError(null)
                          }}
                        >
                          {t('cancel')}
                        </Button>
                        <Button
                          variant="primary"
                          disabled={initBusy}
                          onClick={submitInitialCommit}
                        >
                          {initBusy ? t('emptyRepoInitBusy') : t('emptyRepoInitConfirmBtn')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className={css.emptyRepoActions}>
                      <Button
                        variant="outline"
                        disabled={initBusy}
                        onClick={() => {
                          setInitError(null)
                          setConfirmInitCommit(true)
                        }}
                      >
                        {t('emptyRepoInitTrigger')}
                      </Button>
                    </div>
                  )}
                  {initError !== null && (
                    <div className={css.error} role="alert">{initError}</div>
                  )}
                </div>
              ) : (
                <div ref={listRef} className={css.list} role="listbox">
                  {hasCutoutRow && (
                    <button
                      type="button"
                      role="option"
                      aria-selected={activeIndex === 0}
                      className={`${css.branchRow} ${css.cutoutRow} ${activeIndex === 0 ? css.branchRowActive : ''}`}
                      disabled={creating}
                      onMouseEnter={() => { setActiveIndex(0) }}
                      onClick={() => { openCutoutPrompt(status.currentBranch) }}
                    >
                      <span className={css.branchIcon} aria-hidden="true"><IconPlusOutlineRegular size={14} /></span>
                      <span className={css.branchName}>
                        {t('createModal.cutFromBranch', { base: status.currentBranch })}
                      </span>
                    </button>
                  )}
                  {filteredBranches.map((entry, idx) => {
                    const optionIdx = (hasCutoutRow ? 1 : 0) + idx
                    const isActive = activeIndex === optionIdx
                    const hasWorktree = worktreeByBranch.has(entry.name)
                    const isCurrent = entry.kind === 'local' && entry.name === status.currentBranch
                    return (
                      <button
                        key={`${entry.kind}:${entry.name}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className={`${css.branchRow} ${isActive ? css.branchRowActive : ''}`}
                        disabled={creating}
                        onMouseEnter={() => { setActiveIndex(optionIdx) }}
                        onClick={() => { pickBranch(entry) }}
                      >
                        <span className={css.branchIcon} aria-hidden="true"><IconBranchOutlineRegular size={14} /></span>
                        <span className={css.branchName}>{entry.name}</span>
                        {isCurrent && <Tag tone="neutral">{t('createModal.tagCurrent')}</Tag>}
                        {hasWorktree && <Tag tone="neutral">{t('createModal.tagWorktree')}</Tag>}
                        {entry.kind === 'remote' && <Tag tone="neutral">{t('createModal.tagRemote')}</Tag>}
                      </button>
                    )
                  })}
                  {filteredBranches.length === 0 && (
                    <div className={css.empty}>{t('createModal.noMatches')}</div>
                  )}
                </div>
              )}
              <div className={css.carryOption}>
                <Checkbox
                  checked={carryChanges}
                  onChange={setCarryChanges}
                  label={t('carryChangesLabel')}
                  disabled={creating || isEmptyRepo}
                />
                <p className={css.carryHint}>{t('carryChangesHint')}</p>
                {!isEmptyRepo && repoHasAnyRemoteBase && (
                  <>
                    <Checkbox
                      checked={fetchBase}
                      onChange={setFetchBase}
                      label={t('fetchBaseLabel')}
                      disabled={creating}
                    />
                    <p className={css.carryHint}>{t('fetchBaseHint')}</p>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </Modal>
      {cutoutBase !== null && (
        <Modal
          open
          onClose={closeCutoutPrompt}
          closeLabel={t('close')}
          title={t('cutoutFlyAsk', { branch: cutoutBase })}
          footer={(
            <>
              <Button variant="outline" disabled={creating} onClick={closeCutoutPrompt}>{t('cancel')}</Button>
              <Button
                variant="primary"
                disabled={creating || cutoutDraftError !== null}
                onClick={submitCutout}
              >
                {creating ? t('worktreeBusy') : t('actionConfirm')}
              </Button>
            </>
          )}
        >
          <div className={css.body}>
            <div className={css.targetCard}>
              <IconBranchOutlineRegular size={14} />
              <span className={css.targetLabel}>{t('createModal.baseBranchLabel')}</span>
              <span className={css.targetBranch} title={cutoutBase}>{cutoutBase}</span>
            </div>
            <input
              ref={cutoutInputRef}
              type="text"
              className={css.searchInput}
              value={cutoutDraft}
              disabled={creating}
              placeholder={t('cutoutNewBranchPlaceholder')}
              aria-invalid={cutoutDraftError !== null}
              onChange={(event) => {
                setCutoutDraft(event.target.value)
                setCreateError(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  submitCutout()
                }
              }}
            />
            <p className={css.hint}>{t('createModal.cutoutHint')}</p>
            <div className={css.carryOption}>
              <Checkbox
                checked={carryChanges}
                onChange={setCarryChanges}
                label={t('carryChangesLabel')}
                disabled={creating || isEmptyRepo}
              />
              <p className={css.carryHint}>{t('carryChangesHint')}</p>
              {cutoutHasRemoteBase && (
                <>
                  <Checkbox
                    checked={fetchBase}
                    onChange={setFetchBase}
                    label={t('fetchBaseLabel')}
                    disabled={creating}
                  />
                  <p className={css.carryHint}>{t('fetchBaseHint')}</p>
                </>
              )}
            </div>
            {cutoutDraftHint !== undefined && (
              <div className={css.error} role="status">{cutoutDraftHint}</div>
            )}
            {createError !== null && (
              <div className={css.error} role="alert">{createError}</div>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}

/** Root overlay component listening to the global worktree action bus. */
export function WorktreeActionHost({
  manager,
  adoptWorktree,
  isSwitchSessionDirectory,
  armDeferredWorktree,
  captureBlankSessionDraft,
  currentSessionPath,
  hasStandaloneWorkspace,
  trackCurrentSessionPr,
  forgeTrackAvailable,
  describeWorktreeRemoval,
  removeWorktree,
  pruneWorktrees,
  onWorktreeCreated,
  onWorktreeRemoved,
  t,
}: WorktreeActionHostProps) {
  const action = useSyncExternalStore(subscribeWorktreeAction, getWorktreeAction, getWorktreeAction)
  if (action === null) return null

  if (action.kind === 'manage') {
    return (
      <WorktreeManagerModal
        open
        face={manager}
        initialRepoFilter={action.repoFilter}
        onClose={closeWorktreeAction}
        t={t}
      />
    )
  }

  if (action.kind === 'remove') {
    return (
      <RemoveWorktreeModal
        path={action.path}
        branch={action.branch}
        describeWorktreeRemoval={describeWorktreeRemoval}
        removeWorktree={removeWorktree}
        onRemoved={onWorktreeRemoved}
        onClose={closeWorktreeAction}
        t={t}
      />
    )
  }

  if (action.kind === 'checkout-pr') {
    const canTrack = typeof forgeTrackAvailable === 'function' ? forgeTrackAvailable() : forgeTrackAvailable === true
    return (
      <CheckoutPrModal
        key={`${action.repoPath}:${action.initialInput ?? ''}`}
        repoPath={action.repoPath}
        repoName={action.repoName}
        {...(action.initialInput === undefined ? {} : { initialInput: action.initialInput })}
        {...(action.reuseBlankSessionId === undefined ? {} : { reuseBlankSessionId: action.reuseBlankSessionId })}
        {...(action.initialIfExists === undefined ? {} : { initialIfExists: action.initialIfExists })}
        {...(action.workspaceId === undefined ? {} : { workspaceId: action.workspaceId })}
        forgeTrackAvailable={canTrack}
        adoptWorktree={adoptWorktree}
        isSwitchSessionDirectory={isSwitchSessionDirectory}
        armDeferredWorktree={armDeferredWorktree}
        currentSessionPath={currentSessionPath}
        hasStandaloneWorkspace={hasStandaloneWorkspace}
        trackCurrentSessionPr={trackCurrentSessionPr}
        pruneWorktrees={pruneWorktrees}
        onCreated={onWorktreeCreated}
        onClose={closeWorktreeAction}
        t={t}
      />
    )
  }

  return (
    <CreateWorktreeModal
      repoPath={action.repoPath}
      repoName={action.repoName}
      {...(action.workspaceId === undefined ? {} : { workspaceId: action.workspaceId })}
      adoptWorktree={adoptWorktree}
      isSwitchSessionDirectory={isSwitchSessionDirectory}
      armDeferredWorktree={armDeferredWorktree}
      captureBlankSessionDraft={captureBlankSessionDraft}
      pruneWorktrees={pruneWorktrees}
      onCreated={onWorktreeCreated}
      onClose={closeWorktreeAction}
      t={t}
    />
  )
}
