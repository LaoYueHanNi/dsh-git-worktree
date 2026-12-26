/**
 * BranchChipDock: the composer tool-row entry (conversation.input.left, right
 * of the mode chips) for sessions inside a git repository. Blank sessions
 * OF THE MAIN checkout get the full segmented control — branch picker plus
 * the worktree isolation toggle — because that is the moment to choose the
 * environment for the conversation, and starting a worktree is a main-repo
 * decision. Once the session starts, the worktree toggle is withdrawn (its
 * directory is fixed). A session inside a LINKED worktree scopes the entry
 * down to TWO things, blank or started alike: the branch this worktree
 * holds (the position marker, trailing check included) and the 「工作树」
 * group of every OTHER worktree — the main checkout included, since from
 * in here that is another place to go — whose rows carry the hop. The
 * directory's identity IS its branch, so every other BRANCH would be a row
 * the owner must refuse — a menu of refusals is not a menu (the same
 * judgement that removed the toggle and the in-place new-branch tool here).
 * A worktree row is different in kind: hopping there registers that folder
 * and opens a fresh session, touching no checkout, so it stays legal here —
 * and it is the one action a linked-worktree session most needs, since
 * moving between worktrees is the point of having them. What also stays is
 * the two tools that never move a checkout: fetch, and update-current — the
 * update fast-forwards the session's OWN worktree, the fetch is
 * repository-wide metadata. Both run as jobs in ./sync-job.ts and show a
 * floating, non-modal progress card with a cancel button (./SyncProgress.tsx).
 * Non-git directories and load failures render nothing. The confirm dialogs
 * and the error toast live here too.
 *
 * Checking the worktree toggle pops the cutout confirm dialog right away:
 * confirming it cuts a NEW branch (`<current>-wt`, suffixes past taken
 * names) out of the current checkout into a fresh isolated worktree — the
 * current branch itself is occupied by the main worktree, so git refuses a
 * second worktree on it. The dialog stands alone above the chip (the
 * branch menu stays closed); the chip still opens the menu, where picking
 * another branch keeps the plain create-or-reuse flow and re-picking the
 * current branch stages the same cutout confirm. Dismissing the dialog and
 * sending the message anyway means the user knowingly stays in the current
 * directory — no separate notice fires on send.
 *
 * In-place branch creation (the menu toolbar's plus, worktree mode off)
 * opens the create flyout right of the branch card: type the name, press
 * Create — the new branch is cut from the session directory's current
 * checkout and checked out there in one stroke, the worktree-less sibling
 * of the cutout flow. A failure toasts and leaves the flyout open.
 *
 * Remote branches join the picker under their own menu group: picking one
 * stages the remote-twin confirm — the switch creates the local tracking
 * branch in place (git's dwim), the worktree pick creates the twin inside
 * its fresh worktree. Both rides go through the existing /switch and
 * /worktree routes, which already resolve `<remote>/name` display names.
 *
 * Worktrees get their own 「工作树」 group, listing every worktree but the
 * one the session sits in: the row menu's 「跳到此工作树」 registers that
 * directory and opens a blank session in it (adoptWorktree; no git action,
 * no confirm), and its 「删除工作树」 rides the shared removal flow behind
 * a fact-spelling confirm (uncommitted count, ahead commits, sessions to
 * be archived — the branch itself survives; a directory holding a running
 * session withholds the verb). On the main checkout's BLANK session the
 * group doubles as
 * the only way to reach a branch held by a worktree — those have left the
 * local group (git refuses to check them out twice, so a local-group row
 * would be a dead end). A linked-worktree session keeps that group and
 * gains the main checkout row (see {@link buildLinkedWorktreeRows}); a
 * started MAIN-checkout session drops the group — its directory is fixed.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  Button, Checkbox, IconBranchOutlineRegular, Modal, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: merges SessionStandardProps / GlobalStandardProps (`sessionId`,
// `useSessions`) into the input-left runtime kit.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { branchNameIssue, buildDefaultSquashMessage, localBranchName } from '../normalize.ts'
import type { BranchEntry, BranchIntegrateMode, CheckoutFailureDetails, CommitResetMode, HistoryCommit, MergeCleanupStrategy, PushBody, RepoStatus, UpdateConflictSide, UpdateFailureDetails, UpdateInProgressOp, UpdateStrategy, WorktreeEntry } from '../wire.ts'
import { fetchStatus, requestCherryPickCommit, requestCreateBranch, requestCreateTag, requestDeleteBranch, requestDeleteRemoteBranch, requestFetch, requestInitialCommit, requestInspectWorktree, requestIntegrateBranch, requestMergeCleanupWorktree, requestPush, requestRenameBranch, requestResetCommit, requestRestoreBranch, requestRevertCommit, requestSwitch, requestUpdate, requestUpdateAbort, requestUpdateContinue, requestUpdateResolve, requestWorktree, requestWorktreeCutout } from './api.ts'
import { composerDraftCarry, deliverPendingDraftToComposer } from './composer-draft.ts'
import { readComposerDraft, sendReferenceToChat } from './composer-insert.ts'
import { removeFavoriteBranch, renameFavoriteBranch } from './favorite-branches.ts'
import { classifyPushFailure, gitOutput } from './push-error.ts'
import { selectSessionDirectory } from './session-directory.ts'
import { subscribeCheckedOutBranch } from './head-poll.ts'
import { CommitResetModal } from './CommitResetModal.tsx'
import { CreateTagModal } from './CreateTagModal.tsx'
import { PushDialog } from './PushDialog.tsx'
import { SmartCheckoutModal } from './SmartCheckoutModal.tsx'
import { UpdateSyncModal } from './UpdateSyncModal.tsx'
import { forgetAuthors } from './author-cache.ts'
import { BranchMenu, PopConfirmBody, type BranchConfirmFly, type BranchRow } from './BranchMenu.tsx'
import { branchFactsStamp, branchHasRemoteBase, repoHasRemotes } from './branch-tree.ts'
import type { BranchChipInjected } from './slots.ts'
import { cancelSyncJob, findSyncJob, recordPushFailure, runSyncJob, subscribeSyncJobs, takePushFailure, type PushFailure, type SyncJob } from './sync-job.ts'
import { openCheckoutPr } from './action-bus.ts'
import { explainGitOpFailure, type GitOpFailureKind } from './git-error.ts'
import { emitToast, hasGlobalToastHost, type ToastAction } from './toast-bus.ts'
import { deleteBranchAfterRemoval } from './worktree-remove-flow.ts'
import { explainUpdateFailure, updateErrorText, type UpdateFailureKind } from './update-error.ts'
import { explainFetchFailure, type FetchFailureKind } from './fetch-error.ts'
import { SyncProgress } from './SyncProgress.tsx'
import css from './BranchChip.module.css'
import type { GitWorktreeKey } from './locales.ts'

/** Friendly localized errors for common switch / delete / worktree failures. */
const GIT_OP_FAIL = {
  switchDirty: 'gitFailSwitchDirty',
  switchMissing: 'gitFailSwitchMissing',
  deleteBranchUnmerged: 'gitFailDeleteUnmerged',
  deleteBranchCheckedOut: 'gitFailDeleteCheckedOut',
  worktreeOccupied: 'gitFailWorktreeOccupied',
  worktreePathExists: 'gitFailWorktreePathExists',
} as const satisfies Record<GitOpFailureKind, GitWorktreeKey>

/** The toast for an update failure the plugin can name. Each one says what
 * to do next; git's hint essay is not part of it. */
const UPDATE_FAIL = {
  diverged: 'updateFailDiverged',
  dirty: 'updateFailDirty',
  noUpstream: 'updateFailNoUpstream',
} as const satisfies Record<UpdateFailureKind, GitWorktreeKey>

/** The toast for a fetch failure the plugin can name: which remote failed
 * and what to do about it. Git's own words name neither. */
const FETCH_FAIL = {
  remotePathMissing: 'fetchFailRemotePathMissing',
  remoteNotFound: 'fetchFailRemoteNotFound',
  remoteAuthFailed: 'fetchFailRemoteAuthFailed',
  remoteUnreachable: 'fetchFailRemoteUnreachable',
  remoteUnknown: 'fetchFailRemoteUnknown',
} as const satisfies Record<FetchFailureKind, GitWorktreeKey>

/** Full props: owner share + standard kit + injected adopt verb + locale seat. */
export type BranchChipDockProps =
  PropsRuntime<'conversation.input.left'>
  & BranchChipInjected
  & PropsLocale<'git-worktree'>
  & {
    /** Optional DSH-only cleanup after `/merge-cleanup` has already removed the worktree on disk. */
    readonly cleanupWorktreeDsh?: (path: string) => Promise<void>
    /** Optional cache invalidation callback notified after a worktree is removed. */
    readonly onWorktreeRemoved?: (path: string) => void
  }

/** Status fetch lifecycle: `null` facts until ready; failures park unloaded. */
interface StatusState {
  facts: (RepoStatus & { repo: true }) | null
}

/** One pending confirm dialog. Switches are NOT here — 检出 runs directly
 * (keep-open, no confirmation step); the confirms left are the ones with
 * real consequences to spell out or inputs to carry. */
interface ConfirmState {
  kind: 'worktree' | 'worktree-cutout' | 'delete' | 'delete-remote' | 'remove-worktree'
  branch: string
  /** True when `branch` names a REMOTE branch (an `origin/feat-x` row):
   * the worktree confirm creates the twin plus its worktree — the ask line
   * spells that out instead of reading as a plain reuse. */
  remote?: boolean
  /** Editable cutout name (kind `worktree-cutout` only): starts EMPTY —
   * the user types the new branch name themselves (the auto `<branch>-wt`
   * prefill is gone), confirm disables until the draft is valid. */
  draft?: string
  /** The removal target directory (kind `remove-worktree` only): the row
   * menu hands it over with the branch; the dialog's details and the
   * eventual removal both act on it, not on `branch`. */
  path?: string
  /** True when safe `-d` returned `branch_not_merged` and the dialog escalated to `-D`. */
  forceDelete?: boolean
  /** Unmerged commit count returned with `branch_not_merged`. */
  ahead?: number
  /** Optional carry uncommitted changes flag for worktree creation dialogs. */
  carryChanges?: boolean
  /** Optional single-branch remote fetch before creating the worktree. */
  fetchBase?: boolean
}

/** Secondary confirmation modal opened after removing a worktree whose local branch is unmerged. */
interface ForceBranchConfirmState {
  repoRoot: string
  branch: string
  ahead?: number
  busy: boolean
  error: string | null
}

const MERGE_CLEANUP_STRATEGY_KEY = 'dsh.gitWorktree.mergeCleanupStrategy'
const VALID_MERGE_CLEANUP_STRATEGIES = new Set<MergeCleanupStrategy>(['ff-only', 'merge', 'squash'])

function getBrowserLocalStorage(): Storage | undefined {
  try {
    if (typeof window === 'undefined') return undefined
    const storage = window.localStorage
    return typeof storage?.getItem === 'function' && typeof storage?.setItem === 'function' ? storage : undefined
  } catch {
    return undefined
  }
}

function readSavedMergeCleanupStrategy(): MergeCleanupStrategy | undefined {
  try {
    const raw = getBrowserLocalStorage()?.getItem(MERGE_CLEANUP_STRATEGY_KEY)
    if (raw === null || raw === undefined) return undefined
    return VALID_MERGE_CLEANUP_STRATEGIES.has(raw as MergeCleanupStrategy)
      ? (raw as MergeCleanupStrategy)
      : undefined
  } catch {
    return undefined
  }
}

function saveMergeCleanupStrategy(strategy: MergeCleanupStrategy): void {
  try {
    getBrowserLocalStorage()?.setItem(MERGE_CLEANUP_STRATEGY_KEY, strategy)
  } catch {
    // Ignore storage quota or private-browsing restrictions.
  }
}

/** Confirmation modal state for merge & cleanup of a linked worktree. */
interface MergeCleanupState {
  repoPath: string
  repoRoot: string
  targetBranch: string
  path: string
  branch: string
  strategy: MergeCleanupStrategy
  userSelectedStrategy: boolean
  diverged: boolean
  commitMessage: string
  commitMessageEdited: boolean
  inspect: {
    dirty: number
    ahead?: number
    canFastForward?: boolean
    pendingCommits?: string[]
    pendingCommitCount?: number
  } | null | undefined
  inspectError: string | null
  busy: boolean
  error: string | null
}

/** The inspect half of one staged removal (kind `remove-worktree` only):
 * `undefined` while the probe is in flight, `null` after it failed — the
 * dialog still works (git itself refuses a dirty non-forced removal), just
 * without the fact lines. */
type RemovalFacts = { dirty: number; ahead?: number } | null | undefined

/**
 * Read the repository status for a directory; refetch on demand.
 * @param cwd - absolute session directory.
 * @returns the state holder and a refetch verb.
 */
function useRepoStatus(cwd: string | undefined, sessionId?: string): readonly [StatusState, () => Promise<void>] {
  const [state, setState] = useState<StatusState>({ facts: null })
  // Mount, focus, and the HEAD poll can be in flight together. A slower
  // older response must not paint over a newer one.
  const gen = useRef(0)
  const load = useCallback(async (): Promise<void> => {
    const ticket = ++gen.current
    if (cwd === undefined) {
      setState({ facts: null })
      return
    }
    const result = await fetchStatus(cwd, sessionId)
    // A transient failure must not remove the label and its HEAD subscription.
    // Keep the last successful facts so the next tick can retry the change.
    if (ticket !== gen.current || !result.ok) return
    setState({ facts: result.repo ? result : null })
  }, [cwd, sessionId])
  useEffect(() => {
    const ticket = ++gen.current
    let live = true
    setState({ facts: null })
    if (cwd !== undefined) {
      void fetchStatus(cwd, sessionId).then(result => {
        if (live && ticket === gen.current) setState({ facts: result.ok && result.repo ? result : null })
      })
    }
    return () => { live = false }
  }, [cwd, sessionId])
  return [state, load]
}

/**
 * The fetch/update running for a directory, live. The job store outlives
 * this component (switching sessions unmounts the dock, a long transfer does
 * not stop), so the hook reads the store at render time — a held copy could
 * lag a render behind a directory change — and only subscribes to learn WHEN
 * to re-render.
 * @param cwd - absolute session directory.
 * @returns the running job, or undefined.
 */
function useSyncJob(cwd: string | undefined): SyncJob | undefined {
  const [, redraw] = useState(0)
  useEffect(() => subscribeSyncJobs(() => { redraw(tick => tick + 1) }), [])
  return findSyncJob(cwd)
}

/** Longest branch name shown on the chip before ellipsizing (chars, … included). */
const BRANCH_DISPLAY_MAX = 25

/** Viewport edge clearance and chip gap, mirroring BranchMenu's posture. */
const POP_MARGIN = 12
const POP_GAP = 6
/** Unplaced dialog: hidden but laid out at a fixed origin so offsetWidth is
 * real for the measure-then-place pass (BranchMenu's flyout trick). */
const POP_MEASURE: CSSProperties = { left: '-9999px', bottom: '0px', visibility: 'hidden' }

/**
 * Clamp a branch name for chip display: names up to 25 chars pass through;
 * longer ones show the first 24 chars plus an ellipsis.
 * @param branch - full branch name.
 */
function displayBranch(branch: string): string {
  return branch.length <= BRANCH_DISPLAY_MAX ? branch : `${branch.slice(0, BRANCH_DISPLAY_MAX - 1)}…`
}

/**
 * Build the branch rows for the picker on the MAIN checkout, in three
 * kinds: LOCAL branches not held by a linked worktree, REMOTE branches,
 * and one WORKTREE row per linked worktree. A branch held by a worktree
 * LEAVES the local group — git refuses to check it out twice, so the row
 * would be a dead end; the worktree group is the way INTO it instead (a
 * direct session hop, see the owner's onAdoptWorktree).
 *
 * The worktree group is "every worktree EXCEPT the one this session sits
 * in" — here that is the main checkout itself (the session IS the main
 * checkout), so `w.main` drops out: hopping home is not a hop. A detached
 * worktree drops out too — it has no branch name to show or hop by.
 * (Linked-worktree sessions express the same rule from the other side, and
 * therefore DO list the main checkout: see
 * {@link buildLinkedWorktreeRows}.)
 *
 * Only the MAIN checkout's sessions call this: a linked-worktree session
 * renders its own pair of rows instead (see
 * {@link buildLinkedWorktreeRows}), so nothing here ever has to express
 * "not usable in this directory".
 */
export function buildBranchRows(
  branches: readonly BranchEntry[],
  worktrees: readonly WorktreeEntry[],
): BranchRow[] {
  const held = new Set(worktrees.flatMap(w => w.main || w.branch === undefined ? [] : [w.branch]))
  const localMap = new Map(branches.filter(b => b.kind === 'local').map(b => [b.name, b]))
  return [
    ...branches.filter(b => b.kind === 'local' && !held.has(b.name)).map(b => ({
      name: b.name,
      kind: 'local' as const,
      ...b.ahead === undefined ? {} : { ahead: b.ahead },
      ...b.behind === undefined ? {} : { behind: b.behind },
      ...b.upstream === undefined ? {} : { upstream: b.upstream },
      ...b.upstreamGone === undefined ? {} : { upstreamGone: b.upstreamGone },
    })),
    ...branches.filter(b => b.kind === 'remote').map(b => ({
      name: b.name,
      kind: 'remote' as const,
    })),
    ...worktrees.flatMap(w => {
      if (w.main || w.branch === undefined) return []
      const twin = localMap.get(w.branch)
      return [{
        name: w.branch,
        kind: 'worktree' as const,
        path: w.path,
        ...twin?.ahead === undefined ? {} : { ahead: twin.ahead },
        ...twin?.behind === undefined ? {} : { behind: twin.behind },
        ...twin?.upstream === undefined ? {} : { upstream: twin.upstream },
        ...twin?.upstreamGone === undefined ? {} : { upstreamGone: twin.upstreamGone },
      }]
    }),
  ]
}

/**
 * Build the rows for a LINKED-worktree session: the branch this worktree
 * holds, plus one row per OTHER worktree of the repository.
 *
 * The worktree rows are here for the HOP: 「跳到此工作树」 registers that
 * directory and opens a blank session in it (`adoptWorktree`) — a
 * session-level jump that never touches a checkout, so a linked-worktree
 * session can offer it on the same terms the main checkout's blank session
 * does. Hopping between worktrees is the whole point of having them.
 *
 * The exclusion is the SAME rule as {@link buildBranchRows} states from the
 * main checkout's side — "every worktree except the one you are in" — which
 * here means excluding by BRANCH (`w.branch === currentBranch`) rather than
 * by `w.main`. The main checkout therefore STAYS in the list: from inside a
 * linked worktree it is exactly the other place you want to go, and unlike
 * the worktree you are sitting in, its row is not a hop to where you
 * already are. Detached worktrees still drop out (no branch name to show),
 * as does this session's own worktree (it already owns the local row above,
 * which carries the trailing check as the "you are here" mark).
 *
 * What stays absent is every OTHER branch, local or remote: the directory's
 * identity is its branch, so those rows could only ever be offered as
 * refusals (see the component doc).
 */
export function buildLinkedWorktreeRows(
  branches: readonly BranchEntry[],
  worktrees: readonly WorktreeEntry[],
  currentBranch: string,
): BranchRow[] {
  const current = branches.find(b => b.kind === 'local' && b.name === currentBranch)
  const localMap = new Map(branches.filter(b => b.kind === 'local').map(b => [b.name, b]))
  return [
    ...current === undefined
      ? []
      : [{
          name: current.name,
          kind: 'local' as const,
          ...current.ahead === undefined ? {} : { ahead: current.ahead },
          ...current.behind === undefined ? {} : { behind: current.behind },
          ...current.upstream === undefined ? {} : { upstream: current.upstream },
          ...current.upstreamGone === undefined ? {} : { upstreamGone: current.upstreamGone },
        }],
    // The main checkout is NOT filtered out here: it is another place to go.
    // Its row carries `mainWorktree` — the hop is legal, but git refuses
    // `worktree remove` on the main checkout, so the destructive menu verb
    // gates off this flag.
    ...worktrees.flatMap(w => {
      if (w.branch === undefined || w.branch === currentBranch) return []
      const twin = localMap.get(w.branch)
      return [{
        name: w.branch,
        kind: 'worktree' as const,
        path: w.path,
        ...(w.main ? { mainWorktree: true } : {}),
        ...twin?.ahead === undefined ? {} : { ahead: twin.ahead },
        ...twin?.behind === undefined ? {} : { behind: twin.behind },
        ...twin?.upstream === undefined ? {} : { upstream: twin.upstream },
        ...twin?.upstreamGone === undefined ? {} : { upstreamGone: twin.upstreamGone },
      }]
    }),
  ]
}

/** The standalone confirm dialog shown while the branch menu is closed. */
interface ChipConfirmProps extends BranchConfirmFly {
  /** The chip element — the dialog's bottom edge pins just above its top. */
  anchorRef: React.RefObject<HTMLElement | null>
}

/**
 * The check-time confirm dialog, rendered while the branch menu is closed:
 * the same popCard chrome as BranchMenu's flyout, but bottom-pinned above
 * the chip in the menu card's posture — the flyout's right-of-card anchor
 * has no card to sit beside here. Outside pointerdown and Escape cancel;
 * the naming input (cutout flow) takes focus when present, else the
 * confirm button does so Enter commits.
 */
function ChipConfirm({
  anchorRef,
  confirmLabel,
  cancelLabel,
  danger,
  onCancel,
  ...body
}: ChipConfirmProps) {
  const popRef = useRef<HTMLDivElement>(null)
  const confirmRef = useRef<HTMLButtonElement | null>(null)
  const draftInputRef = useRef<HTMLInputElement | null>(null)
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null)

  // Bottom-pin above the chip and clamp horizontally against the measured,
  // content-driven width (popCard is max-content under an 80vw cap).
  useLayoutEffect(() => {
    const place = (): void => {
      const anchor = anchorRef.current
      const pop = popRef.current
      if (anchor === null || pop === null) return
      const rect = anchor.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const left = Math.min(Math.max(rect.left, POP_MARGIN), Math.max(POP_MARGIN, vw - POP_MARGIN - pop.offsetWidth))
      setPos({ left, bottom: vh - rect.top + POP_GAP })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchorRef])

  // Focus rides a rAF: the first frame lays the dialog out in the hidden
  // measure-then-place posture, and focus() on a visibility:hidden node
  // no-ops — one frame later the placed dialog is visible and the focus
  // lands. The naming input wins when present (typing is the point).
  useEffect(() => {
    const raf = requestAnimationFrame(() => { (draftInputRef.current ?? confirmRef.current)?.focus() })
    return () => { cancelAnimationFrame(raf) }
  }, [])

  // Outside pointerdown cancels (the dialog and the chip excluded — the
  // chip click runs its own toggle); Escape unwinds the dialog.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (popRef.current?.contains(event.target as Node) === true) return
      if (anchorRef.current?.contains(event.target as Node) === true) return
      onCancel()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [onCancel, anchorRef])

  return createPortal(
    <div ref={popRef} className={css.popCard} style={pos ?? POP_MEASURE} role="dialog" aria-label={body.ask}>
      <PopConfirmBody {...body} draftInputRef={draftInputRef} />
      <div className={css.popActions}>
        <button type="button" disabled={body.busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          ref={confirmRef}
          type="button"
          className={danger === true ? css.popConfirmDanger : undefined}
          disabled={body.busy || body.draftInvalid === true}
          onClick={body.onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>,
    document.body,
  )
}

/** The tool-row entry registered into conversation.input.left. */
export function BranchChipDock({ sessionId, useSessions, useSession, adoptWorktree, isSwitchSessionDirectory, armDeferredWorktree, openSessionWithPrompt, describeWorktreeRemoval, removeWorktree, cleanupWorktreeDsh, onWorktreeRemoved, pruneWorktrees, openGraphByDefault, t }: BranchChipDockProps) {
  const cwd = useSessions(state => selectSessionDirectory(state as never, sessionId))
  const session = useSession(s => s)
  const [repo, refresh] = useRepoStatus(cwd, sessionId)
  const syncJob = useSyncJob(cwd)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [removeDeleteBranch, setRemoveDeleteBranch] = useState(false)
  const [forceBranchConfirm, setForceBranchConfirm] = useState<ForceBranchConfirmState | null>(null)
  const [mergeCleanup, setMergeCleanup] = useState<MergeCleanupState | null>(null)
  const [pushBranch, setPushBranch] = useState<string | null>(null)
  /** Set when the push window is coming back after a failed push. */
  const [pushResume, setPushResume] = useState<PushFailure | undefined>(undefined)
  const [updateRecovery, setUpdateRecovery] = useState<{
    details: UpdateFailureDetails
    error: string | null
    busy: boolean
    resolvedBySide?: Readonly<Record<string, UpdateConflictSide>>
  } | null>(null)
  const [smartCheckout, setSmartCheckout] = useState<{
    details: CheckoutFailureDetails
    error: string | null
    busy: boolean
  } | null>(null)
  const [commitResetModal, setCommitResetModal] = useState<{
    commit: HistoryCommit
    error: string | null
    busy: boolean
  } | null>(null)
  const [createTagModal, setCreateTagModal] = useState<{
    commit: HistoryCommit
    error: string | null
    busy: boolean
  } | null>(null)
  const [busy, setBusy] = useState(false)
  /** Inspect facts of the staged worktree removal, keyed to its directory:
   * a confirm staged for one path never shows another's facts, and a restage
   * while a probe is in flight keeps showing the new path's loading line. */
  const [removalPath, setRemovalPath] = useState<string | null>(null)
  const [removalFacts, setRemovalFacts] = useState<RemovalFacts>(undefined)
  /** Local fallback queue when `shell.overlay` toast host is absent (e.g. legacy/minimal shells). */
  const [toasts, setToasts] = useState<readonly { seq: number; text: string; tone?: 'success' }[]>([])
  const toastSeq = useRef(0)
  const pushToast = useCallback((text: string, tone?: 'success', action?: ToastAction) => {
    if (hasGlobalToastHost()) {
      emitToast(text, tone, action)
      return
    }
    toastSeq.current += 1
    const seq = toastSeq.current
    setToasts(queue => [...queue, { seq, text, ...(tone === undefined ? {} : { tone }) }])
  }, [])
  const chipRef = useRef<HTMLButtonElement | null>(null)
  const busyRef = useRef(false)
  const currentCwdRef = useRef(cwd)
  currentCwdRef.current = cwd
  /** Is something already running that another git action must not overlap:
   * one of this dock's own actions, or a fetch/update the job store holds for
   * this directory (it outlives the dock, so a remounted dock still sees it). */
  const blocked = useCallback((): boolean => busyRef.current || findSyncJob(currentCwdRef.current) !== undefined, [])
  /** Branch the label is showing. The poll compares against this and does
   * not refetch while it is still empty (the mount fetch owns that). */
  const shownBranchRef = useRef<string | undefined>(undefined)
  shownBranchRef.current = repo.facts?.currentBranch
  const [branchEpoch, setBranchEpoch] = useState(0)
  const [syncMark, setSyncMark] = useState(0)
  const authorRepo = cwd ?? repo.facts?.repoRoot ?? ''
  const factsStamp = repo.facts === null ? '' : `${branchFactsStamp(repo.facts.currentBranch, repo.facts.branches)}\n${syncMark}`
  const seenFacts = useRef<string | null>(null)
  useEffect(() => { seenFacts.current = null }, [authorRepo])
  useEffect(() => {
    if (factsStamp === '' || authorRepo === '') return
    if (seenFacts.current === null) { seenFacts.current = factsStamp; return }
    if (seenFacts.current === factsStamp) return
    seenFacts.current = factsStamp
    forgetAuthors(authorRepo)
    setBranchEpoch(epoch => epoch + 1)
  }, [factsStamp, authorRepo])
  const noteBranchSync = useCallback((): void => { setSyncMark(mark => mark + 1) }, [])
  /** One poll-triggered status fetch at a time. Focus and menu opens do not
   * take this flag; the generation in useRepoStatus orders those bodies. */
  const pollRefreshRef = useRef(false)

  useEffect(() => {
    // A moved session directory means a new repository context: any
    // half-open dialog belongs to the old one.
    setConfirm(null)
    setRemoveDeleteBranch(false)
    setForceBranchConfirm(null)
    setMergeCleanup(null)
    setPushBranch(null)
    setPushResume(undefined)
    setUpdateRecovery(null)
    setSmartCheckout(null)
    setCommitResetModal(null)
    setCreateTagModal(null)
    setMenuOpen(false)
  }, [cwd])

  useEffect(() => {
    // A push runs behind its card, with its window already closed. When it
    // fails, the window comes back with git's reason — here, or when the user
    // returns to a session whose dock was gone by then. (Declared after the
    // reset above, so a failure waiting at mount survives it.)
    const reopen = (): void => {
      const failure = takePushFailure(cwd)
      if (failure === undefined) return
      setConfirm(null)
      setMenuOpen(false)
      setPushResume(failure)
      setPushBranch(failure.branch)
    }
    reopen()
    return subscribeSyncJobs(reopen)
  }, [cwd])

  useEffect(() => {
    // Carry a staged blank-session draft into the newly opened destination
    // blank session once its composer is mounted and empty.
    if (!session.blank || cwd === undefined) return
    const pending = composerDraftCarry.consume({ sessionId, cwd })
    if (pending === null) return
    return deliverPendingDraftToComposer(pending.text)
  }, [cwd, session.blank, sessionId])

  useEffect(() => {
    // The session started: the environment is fixed now, so a dialog staged
    // during the blank phase (a cutout or delete confirm) must not survive
    // into it — a keyboard-only send (no outside pointerdown to dismiss it)
    // can start the session while the dialog still floats. (Switches stage
    // no dialog — 检出 runs directly.)
    if (!session.blank) {
      setConfirm(null)
    }
  }, [session.blank])

  // External checkouts never notify this label. Focus and visibility cover
  // leaving the window and coming back; opening the menu refetches rows at
  // decision time. While the label is already showing a branch and the page
  // is visible, a shared poll re-reads HEAD and refetches the full status
  // only when that name moved. A tick during our own action is dropped —
  // the action refetches when it finishes.
  useEffect(() => {
    const refreshIfIdle = (): void => {
      if (busyRef.current) return
      void refresh()
    }
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') refreshIfIdle()
    }
    window.addEventListener('focus', refreshIfIdle)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', refreshIfIdle)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh])

  const watchingBranch = cwd !== undefined && repo.facts !== null
  useEffect(() => {
    if (!watchingBranch || cwd === undefined) return
    return subscribeCheckedOutBranch(cwd, (branch) => {
      if (busyRef.current || pollRefreshRef.current) return
      const shown = shownBranchRef.current
      if (shown === undefined || shown === branch) return
      pollRefreshRef.current = true
      void refresh().finally(() => { pollRefreshRef.current = false })
    })
  }, [cwd, refresh, watchingBranch])

  /**
   * The plain sentence for a failed fetch. Git's own words name a path and
   * say nothing about the next step; `git fetch --all` does not even name the
   * remote that failed. The plugin does, so the toast can.
   * @param raw - the error text the route returned.
   * @returns true when the failure was a fetch failure, now said in words of
   * its own instead of git's.
   */
  const showFetchError = useCallback((raw: string): boolean => {
    const failure = explainFetchFailure(raw)
    if (failure === null) return false
    pushToast(t(FETCH_FAIL[failure.kind], {
      remote: failure.remote ?? t('fetchFailRemoteUnnamed'),
      path: failure.path ?? '',
      url: failure.url ?? '',
    }))
    return true
  }, [pushToast, t])

  const showError = useCallback((message: string) => {
    if (showFetchError(message)) return
    const gitFail = explainGitOpFailure(message)
    if (gitFail !== null) {
      pushToast(t(GIT_OP_FAIL[gitFail.kind], gitFail.branch === undefined ? undefined : { branch: gitFail.branch }))
      return
    }
    pushToast(t('errorGeneric', { message }))
  }, [pushToast, showFetchError, t])

  /** Run one guarded confirm action: single-flight, toast on failure. On
   * success the confirm clears; the MENU closes unless `keepOpen` (the row
   * menu's rule: 原地动作 leave the picker up), and `onSettled` — the
   * flyout's success-only close hook — fires after both. */
  const runGuarded = useCallback(async (action: () => Promise<string | undefined>, keepOpen = false, onSettled?: () => void): Promise<void> => {
    if (blocked()) return
    busyRef.current = true
    setBusy(true)
    const failure = await action()
    busyRef.current = false
    setBusy(false)
    if (failure !== undefined) {
      showError(failure)
      return
    }
    setConfirm(null)
    if (!keepOpen) setMenuOpen(false)
    onSettled?.()
  }, [blocked, showError])

  /** In-place switch flow: POST /switch (plain `normal` first); if uncommitted
   * changes block the checkout, opens {@link SmartCheckoutModal} instead of a
   * dead-end error toast. */
  const doSwitch = useCallback(async (branch: string, keepOpen = false): Promise<void> => {
    if (blocked()) return
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    busyRef.current = true
    setBusy(true)
    const result = await requestSwitch(cwd, branch)
    busyRef.current = false
    setBusy(false)
    if (!result.ok) {
      if (result.code === 'checkout_dirty' && result.checkout !== undefined) {
        setConfirm(null)
        setMenuOpen(false)
        setSmartCheckout({ details: result.checkout, error: null, busy: false })
        return
      }
      showError(result.error)
      return
    }
    setConfirm(null)
    if (!keepOpen) setMenuOpen(false)
    await refresh()
    noteBranchSync()
  }, [blocked, cwd, noteBranchSync, refresh, showError])

  /** Execute Smart Checkout (`stash -> switch -> pop`) or Force Checkout (`switch --force`). */
  const executeSmartCheckout = useCallback(async (strategy: 'smart' | 'force'): Promise<void> => {
    if (cwd === undefined || smartCheckout === null || busyRef.current) return
    const targetBranch = smartCheckout.details.targetBranch
    busyRef.current = true
    setBusy(true)
    setSmartCheckout(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const result = await requestSwitch(cwd, targetBranch, strategy)
      if (currentCwdRef.current !== cwd) return
      if (!result.ok) {
        if (result.update !== undefined && result.update.kind !== 'no_upstream') {
          setSmartCheckout(null)
          setUpdateRecovery({ details: result.update, error: null, busy: false })
          await refresh()
          noteBranchSync()
          return
        }
        setSmartCheckout(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
        return
      }
      setSmartCheckout(null)
      await refresh()
      noteBranchSync()
      pushToast(
        strategy === 'force'
          ? t('switchForceDone', { branch: result.branch })
          : t('switchSmartDone', { branch: result.branch }),
        'success',
      )
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [cwd, noteBranchSync, pushToast, refresh, smartCheckout, t])

  const handoffSmartCheckoutToAgent = useCallback(async (prompt: string): Promise<void> => {
    if (cwd === undefined || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setSmartCheckout(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const outcome = openSessionWithPrompt !== undefined
        ? await openSessionWithPrompt(cwd, prompt, { repoRoot: repo.facts?.repoRoot })
        : await sendReferenceToChat(prompt)
      setSmartCheckout(null)
      if (outcome === 'prefilled') pushToast(t('updateAgentPrefilled'), 'success')
      else if (outcome === 'inserted') pushToast(t('updateAgentInserted'), 'success')
      else if (outcome === 'copied') pushToast(t('updateAgentCopied'), 'success')
      else pushToast(t('errorGeneric', { message: 'Failed to hand off prompt to Agent' }))
    } catch (cause) {
      setSmartCheckout(prev => prev === null ? null : {
        ...prev,
        busy: false,
        error: cause instanceof Error ? cause.message : String(cause),
      })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [cwd, openSessionWithPrompt, pushToast, repo.facts?.repoRoot, t])

  /** Branch-to-branch integration flow: merge `target` into current branch or
   * rebase current branch onto `target`. Dirty/conflict/in-progress states open
   * the shared {@link UpdateSyncModal}. */
  const doIntegrateBranch = useCallback(async (target: string, mode: BranchIntegrateMode): Promise<void> => {
    if (blocked()) return
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    busyRef.current = true
    setBusy(true)
    const result = await requestIntegrateBranch(cwd, target, mode)
    busyRef.current = false
    setBusy(false)
    if (currentCwdRef.current !== cwd) return
    if (!result.ok) {
      if (result.update !== undefined && result.update.kind !== 'no_upstream') {
        setConfirm(null)
        setMenuOpen(false)
        setUpdateRecovery({ details: result.update, error: null, busy: false })
        await refresh()
        noteBranchSync()
        return
      }
      showError(updateErrorText(result.error))
      return
    }
    setConfirm(null)
    await refresh()
    noteBranchSync()
    if (mode === 'merge') {
      pushToast(
        result.updated
          ? t('integrateMergeDone', { target: result.target, branch: result.branch })
          : t('integrateMergeUpToDate', { target: result.target, branch: result.branch }),
        result.updated ? 'success' : undefined,
      )
    } else {
      pushToast(
        result.updated
          ? t('integrateRebaseDone', { target: result.target, branch: result.branch })
          : t('integrateRebaseUpToDate', { target: result.target, branch: result.branch }),
        result.updated ? 'success' : undefined,
      )
    }
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, showError, t])

  /** Cherry-pick one commit from the commit graph onto the current checkout. */
  const doCherryPickCommit = useCallback(async (oid: string): Promise<void> => {
    if (blocked()) return
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    busyRef.current = true
    setBusy(true)
    const result = await requestCherryPickCommit(cwd, oid)
    busyRef.current = false
    setBusy(false)
    if (currentCwdRef.current !== cwd) return
    if (!result.ok) {
      if (result.update !== undefined && result.update.kind !== 'no_upstream') {
        setConfirm(null)
        setMenuOpen(false)
        setUpdateRecovery({ details: result.update, error: null, busy: false })
        await refresh()
        noteBranchSync()
        return
      }
      showError(updateErrorText(result.error))
      return
    }
    await refresh()
    noteBranchSync()
    pushToast(t('cherryPickDone', { sha: oid.slice(0, 7), branch: result.branch || 'HEAD' }), 'success')
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, showError, t])

  /** Revert one commit from the commit graph on the current checkout. */
  const doRevertCommit = useCallback(async (oid: string): Promise<void> => {
    if (blocked()) return
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    busyRef.current = true
    setBusy(true)
    const result = await requestRevertCommit(cwd, oid)
    busyRef.current = false
    setBusy(false)
    if (currentCwdRef.current !== cwd) return
    if (!result.ok) {
      if (result.update !== undefined && result.update.kind !== 'no_upstream') {
        setConfirm(null)
        setMenuOpen(false)
        setUpdateRecovery({ details: result.update, error: null, busy: false })
        await refresh()
        noteBranchSync()
        return
      }
      showError(updateErrorText(result.error))
      return
    }
    await refresh()
    noteBranchSync()
    pushToast(t('revertDone', { sha: oid.slice(0, 7) }), 'success')
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, showError, t])

  /** Soft-reset HEAD to its first parent (Undo Commit) keeping all changes staged. */
  const doUndoCommit = useCallback(async (parentOid: string): Promise<void> => {
    if (blocked()) return
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    busyRef.current = true
    setBusy(true)
    const result = await requestResetCommit(cwd, parentOid, 'soft')
    busyRef.current = false
    setBusy(false)
    if (currentCwdRef.current !== cwd) return
    if (!result.ok) {
      if (result.update !== undefined && result.update.kind !== 'no_upstream') {
        setConfirm(null)
        setMenuOpen(false)
        setUpdateRecovery({ details: result.update, error: null, busy: false })
        await refresh()
        noteBranchSync()
        return
      }
      showError(updateErrorText(result.error))
      return
    }
    await refresh()
    noteBranchSync()
    pushToast(t('undoCommitDone'), 'success')
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, showError, t])

  /** Confirm executing `git reset --soft|--mixed|--hard <oid>` from CommitResetModal. */
  const confirmResetCommit = useCallback(async (mode: CommitResetMode): Promise<void> => {
    if (cwd === undefined || commitResetModal === null || busyRef.current) return
    const oid = commitResetModal.commit.oid
    busyRef.current = true
    setBusy(true)
    setCommitResetModal(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const result = await requestResetCommit(cwd, oid, mode)
      if (currentCwdRef.current !== cwd) return
      if (!result.ok) {
        if (result.update !== undefined && result.update.kind !== 'no_upstream') {
          setCommitResetModal(null)
          setUpdateRecovery({ details: result.update, error: null, busy: false })
          await refresh()
          noteBranchSync()
          return
        }
        setCommitResetModal(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
        return
      }
      setCommitResetModal(null)
      await refresh()
      noteBranchSync()
      pushToast(t('resetDone', { branch: result.branch || 'HEAD', sha: oid.slice(0, 7), mode }), 'success')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [commitResetModal, cwd, noteBranchSync, pushToast, refresh, t])

  /** Confirm creating a lightweight or annotated tag from CreateTagModal. */
  const confirmCreateTag = useCallback(async (name: string, message?: string): Promise<void> => {
    if (cwd === undefined || createTagModal === null || busyRef.current) return
    const oid = createTagModal.commit.oid
    busyRef.current = true
    setBusy(true)
    setCreateTagModal(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const result = await requestCreateTag(cwd, name, oid, message)
      if (currentCwdRef.current !== cwd) return
      if (!result.ok) {
        setCreateTagModal(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
        return
      }
      setCreateTagModal(null)
      await refresh()
      noteBranchSync()
      pushToast(t('createTagDone', { tag: result.tag }), 'success')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [createTagModal, cwd, noteBranchSync, pushToast, refresh, t])

  /** Create-branch flow: POST /branch (`from` + `checkout` split the three
   * shapes — see the wire docs), then refetch the status. ALWAYS keep-open:
   * the row menu is the only entry now, and the whole point of the menu is
   * acting on more rows afterwards; `onSettled` closes the create flyout
   * on success only. */
  const doCreateBranch = useCallback((name: string, from: string | undefined, checkout: boolean, onSettled: () => void) => runGuarded(async () => {
    if (cwd === undefined) return 'no session directory'
    const result = await requestCreateBranch(cwd, name, from, checkout)
    if (!result.ok) return result.error
    await refresh()
    return undefined
  }, true, onSettled), [cwd, refresh, runGuarded])

  /** Rename-branch flow: POST /branch-rename (`git branch -m`, repository-
   * wide), then refetch the status — the chip label and the row follow the
   * new name. Keep-open + success-only `onSettled`, like the create. */
  const doRenameBranch = useCallback((name: string, newName: string, onSettled: () => void) => runGuarded(async () => {
    if (cwd === undefined) return 'no session directory'
    const result = await requestRenameBranch(cwd, name, newName)
    if (!result.ok) return result.error
    renameFavoriteBranch(repo.facts?.repoRoot ?? cwd, name, newName)
    await refresh()
    return undefined
  }, true, onSettled), [cwd, refresh, repo.facts?.repoRoot, runGuarded])

  /** Restore a recently deleted local branch from its captured tip OID. */
  const restoreDeletedBranch = useCallback(async (repoRoot: string, branch: string, oid: string): Promise<void> => {
    const res = await requestRestoreBranch(repoRoot, branch, oid)
    if (!res.ok) {
      pushToast(t('restoreBranchFailed', { branch, message: res.error }))
      return
    }
    await refresh()
    noteBranchSync()
    pushToast(t('restoreBranchDone', { branch }), 'success')
  }, [noteBranchSync, pushToast, refresh, t])

  /** Delete-branch flow: POST /branch-delete (safe `-d` first; escalates to
   * explicit `-D` confirmation when `branch_not_merged` is returned). */
  const doDeleteBranch = useCallback(async (name: string, force = false): Promise<void> => {
    if (blocked()) return
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    busyRef.current = true
    setBusy(true)
    const result = await requestDeleteBranch(cwd, name, force)
    busyRef.current = false
    setBusy(false)
    if (!result.ok) {
      if (!force && result.code === 'branch_not_merged') {
        const ahead = typeof result.params?.ahead === 'number' ? result.params.ahead : undefined
        setConfirm({
          kind: 'delete',
          branch: name,
          forceDelete: true,
          ...(ahead === undefined ? {} : { ahead }),
        })
        return
      }
      showError(result.error)
      return
    }
    setConfirm(null)
    await refresh()
    noteBranchSync()
    const repoRoot = repo.facts?.repoRoot ?? cwd
    pushToast(
      t('deleteBranchDone', { branch: name }),
      'success',
      result.oid === undefined
        ? undefined
        : {
            label: t('undoAction'),
            onClick: () => restoreDeletedBranch(repoRoot, name, result.oid!),
          },
    )
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, repo.facts?.repoRoot, restoreDeletedBranch, showError, t])

  /** Delete-remote-branch flow: POST /remote-branch-delete (`git push --delete`). */
  const doDeleteRemoteBranch = useCallback(async (fullName: string): Promise<void> => {
    if (blocked()) return
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    busyRef.current = true
    setBusy(true)
    const result = await requestDeleteRemoteBranch(cwd, fullName)
    busyRef.current = false
    setBusy(false)
    if (currentCwdRef.current !== cwd) return
    if (!result.ok) {
      const detail = gitOutput(result.error)
      if (/remote ref does not exist|unable to delete/i.test(result.error)) {
        pushToast(t('deleteRemoteFailNotFound', { branch: fullName }))
        setConfirm(null)
        await refresh()
        noteBranchSync()
        return
      }
      const pushKind = classifyPushFailure(result.error)
      if (pushKind === 'auth') {
        pushToast(t('pushFailAuth'))
        return
      }
      if (pushKind === 'refused') {
        pushToast(t('deleteRemoteFailRefused', { detail }))
        return
      }
      showError(detail)
      return
    }
    removeFavoriteBranch(repo.facts?.repoRoot ?? cwd, result.fullName)
    setConfirm(null)
    await refresh()
    noteBranchSync()
    pushToast(t('deleteRemoteBranchDone', { branch: result.fullName }), 'success')
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, repo.facts?.repoRoot, showError, t])

  /** Stage the worktree removal confirm from a RIGHT-CLICKED worktree row:
   * the dialog lands immediately and the inspect fills its fact lines in
   * place (the manager dialog's posture, one directory instead of a scan).
   * A failed probe degrades to the plain ask — git's own refusal of a dirty
   * non-forced removal stays the safety net. */
  const removalPathRef = useRef<string | null>(null)
  removalPathRef.current = removalPath
  const stageRemoveWorktree = useCallback((path: string, branch: string) => {
    setRemovalPath(path)
    setRemovalFacts(undefined)
    setRemoveDeleteBranch(false)
    setConfirm({ kind: 'remove-worktree', branch, path })
    void requestInspectWorktree(path).then(
      (result) => {
        setRemovalFacts(cur => cur === undefined && removalPathRef.current === path
          ? (result.ok ? { dirty: result.dirty, ...result.ahead === undefined ? {} : { ahead: result.ahead } } : null)
          : cur)
      },
      () => { setRemovalFacts(cur => cur === undefined && removalPathRef.current === path ? null : cur) },
    )
  }, [])

  /** Worktree removal flow: the shared full removal (git first, archives
   * and unregistration after), optionally followed by local branch deletion
   * (`-d` first, escalating to a force-delete modal when unmerged). */
  const doRemoveWorktree = useCallback(async (path: string, branch: string, deleteBranch: boolean): Promise<void> => {
    if (blocked()) return
    const dirty = removalPath === path ? removalFacts?.dirty ?? 0 : 0
    busyRef.current = true
    setBusy(true)
    try {
      await removeWorktree(path, dirty > 0)
    } catch (cause: unknown) {
      busyRef.current = false
      setBusy(false)
      showError(cause instanceof Error ? cause.message : String(cause))
      return
    }
    onWorktreeRemoved?.(path)
    setConfirm(null)
    await refresh()
    noteBranchSync()
    if (deleteBranch && branch !== '') {
      const repoRoot = repo.facts?.repoRoot ?? cwd
      if (repoRoot === undefined) {
        busyRef.current = false
        setBusy(false)
        pushToast(t('worktreeRemove.removedBranchKept', { branch }))
        return
      }
      const outcome = await deleteBranchAfterRemoval(repoRoot, branch, false)
      busyRef.current = false
      setBusy(false)
      if (outcome.kind === 'deleted') {
        await refresh()
        noteBranchSync()
        pushToast(
          t('worktreeRemove.removedWithBranch', { branch }),
          'success',
          outcome.oid === undefined
            ? undefined
            : {
                label: t('undoAction'),
                onClick: () => restoreDeletedBranch(repoRoot, branch, outcome.oid!),
              },
        )
        return
      }
      if (outcome.kind === 'unmerged') {
        setMenuOpen(false)
        setForceBranchConfirm({
          repoRoot,
          branch,
          ...(outcome.ahead === undefined ? {} : { ahead: outcome.ahead }),
          busy: false,
          error: null,
        })
        return
      }
      pushToast(t('worktreeRemove.removedBranchKept', { branch }))
      showError(outcome.error)
      return
    }
    busyRef.current = false
    setBusy(false)
  }, [blocked, cwd, noteBranchSync, onWorktreeRemoved, pushToast, refresh, removalFacts, removalPath, removeWorktree, repo.facts?.repoRoot, restoreDeletedBranch, showError, t])

  const confirmForceDeleteAfterRemoval = useCallback(async (): Promise<void> => {
    const state = forceBranchConfirm
    if (state === null || state.busy) return
    setForceBranchConfirm({ ...state, busy: true, error: null })
    const outcome = await deleteBranchAfterRemoval(state.repoRoot, state.branch, true)
    if (outcome.kind === 'deleted') {
      setForceBranchConfirm(null)
      await refresh()
      noteBranchSync()
      pushToast(
        t('worktreeRemove.removedWithBranch', { branch: state.branch }),
        'success',
        outcome.oid === undefined
          ? undefined
          : {
              label: t('undoAction'),
              onClick: () => restoreDeletedBranch(state.repoRoot, state.branch, outcome.oid!),
            },
      )
      return
    }
    setForceBranchConfirm({ ...state, busy: false, error: outcome.error })
  }, [forceBranchConfirm, noteBranchSync, pushToast, refresh, restoreDeletedBranch, t])

  const mergePathRef = useRef<string | null>(null)
  mergePathRef.current = mergeCleanup?.path ?? null
  const stageMergeCleanup = useCallback((path: string, branch: string): void => {
    const repoPath = cwd ?? repo.facts?.repoRoot
    const repoRoot = repo.facts?.repoRoot ?? repoPath
    const targetBranch = repo.facts?.currentBranch
    if (repoPath === undefined || repoRoot === undefined || targetBranch === undefined) return
    const initialStrategy = readSavedMergeCleanupStrategy() ?? 'ff-only'
    setConfirm(null)
    setMenuOpen(false)
    setMergeCleanup({
      repoPath,
      repoRoot,
      targetBranch,
      path,
      branch,
      strategy: initialStrategy,
      userSelectedStrategy: false,
      diverged: false,
      commitMessage: buildDefaultSquashMessage(branch, []),
      commitMessageEdited: false,
      inspect: undefined,
      inspectError: null,
      busy: false,
      error: null,
    })
    void requestInspectWorktree(path, { includeMergePreview: true, targetPath: repoPath }).then(
      (result) => {
        setMergeCleanup(cur => {
          if (cur === null || cur.path !== path || mergePathRef.current !== path) return cur
          if (!result.ok) {
            return { ...cur, inspect: null, inspectError: result.error }
          }
          const isDiverged = result.canFastForward === false
          const nextStrategy = isDiverged && !cur.userSelectedStrategy && cur.strategy === 'ff-only'
            ? 'merge'
            : cur.strategy
          const nextCommitMessage = !cur.commitMessageEdited && result.pendingCommits !== undefined
            ? buildDefaultSquashMessage(branch, result.pendingCommits, result.pendingCommitCount)
            : cur.commitMessage
          return {
            ...cur,
            strategy: nextStrategy,
            diverged: cur.diverged || isDiverged,
            commitMessage: nextCommitMessage,
            inspect: {
              dirty: result.dirty,
              ...(result.ahead === undefined ? {} : { ahead: result.ahead }),
              ...(result.canFastForward === undefined ? {} : { canFastForward: result.canFastForward }),
              ...(result.pendingCommits === undefined ? {} : { pendingCommits: result.pendingCommits }),
              ...(result.pendingCommitCount === undefined ? {} : { pendingCommitCount: result.pendingCommitCount }),
            },
            inspectError: null,
          }
        })
      },
      (cause: unknown) => {
        setMergeCleanup(cur => cur !== null && cur.path === path && mergePathRef.current === path
          ? { ...cur, inspect: null, inspectError: cause instanceof Error ? cause.message : String(cause) }
          : cur)
      },
    )
  }, [cwd, repo.facts?.currentBranch, repo.facts?.repoRoot])

  const selectMergeCleanupStrategy = useCallback((next: MergeCleanupStrategy): void => {
    saveMergeCleanupStrategy(next)
    setMergeCleanup(cur => cur === null ? null : {
      ...cur,
      strategy: next,
      userSelectedStrategy: true,
      error: null,
    })
  }, [])

  const doMergeCleanup = useCallback(async (): Promise<void> => {
    const state = mergeCleanup
    if (state === null || state.busy || blocked()) return
    busyRef.current = true
    setBusy(true)
    setMergeCleanup({ ...state, busy: true, error: null })
    const res = await requestMergeCleanupWorktree(state.repoPath, state.path, state.branch, {
      strategy: state.strategy,
      ...(state.strategy === 'squash' && state.commitMessage.trim() !== ''
        ? { commitMessage: state.commitMessage.trim() }
        : {}),
    })
    if (!res.ok) {
      busyRef.current = false
      setBusy(false)
      if (res.update !== undefined && res.update.kind !== 'no_upstream') {
        setMergeCleanup(null)
        setUpdateRecovery({ details: res.update, error: null, busy: false })
        await refresh()
        noteBranchSync()
        return
      }
      let message = res.error
      let markDiverged = false
      if (res.code === 'worktree_dirty') {
        const dirtyCount = typeof res.params?.dirty === 'number' ? res.params.dirty : (state.inspect?.dirty ?? 1)
        message = t('mergeCleanup.dirtyBlocked', { n: dirtyCount })
      } else if (res.code === 'not_fast_forward') {
        markDiverged = true
        message = t('mergeCleanup.notFastForward', { branch: state.branch })
      } else if (res.code === 'main_dirty') {
        message = t('mergeCleanup.mainDirty')
      }
      setMergeCleanup(cur => cur !== null && cur.path === state.path
        ? { ...cur, busy: false, diverged: cur.diverged || markDiverged, error: message }
        : cur)
      return
    }
    try {
      if (cleanupWorktreeDsh !== undefined) {
        await cleanupWorktreeDsh(state.path)
      } else {
        await removeWorktree(state.path, false)
      }
    } catch (cause: unknown) {
      console.warn('worktree DSH cleanup after merge-cleanup failed:', cause)
    }
    onWorktreeRemoved?.(state.path)
    busyRef.current = false
    setBusy(false)
    setMergeCleanup(null)
    await refresh()
    noteBranchSync()
    if (res.branchWarning !== undefined) {
      pushToast(t('mergeCleanup.doneBranchKept', {
        branch: res.branch,
        target: res.targetBranch,
        warning: res.branchWarning,
      }))
      return
    }
    const effectiveStrategy = res.strategy ?? state.strategy
    const doneKey = effectiveStrategy === 'merge'
      ? 'mergeCleanup.doneMerge'
      : effectiveStrategy === 'squash'
        ? 'mergeCleanup.doneSquash'
        : 'mergeCleanup.done'
    pushToast(
      t(doneKey, { branch: res.branch, target: res.targetBranch }),
      'success',
      res.branchOid === undefined
        ? undefined
        : {
            label: t('undoAction'),
            onClick: () => restoreDeletedBranch(state.repoRoot, res.branch, res.branchOid!),
          },
    )
  }, [blocked, cleanupWorktreeDsh, mergeCleanup, noteBranchSync, onWorktreeRemoved, pushToast, refresh, removeWorktree, restoreDeletedBranch, t])

  /** Remote-sync flow: POST /fetch (fetch every remote + prune), then
   * refetch the status. Deliberately NOT runGuarded: its success closes the
   * menu, while the whole point of a sync is watching the refreshed branch
   * list in place. The run lives in the job store, not in this component:
   * the floating card shows its progress and cancels it, a remounted dock
   * still sees it, and while it runs the single-flight gate (`blocked`)
   * keeps every other git action out. A fetch has NO visible side effect
   * when the remote moved not — the card and the done toast ARE the
   * feedback. */
  const doFetch = useCallback(async () => {
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    if (blocked()) return
    const outcome = await runSyncJob(cwd, 'fetch', live => requestFetch(cwd, live))
    if (outcome === undefined || currentCwdRef.current !== cwd) return
    const { result, cancelled } = outcome
    // A cancel that lost the race with a finished fetch is just a finished fetch.
    if (cancelled && !result.ok) {
      // A remote fetched before the cancel already moved its tracking refs.
      await refresh()
      noteBranchSync()
      pushToast(t('fetchCancelled'))
      return
    }
    if (!result.ok) {
      showError(result.error)
      return
    }
    await refresh()
    noteBranchSync()
    pushToast(t('fetchDone'))
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, showError, t])

  const fallbackUpdateDetails = useCallback((kind: 'diverged' | 'dirty'): UpdateFailureDetails => {
    const facts = repo.facts
    const branch = facts?.currentBranch ?? 'HEAD'
    const current = facts?.branches.find(b => b.kind === 'local' && b.name === branch)
    return {
      kind,
      branch,
      ...(current?.upstream === undefined ? {} : { upstream: current.upstream }),
      ahead: current?.ahead ?? 0,
      behind: current?.behind ?? 0,
      dirty: kind === 'dirty' ? 1 : 0,
    }
  }, [repo.facts])

  /** Update-current-branch flow: POST /update (fetch every remote, then
   * fast-forward the checked-out branch to its upstream), then refetch the
   * status in place — same job-store and keep-the-menu-open semantics as the
   * fetch sync. Recoverable failures (diverged, dirty, conflict, in_progress)
   * open {@link UpdateSyncModal} instead of dead-ending on a toast. */
  const doUpdate = useCallback(async () => {
    if (cwd === undefined) {
      showError('no session directory')
      return
    }
    if (blocked()) return
    const outcome = await runSyncJob(cwd, 'update', live => requestUpdate(cwd, live))
    if (outcome === undefined || currentCwdRef.current !== cwd) return
    const { result, cancelled } = outcome
    if (cancelled && !result.ok) {
      await refresh()
      noteBranchSync()
      pushToast(t('updateCancelled'))
      return
    }
    if (!result.ok) {
      if (result.update !== undefined && result.update.kind !== 'no_upstream') {
        setConfirm(null)
        setMenuOpen(false)
        setUpdateRecovery({ details: result.update, error: null, busy: false })
        return
      }
      const kind = explainUpdateFailure(result.error)
      if (kind === 'diverged' || kind === 'dirty') {
        setConfirm(null)
        setMenuOpen(false)
        setUpdateRecovery({ details: fallbackUpdateDetails(kind), error: null, busy: false })
        return
      }
      if (kind !== null) pushToast(t(UPDATE_FAIL[kind]))
      else showError(updateErrorText(result.error))
      return
    }
    await refresh()
    noteBranchSync()
    pushToast(result.updated ? t('updateDone', { branch: result.branch }) : t('updateUpToDate'))
  }, [blocked, cwd, fallbackUpdateDetails, noteBranchSync, pushToast, refresh, showError, t])

  const executeUpdateRecovery = useCallback(async (strategy: UpdateStrategy, autostash: boolean) => {
    if (cwd === undefined || busyRef.current) return
    const activeDetails = updateRecovery?.details
    const isIntegrate = activeDetails?.source === 'integrate'
    busyRef.current = true
    setBusy(true)
    setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      if (isIntegrate && activeDetails?.upstream !== undefined) {
        const mode: BranchIntegrateMode = strategy === 'rebase' ? 'rebase' : 'merge'
        const result = await requestIntegrateBranch(cwd, activeDetails.upstream, mode, autostash)
        if (currentCwdRef.current !== cwd) return
        if (!result.ok) {
          if (result.update !== undefined && result.update.kind !== 'no_upstream') {
            const isNewStage = result.update.kind === 'conflict' || result.update.kind === 'in_progress' || result.update.kind === 'stash_conflict'
            setUpdateRecovery({
              details: result.update,
              error: isNewStage ? null : updateErrorText(result.error),
              busy: false,
            })
            await refresh()
            noteBranchSync()
            return
          }
          setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
          return
        }
        setUpdateRecovery(null)
        await refresh()
        noteBranchSync()
        pushToast(
          mode === 'rebase'
            ? (result.updated
                ? t('integrateRebaseDone', { target: result.target, branch: result.branch })
                : t('integrateRebaseUpToDate', { target: result.target, branch: result.branch }))
            : (result.updated
                ? t('integrateMergeDone', { target: result.target, branch: result.branch })
                : t('integrateMergeUpToDate', { target: result.target, branch: result.branch })),
          result.updated ? 'success' : undefined,
        )
        return
      }
      const result = await requestUpdate(cwd, undefined, {
        strategy,
        skipFetch: true,
        ...(autostash ? { autostash: true } : {}),
      })
      if (currentCwdRef.current !== cwd) return
      if (!result.ok) {
        if (result.update !== undefined && result.update.kind !== 'no_upstream') {
          const isNewStage = result.update.kind === 'conflict' || result.update.kind === 'in_progress' || result.update.kind === 'stash_conflict'
          setUpdateRecovery({
            details: result.update,
            error: isNewStage ? null : updateErrorText(result.error),
            busy: false,
          })
          await refresh()
          noteBranchSync()
          return
        }
        setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
        return
      }
      setUpdateRecovery(null)
      await refresh()
      noteBranchSync()
      if (strategy === 'merge') pushToast(t('updateDoneMerge', { branch: result.branch }), 'success')
      else if (strategy === 'rebase') pushToast(t('updateDoneRebase', { branch: result.branch }), 'success')
      else if (strategy === 'reset-hard') pushToast(t('updateDoneResetHard', { branch: result.branch }), 'success')
      else pushToast(result.updated ? t('updateDone', { branch: result.branch }) : t('updateUpToDate'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [cwd, noteBranchSync, pushToast, refresh, t, updateRecovery?.details])

  const resolveUpdateRecovery = useCallback(async (files: readonly string[], side: UpdateConflictSide) => {
    if (cwd === undefined || busyRef.current || files.length === 0) return
    busyRef.current = true
    setBusy(true)
    setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const result = await requestUpdateResolve(cwd, files, side)
      if (currentCwdRef.current !== cwd) return
      if (!result.ok) {
        setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
        return
      }
      setUpdateRecovery(prev => {
        if (prev === null) return null
        const nextResolved: Record<string, UpdateConflictSide> = { ...(prev.resolvedBySide ?? {}) }
        for (const file of result.resolved) nextResolved[file] = result.side
        const nextDetails: UpdateFailureDetails = {
          ...prev.details,
          ...(result.operation === undefined ? {} : { operation: result.operation }),
          conflictedFiles: result.remainingFiles,
        }
        return {
          details: nextDetails,
          error: null,
          busy: false,
          resolvedBySide: nextResolved,
        }
      })
      await refresh()
      noteBranchSync()
      const sideLabel = side === 'ours' ? t('updateResolveSideOurs') : t('updateResolveSideTheirs')
      pushToast(t('updateResolveDone', { n: result.resolved.length, side: sideLabel }), 'success')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [cwd, noteBranchSync, pushToast, refresh, t])

  const continueUpdateRecovery = useCallback(async (operation: UpdateInProgressOp) => {
    if (cwd === undefined || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const result = await requestUpdateContinue(cwd, operation)
      if (currentCwdRef.current !== cwd) return
      if (!result.ok) {
        if (result.update !== undefined && result.update.kind !== 'no_upstream') {
          setUpdateRecovery({
            details: result.update,
            error: null,
            busy: false,
          })
          await refresh()
          noteBranchSync()
          return
        }
        setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
        return
      }
      setUpdateRecovery(null)
      await refresh()
      noteBranchSync()
      pushToast(
        result.operation === 'rebase'
          ? t('updateDoneRebase', { branch: result.branch })
          : result.operation === 'cherry-pick'
            ? t('updateDoneCherryPick', { branch: result.branch })
            : result.operation === 'revert'
              ? t('updateDoneRevert', { branch: result.branch })
              : t('updateDoneMerge', { branch: result.branch }),
        'success',
      )
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [cwd, noteBranchSync, pushToast, refresh, t])

  const abortUpdateRecovery = useCallback(async (operation: UpdateInProgressOp) => {
    if (cwd === undefined || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const result = await requestUpdateAbort(cwd, operation)
      if (currentCwdRef.current !== cwd) return
      if (!result.ok) {
        setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: false, error: updateErrorText(result.error) })
        return
      }
      setUpdateRecovery(null)
      await refresh()
      noteBranchSync()
      const opLabel = result.operation === 'rebase'
        ? t('updateModal.opRebase')
        : result.operation === 'cherry-pick'
          ? t('updateModal.opCherryPick')
          : result.operation === 'revert'
            ? t('updateModal.opRevert')
            : t('updateModal.opMerge')
      pushToast(t('updateAbortDone', { op: opLabel }), 'success')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [cwd, noteBranchSync, pushToast, refresh, t])

  const handoffUpdateToAgent = useCallback(async (prompt: string) => {
    if (cwd === undefined || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setUpdateRecovery(prev => prev === null ? null : { ...prev, busy: true, error: null })
    try {
      const outcome = openSessionWithPrompt !== undefined
        ? await openSessionWithPrompt(cwd, prompt, { repoRoot: repo.facts?.repoRoot })
        : await sendReferenceToChat(prompt)
      setUpdateRecovery(null)
      if (outcome === 'prefilled') pushToast(t('updateAgentPrefilled'), 'success')
      else if (outcome === 'inserted') pushToast(t('updateAgentInserted'), 'success')
      else if (outcome === 'copied') pushToast(t('updateAgentCopied'), 'success')
      else pushToast(t('errorGeneric', { message: 'Failed to hand off prompt to Agent' }))
    } catch (cause) {
      setUpdateRecovery(prev => prev === null ? null : {
        ...prev,
        busy: false,
        error: cause instanceof Error ? cause.message : String(cause),
      })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [cwd, openSessionWithPrompt, pushToast, repo.facts?.repoRoot, t])

  /**
   * Push flow: the window hands the push over and closes; the push itself
   * runs in the job store behind the floating card (progress from git,
   * cancellable, the page stays usable) like a fetch or update. Success is a
   * toast. A failure is NOT: the reason belongs next to the choices that
   * produced it, so it is recorded and the window comes back (see the effect
   * that reopens it) — here, or in whichever dock is on this directory later.
   * @returns an error only when nothing could be started (the window then
   * stays open with it); otherwise undefined at once.
   */
  const doPush = useCallback((body: Omit<PushBody, 'repoPath'>): Promise<string | undefined> => {
    if (blocked() || cwd === undefined) return Promise.resolve(t('pushBusy'))
    const remote = body.remote ?? ''
    const target = body.target ?? body.branch
    const failure = (error: string): PushFailure => ({ branch: body.branch, remote, target, tags: body.tags ?? 'none', error })
    // The card takes over from the window, in the same tick: the job
    // registers synchronously, so no other action can slip in between.
    setPushBranch(null)
    setPushResume(undefined)
    void (async () => {
      const outcome = await runSyncJob(cwd, 'push', live => requestPush({ repoPath: cwd, ...body }, live), { branch: body.branch, ...remote === '' ? {} : { remote } })
      if (outcome === undefined) {
        recordPushFailure(cwd, failure(t('pushBusy')))
        return
      }
      const { result, cancelled } = outcome
      // A cancel that lost the race with a finished push is just a finished push.
      const stopped = cancelled && !result.ok
      if (!result.ok && !stopped) recordPushFailure(cwd, failure(result.error))
      if (currentCwdRef.current !== cwd) return
      await refresh()
      noteBranchSync()
      if (currentCwdRef.current !== cwd) return
      if (stopped) pushToast(t('pushCancelled'))
      else if (result.ok) pushToast(t('pushDone', { branch: body.branch, remote: result.remote, target: result.target }))
    })()
    return Promise.resolve(undefined)
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, t])

  const adoptOptions = useCallback((initialDraft?: string) => ({
    ...(session.blank && repo.facts?.main === true ? { reuseBlankSessionId: sessionId } : {}),
    ...(repo.facts?.repoRoot === undefined ? {} : { repoRoot: repo.facts.repoRoot }),
    ...(initialDraft !== undefined && initialDraft.trim() !== '' ? { initialDraft } : {}),
  }), [repo.facts?.main, repo.facts?.repoRoot, session.blank, sessionId])

  /** Create an explicit empty initial commit in an unborn (0-commit) repo,
   * then refresh repository facts so branches and worktree creation unlock. */
  const doInitialCommit = useCallback(async (): Promise<string | undefined> => {
    if (blocked()) return undefined
    if (cwd === undefined) return 'no session directory'
    busyRef.current = true
    setBusy(true)
    const result = await requestInitialCommit(cwd)
    busyRef.current = false
    setBusy(false)
    if (!result.ok) {
      showError(result.error)
      return result.error
    }
    await refresh()
    noteBranchSync()
    pushToast(t('emptyRepoInitDone'), 'success')
    return undefined
  }, [blocked, cwd, noteBranchSync, pushToast, refresh, showError, t])

  /** Worktree-group flow: hop the session into the EXISTING worktree
   * directory. No git action, no confirm — the row menu's hop IS the jump
   * (a directory jump is reversible and touches nothing), and the owner's
   * adoptWorktree opens the worktree (either as a standalone Workspace or by
   * switching the session's working directory when shared mode is enabled). */
  const doAdoptWorktree = useCallback((path: string): void => {
    if (blocked()) return
    busyRef.current = true
    setBusy(true)
    adoptWorktree(path, adoptOptions())
      .then(() => { setMenuOpen(false) })
      .catch((cause: unknown) => {
        showError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        busyRef.current = false
        setBusy(false)
      })
  }, [adoptOptions, adoptWorktree, blocked, showError])

  /** Worktree flow: in shared-workspace mode (`switchSessionDirectory`), new
   * worktrees are armed lazily until the first user message arrives while
   * existing worktrees still switch immediately; in standalone-workspace mode,
   * POST /worktree runs immediately and opens the workspace. */
  const doWorktree = useCallback((branch: string, cutout: boolean, name?: string, carryChanges = false, fetchBase = false) => runGuarded(async () => {
    if (cwd === undefined) return 'no session directory'
    const customName = name?.trim()
    const rawDraft = session.blank ? readComposerDraft() : ''
    const initialDraft = rawDraft.trim() === '' ? undefined : rawDraft
    const shouldFetchBase = fetchBase && repo.facts !== null && branchHasRemoteBase(repo.facts.branches, branch)
    if (isSwitchSessionDirectory?.() === true && armDeferredWorktree !== undefined) {
      const targetBranch = repo.facts?.branches.find(entry => entry.name === branch)?.kind === 'remote'
        ? localBranchName(branch)
        : branch
      const existing = cutout
        ? undefined
        : repo.facts?.worktrees.find(w => !w.main && w.branch === targetBranch)
      if (existing !== undefined) {
        try {
          await adoptWorktree(existing.path, adoptOptions(initialDraft))
          return undefined
        } catch (cause) {
          return cause instanceof Error ? cause.message : String(cause)
        }
      }
      try {
        await armDeferredWorktree({
          repoPath: cwd,
          branch,
          cutout,
          ...(customName !== undefined && customName !== '' ? { name: customName } : {}),
          ...(cutout && (customName === undefined || customName === '') ? { random: true } : {}),
          ...(carryChanges ? { carryChanges: true } : {}),
          ...(shouldFetchBase ? { fetchBase: true } : {}),
        }, adoptOptions(initialDraft))
        return undefined
      } catch (cause) {
        return cause instanceof Error ? cause.message : String(cause)
      }
    }
    const createOpts = {
      ...(carryChanges ? { carryChanges: true } : {}),
      ...(shouldFetchBase ? { fetchBase: true } : {}),
    }
    const hasCreateOpts = Object.keys(createOpts).length > 0
    const result = cutout
      ? (customName !== undefined && customName !== ''
          ? await requestWorktreeCutout(cwd, branch, customName, hasCreateOpts ? createOpts : undefined)
          : await requestWorktreeCutout(cwd, branch, undefined, { random: true, ...createOpts }))
      : await requestWorktree(cwd, branch, hasCreateOpts ? createOpts : undefined)
    if (!result.ok) return result.error
    try {
      await adoptWorktree(result.path, adoptOptions(initialDraft))
    } catch (cause) {
      return cause instanceof Error ? cause.message : String(cause)
    }
    if (result.fetchWarning !== undefined) {
      pushToast(t('fetchWarning', { message: result.fetchWarning }))
    }
    if (result.excludeWarning !== undefined) {
      pushToast(t('excludeWarning', { message: result.excludeWarning }))
    }
    if (result.copyWarning !== undefined) {
      pushToast(t('copyWarning', { message: result.copyWarning }))
    }
    if (result.carryWarning !== undefined) {
      pushToast(t('carryWarning', { message: result.carryWarning }))
    }
    if (result.postCreateCommandWarning !== undefined) {
      pushToast(t('postCreateCommandWarning', { message: result.postCreateCommandWarning }))
    }
    void pruneWorktrees?.(result.path).then((report) => {
      if (report === undefined) return
      if (report.removed.length > 0) {
        pushToast(report.failed.length > 0
          ? `${t('pruneDone', { n: report.removed.length })} ${t('pruneFailed', { n: report.failed.length })}`
          : t('pruneDone', { n: report.removed.length }))
      } else if (report.failed.length > 0) {
        pushToast(t('pruneFailed', { n: report.failed.length }))
      }
    }).catch(() => { /* a prune failure must not disturb the session flow */ })
    return undefined
  }), [adoptOptions, adoptWorktree, armDeferredWorktree, cwd, isSwitchSessionDirectory, pruneWorktrees, pushToast, repo.facts, runGuarded, session.blank, t])

  const facts = repo.facts
  // The session sits in a linked worktree when its own directory is NOT the
  // main checkout — the trigger for the scoped menu (see below) and for
  // hiding the worktree toggle. Read from `facts.main`, never from comparing
  // `facts.repoRoot` against the main entry of `facts.worktrees`: repoRoot IS
  // the main checkout from every worktree (it comes from the shared
  // `--git-common-dir`), so that comparison was a tautology and the whole
  // scope stayed silently off.
  const inLinkedWorktree = facts !== null && !facts.main
  const rows = useMemo(() => {
    if (facts === null) return []
    // A linked-worktree session gets its own branch plus the OTHER
    // worktrees as hop targets — never another BRANCH (see the two builders).
    // A main-checkout session gets the full list; that is where the whole
    // action surface lives and where the environment gets chosen.
    if (inLinkedWorktree) return buildLinkedWorktreeRows(facts.branches, facts.worktrees, facts.currentBranch)
    return buildBranchRows(facts.branches, facts.worktrees)
  }, [facts, inLinkedWorktree])
  // Every already-taken LOCAL name feeds the new-branch namespaces (cutout
  // prefill and the duplicate checks): local rows and worktree rows alike
  // (a worktree row IS a checked-out branch), while a remote row is no
  // claim at all — a remote branch with a same-named local twin never
  // reaches the client (the host hides those rows).
  const localNames = useMemo(
    () => rows.filter(row => row.kind !== 'remote').map(row => row.name),
    [rows],
  )

  // Non-repo and still-loading directories render nothing at all.
  if (facts === null) return null

  const confirmLocalName = confirm === null
    ? ''
    : confirm.remote === true ? localBranchName(confirm.branch) : confirm.branch
  // The cutout dialog carries an optional new-branch name: leaving it blank
  // automatically generates a random branch name on the host; any non-blank
  // input is validated against git ref-name rules and local duplicates.
  const isCutout = confirm?.kind === 'worktree-cutout'
  const cutoutDraft = isCutout ? confirm.draft ?? '' : ''
  const cutoutBlank = cutoutDraft.trim() === ''
  const cutoutIssue = isCutout && !cutoutBlank ? branchNameIssue(cutoutDraft) : null
  const cutoutDuplicate = isCutout && !cutoutBlank && cutoutIssue === null && localNames.includes(cutoutDraft)
  const cutoutValid = cutoutIssue === null && !cutoutDuplicate
  const cutoutHint = cutoutDuplicate
    ? t('menuNewBranchExists')
    : cutoutIssue !== null
      ? t('menuNewBranchBad')
      : undefined
  // Reuse applies only to the plain create flow: a cutout always cuts a
  // fresh branch, so the current-branch confirm can never reuse.
  const existingWorktree = confirm === null || confirm.kind !== 'worktree'
    ? undefined
    : facts.worktrees.find(w => w.branch === confirmLocalName)

  // The removal confirm's fact lines: only the STAGED directory's facts
  // render (a restage keeps the loading line until its own probe lands),
  // the dirty count reads red like the manager dialog's, and the DSH half
  // (archived-session count) rides the injected snapshot read.
  const removalFactsNow = confirm?.kind === 'remove-worktree' && confirm.path !== undefined && removalPath === confirm.path
    ? removalFacts
    : undefined
  const removalDetails = confirm?.kind === 'remove-worktree' && confirm.path !== undefined ? (
    <>
      {removalFactsNow === undefined && (
        <p className={css.popDetail}>
          <span className={css.popDotNeutral} aria-hidden="true" />
          <span>{t('worktreeRemove.inspecting')}</span>
        </p>
      )}
      {removalFactsNow != null && (
        <>
          {(removalFactsNow.dirty ?? 0) > 0 ? (
            <div className={css.popDetailBanner} role="status">
              <span className={css.popDotWarn} aria-hidden="true" />
              <span>
                {t((removalFactsNow.dirty ?? 0) === 1 ? 'worktreeRemove.dirty.one' : 'worktreeRemove.dirty.other', { n: removalFactsNow.dirty ?? 0 })}
              </span>
            </div>
          ) : (
            <p className={css.popDetail}>
              <span className={css.popDotSafe} aria-hidden="true" />
              <span>{t('worktreeRemove.clean')}</span>
            </p>
          )}
          {(removalFactsNow.ahead ?? 0) > 0 && (
            <p className={css.popDetail}>
              <span className={css.popDotNeutral} aria-hidden="true" />
              <span>{t('worktreeRemove.ahead', { n: removalFactsNow.ahead ?? 0 })}</span>
            </p>
          )}
          {(() => {
            const count = describeWorktreeRemoval(confirm.path).archiveCount
            return count > 0 ? (
              <p className={css.popDetail}>
                <span className={css.popDotNeutral} aria-hidden="true" />
                <span>{t(count === 1 ? 'worktreeRemove.sessions.one' : 'worktreeRemove.sessions.other', { n: count })}</span>
              </p>
            ) : null
          })()}
        </>
      )}
    </>
  ) : undefined

  const isCommitConfirmBase = confirm !== null && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(confirm.branch)
  const showWorktreeCutoutToggle = confirm !== null
    && (confirm.kind === 'worktree' || confirm.kind === 'worktree-cutout')
    && !isCommitConfirmBase
  const worktreeCutoutLocked = showWorktreeCutoutToggle && confirm.branch === facts.currentBranch
  const confirmBeforeDraft = showWorktreeCutoutToggle
    ? (
        <div className={css.popCheckboxRow}>
          <Checkbox
            className={css.popCheckbox}
            checked={confirm.kind === 'worktree-cutout'}
            onChange={(checked) => {
              setConfirm(current => {
                if (current === null || (current.kind !== 'worktree' && current.kind !== 'worktree-cutout')) return current
                if (checked) return { ...current, kind: 'worktree-cutout' }
                const { draft: _dropDraft, ...rest } = current
                return { ...rest, kind: 'worktree' }
              })
            }}
            disabled={busy || worktreeCutoutLocked}
            label={t('worktreeCutoutOption')}
          />
          {worktreeCutoutLocked && (
            <p className={css.popCheckboxHint}>{t('worktreeCutoutCurrentHint')}</p>
          )}
        </div>
      )
    : undefined

  const showCarryChangesOption = confirm !== null
    && (confirm.kind === 'worktree-cutout' || (confirm.kind === 'worktree' && existingWorktree === undefined))
  const showFetchBaseOption = showCarryChangesOption
    && !isCommitConfirmBase
    && branchHasRemoteBase(facts.branches, confirm.branch)
  const confirmFooterOption = confirm?.kind === 'remove-worktree' && confirm.branch !== ''
    ? (
        <div className={css.popCheckboxRow}>
          <Checkbox
            className={css.popCheckbox}
            checked={removeDeleteBranch}
            onChange={setRemoveDeleteBranch}
            disabled={busy}
            label={t('worktreeRemove.deleteBranch', { branch: confirm.branch })}
          />
        </div>
      )
    : showCarryChangesOption
      ? (
          <div className={css.popCheckboxRow}>
            <Checkbox
              className={css.popCheckbox}
              checked={confirm.carryChanges === true}
              onChange={(checked) => {
                setConfirm(current => current !== null && (current.kind === 'worktree' || current.kind === 'worktree-cutout')
                  ? { ...current, carryChanges: checked }
                  : current)
              }}
              disabled={busy}
              title={t('carryChangesHint')}
              label={t('carryChangesLabel')}
            />
            {showFetchBaseOption && (
              <Checkbox
                className={css.popCheckbox}
                checked={confirm.fetchBase === true}
                onChange={(checked) => {
                  setConfirm(current => current !== null && (current.kind === 'worktree' || current.kind === 'worktree-cutout')
                    ? { ...current, fetchBase: checked }
                    : current)
                }}
                disabled={busy}
                title={t('fetchBaseHint')}
                label={t('fetchBaseLabel')}
              />
            )}
          </div>
        )
      : undefined

  /** One confirm bundle shared by the menu flyout and the standalone
   * dialog (whichever is showing). Switches stage NO dialog — 检出 runs
   * directly (keep-open); what remains is the destructive delete and the
   * worktree/cutout dialogs, the latter carrying the editable new-branch
   * name. Remote worktree picks keep the ask line SHORT and name the
   * branch on its own weight-500 line. */
  const confirmBundle = confirm === null ? null : {
    // The cutout dialog asks for the NAME, and names the base while it is
    // at it: the row that was right-clicked is gone by the time this
    // flyout replaces the menu, and "cut from which branch" is the half of
    // the action the input cannot express. The delete/worktree asks name
    // their consequence instead.
    ask: confirm.kind === 'worktree-cutout'
      ? t('cutoutFlyAsk', { branch: /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(confirm.branch) ? confirm.branch.slice(0, 7) : confirm.branch })
      : confirm.kind === 'delete'
        ? (confirm.forceDelete === true
            ? (confirm.ahead !== undefined
                ? t('deleteBranchForceAsk', { branch: confirm.branch, n: confirm.ahead })
                : t('deleteBranchForceAskUnknown', { branch: confirm.branch }))
            : t('deleteBranchAsk', { branch: confirm.branch }))
        : confirm.kind === 'delete-remote'
          ? t('deleteRemoteBranchAsk')
          : confirm.kind === 'remove-worktree'
            ? t('worktreeRemove.desc')
            : confirm.remote === true
              ? t('worktreeAskRemote')
              : t(existingWorktree !== undefined ? 'worktreeAskReuse' : 'worktreeAskNew', { branch: confirmLocalName }),
    ...confirm.kind === 'remove-worktree'
      ? {
          targetBranch: confirm.branch,
          targetBadge: t(removeDeleteBranch ? 'worktreeRemove.branchDeletedBadge' : 'worktreeRemove.branchKeptBadge'),
          targetBadgeTone: (removeDeleteBranch ? 'warning' : 'neutral') as 'warning' | 'neutral',
          ...(confirm.path === undefined ? {} : { targetPath: confirm.path }),
          details: removalDetails,
        }
      : confirm.kind === 'delete-remote'
        ? {
            targetBranch: confirm.branch,
            targetBadge: t('deleteRemoteBranchBadge'),
            targetBadgeTone: 'warning' as const,
            details: (
              <div className={css.popDetailBanner} role="status">
                <span className={css.popDotWarn} aria-hidden="true" />
                <span>{t('deleteRemoteBranchWarn', { branch: confirm.branch })}</span>
              </div>
            ),
          }
        : {
            targetBranch: confirm.remote === true
              ? confirm.branch
              : confirm.kind === 'worktree'
                ? confirmLocalName
                : /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(confirm.branch)
                  ? confirm.branch.slice(0, 7)
                  : confirm.branch,
          },
    ...(confirmBeforeDraft === undefined ? {} : { beforeDraft: confirmBeforeDraft }),
    ...(confirmFooterOption === undefined ? {} : { footerOption: confirmFooterOption }),
    confirmLabel: busy
      ? (confirm.kind === 'delete' ? t('deleteBranchBusy') : confirm.kind === 'delete-remote' ? t('deleteRemoteBranchBusy') : confirm.kind === 'remove-worktree' ? t('worktreeRemove.busy') : t('worktreeBusy'))
      : confirm.kind === 'remove-worktree'
        ? t('worktreeRemove.menu')
        : confirm.kind === 'delete-remote'
          ? t('deleteRemoteBranchConfirm')
          : confirm.kind === 'delete' && confirm.forceDelete === true
            ? t('deleteBranchForceConfirm')
            : t('actionConfirm'),
    cancelLabel: t('actionCancel'),
    ...(confirm.kind === 'delete' || confirm.kind === 'delete-remote' || confirm.kind === 'remove-worktree' ? { danger: true } : {}),
    busy,
    // The cutout dialog carries an optional new-branch name: leaving it blank
    // generates a random branch name automatically.
    ...(confirm.kind === 'worktree-cutout'
      ? {
          draft: cutoutDraft,
          onDraftChange: (value: string) => { setConfirm(current => current?.kind === 'worktree-cutout' ? { ...current, draft: value } : current) },
          draftPlaceholder: t('cutoutNewBranchPlaceholder'),
          ...(cutoutValid ? {} : { draftInvalid: true }),
          ...(cutoutHint === undefined ? {} : { draftHint: cutoutHint }),
        }
      : {}),
    onConfirm: () => {
      if (confirm.kind === 'delete') {
        void doDeleteBranch(confirm.branch, confirm.forceDelete === true)
      } else if (confirm.kind === 'delete-remote') {
        void doDeleteRemoteBranch(confirm.branch)
      } else if (confirm.kind === 'remove-worktree') {
        if (confirm.path !== undefined) void doRemoveWorktree(confirm.path, confirm.branch, removeDeleteBranch)
      } else if (confirm.kind === 'worktree-cutout' && !cutoutValid) {
        return
      } else {
        void doWorktree(
          confirm.branch,
          confirm.kind === 'worktree-cutout',
          confirm.draft,
          confirm.carryChanges === true,
          confirm.fetchBase === true,
        )
      }
    },
    onCancel: () => { if (!busy) setConfirm(null) },
  }

  const pushBranchInfo = facts.branches.find(entry => entry.kind === 'local' && entry.name === pushBranch)

  return (
    <>
      <span className={css.dock}>
        <button
          ref={chipRef}
          type="button"
          className={css.chip}
          title={facts.currentBranch}
          onClick={() => {
            // Toggling always unwinds any half-open confirm first.
            setConfirm(null)
            const opening = !menuOpen
            setMenuOpen(opening)
            // Fresh rows at decision time: branches may have moved outside
            // (terminal, other tools) since the last fetch. Non-blocking —
            // the menu opens on current data and re-renders when it lands.
            if (opening && !busyRef.current) void refresh()
          }}
        >
          <IconBranchOutlineRegular size={12} />
          <span className={css.branch}>{displayBranch(facts.currentBranch)}</span>
        </button>
      </span>
      <BranchMenu
        open={menuOpen}
        defaultGraph={openGraphByDefault()}
        branchEpoch={branchEpoch}
        repoPath={cwd ?? facts.repoRoot}
        repoRoot={facts.repoRoot}
        anchorRef={chipRef}
        rows={rows}
        currentBranch={facts.currentBranch}
        confirm={confirmBundle}
        canCreate={!inLinkedWorktree}
        // The hop group is offered wherever a hop makes sense: the main
        // checkout's BLANK session (where the environment is chosen) and
        // ANY linked-worktree session (moving between worktrees is what a
        // linked worktree is for, and the hop opens a fresh session without
        // touching any checkout). A STARTED main-checkout session keeps it
        // off — that is the one place where the group was ruled out, and
        // nothing here reopens it.
        canAdopt={session.blank || inLinkedWorktree}
        canWorktree={session.blank && !inLinkedWorktree}
        isEmptyRepo={facts.unborn === true && facts.branches.length === 0}
        onInitialCommit={doInitialCommit}
        sandboxGitWriteRestricted={facts.sandboxGitWriteRestricted === true}
        onWorktree={(branch) => {
          // The reuse/new/remote-twin confirm staged from a RIGHT-CLICKED
          // row: the anchor was staged by the menu; here we look the row up
          // for the remote wording and stage the dialog itself.
          const row = rows.find(r => r.name === branch)
          setConfirm({ kind: 'worktree', branch, remote: row?.kind === 'remote' })
        }}
        onCutWorktree={(base) => {
          // The cutout dialog staged from a RIGHT-CLICKED row: the base is
          // that row's branch (the current checkout included — the cut is
          // the isolated-worktree move). Leaving the name blank generates a
          // random branch automatically.
          const row = rows.find(r => r.name === base)
          setConfirm({ kind: 'worktree-cutout', branch: base, remote: row?.kind === 'remote' })
        }}
        onRemoveWorktree={stageRemoveWorktree}
        inWorktree={inLinkedWorktree}
        onMergeCleanup={stageMergeCleanup}
        // The running-session withhold reads the live snapshot at render
        // time (the injected face is synchronous) — a session that starts
        // while the menu is open disarms the verb without reopening.
        worktreeRemovalBlocked={(path) => describeWorktreeRemoval(path).running}
        // A running fetch/update holds the other git actions off, like any
        // in-flight action — but only this flag: the confirm dialogs keep the
        // plain `busy` (their labels turn into progress text, which would lie
        // about an action nobody started there).
        busy={busy || syncJob !== undefined}
        onCreate={(name, from, checkout, onSettled) => { void doCreateBranch(name, from, checkout, onSettled) }}
        onRename={(name, newName, onSettled) => { void doRenameBranch(name, newName, onSettled) }}
        onDelete={(branch) => {
          // The confirm flyout's anchor was staged by the row menu (it
          // knows the row element); here we only stage the dialog itself.
          setConfirm({ kind: 'delete', branch })
        }}
        onDeleteRemote={(branch) => {
          setConfirm({ kind: 'delete-remote', branch, remote: true })
        }}
        onIntegrate={(branch, mode) => { void doIntegrateBranch(branch, mode) }}
        onCherryPickCommit={(oid) => { void doCherryPickCommit(oid) }}
        onRevertCommit={(oid) => { void doRevertCommit(oid) }}
        onResetCommit={(commit) => {
          if (blocked()) return
          setConfirm(null)
          setMenuOpen(false)
          setCommitResetModal({ commit, error: null, busy: false })
        }}
        onUndoCommit={(parentOid) => { void doUndoCommit(parentOid) }}
        onCreateTag={(commit) => {
          if (blocked()) return
          setConfirm(null)
          setMenuOpen(false)
          setCreateTagModal({ commit, error: null, busy: false })
        }}
        onFetch={() => { void doFetch() }}
        fetchBusy={syncJob?.kind === 'fetch'}
        onUpdate={() => { void doUpdate() }}
        onCheckoutPr={() => {
          setConfirm(null)
          setMenuOpen(false)
          openCheckoutPr(facts.repoRoot, facts.repoName, {
            reuseBlankSessionId: session.blank && facts.main ? sessionId : undefined,
          })
        }}
        hasRemotes={repoHasRemotes(facts.branches)}
        onPush={(branch) => {
          if (blocked()) return
          setConfirm(null)
          setMenuOpen(false)
          setPushResume(undefined)
          setPushBranch(branch)
        }}
        updateBusy={syncJob?.kind === 'update'}
        onSelect={(branch) => {
          // Re-selecting the CURRENT branch is a plain close (worktree
          // creation lives in the row menu now — no mode bit reroutes
          // picks). Any other pick executes DIRECTLY — no confirm dialog on
          // the switch path (right-click 检出 and Enter are the same stroke,
          // keep-open so the picker stays up) — except a WORKTREE row: the
          // pick hops the session into that worktree directory (the menu
          // closes on success; the session moved).
          if (branch === facts.currentBranch) {
            setMenuOpen(false)
            return
          }
          const row = rows.find(r => r.name === branch)
          if (row?.kind === 'worktree' && row.path !== undefined) {
            doAdoptWorktree(row.path)
            return
          }
          // 检出, confirmation-free: an in-place `git switch` (remote rows
          // dwim their tracking twin), menu stays open.
          void doSwitch(branch, true)
        }}
        onClose={() => { setMenuOpen(false) }}
        t={t}
      />
      {confirmBundle !== null && !menuOpen && (
        <ChipConfirm
          anchorRef={chipRef}
          {...confirmBundle}
        />
      )}
      {pushBranch !== null && cwd !== undefined && <PushDialog key={`${cwd}:${pushBranch}`} repoPath={cwd} repoName={facts.repoName}
        branch={pushBranch} busy={busy || syncJob !== undefined} t={t}
        {...(pushBranchInfo === undefined ? {} : { branchInfo: pushBranchInfo })}
        {...(pushResume === undefined ? {} : { resume: pushResume })}
        onClose={() => {
          if (busyRef.current) return
          setPushBranch(null)
          setPushResume(undefined)
        }}
        onPush={options => doPush({ branch: pushBranch, ...options })} />}
      {commitResetModal !== null && cwd !== undefined && (
        <CommitResetModal
          repoName={facts.repoName}
          currentBranch={facts.currentBranch}
          oid={commitResetModal.commit.oid}
          subject={commitResetModal.commit.subject}
          error={commitResetModal.error}
          busy={commitResetModal.busy}
          t={t}
          onConfirm={mode => { void confirmResetCommit(mode) }}
          onClose={() => {
            if (busyRef.current) return
            setCommitResetModal(null)
          }}
        />
      )}
      {createTagModal !== null && cwd !== undefined && (
        <CreateTagModal
          repoName={facts.repoName}
          oid={createTagModal.commit.oid}
          subject={createTagModal.commit.subject}
          error={createTagModal.error}
          busy={createTagModal.busy}
          t={t}
          onConfirm={(name, message) => { void confirmCreateTag(name, message) }}
          onClose={() => {
            if (busyRef.current) return
            setCreateTagModal(null)
          }}
        />
      )}
      {smartCheckout !== null && cwd !== undefined && (
        <SmartCheckoutModal
          cwd={cwd}
          repoName={facts.repoName}
          details={smartCheckout.details}
          error={smartCheckout.error}
          busy={smartCheckout.busy}
          t={t}
          onExecute={strategy => { void executeSmartCheckout(strategy) }}
          onHandoffAgent={prompt => { void handoffSmartCheckoutToAgent(prompt) }}
          onClose={() => {
            if (busyRef.current) return
            setSmartCheckout(null)
          }}
        />
      )}
      {updateRecovery !== null && cwd !== undefined && (
        <UpdateSyncModal
          cwd={cwd}
          repoName={facts.repoName}
          details={updateRecovery.details}
          error={updateRecovery.error}
          busy={updateRecovery.busy}
          {...(updateRecovery.resolvedBySide === undefined ? {} : { resolvedBySide: updateRecovery.resolvedBySide })}
          t={t}
          onExecute={(strategy, autostash) => { void executeUpdateRecovery(strategy, autostash) }}
          onResolveFiles={(files, side) => { void resolveUpdateRecovery(files, side) }}
          onContinue={operation => { void continueUpdateRecovery(operation) }}
          onAbort={operation => { void abortUpdateRecovery(operation) }}
          onHandoffAgent={prompt => { void handoffUpdateToAgent(prompt) }}
          onClose={() => {
            if (busyRef.current) return
            setUpdateRecovery(null)
          }}
        />
      )}
      {syncJob !== undefined && (
        <SyncProgress job={syncJob} branch={facts.currentBranch} t={t} onCancel={() => { cancelSyncJob(syncJob.cwd) }} />
      )}
      {forceBranchConfirm !== null && (
        <Modal
          open
          tone="warning"
          closeLabel={t('close')}
          title={t('worktreeRemove.forceBranchTitle')}
          description={forceBranchConfirm.ahead !== undefined
            ? t('worktreeRemove.forceBranchAhead', { branch: forceBranchConfirm.branch, n: forceBranchConfirm.ahead })
            : t('worktreeRemove.forceBranchDesc', { branch: forceBranchConfirm.branch })}
          onClose={() => {
            if (forceBranchConfirm.busy) return
            const branch = forceBranchConfirm.branch
            setForceBranchConfirm(null)
            pushToast(t('worktreeRemove.removedBranchKept', { branch }))
          }}
          footer={(
            <>
              <Button
                variant="outline"
                disabled={forceBranchConfirm.busy}
                onClick={() => {
                  const branch = forceBranchConfirm.branch
                  setForceBranchConfirm(null)
                  pushToast(t('worktreeRemove.removedBranchKept', { branch }))
                }}
              >
                {t('worktreeRemove.keepBranchBtn')}
              </Button>
              <Button
                variant="outline"
                className={css.mergeDangerButton}
                disabled={forceBranchConfirm.busy}
                onClick={() => { void confirmForceDeleteAfterRemoval() }}
              >
                {forceBranchConfirm.busy ? t('deleteBranchBusy') : t('worktreeRemove.forceDeleteBtn')}
              </Button>
            </>
          )}
        >
          {forceBranchConfirm.error !== null && (
            <div className={css.popDetailBanner} role="alert">{forceBranchConfirm.error}</div>
          )}
        </Modal>
      )}
      {mergeCleanup !== null && (() => {
        const running = describeWorktreeRemoval(mergeCleanup.path).running
        const inspecting = mergeCleanup.inspect === undefined && mergeCleanup.inspectError === null
        const dirty = mergeCleanup.inspect?.dirty ?? 0
        const blockedByDirty = mergeCleanup.inspect != null && dirty > 0
        const diverged = mergeCleanup.diverged || mergeCleanup.inspect?.canFastForward === false
        const pendingCommitCount = mergeCleanup.inspect?.pendingCommitCount ?? 0
        const ffBlocked = diverged
        const disabledConfirm = mergeCleanup.busy
          || running
          || inspecting
          || blockedByDirty
          || mergeCleanup.inspectError !== null
          || (mergeCleanup.strategy === 'ff-only' && ffBlocked)
        const strategies: readonly {
          readonly id: MergeCleanupStrategy
          readonly title: string
          readonly flag: string
          readonly desc: string
          readonly disabled?: boolean
          readonly badge?: string
        }[] = [
          {
            id: 'ff-only',
            title: t('mergeCleanup.strategyFfOnly'),
            flag: '--ff-only',
            desc: t('mergeCleanup.strategyFfOnlyDesc'),
            ...(ffBlocked ? { disabled: true, badge: t('mergeCleanup.strategyFfOnlyDivergedBadge') } : {}),
          },
          {
            id: 'merge',
            title: t('mergeCleanup.strategyMerge'),
            flag: '--no-ff',
            desc: t('mergeCleanup.strategyMergeDesc'),
          },
          {
            id: 'squash',
            title: t('mergeCleanup.strategySquash'),
            flag: '--squash',
            desc: t('mergeCleanup.strategySquashDesc'),
          },
        ]
        return (
          <Modal
            open
            closeLabel={t('close')}
            title={t('mergeCleanup.title')}
            description={t('mergeCleanup.desc', { branch: mergeCleanup.branch, target: mergeCleanup.targetBranch })}
            onClose={() => {
              if (mergeCleanup.busy) return
              setMergeCleanup(null)
            }}
            footer={(
              <>
                <Button
                  variant="outline"
                  disabled={mergeCleanup.busy}
                  onClick={() => { setMergeCleanup(null) }}
                >
                  {t('cancel')}
                </Button>
                <Button
                  variant="primary"
                  disabled={disabledConfirm}
                  onClick={() => { void doMergeCleanup() }}
                >
                  {mergeCleanup.busy ? t('mergeCleanup.busy') : t('mergeCleanup.confirm')}
                </Button>
              </>
            )}
          >
            <div className={css.mergeModalBody}>
              <div className={css.mergeTargetCard}>
                <div className={css.mergeArrowRow}>
                  <IconBranchOutlineRegular size={14} />
                  <span>{mergeCleanup.branch}</span>
                  <span className={css.mergeArrowSep} aria-hidden="true">→</span>
                  <span>{mergeCleanup.targetBranch}</span>
                  {pendingCommitCount > 0 && (
                    <span className={css.mergePendingBadge}>
                      {t('mergeCleanup.pendingCommits', { n: pendingCommitCount })}
                    </span>
                  )}
                </div>
                <div className={css.popTargetPath} title={mergeCleanup.path}>{mergeCleanup.path}</div>
              </div>
              {running && (
                <div className={css.popDetailBanner} role="alert">
                  <span className={css.popDotWarn} aria-hidden="true" />
                  <span>{t('manager.running')}</span>
                </div>
              )}
              {inspecting && (
                <p className={css.popDetail} role="status">
                  <span className={css.popDotNeutral} aria-hidden="true" />
                  <span>{t('worktreeRemove.inspecting')}</span>
                </p>
              )}
              {blockedByDirty && (
                <div className={css.popDetailBanner} role="alert">
                  <span className={css.popDotWarn} aria-hidden="true" />
                  <span>{t('mergeCleanup.dirtyBlocked', { n: dirty })}</span>
                </div>
              )}
              {!inspecting && !blockedByDirty && mergeCleanup.inspect != null && (
                <p className={css.popDetail}>
                  <span className={css.popDotSafe} aria-hidden="true" />
                  <span>{t('worktreeRemove.clean')}</span>
                </p>
              )}
              {diverged && mergeCleanup.error === null && (
                <div className={css.mergeWarnBanner} role="status">
                  <span className={css.mergeDotWarnAmber} aria-hidden="true" />
                  <span>{t('mergeCleanup.divergedHint', { branch: mergeCleanup.branch, target: mergeCleanup.targetBranch })}</span>
                </div>
              )}
              {!blockedByDirty && !running && (
                <>
                  <p className={css.mergeSectionLabel}>{t('mergeCleanup.strategyLabel')}</p>
                  <div className={css.mergeStrategyGroup} role="radiogroup" aria-label={t('mergeCleanup.strategyGroupAria')}>
                    {strategies.map(opt => {
                      const selected = mergeCleanup.strategy === opt.id
                      const rowDisabled = mergeCleanup.busy || opt.disabled === true
                      return (
                        <label
                          key={opt.id}
                          className={`${css.mergeStrategyRow ?? ''} ${selected ? (css.mergeStrategyRowSelected ?? '') : ''} ${rowDisabled ? (css.mergeStrategyRowDisabled ?? '') : ''}`.trim()}
                        >
                          <input
                            type="radio"
                            name="mergeCleanupStrategy"
                            value={opt.id}
                            checked={selected}
                            disabled={rowDisabled}
                            onChange={() => { selectMergeCleanupStrategy(opt.id) }}
                          />
                          <div className={css.mergeStrategyContent}>
                            <div className={css.mergeStrategyHead}>
                              <span className={css.mergeStrategyTitle}>{opt.title}</span>
                              <span className={css.mergeStrategyFlag}>{opt.flag}</span>
                              {opt.badge !== undefined && (
                                <span className={css.mergeStrategyDiverged}>{opt.badge}</span>
                              )}
                            </div>
                            <p className={css.mergeStrategyDesc}>{opt.desc}</p>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                  {mergeCleanup.strategy === 'squash' && (
                    <>
                      <div className={css.mergeSquashField}>
                        <label className={css.mergeSectionLabel} htmlFor="dsh-merge-cleanup-squash-msg">
                          {t('mergeCleanup.squashMessageLabel')}
                        </label>
                        <textarea
                          id="dsh-merge-cleanup-squash-msg"
                          className={css.mergeSquashTextarea}
                          value={mergeCleanup.commitMessage}
                          disabled={mergeCleanup.busy}
                          placeholder={t('mergeCleanup.squashMessagePlaceholder')}
                          onChange={(event) => {
                            const value = event.target.value
                            setMergeCleanup(cur => cur === null ? null : {
                              ...cur,
                              commitMessage: value,
                              commitMessageEdited: true,
                            })
                          }}
                        />
                      </div>
                      <div className={css.mergeWarnBanner} role="note">
                        <span className={css.mergeDotWarnAmber} aria-hidden="true" />
                        <span>{t('mergeCleanup.squashDeleteNote', { branch: mergeCleanup.branch })}</span>
                      </div>
                    </>
                  )}
                </>
              )}
              {mergeCleanup.inspectError !== null && (
                <div className={css.popDetailBanner} role="alert">{mergeCleanup.inspectError}</div>
              )}
              {mergeCleanup.error !== null && (
                <div className={css.popDetailBanner} role="alert">{mergeCleanup.error}</div>
              )}
            </div>
          </Modal>
        )
      })()}
      {toasts[0] !== undefined && (
        <Toast
          key={toasts[0].seq}
          text={toasts[0].text}
          {...(toasts[0].tone === undefined ? {} : { tone: toasts[0].tone })}
          onDone={() => { setToasts(queue => queue.slice(1)) }}
        />
      )}
    </>
  )
}
