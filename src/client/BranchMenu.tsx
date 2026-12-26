/**
 * BranchMenu: the branch picker popup anchored to the composer branch chip.
 * The base Menu primitive exposes neither a height cap nor a search field,
 * so with many branches its portal list fills the viewport — this popup
 * replaces it with an owner-styled card: Menu's card chrome (r20,
 * elevation-prominent hairline, --dsw-specific-menu, see .menuCard;
 * hosts without the token fall back to shadow-lv3) on a
 * portal-fixed posture, with owner requirements baked in:
 *
 *   1. the card is capped at min(420px, 60vh) and only the branch rows
 *      scroll (heading, search, and the toolbar stay pinned);
 *   2. a search field is pinned at the card's bottom edge — the row list
 *      scrolls above it — filtering rows by case-insensitive substring
 *      while KEEPING the matching branches' ancestor folders (IDEA-style
 *      prune) and highlighting the hit substring;
 *   3. the card opens entirely above the chip: the CSS `bottom` pins its
 *      bottom edge ~6px above the chip's top, so it grows upward and can
 *      never cover the composer, whatever the branch count.
 *
 * Layout (IDEA branch-panel posture at popup scale): a narrow tool strip
 * on the left (locate-current + expand/collapse-all + new-branch), then a
 * main column of heading / tree / search. The list renders in TWO
 * top-level collapsible groups — local branches first, then remote
 * branches (each a folder-header-style row with chevron + count): under a
 * SINGLE remote the remote rows drop their `<remote>/` prefix (the header
 * already says "remote"; a stripped display name can never collide with a
 * local row because the host hides remote branches that have a local
 * twin), with SEVERAL remotes the full names stay so `origin`/`upstream`
 * become the folder layer beneath the header. Picking a remote row hands
 * the owner the real `<remote>/name` (see pick) — 检出 dwims the tracking
 * twin in place, and the worktree verb spells the twin-in-worktree ask.
 * Selection model: a single click SELECTS a row (blue); Enter or the row's
 * RIGHT-CLICK menu executes — 检出 and the worktree hop run DIRECTLY (no
 * confirmation step; the switch is keep-open, the hop moves the session),
 * while the consequential verbs keep their dialogs (delete's confirm, the
 * create/rename inputs). While a dialog is open, clicking another row
 * re-anchors it (the old one-click pick flow).
 *
 * Rows also speak right-click: a cursor-anchored context menu (the browser's
 * native one is suppressed over rows only). A branch row gets semantic groups
 * separated by dividers: 检出 / 新建分支… (create flyout with a checkout
 * checkbox), 创建工作树… (worktree confirm with a cutout toggle), 更新 / 推送…,
 * 复制分支名 / 发送到对话, and 重命名… / 删除分支 (danger, always last),
 * with each verb degenerating where it has no object (current branch: no 检出,
 * no 删除; canCreate gates create/rename/delete; remote rows: no rename, no
 * delete). A worktree row keeps its launcher set (hop, sync, copy path /
 * send to chat, merge-cleanup / remove worktree). The menu is a second
 * surface, never
 * a second semantics — it IS the execution channel (the double-click it
 * replaced is gone), alongside Enter for the keyboard.
 *
 * The create and rename flyouts open IN PLACE of the row menu — at the
 * very point it stood (staged-from-menu posture; the cursor never leaves
 * the conversation), clamped into the viewport. Each holds its input —
 * validated as you type (git ref-name rules plus a duplicate check against
 * the rows; the rename pre-fills the current name and disables an
 * unchanged draft) — and the Cancel/confirm pair. Confirming fires in ONE
 * stroke (no second confirm step — typing into the flyout and pressing the
 * button IS the intent). While the action runs the flyout freezes (busy
 * disables input and buttons); a failure toasts and leaves the flyout open
 * for a corrected retry, a success closes the flyout but KEEPS THE MENU
 * OPEN (the row-menu keep-open rule: 原地动作 — checkout, create, rename,
 * delete — leave the picker up for more rows; only session-hopping actions
 * close it). A confirm flyout staged WITHOUT the row menu (worktree picks
 * from Enter or a re-click) anchors to the card's right edge as before.
 * The flyouts are separate portals (not clipped by the card's
 * overflow:hidden); their width is content-driven, capped in CSS, wrapping.
 *
 * Every row is actionable, by construction: the owner never sends a branch
 * this directory cannot act on (a linked-worktree session gets its own
 * branch plus the OTHER worktrees — never another branch, see the chip's
 * `rows`), so there is no dimmed/locked state, no verb withheld per-row for
 * that reason, and nothing for the search field's Enter commit to skip.
 *
 * Close semantics: outside pointerdown (card, flyouts, row menu, and chip
 * excluded) cancels the confirm and closes the menu; Escape unwinds tier
 * by tier — row menu, confirm, create flyout, rename flyout, search text,
 * selection, the menu; Enter in the search field commits the first enabled
 * visible row.
 *
 * Long names and many branches: a clipped label shows the full name on
 * hover via the native title (gated to actually-clipped rows only). The
 * list ALWAYS renders as a full-depth '/' prefix tree: folder-header rows
 * (chevron + count) toggle; under an expanded folder, child rows show only
 * their own segment (indentation carries the hierarchy — no repeated path,
 * no color distinction); linear chains compress into one row. TREE_MIN_ROWS
 * only sets the DEFAULT opening depth: past it, just the checked-out
 * branch's chain starts open (centering still lands it mid-viewport); at
 * or under it, every folder starts open — few branches have nothing to hide.
 */

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { computeGraphRect } from './graph-layout.ts'
import {
  Checkbox,
  IconBranchOutlineRegular,
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconChevronUpOutlineRegular,
  IconCopyOutlineRegular,
  IconEditOutlineRegular,
  IconGoalOutlineRegular,
  IconPlusOutlineRegular,
  IconProjectAddOutlineRegular,
  IconRightUpOutlineRegular,
  IconTrashOutlineRegular,
  Tag,
  Toast,
  writeClipboard,
  type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { BranchIntegrateMode, HistoryCommit } from '../wire.ts'
import { branchNameIssue } from '../normalize.ts'
import {
  buildTree, chainExpanded, collectFolderPaths, groupKey, groupRows, syncActions, syncMark,
  type BranchRow, type TreeNode,
} from './branch-tree.ts'
import { dispatchBranchMenuKeyDown } from './branch-keyboard.ts'
import { PrCheckoutGlyph } from './CheckoutPrModal.tsx'
import { CommitGraph } from './CommitGraph.tsx'
import { formatBranchChatRef, sendReferenceToChat } from './composer-insert.ts'
import {
  getFavoriteBranches,
  subscribeFavoriteBranches,
  toggleFavoriteBranch,
} from './favorite-branches.ts'
import { hostFrameTop } from './frame-top.ts'
import { graphOpenAfter } from './graph-open.ts'
import { emitToast, hasGlobalToastHost } from './toast-bus.ts'
import css from './BranchChip.module.css'

// The row type travels with the component for every caller (BranchChip
// imports both from here): the split is an implementation detail of where
// the tree logic can be tested, not a new module boundary for consumers.
export type { BranchRow }

/** The confirm flyout bundle, owned and localized by the caller. */
export interface BranchConfirmFly {
  /** Ask line (already localized). */
  ask: string
  /** Target branch rendered inside a structured capsule card. */
  targetBranch?: string
  /** Optional status badge paired with `targetBranch` (e.g. "branch kept"). */
  targetBadge?: string
  /** Optional tone for `targetBadge` (defaults to `'neutral'`). */
  targetBadgeTone?: TagTone
  /** Optional directory path shown below the target branch inside the card. */
  targetPath?: string
  /** Legacy subject line fallback when `targetBranch` is omitted. */
  subject?: string
  /** Consequence lines under the ask (the worktree removal's dirty/ahead/
   * archived-sessions facts), each on its own subdued row — the ask states
   * the action, the details state its price. */
  details?: React.ReactNode
  /** Optional control rendered above the draft input (e.g. cutout mode toggle). */
  beforeDraft?: React.ReactNode
  /** Optional trailing option rendered below details/input (e.g. checkbox). */
  footerOption?: React.ReactNode
  /** Confirm-button label (progress text while busy). */
  confirmLabel: string
  /** Cancel-button label. */
  cancelLabel: string
  /** True when confirming destroys a branch or worktree (renders in danger tone). */
  danger?: boolean
  /** True while the action runs: both buttons disable. */
  busy: boolean
  /** Editable draft (the cutout flow's new-branch name): present, the
   * flyout renders a naming input under the ask line and focuses IT —
   * typing IS the point, Enter commits a valid draft. */
  draft?: string
  /** Draft change verb (presence marks the input on, with `draft`). */
  onDraftChange?: (value: string) => void
  /** Input placeholder (the shared new-branch-name copy). */
  draftPlaceholder?: string
  /** True while the draft is NOT an acceptable new branch name — the
   * confirm button disables in lockstep. */
  draftInvalid?: boolean
  /** Why the draft is invalid (rendered under the input; absent while the
   * draft is acceptable or merely empty). */
  draftHint?: string
  /** Run the confirmed action. */
  onConfirm: () => void
  /** Dismiss the flyout without acting (stays on the open menu). */
  onCancel: () => void
}

/** Props for the shared confirm flyout body used by both BranchMenu and ChipConfirm. */
export interface PopConfirmBodyProps {
  ask: string
  targetBranch?: string
  targetBadge?: string
  targetBadgeTone?: TagTone
  targetPath?: string
  subject?: string
  details?: React.ReactNode
  beforeDraft?: React.ReactNode
  footerOption?: React.ReactNode
  busy: boolean
  draft?: string
  onDraftChange?: (value: string) => void
  draftPlaceholder?: string
  draftInvalid?: boolean
  draftHint?: string
  draftInputRef?: React.Ref<HTMLInputElement>
  onConfirm: () => void
}

/** Shared body for confirm flyouts across BranchMenu and BranchChipDock. */
export function PopConfirmBody({
  ask,
  targetBranch,
  targetBadge,
  targetBadgeTone = 'neutral',
  targetPath,
  subject,
  details,
  beforeDraft,
  footerOption,
  busy,
  draft,
  onDraftChange,
  draftPlaceholder,
  draftInvalid,
  draftHint,
  draftInputRef,
  onConfirm,
}: PopConfirmBodyProps) {
  const displayBranch = targetBranch ?? subject
  const showTargetCard = displayBranch !== undefined || targetPath !== undefined
  return (
    <>
      <p className={css.popAsk}>{ask}</p>
      {showTargetCard && (
        <div className={css.popTargetCard}>
          {displayBranch !== undefined && (
            <div className={css.popSubjectRow}>
              <IconBranchOutlineRegular size={13} />
              <span className={css.popSubjectName} title={displayBranch}>{displayBranch}</span>
              {targetBadge !== undefined && <Tag tone={targetBadgeTone}>{targetBadge}</Tag>}
            </div>
          )}
          {targetPath !== undefined && (
            <div className={css.popTargetPath} title={targetPath}>{targetPath}</div>
          )}
        </div>
      )}
      {details !== undefined && <div className={css.popDetails}>{details}</div>}
      {beforeDraft}
      {onDraftChange !== undefined && (
        <>
          <input
            ref={draftInputRef}
            className={css.menuCreate}
            type="text"
            value={draft ?? ''}
            placeholder={draftPlaceholder}
            aria-label={draftPlaceholder}
            aria-invalid={draftInvalid === true}
            spellCheck={false}
            disabled={busy}
            onChange={event => { onDraftChange(event.target.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter' && draftInvalid !== true && !busy) {
                event.preventDefault()
                onConfirm()
              }
            }}
          />
          {draftInvalid === true && draftHint !== undefined && (
            <p className={css.menuCreateHintBad} role="status">{draftHint}</p>
          )}
        </>
      )}
      {footerOption}
    </>
  )
}

/** Full props: anchor + data + confirm bundle + callbacks + locale seat. */
export interface BranchMenuProps {
  repoPath: string
  /** Canonical main repository root used as the persistence scope for favorite branches (falls back to `repoPath`). */
  repoRoot?: string
  /** Whether the popup shows. */
  open: boolean
  /** The chip element — the popup's bottom edge pins just above its top. */
  anchorRef: React.RefObject<HTMLElement | null>
  /** Every branch as a row (local, remote, and one worktree row per live
   * linked worktree; remote rows carry their `<remote>/name` action name). */
  rows: readonly BranchRow[]
  /** Whether the worktree group is offered. The owner answers this: the
   * group shows on the main checkout's BLANK session and on every linked-
   * worktree session (hopping between worktrees is what they are for, and
   * a hop opens a fresh session without moving any checkout); a STARTED
   * main-checkout session keeps it off. With it off the group is not
   * rendered at all, so its rows leave every derived set too (see
   * `pickableWorktreeRows`). */
  canAdopt: boolean
  /** The branch currently checked out (trailing check, HEAD tint). */
  currentBranch: string
  /** Non-null while a picked branch awaits confirmation. */
  confirm: BranchConfirmFly | null
  /** Stage a pick (starts the confirm flyout beside that row). Current
   * branch re-select closes the menu unless the owner stages otherwise. */
  onSelect: (branch: string) => void
  /** Whether row-level branch WRITING is offered (context menu's create /
   * rename / delete): worktree mode routes creation through the cutout flow
   * and a linked-worktree session acts from the main checkout — both gate
   * the trio off (the old toolbar plus is gone; this gate survived it). */
  canCreate: boolean
  /** Whether the WORKTREE verbs are offered (创建工作树 / 新建分支并创建
   * 工作树): only while the session is BLANK of the main checkout — a
   * started session's directory is fixed, so isolating a new worktree from
   * here is meaningless. A SEPARATE gate from `canAdopt`: these verbs
   * CREATE a worktree and belong to the main checkout's blank moment, while
   * the hop group is a read-and-jump surface that linked-worktree sessions
   * also get. The old toggle that used to arm a mode bit is gone — the
   * verbs are explicit menu items now. */
  canWorktree: boolean
  /** Stage the worktree CONFIRM (the reuse/new/remote-twin ask) for a
   * RIGHT-CLICKED branch: the row menu knows the row element (the dialog
   * anchors at the menu's point), the owner knows the rows (a remote row
   * carries the twin wording). Deliberately NOT routed through `onSelect` —
   * that path is the plain in-place 检出. */
  onWorktree: (branch: string) => void
  /** Stage the cutout dialog for a RIGHT-CLICKED base branch: the editable
   * new-branch name starts empty and is typed by hand; the base is that
   * row's branch (any row, current checkout included). */
  onCutWorktree: (base: string) => void
  /** Stage the worktree REMOVAL confirm for a RIGHT-CLICKED worktree row:
   * the menu hands over the directory and its branch, the owner runs the
   * shared removal flow (git first, archives and unregistration after — the
   * branch itself survives). Offered wherever the worktree group is (the
   * hop's surfaces): a removal launched from inside a worktree session
   * always targets some OTHER worktree — the session's own never renders. */
  onRemoveWorktree: (path: string, branch: string) => void
  /** True when the current session is inside a linked worktree (hides main-only
   * verbs such as merge-into-current & clean up). */
  inWorktree?: boolean
  /** Stage the fast-forward merge & cleanup confirmation dialog for a linked
   * worktree row (offered only in main-checkout mode). */
  onMergeCleanup?: (path: string, branch: string) => void
  /** True when the worktree directory holds a RUNNING session — its removal
   * item renders disabled with the reason on hover (the manager dialog's
   * withhold rule, same cause). */
  worktreeRemovalBlocked: (path: string) => boolean
  /** Run the create NOW. Entry shapes share one flyout: a row context
   * menu's 新建 cuts from THAT branch leaving every checkout untouched
   * (`from` set), 新建并检出 checks it out here in one stroke (`from` +
   * `checkout`), and the removed toolbar plus used to cut from the current
   * checkout in place (`from` absent — kept for API shape). The flyout's
   * Create button fires this once for a valid draft — no second confirm
   * step. `onSettled` runs on SUCCESS only: the menu stays open (the
   * keep-open rule), so the flyout closes itself through this hook; a
   * failure skips it and the flyout stays for a renamed retry. */
  onCreate: (name: string, from: string | undefined, checkout: boolean, onSettled: () => void) => void
  /** Rename a LOCAL branch (`git branch -m`, repository-wide). Fired by the
   * rename flyout's confirm button for a valid changed draft; `onSettled`
   * follows the create's success-only contract. */
  onRename: (name: string, newName: string, onSettled: () => void) => void
  /** Delete a LOCAL branch (`git branch -d`, safe form — git refuses
   * unmerged commits and occupied branches). Fired by the row menu's
   * 删除分支 after the confirm flyout; success keeps the menu open and the
   * refreshed rows drop the row. */
  onDelete: (branch: string) => void
  /** Stage deletion of a REMOTE branch (`<remote>/<branch>`) with confirmation. */
  onDeleteRemote?: (branch: string) => void
  /** Merge another branch into the current branch, or rebase the current branch
   * onto it (offered on non-current branch rows in the main checkout). */
  onIntegrate?: (branch: string, mode: BranchIntegrateMode) => void
  /** Cherry-pick one commit from the commit graph onto the current checkout. */
  onCherryPickCommit?: (oid: string) => void
  /** Revert one commit from the commit graph on the current checkout. */
  onRevertCommit?: (oid: string) => void
  /** Open the Reset Current Branch modal targeting a commit. */
  onResetCommit?: (commit: HistoryCommit) => void
  /** Undo the current HEAD commit (soft reset to its first parent). */
  onUndoCommit?: (parentOid: string) => void
  /** Open the New Tag modal targeting a commit. */
  onCreateTag?: (commit: HistoryCommit) => void
  /** True while the create runs: the flyout freezes (input and buttons
   * disable, the Create button shows progress text). */
  busy: boolean
  /** Sync remote-tracking refs (fetch every remote + prune); the owner
   * refreshes the rows when it lands — the menu stays open. */
  onFetch: () => void
  /** True while the remote sync runs: the fetch tool spins and the update
   * tool disables (single-flight). */
  fetchBusy: boolean
  /** Update the CURRENT branch: fetch + fast-forward it to its upstream;
   * the owner refreshes the rows when it lands. */
  onUpdate: () => void
  /** Push the selected LOCAL branch, including branches held by worktrees. */
  onPush: (branch: string) => void
  /** Open the checkout-PR/MR-to-worktree modal. */
  onCheckoutPr?: () => void
  /** Whether the repository has any remote. Without one, "not pushed" is
   * the permanent state of every branch and the mark is withheld. */
  hasRemotes: boolean
  /** True while the update runs: the update tool spins and the fetch tool
   * disables (single-flight). */
  updateBusy: boolean
  /** Dismiss the menu (outside click, Escape with nothing open). */
  onClose: () => void
  /** When true, a click that opens this menu starts in the commit graph. */
  defaultGraph?: boolean
  /** Bumped when branch facts, fetch, or update may have moved a ref. */
  branchEpoch?: number
  /** True when the repository has 0 commits (unborn HEAD) and no branches yet. */
  isEmptyRepo?: boolean
  /** Create an explicit empty initial commit (`git commit --allow-empty -m "Initial commit"`). */
  onInitialCommit?: () => Promise<string | undefined>
  /** True only on Windows when this linked-worktree session runs under a
   * restricted sandbox policy where external `.git` write grants are no-op. */
  sandboxGitWriteRestricted?: boolean
  /** Bound locale translate (placeholder, empty state, heading, toolbar). */
  t: PropsLocale<'git-worktree'>['t']
}

/** LocalStorage key persisting dismissal of the Windows sandbox notice. */
export const WIN_SANDBOX_NOTICE_DISMISSED_KEY = 'dsh-git-worktree:win-sandbox-notice-dismissed'

function readSandboxNoticeDismissed(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(WIN_SANDBOX_NOTICE_DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

function persistSandboxNoticeDismissed(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WIN_SANDBOX_NOTICE_DISMISSED_KEY, '1')
    }
  } catch {
    // Storage unavailable (private mode / restricted iframe) — in-memory dismissal still holds.
  }
}

let sandboxNoticeDismissedCache: boolean | null = null
const sandboxNoticeListeners = new Set<() => void>()

function getSandboxNoticeDismissed(): boolean {
  if (sandboxNoticeDismissedCache === true) return true
  const stored = readSandboxNoticeDismissed()
  if (stored) sandboxNoticeDismissedCache = true
  return stored
}

function subscribeSandboxNoticeDismissed(listener: () => void): () => void {
  sandboxNoticeListeners.add(listener)
  return () => { sandboxNoticeListeners.delete(listener) }
}

function dismissSandboxNotice(): void {
  sandboxNoticeDismissedCache = true
  persistSandboxNoticeDismissed()
  for (const listener of sandboxNoticeListeners) listener()
}

/** Reset the in-memory Windows sandbox notice dismissal state (used by tests). */
export function resetSandboxNoticeDismissedForTest(): void {
  sandboxNoticeDismissedCache = null
  sandboxNoticeListeners.clear()
}

/** Horizontal ellipsis glyph for the trailing row-action trigger. */
function MoreGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.5" cy="8" r="1.25" />
    </svg>
  )
}

/**
 * The fetch/update glyph in IDEA's posture: a diagonal running from the
 * top-right down to a bottom-left arrowhead. `dashed` marks the metadata
 * move (fetch touches remote-tracking refs only, never working-tree
 * content); the solid variant is the in-place branch update (fetch +
 * fast-forward) — the pairing is IDEA's dashed/solid synchronize/update
 * language. The base library has no such glyph, so both are drawn here,
 * local to the menu; the sync spin animation targets `svg` descendants of
 * the tool button and applies to them unchanged. `weight` is the stroke
 * width in viewBox units: the 12px row marks draw heavier than the 14–16px
 * tool icons so a thin diagonal stays legible at that size.
 */
function FetchGlyph({ size = 16, dashed = true, weight = 1.3 }: { size?: number; dashed?: boolean; weight?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M13 3 L5.9 10.1"
        stroke="currentColor"
        strokeWidth={weight}
        strokeLinecap="round"
        strokeDasharray={dashed ? '2.4 1.6' : undefined}
      />
      <path
        d="M5 5.9 V11 H10.1"
        stroke="currentColor"
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Paper-plane glyph for "Send to chat", visually distinct from the northeast push arrow. */
function ChatSendGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M14 2.5 L7.2 9.3 M14 2.5 L9.8 14 L7.2 9.3 L2.5 6.7 L14 2.5 Z"
        stroke="currentColor"
        strokeWidth={1.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Star glyph for favorite/unfavorite row button and context menu action. */
function StarGlyph({ filled = false, size = 14 }: { filled?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill={filled ? 'currentColor' : 'none'} aria-hidden="true">
      <path
        d="M8 2.2 L9.75 5.75 L13.65 6.32 L10.82 9.07 L11.49 12.96 L8 11.12 L4.51 12.96 L5.18 9.07 L2.35 6.32 L6.25 5.75 Z"
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Merge glyph: incoming branch joining into the current line. */
function MergeGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="4.5" cy="3.5" r="1.5" stroke="currentColor" strokeWidth={1.3} />
      <circle cx="4.5" cy="12.5" r="1.5" stroke="currentColor" strokeWidth={1.3} />
      <circle cx="11.5" cy="5.5" r="1.5" stroke="currentColor" strokeWidth={1.3} />
      <path
        d="M4.5 5 V11 M11.5 7 C11.5 9.6 8.5 9.5 4.5 10.5"
        stroke="currentColor"
        strokeWidth={1.3}
        strokeLinecap="round"
      />
    </svg>
  )
}

/** Rebase glyph: replaying commits linearly onto the target tip. */
function RebaseGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="4.5" cy="12" r="1.5" stroke="currentColor" strokeWidth={1.3} />
      <circle cx="11.5" cy="4" r="1.5" stroke="currentColor" strokeWidth={1.3} />
      <path
        d="M4.5 10.5 V7.5 C4.5 5.6 6 4 8.2 4 H10 M8.3 2.2 L10.2 4 L8.3 5.8"
        stroke="currentColor"
        strokeWidth={1.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Stroke weight of the 12px ahead/behind marks: same size as before, a heavier line. */
const ROW_MARK_WEIGHT = 2.2

/** Viewport edge clearance, mirroring the base Menu portal margin. */
const MARGIN = 12
/** Gap kept between the chip's top edge and the card's bottom edge. */
const GAP = 6
/** Design card width — the CSS width's px arm; used for horizontal clamping. */
const CARD_WIDTH = 360
/** Design flyout width cap — matches .popCard's max-width arm. */
const FLY_MAX_WIDTH = 400
/** After a folder toggle, clicks arriving within this window are swallowed
 * (layout-shift guard — see shiftGuardUntil in the component). */
const CLICK_GUARD_MS = 250
/** Unplaced flyout: hidden but laid out at a fixed origin so offsetWidth/
 * offsetHeight are real for the measure-then-place pass (base Menu trick). */
const FLY_MEASURE: CSSProperties = { left: '-9999px', top: '0px', visibility: 'hidden' }

/** Past this many rows the tree starts with ONLY the checked-out branch's
 * chain open; at or under it every folder starts open (few branches have
 * nothing to hide). The tree itself always renders — this threshold is
 * about the default opening depth, never about flat vs tree. */
const TREE_MIN_ROWS = 8

/** Leaf rows indent one chevron slot PAST their tree depth. Folder headers
 * lead with a collapsing chevron (12px icon + 6px gap) that leaf rows lack
 * — without compensation a leaf's text starts LEFT of its own group header's
 * text and same-level leaves read shallower than folders. The extra 18px
 * aligns same-level leaf TEXT with folder TEXT (the VS Code file-tree
 * posture: a chevron column marks foldable rows, a text column carries
 * content), so leaf padding is 8 + 12×depth + 18. */
const LEAF_CHEVRON_SLOT = 18

/**
 * Place one flyout of the picker's family (confirm / create / rename).
 *
 * All three share one posture, and it used to be written out three times:
 * **row-menu-staged** flyouts replace the menu AT its cursor point (the
 * pointer never leaves the conversation), everything else anchors to the
 * card's right edge — never over the branch list — vertically centered on
 * its own anchor and clamped into the viewport. The width is
 * content-driven through a measure-then-place pass: the flyout first lays
 * out hidden at FLY_MEASURE (real offsets, no flash), place() clamps its
 * inline max-width to the room right of the card, then pins the box.
 *
 * @param active - whether the flyout is showing; false clears the position.
 * @param flyRef - the flyout element being placed.
 * @param cardRef - the picker card it hangs off.
 * @param pointRef - the staged row-menu point, or null-valued for the card-side posture.
 * @param verticalAnchor - the box whose center the flyout rides; null centers on the card.
 * @param deps - extra re-place triggers (a re-pick moves the anchor row).
 * @returns the placed position, or null while unmeasured.
 */
function useFlyoutPlacement(
  active: boolean,
  flyRef: React.RefObject<HTMLDivElement | null>,
  cardRef: React.RefObject<HTMLDivElement | null>,
  pointRef: React.RefObject<{ x: number; y: number } | null>,
  verticalAnchor: (() => DOMRect | null) | null,
  deps: readonly unknown[],
): { left: number; top: number } | null {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    if (!active) {
      setPos(null)
      return
    }
    const place = (): void => {
      const fly = flyRef.current
      if (fly === null) return
      const vw = window.innerWidth
      const vh = window.innerHeight
      const fw = fly.offsetWidth
      const fh = fly.offsetHeight
      const point = pointRef.current
      if (point !== null) {
        setPos({
          left: Math.min(Math.max(point.x, MARGIN), Math.max(MARGIN, vw - MARGIN - fw)),
          top: Math.min(Math.max(point.y, MARGIN), Math.max(MARGIN, vh - MARGIN - fh)),
        })
        return
      }
      const card = cardRef.current
      if (card === null) return
      const cr = card.getBoundingClientRect()
      const anchor = verticalAnchor === null ? cr : verticalAnchor()
      if (anchor === null) return
      const left = cr.right + GAP
      // Fit the right side: content width first, clamped by the room left
      // of the viewport margin (the 200px floor keeps the buttons usable
      // on very narrow windows, at the cost of spilling past the margin).
      const room = Math.min(FLY_MAX_WIDTH, Math.max(200, vw - MARGIN - left))
      fly.style.maxWidth = `${room}px`
      const top = Math.min(
        Math.max(anchor.top + anchor.height / 2 - fh / 2, MARGIN),
        Math.max(MARGIN, vh - fh - MARGIN),
      )
      setPos({ left: Math.min(left, vw - MARGIN - fw), top })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
    // Refs are stable by construction and deliberately absent here;
    // `deps` carries whatever else moves the anchor (a mid-open re-pick).
    // Each call site passes a fixed-length `deps`, so the array length
    // never changes across renders.
  }, [active, verticalAnchor, ...deps])
  return pos
}

/** Hover tooltip: set the native `title` ONLY when the label is actually
 * clipped (scrollWidth > clientWidth) — fitted names show no tooltip, and
 * long ones expose their full path without a custom bubble. The target is
 * the label span (first span child), the clipped element. */
const gateTooltip = (button: HTMLButtonElement, name: string): void => {
  const label = button.querySelector<HTMLElement>(':scope > span')
  if (label !== null) label.title = label.scrollWidth > label.clientWidth ? name : ''
}

/** Leaving a row drops its tooltip so a recycled DOM node (search refilter)
 * can never show a stale title for another branch. */
const clearTooltip = (button: HTMLButtonElement): void => {
  const label = button.querySelector<HTMLElement>(':scope > span')
  if (label !== null) label.title = ''
}

/**
 * Render the upward branch picker with its right-side confirm flyout.
 * @param props - anchor, rows, confirm bundle, callbacks, and the class sheet.
 * @returns null while closed or unplaced; otherwise the portaled card (+flyout).
 */
export function BranchMenu({
  open, repoPath, repoRoot, anchorRef, rows, currentBranch, confirm, onSelect, canCreate, canAdopt, canWorktree, onWorktree, onCutWorktree, onRemoveWorktree, inWorktree = false, onMergeCleanup, worktreeRemovalBlocked, onCreate, onRename, onDelete, onDeleteRemote, onIntegrate, onCherryPickCommit, onRevertCommit, onResetCommit, onUndoCommit, onCreateTag, busy, onFetch, fetchBusy, onUpdate, onPush, onCheckoutPr, hasRemotes, updateBusy, onClose, defaultGraph = false, branchEpoch = 0, isEmptyRepo = false, onInitialCommit, sandboxGitWriteRestricted = false, t,
}: BranchMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const favoriteScope = repoRoot ?? repoPath
  const [favoriteKeys, setFavoriteKeys] = useState<readonly string[]>(() => getFavoriteBranches(favoriteScope))
  useEffect(() => {
    const sync = (): void => { setFavoriteKeys([...getFavoriteBranches(favoriteScope)]) }
    sync()
    return subscribeFavoriteBranches(sync)
  }, [favoriteScope])
  const favoriteKeySet = useMemo(() => new Set(favoriteKeys), [favoriteKeys])
  const [sandboxNoticeDismissed, setSandboxNoticeDismissed] = useState<boolean>(getSandboxNoticeDismissed)
  useEffect(() => {
    const sync = (): void => { setSandboxNoticeDismissed(getSandboxNoticeDismissed()) }
    sync()
    return subscribeSandboxNoticeDismissed(sync)
  }, [])
  const [graphOpen, setGraphOpen] = useState(false)
  const [menuWasOpen, setMenuWasOpen] = useState(open)
  if (open !== menuWasOpen) {
    setMenuWasOpen(open)
    const next = graphOpenAfter(menuWasOpen, open, defaultGraph, graphOpen)
    if (next !== graphOpen) setGraphOpen(next)
  }
  const graphOpenRef = useRef(graphOpen)
  graphOpenRef.current = graphOpen
  const [branchesHidden, setBranchesHidden] = useState(false)
  useEffect(() => {
    if (!graphOpen) {
      setBranchesHidden(false)
      return
    }
    const syncNarrow = (): void => {
      if (typeof window !== 'undefined' && window.innerWidth <= 640) {
        setBranchesHidden(true)
      }
    }
    syncNarrow()
    if (typeof window === 'undefined') return
    window.addEventListener('resize', syncNarrow)
    return () => { window.removeEventListener('resize', syncNarrow) }
  }, [graphOpen])
  const graphEscapeRef = useRef<(() => boolean) | null>(null)
  const graphAnimationRef = useRef<Animation | null>(null)
  const graphStartRectRef = useRef<DOMRect | null>(null)
  const changeGraphOpen = useCallback((value: boolean): void => {
    if (value === graphOpenRef.current) return
    // Capture the displayed size before cancelling, so a rapid reversal
    // continues from the current frame rather than jumping to an endpoint.
    graphStartRectRef.current = cardRef.current?.getBoundingClientRect() ?? null
    graphAnimationRef.current?.cancel()
    graphAnimationRef.current = null
    setGraphOpen(value)
  }, [])
  const inputRef = useRef<HTMLInputElement | null>(null)
  /**
   * Search-field ref callback: focus the field the moment it mounts. The
   * card mounts in two stages (open flips, then pos resolves a render
   * later), so an [open]-keyed passive effect fires while the input is
   * still unmounted — its focus() no-ops against a null ref. Focusing at
   * mount time is immune to that race by construction. The callback MUST
   * be referentially stable: a fresh closure per render makes React
   * detach and re-attach it on every commit, and the re-attach runs
   * focus() again — each re-render (a click selection, a status refresh,
   * a sessions push) would yank focus back to the field, flickering its
   * focus tint. Stable identity = attach happens only at mount.
   */
  const holdSearchFocus = useCallback((el: HTMLInputElement | null): void => {
    inputRef.current = el
    if (el !== null) el.focus()
  }, [])
  /** The create/rename flyout inputs. Focus does NOT ride the ref callback:
   * the flyout's first frame lays out in the hidden measure-then-place
   * posture, and focus() on a visibility:hidden element is a no-op (the
   * confirm button hit the same wall — see its rAF effect) — so the refs
   * are plain holders and the focus effect below lands one frame later,
   * once the placed flyout is visible. */
  const createInputRef = useRef<HTMLInputElement | null>(null)
  const renameInputRef = useRef<HTMLInputElement | null>(null)
  const flyRef = useRef<HTMLDivElement>(null)
  const flyConfirmRef = useRef<HTMLButtonElement | null>(null)
  /** The cutout draft input inside the confirm flyout (present only when
   * the owner staged a draft — see BranchConfirmFly). */
  const flyInputRef = useRef<HTMLInputElement | null>(null)
  /** The row whose pick is awaiting confirmation (anchoring element). */
  const pendingRef = useRef<{ name: string; el: HTMLElement } | null>(null)
  /** Pending row's name — the placement-effect trigger: picking another
   * row while the flyout is open must re-anchor it (confirmOpen alone
   * stays true, so a ref mutation re-renders nothing). */
  const [pendingName, setPendingName] = useState<string | null>(null)
  const [pos, setPos] = useState<{ left: number; bottom: number; width?: number; height?: number } | null>(null)
  const [query, setQuery] = useState('')
  /** Expanded folder set, keyed by group-prefixed node path (see groupKey).
   * Re-seeded on every open so the current branch's chain is visible
   * without re-expanding by hand. */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  /** Top-level group open flags, beside the expanded set (which owns
   * folder paths only — a group header is not a path node). Re-seeded on
   * every open: past TREE_MIN_ROWS the remote group starts closed so the
   * list leads with the local branches. The WORKTREE group starts open
   * unconditionally — it is the blank session's quick-hop entry, always
   * worth its few rows. */
  const [favoritesGroupOpen, setFavoritesGroupOpen] = useState(true)
  const [localGroupOpen, setLocalGroupOpen] = useState(true)
  const [remoteGroupOpen, setRemoteGroupOpen] = useState(true)
  const [worktreeGroupOpen, setWorktreeGroupOpen] = useState(true)
  /** IDEA-style selection: clicked row (blue). Zero or one at a time. */
  const [selected, setSelected] = useState<string | null>(null)
  /** The create flyout: open flag plus the live draft. Opening the menu
   * (or closing the flyout) resets both — see the open-reset effect. */
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState('')
  /** Explicit confirmation step for creating an empty initial commit in an unborn repo. */
  const [confirmInitCommit, setConfirmInitCommit] = useState(false)
  const [initCommitError, setInitCommitError] = useState<string | null>(null)
  /** The create's start point: the row context menu's cut base (新建/新建
   * 并检出 always stage it with the row's branch — the toolbar plus that
   * used to leave it undefined is gone, the undefined shape survives only
   * in the owner API). `createCheckout` splits the two from-shapes: with
   * the base AND checked out here (新建并检出), or at the base with no
   * checkout touched (新建). Reset on every open. */
  const [createBase, setCreateBase] = useState<string | undefined>(undefined)
  const [createCheckout, setCreateCheckout] = useState(false)
  /** The rename flyout: the LOCAL branch being renamed plus the live draft
   * (pre-filled with the current name — an unchanged draft disables the
   * confirm). Opened only from a row context menu; reset on menu open. */
  const [renaming, setRenaming] = useState<{ name: string; draft: string } | null>(null)
  const renameFlyRef = useRef<HTMLDivElement | null>(null)
  /** The create flyout element (placed by useFlyoutPlacement below, the
   * same measure-then-place posture as the confirm and rename flyouts). */
  const createFlyRef = useRef<HTMLDivElement | null>(null)
  /** The row context menu (right-click): the target row plus the cursor
   * point in viewport coordinates; null while closed. Placement is
   * computed once at open — a cursor-anchored transient does not track
   * scroll/resize (the next pointerdown, scrollbar drags included,
   * dismisses it). */
  const [ctx, setCtx] = useState<{ row: BranchRow | null; name: string; x: number; y: number } | null>(null)
  const ctxCardRef = useRef<HTMLDivElement | null>(null)
  const [ctxPos, setCtxPos] = useState<{ left: number; top: number } | null>(null)
  /** Where the row menu stood when one of its items staged a second-level
   * flyout (create/rename/delete confirm, a worktree-mode pick): the flyout
   * replaces the menu AT this point — the cursor is already here, so the
   * second click/keystroke should be too. Any non-ctx staging path (Enter,
   * click re-pick) clears it and the flyout falls back to the card-right
   * posture. Read by the three flyout placement passes. */
  const ctxPointRef = useRef<{ x: number; y: number } | null>(null)
  /** Copy feedback: a seq-keyed Toast (the shared copied label) fired by a
   * successful context-menu copy write. */
  const [copiedSeq, setCopiedSeq] = useState<number | null>(null)

  // Latest values for stable-effect listeners (the parent rebuilds the
  // confirm object each render; refs keep the document-level keydown and
  // outside-click handlers from going stale on the closure they captured).
  const confirmRef = useRef(confirm)
  confirmRef.current = confirm
  const queryRef = useRef(query)
  queryRef.current = query
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  /** Fresh creating flag for the stale-safe document keydown listener. */
  const creatingRef = useRef(creating)
  creatingRef.current = creating
  /** Fresh rename flyout state for the same stale-safe listeners. */
  const renamingRef = useRef(renaming)
  renamingRef.current = renaming
  /** Fresh row-menu state for the same stale-safe listeners (Escape tier
   * and the outside-pointerdown dismissal). */
  const ctxStateRef = useRef(ctx)
  ctxStateRef.current = ctx
  /** Latest rows for the open-reset effect: the effect must NOT re-run when
   * a mid-open refresh swaps the rows (that would reset folders the user
   * has toggled), but the reset itself still needs the freshest list. */
  const latestRows = useRef(rows)
  latestRows.current = rows
  /** Latest checked-out branch for the open-reset effect. The reset must
   * fire on OPEN only: 检出 is keep-open, so the owner's refresh moves
   * `currentBranch` while the menu stands — keying the effect on it would
   * wipe the search text, the folder state, and any half-typed flyout
   * right after the switch the user meant to follow up on. The seeding
   * still needs the fresh value, hence the ref. */
  const currentBranchRef = useRef(currentBranch)
  currentBranchRef.current = currentBranch
  const canWorktreeRef = useRef(canWorktree)
  canWorktreeRef.current = canWorktree
  const onWorktreeRef = useRef(onWorktree)
  onWorktreeRef.current = onWorktree
  const onCutWorktreeRef = useRef(onCutWorktree)
  onCutWorktreeRef.current = onCutWorktree
  /** Always-fresh pick for the stale-safe document keydown listener. */
  const pickRef = useRef<(el: HTMLElement | null, name: string) => void>(() => {})
  const confirmOpen = confirm !== null

  /** The rendered button for a branch name (flyout anchor on click-select
   * paths, where the handler only has the name at hand). */
  const buttonOf = (name: string): HTMLButtonElement | null =>
    cardRef.current?.querySelector<HTMLButtonElement>(`button[data-branch="${CSS.escape(name)}"]`) ?? null

  /**
   * Layout-shift guard: toggling a folder shifts the layout — a rapid
   * second click can land on a row that slid under the cursor (a
   * branch!), which would select it or pop the switch flyout. After a
   * folder toggle, every click swallowed for CLICK_GUARD_MS, so a rushed
   * double-click on a folder expands it exactly once and never bleeds into
   * a branch click. Branch-row clicks do not arm the guard (selecting does
   * not move anything), so follow-up row clicks keep working instantly.
   */
  const shiftGuardUntil = useRef(0)
  const guardActive = (): boolean => Date.now() < shiftGuardUntil.current
  const armShiftGuard = (): void => { shiftGuardUntil.current = Date.now() + CLICK_GUARD_MS }

  /** Anchor a second-level flyout to a row: remember the row element (the
   * flyout anchors beside it) and mark it pending. Shared by every
   * right-side flyout stage path — pick (confirm) and the row menu's
   * delete (its own confirm). */
  const stagePending = (el: HTMLElement | null, name: string): void => {
    if (el !== null) pendingRef.current = { name, el }
    setPendingName(name)
  }

  /** Stage a pick: anchor the confirm flyout beside the row (or, when the
   * row menu staged it, AT the menu's point — see ctxPointRef), then hand
   * the branch to the owner. All pick paths — search Enter, keyboard Enter
   * on a selected row, the row menu's 检出 — funnel through here; only the
   * row menu's calls carry `fromCtx`. A remote row carries its DISPLAY name
   * through selection and anchors; the owner always receives the real
   * `<remote>/name` action name. */
  const pick = (el: HTMLElement | null, name: string, fromCtx = false): void => {
    if (!fromCtx) ctxPointRef.current = null
    stagePending(el, name)
    onSelect(remoteNameMapRef.current.get(name) ?? name)
  }
  pickRef.current = pick

  /** The two-group model of the rows (see groupRows) and each group's '/'
   * prefix tree — always on; TREE_MIN_ROWS only sets the default opening
   * depth (see the open-reset effect). */
  const grouped = useMemo(() => groupRows(rows), [rows])
  const localTree = useMemo(() => buildTree(grouped.localRows), [grouped.localRows])
  const remoteTree = useMemo(() => buildTree(grouped.remoteDisplayRows), [grouped.remoteDisplayRows])
  /** Fresh display→action map for the stale-safe document keydown listener
   * (its Enter path funnels through pick, which reads the ref). */
  const remoteNameMapRef = useRef(grouped.remoteNameMap)
  remoteNameMapRef.current = grouped.remoteNameMap
  /** The inverse map, action→display: state that holds an ACTION name (the
   * create flyout's base) has to read back as what the row showed, or a
   * single-remote setup would suddenly quote `origin/feat/x` at a user who
   * only ever saw `feat/x`. */
  const displayNameOf = useMemo(() => {
    const inverse = new Map([...grouped.remoteNameMap].map(([display, action]) => [action, display]))
    return (action: string): string => inverse.get(action) ?? action
  }, [grouped.remoteNameMap])

  /** Look up the row object for a branch name (local, remote display row, or worktree). */
  const findRow = (name: string): BranchRow | null => {
    const direct = latestRows.current.find(r => r.name === name)
    if (direct !== undefined) return direct
    const remote = grouped.remoteDisplayRows.find(r => r.name === name)
    if (remote !== undefined) return remote
    return null
  }

  const browsingRow = selected === null ? null : findRow(selected)
  const browsingBranch = browsingRow?.kind === 'remote'
    ? grouped.remoteNameMap.get(browsingRow.name) ?? browsingRow.name
    : browsingRow?.name ?? currentBranch
  const browsingRef = browsingRow?.kind === 'remote' ? `refs/remotes/${browsingBranch}`
    : browsingBranch && browsingBranch !== 'HEAD' ? `refs/heads/${browsingBranch}` : 'HEAD'
  const [debouncedBrowsing, setDebouncedBrowsing] = useState<{ ref: string; branch: string }>({
    ref: browsingRef,
    branch: browsingBranch || 'HEAD',
  })
  useEffect(() => {
    const nextBranch = browsingBranch || 'HEAD'
    if (!graphOpen) {
      setDebouncedBrowsing({ ref: browsingRef, branch: nextBranch })
      return
    }
    if (debouncedBrowsing.ref === browsingRef) {
      if (debouncedBrowsing.branch !== nextBranch) {
        setDebouncedBrowsing({ ref: browsingRef, branch: nextBranch })
      }
      return
    }
    const timer = setTimeout(() => {
      setDebouncedBrowsing({ ref: browsingRef, branch: nextBranch })
    }, 120)
    return () => { clearTimeout(timer) }
  }, [graphOpen, browsingRef, browsingBranch, debouncedBrowsing.ref, debouncedBrowsing.branch])

  /** Every folder key that renders a header — the expand/collapse-all
   * button's scope (group-prefixed, see groupKey). */
  const folderPaths = useMemo(() => [
    ...collectFolderPaths(localTree).map(p => groupKey('local', p)),
    ...collectFolderPaths(remoteTree).map(p => groupKey('remote', p)),
  ], [localTree, remoteTree])
  const allExpanded = folderPaths.every(p => expanded.has(p)) && localGroupOpen && remoteGroupOpen
    && (favoriteKeys.length === 0 || favoritesGroupOpen)
    && (!canAdopt || worktreeGroupOpen)
  const toggleAll = (): void => {
    // The group headers join the toggle scope: one button opens (or
    // collapses) the whole tree, headers included.
    const next = !allExpanded
    setFavoritesGroupOpen(next)
    setLocalGroupOpen(next)
    setRemoteGroupOpen(next)
    setWorktreeGroupOpen(next)
    setExpanded(next ? new Set(folderPaths) : new Set())
  }
  const locateCurrent = (): void => {
    // Locate, don't restructure: only ADD the current branch's ancestor
    // folders if they happen to be closed (the row must exist to scroll
    // to it) — folders the user expanded/collapsed stay untouched. The
    // LOCAL group opens too: the current branch ALWAYS lives there — a
    // worktree row never carries it (the main checkout is not a hop target,
    // and a linked-worktree session excludes its own worktree from the hop
    // group). Then center the row one frame later, once the re-render has
    // committed.
    if (graphOpen && branchesHidden) setBranchesHidden(false)
    setLocalGroupOpen(true)
    setExpanded(prev => {
      const next = new Set(prev)
      for (const p of chainExpanded(currentBranch)) next.add(groupKey('local', p))
      return next
    })
    requestAnimationFrame(() => {
      if (rowsRef.current !== null) centerCurrentRow(rowsRef.current)
    })
  }

  // Every open starts from a clean filter, selection, tree state, and
  // naming form. The tree's opening depth follows the list size: past
  // TREE_MIN_ROWS the local group (plus the checked-out branch's folder
  // chain) starts open while the remote group starts closed, at or under
  // it every group and folder does. Rows and the current branch both come
  // through refs — the effect keys on [open] ALONE so neither a mid-open
  // refresh nor a keep-open 检出 (which moves currentBranch) resets the
  // search text and the folders the user has toggled by hand.
  useEffect(() => {
    if (!open) return
    setQuery('')
    setSelected(null)
    setCreating(false)
    setDraft('')
    setCreateBase(undefined)
    setCreateCheckout(false)
    setRenaming(null)
    setCtx(null)
    setConfirmInitCommit(false)
    setInitCommitError(null)
    const currentRows = latestRows.current
    const current = groupRows(currentRows)
    const localPaths = collectFolderPaths(buildTree(current.localRows)).map(p => groupKey('local', p))
    const remotePaths = collectFolderPaths(buildTree(current.remoteDisplayRows)).map(p => groupKey('remote', p))
    const many = currentRows.length > TREE_MIN_ROWS
    setFavoritesGroupOpen(true)
    setLocalGroupOpen(true)
    setRemoteGroupOpen(!many)
    setWorktreeGroupOpen(true)
    setExpanded(
      many
        ? new Set([...chainExpanded(currentBranchRef.current)].map(p => groupKey('local', p)))
        : new Set([...localPaths, ...remotePaths]),
    )
  }, [open])

  // A selection that no longer exists in the rows (worktree toggle, refresh)
  // must not linger as a phantom Enter target.
  useEffect(() => {
    if (selected !== null && !rows.some(r => r.name === selected) && !grouped.remoteNameMap.has(selected)) setSelected(null)
  }, [rows, selected, grouped.remoteNameMap])

  /** Toggle one folder header. */
  const toggle = (path: string): void => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  // Both modes grow upward from the chip. The composer only constrains
  // graph width; anchoring to its top would leave a large gap above the chip.
  // The card is portaled to the body, so the graph must stop under the host
  // title bar instead of the raw viewport top.
  useLayoutEffect(() => {
    if (!open) {
      setPos(null)
      setCtx(null)
      return
    }
    let previousBounds = ''
    const place = (): void => {
      const anchor = anchorRef.current
      if (anchor === null) return
      const rect = anchor.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const composer = anchor.closest<HTMLElement>('[data-composer-card]')
      const bounds = composer?.getBoundingClientRect() ?? rect
      const lowerEdge = Math.min(vh - MARGIN, rect.top - GAP)
      const frame = getComputedStyle(document.documentElement)
      const chromeTop = hostFrameTop(
        frame.getPropertyValue('--dsh-frame-chrome-top'),
        frame.getPropertyValue('--dsh-frame-top-clearance'),
      )
      // A resize during the expansion must immediately obey the new bounds,
      // rather than letting the old animation drift from the chip.
      const nextBounds = [vw, vh, rect.left, rect.top, bounds.left, bounds.width, chromeTop, branchesHidden ? 1 : 0].join(':')
      if (nextBounds !== previousBounds) {
        graphAnimationRef.current?.cancel()
        graphAnimationRef.current = null
        previousBounds = nextBounds
      }
      if (graphOpen) {
        setPos(computeGraphRect({
          boundsLeft: bounds.left,
          boundsWidth: bounds.width,
          viewportWidth: vw,
          viewportHeight: vh,
          lowerEdge,
          chromeTop,
          margin: MARGIN,
          branchesHidden,
        }))
        return
      }
      const width = CARD_WIDTH
      const left = Math.min(Math.max(rect.left, MARGIN), Math.max(MARGIN, vw - width - MARGIN))
      setPos({ left, bottom: vh - lowerEdge })
    }
    place()
    const observer = new ResizeObserver(place)
    const composer = anchorRef.current?.closest<HTMLElement>('[data-composer-card]')
    const conversation = anchorRef.current?.closest<HTMLElement>('[data-conversation-content]')
    if (composer) observer.observe(composer)
    if (conversation) observer.observe(conversation)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, anchorRef, graphOpen, branchesHidden])

  // Placement resolves in a second layout pass. Animate only after that
  // pass, keeping the same bottom edge when growing upward from the chip.
  // Explicit measured heights allow the compact menu to retain auto height.
  useLayoutEffect(() => {
    const from = graphStartRectRef.current
    graphStartRectRef.current = null
    const card = cardRef.current
    if (!open || !from || !card || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const to = card.getBoundingClientRect()
    const frame = (rect: DOMRect): Keyframe => ({
      left: `${rect.left}px`, width: `${rect.width}px`,
      bottom: `${window.innerHeight - rect.bottom}px`,
      height: `${rect.height}px`, maxHeight: `${rect.height}px`,
    })
    graphAnimationRef.current = card.animate([frame(from), frame(to)], {
      id: 'dsh-branch-graph', duration: 220, easing: 'ease',
    })
  }, [pos, open])

  useLayoutEffect(() => () => {
    graphAnimationRef.current?.cancel()
    graphAnimationRef.current = null
    graphStartRectRef.current = null
  }, [open])

  // Land the current-branch row mid-viewport when the list shows. With
  // dozens of branches the row otherwise drowns off-screen and "where am
  // I?" becomes a scroll hunt. Two trigger paths, both required:
  //
  //   - rows MOUNT: the card mounts in two stages (open flips, pos
  //     resolves a render later), so an [open]-keyed effect runs while
  //     nothing is mounted and never re-fires once rows appear — the
  //     stable mount-signal ref below fires exactly at mount instead;
  //   - filter CLEARS back to the full list: the rows container is
  //     long-mounted by then, so a plain [query] effect reaches it.
  //
  // Manual scrollTo on the rows container — scrollIntoView would also drag
  // scrollable ancestors. Re-renders must NOT re-center (it would yank the
  // user's scroll during picks), hence the stable useCallback identity.
  const rowsRef = useRef<HTMLElement | null>(null)
  const centerCurrentRow = useCallback((viewport: HTMLElement): void => {
    const row = [...viewport.querySelectorAll<HTMLButtonElement>('button[role="menuitem"][data-branch]')]
      .find(b => (b.dataset.branch ?? '') === currentBranch)
    if (row === undefined) return
    const rowRect = row.getBoundingClientRect()
    const vpRect = viewport.getBoundingClientRect()
    const target = viewport.scrollTop + (rowRect.top - vpRect.top) - (viewport.clientHeight - rowRect.height) / 2
    viewport.scrollTo({ top: Math.max(0, target) })
  }, [currentBranch])
  const holdRowsCenter = useCallback((el: HTMLElement | null): void => {
    rowsRef.current = el
    if (el !== null) centerCurrentRow(el)
  }, [centerCurrentRow])
  useEffect(() => {
    if (!open || query.trim() !== '') return
    if (rowsRef.current !== null) centerCurrentRow(rowsRef.current)
  }, [open, query, centerCurrentRow])

  // After an open re-seeds the folder chain (see the reset effect above),
  // its re-render commits one render AFTER the rows mount — centering in
  // that window would no-op because the current row's folder is still
  // closed. One frame later the chain is committed and the row exists, so
  // run the centering again then. User folder toggles never re-center:
  // this effect fires only on open / branch change.
  useEffect(() => {
    if (!open) return
    const raf = requestAnimationFrame(() => {
      if (rowsRef.current !== null) centerCurrentRow(rowsRef.current)
    })
    return () => { cancelAnimationFrame(raf) }
  }, [open, centerCurrentRow])

  // The three flyouts (confirm / create / rename) share one placement
  // posture — see useFlyoutPlacement. Only the vertical anchor differs:
  // the confirm centers on the PICKED ROW, the other two on the card.
  const confirmHasDraft = confirm?.onDraftChange !== undefined
  const flyPos = useFlyoutPlacement(
    confirmOpen && pendingName !== null, flyRef, cardRef, ctxPointRef,
    // The pending row's box, read at place() time (a mid-open re-pick
    // moves it). Keyed on pendingName and confirmHasDraft below so a re-pick
    // or toggling the cutout input re-measures and clamps into the viewport.
    useCallback(() => pendingRef.current?.el.getBoundingClientRect() ?? null, []),
    [pendingName, confirmHasDraft],
  )
  const createFlyPos = useFlyoutPlacement(creating, createFlyRef, cardRef, ctxPointRef, null, [])
  const renameFlyPos = useFlyoutPlacement(renaming !== null, renameFlyRef, cardRef, ctxPointRef, null, [renaming])

  // Row-menu placement: cursor-anchored, clamped into the viewport with one
  // measure-then-place pass (the FLY_MEASURE posture gives real offsets).
  // The menu deliberately does NOT re-place on scroll/resize the way the
  // card and the flyouts do — it is anchored to a cursor point, and a point
  // that has moved is no longer the point the user aimed at. It dismisses
  // instead: pointerdown already covered clicks, and scroll/resize cover
  // the rest (a wheel scroll fires no pointerdown, so the menu used to hang
  // at its old spot while the row it names slid out from under it).
  useLayoutEffect(() => {
    if (ctx === null) {
      setCtxPos(null)
      return
    }
    const el = ctxCardRef.current
    if (el === null) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    setCtxPos({
      left: Math.min(Math.max(ctx.x, MARGIN), Math.max(MARGIN, vw - MARGIN - el.offsetWidth)),
      top: Math.min(Math.max(ctx.y, MARGIN), Math.max(MARGIN, vh - MARGIN - el.offsetHeight)),
    })
    const dismiss = (): void => { setCtx(null) }
    window.addEventListener('resize', dismiss)
    // Capture phase: the list scrolls inside the card, and a scroll event
    // on an element does not bubble to window.
    window.addEventListener('scroll', dismiss, true)
    return () => {
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [ctx])

  // The row menu is keyboard-reachable once open: focus the first item so
  // Arrow keys and Enter work without a pointer. The focus rides a rAF for
  // the same reason the flyouts' does — the first frame is the hidden
  // measure posture, and focus() on visibility:hidden is a no-op.
  useEffect(() => {
    if (ctx === null) return
    const raf = requestAnimationFrame(() => {
      ctxCardRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]')?.focus()
    })
    return () => { cancelAnimationFrame(raf) }
  }, [ctx])

  // Confirm opens (or re-anchors to another row) → focus the DRAFT input
  // when the owner staged one (typing IS the point), else the confirm
  // button (Enter commits, Escape cancels); confirm closes → forget the
  // pending row anchor. The focus rides a rAF: the flyout mounts in the
  // hidden measure-then-place posture, and focus() on a visibility:hidden
  // element is a no-op — one frame later the placed card is visible and
  // the focus lands.
  useEffect(() => {
    if (confirmOpen && pendingName !== null) {
      const raf = requestAnimationFrame(() => {
        (flyInputRef.current ?? flyConfirmRef.current)?.focus()
      })
      return () => { cancelAnimationFrame(raf) }
    }
    if (!confirmOpen) {
      pendingRef.current = null
      setPendingName(null)
    }
  }, [confirmOpen, pendingName])

  // Toggling cutout mode inside an open worktree confirm reveals the branch
  // name input in place; focus it on the next frame so typing works at once.
  useEffect(() => {
    if (!confirmOpen || !confirmHasDraft) return
    const raf = requestAnimationFrame(() => {
      flyInputRef.current?.focus()
    })
    return () => { cancelAnimationFrame(raf) }
  }, [confirmOpen, confirmHasDraft])

  // Create/rename flyout open → focus the input (typing IS the point —
  // the flyout should be ready for keystrokes the frame it appears). Same
  // rAF posture as the confirm button: the first frame is the hidden
  // measure-then-place layout, and focus() no-ops on visibility:hidden.
  // Keyed on the OPEN flags only — keystrokes mutate the rename draft (a
  // fresh object each change) and must not re-arm the effect.
  const renamingOpen = renaming !== null
  useEffect(() => {
    if (!creating && !renamingOpen) return
    const raf = requestAnimationFrame(() => {
      (creating ? createInputRef.current : renameInputRef.current)?.focus()
    })
    return () => { cancelAnimationFrame(raf) }
  }, [creating, renamingOpen])

  // Outside pointer / keyboard dismiss. Outside clicks cancel the confirm
  // and close the menu in one go. Escape unwinds tier by tier — confirm,
  // then search text, then selection, then the menu. Arrow keys move the
  // selection over the visible leaf rows and Enter stages the confirm,
  // but only while focus sits on a card button: the search input keeps
  // its own caret handling and Enter-commit.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      // The row menu unwinds first: a pointer outside it closes just the
      // menu, and only a pointer also outside the CARD falls through to
      // the whole-picker dismissal below (a click on another row must
      // keep the picker open).
      if (ctxStateRef.current !== null && ctxCardRef.current?.contains(event.target as Node) !== true) {
        const moreBtn = event.target instanceof Element ? event.target.closest('[data-branch-more]') : null
        if (moreBtn !== null) return
        setCtx(null)
        if (cardRef.current?.contains(event.target as Node) === true) return
      }
      // The row menu itself anchors the dismissal, exactly like the card
      // and the flyouts: it portals to document.body (OUTSIDE cardRef), so
      // without this check a click on a menu item reads as an outside
      // click, tears the whole picker down before the click ever lands,
      // and the item's action never runs. The rename flyout needs the same
      // anchor — without it its confirm button unmounts the picker on
      // pointerdown and the rename never fires.
      if (ctxCardRef.current?.contains(event.target as Node) === true) return
      if (event.target instanceof Element && event.target.closest('[data-commit-ctx]') !== null) return
      if (renameFlyRef.current?.contains(event.target as Node) === true) return
      if (cardRef.current?.contains(event.target as Node) === true) return
      if (flyRef.current?.contains(event.target as Node) === true) return
      if (createFlyRef.current?.contains(event.target as Node) === true) return
      if (anchorRef.current?.contains(event.target as Node) === true) return
      confirmRef.current?.onCancel()
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = event.key
      if (key === 'Escape') {
        // The row menu is the topmost transient: it unwinds before the
        // confirm flyout, and one press takes only it.
        if (ctxStateRef.current !== null) {
          setCtx(null)
          if (selectedRef.current !== null) {
            requestAnimationFrame(() => {
              buttonOf(selectedRef.current ?? '')?.focus()
            })
          }
          return
        }
        if (confirmRef.current !== null) { confirmRef.current.onCancel(); return }
        if (creatingRef.current) { setCreating(false); setDraft(''); return }
        if (renamingRef.current !== null) { setRenaming(null); return }
        if (graphOpenRef.current && graphEscapeRef.current?.()) { event.preventDefault(); event.stopPropagation(); return }
        if (queryRef.current.trim() !== '') { setQuery(''); return }
        if (selectedRef.current !== null) { setSelected(null); return }
        onClose()
        return
      }
      const card = cardRef.current
      const active = document.activeElement
      if (card === null || active === null || !card.contains(active)) return
      if (active.closest('[data-commit-history]') !== null || active.closest('[role="toolbar"]') !== null) return
      if (ctxStateRef.current !== null) return

      const rawLeaves = [...card.querySelectorAll<HTMLButtonElement>('button[role="menuitem"][data-branch]')]
      const leaves: HTMLButtonElement[] = []
      const seenLeaves = new Set<string>()
      for (const btn of rawLeaves) {
        const branch = btn.dataset.branch ?? ''
        if (branch === '' || seenLeaves.has(branch)) continue
        seenLeaves.add(branch)
        leaves.push(btn)
      }
      const isSearchInput = inputRef.current !== null && active === inputRef.current
      const leafNames = leaves.map(b => b.dataset.branch ?? '')

      dispatchBranchMenuKeyDown(
        {
          event,
          selected: selectedRef.current,
          currentBranch: currentBranchRef.current,
          canWorktree: canWorktreeRef.current,
          isSearchInput,
          leaves: leafNames,
          getElementRect: (branch) => {
            const el = leaves.find(b => (b.dataset.branch ?? '') === branch) ?? buttonOf(branch)
            return el?.getBoundingClientRect() ?? null
          },
        },
        {
          onOpenContextMenu: ({ name, x, y }) => {
            const row = findRow(name)
            setCtx({ row, name, x, y })
          },
          onWorktree: (branch) => {
            const el = buttonOf(branch)
            confirmRef.current?.onCancel()
            ctxPointRef.current = null
            setCtx(null)
            stagePending(el, branch)
            onWorktreeRef.current(branch)
          },
          onCutWorktree: (branch) => {
            const el = buttonOf(branch)
            confirmRef.current?.onCancel()
            ctxPointRef.current = null
            setCtx(null)
            stagePending(el, branch)
            onCutWorktreeRef.current(branch)
          },
          onPick: (branch) => {
            const el = leaves.find(b => (b.dataset.branch ?? '') === branch) ?? buttonOf(branch)
            if (graphOpenRef.current) setSelected(branch)
            else pickRef.current(el, branch)
          },
          onSelect: (branch) => {
            setSelected(branch)
          },
          onFocusTarget: (index) => {
            const target = leaves[index]
            if (target !== undefined) {
              target.focus()
              target.scrollIntoView({ block: 'nearest' })
            }
          },
        },
      )
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, onClose, anchorRef])

  if (!open || pos === null) return null

  const needle = query.trim().toLowerCase()
  /** The worktree rows that are actually OFFERED. Without `canAdopt` the
   * group is not rendered at all (a STARTED main-checkout session, see the
   * prop), so those rows must leave every derived set too — `visible` feeds
   * the search-Enter commit and the empty-state test, and a row that
   * reaches neither the eye nor the pointer must not be reachable by
   * keyboard either (an unrendered hit used to hop the session into a
   * worktree the gate had just withheld) nor count as "something matched"
   * under an empty list. */
  const pickableWorktreeRows = canAdopt ? grouped.worktreeRows : []
  // Search matches the DISPLAY names — what the rows actually show. With a
  // single remote that is the prefix-stripped form (searching "origin" no
  // longer matches; the user searches what they see), with several remotes
  // the full name.
  const visible = needle === ''
    ? (canAdopt ? rows : rows.filter(row => row.kind !== 'worktree'))
    : [...grouped.localRows, ...pickableWorktreeRows, ...grouped.remoteDisplayRows]
      .filter(row => row.name.toLowerCase().includes(needle))

  /** Enter in the search field: commit the first visible row (its rendered
   * button is the anchor — found by its data-branch key; the label text
   * alone can't identify a row inside a tree). */
  const commitFirst = (): void => {
    const first = visible[0]
    if (first === undefined) return
    const card = cardRef.current
    if (card === null) return
    const el = card.querySelector<HTMLButtonElement>(`button[data-branch="${CSS.escape(first.name)}"]`)
    pick(el, first.name)
  }

  /** New-branch draft validation: git ref-name rules first, then a duplicate
   * check against every EXISTING local branch — local rows and worktree
   * rows alike (a worktree row IS a checked-out branch, just filed under
   * its own group). A remote display name is not a claim on a new local
   * branch's name (its twin could not even coexist with one; the host
   * hides such remote rows). */
  const createIssue = branchNameIssue(draft)
  const existsLocally = (name: string): boolean =>
    grouped.localRows.some(row => row.name === name) || grouped.worktreeRows.some(row => row.name === name)
  const createDuplicate = createIssue === null && existsLocally(draft)
  const createValid = createIssue === null && !createDuplicate
  /** Error line under the input, ONLY while the draft is unacceptable with
   * a non-empty reason (the ask line above already names the cut point, and
   * an untouched input needs no error) — the Create button disables in
   * lockstep. */
  const createHint = createDuplicate ? t('menuNewBranchExists') : t('menuNewBranchBad')
  const showCreateHint = (createIssue !== null && createIssue !== 'empty') || createDuplicate

  /** Fire the create in one stroke — the flyout's whole point. Invalid
   * drafts and a running create are no-ops (the Create button disables in
   * lockstep); a failure toasts and leaves the flyout open for a renamed
   * retry, a success runs `onSettled` (flyout closes, the MENU stays —
   * the keep-open rule) via the owner. The start point rides along:
   * the row's branch as `from`, `checkout` splitting 新建 (at-base,
   * untouched checkouts) from 新建并检出 (at-base AND checked out here). */
  const commitCreate = (): void => {
    if (!createValid || busy) return
    onCreate(draft, createBase, createCheckout, () => {
      setCreating(false)
      setDraft('')
      setCreateBase(undefined)
      setCreateCheckout(false)
    })
  }

  /** Rename-draft validation: git ref-name rules first, then a duplicate
   * check against every EXISTING local name — the branch's own current name
   * excluded (a rename onto itself is the no-op the confirm disables via
   * `renameChanged`). Same namespace as the create: worktree-held names are
   * taken (their branches exist), remote names are no claim. */
  const renameIssue = renaming === null ? null : branchNameIssue(renaming.draft)
  const renameDuplicate = renaming !== null && renameIssue === null
    && renaming.draft !== renaming.name && existsLocally(renaming.draft)
  const renameChanged = renaming !== null && renaming.draft !== renaming.name
  const renameValid = renameIssue === null && !renameDuplicate && renameChanged
  const showRenameHint = (renameIssue !== null && renameIssue !== 'empty') || renameDuplicate

  /** Fire the rename in one stroke — the create flyout's one-stroke intent
   * on a prefilled input: editing the name and pressing confirm IS the
   * intent. Git stays the authority (an occupied target toasts 400 and the
   * flyout stays open for a corrected retry); success runs `onSettled` —
   * the flyout closes, the menu stays. */
  const commitRename = (): void => {
    if (renaming === null || !renameValid || busy) return
    onRename(renaming.name, renaming.draft, () => { setRenaming(null) })
  }

  /** Row class composition: base + HEAD tint + selection (selection wins).
   * (`css` is an index-signature record, so noUncheckedIndexedAccess types
   * every class as possibly absent — the base falls back to ''.) */
  const rowClass = (name: string): string => {
    let cls = css.menuRow ?? ''
    if (name === currentBranch) cls += ` ${css.menuRowSelected}`
    if (name === selected) cls += ` ${css.menuRowPicked}`
    return cls
  }

  /** IDEA colors and direction; what shows is decided by `syncMark` (an
   * unpublished branch gets an unnumbered green arrow, but only in a
   * repository that has a remote; a deleted upstream is a different,
   * explicitly warned state). */
  const renderArrows = (row: BranchRow | null): React.ReactNode => {
    const mark = row === null ? null : syncMark(row, hasRemotes)
    if (mark === null) return null
    if (mark.kind === 'gone') {
      const title = t('upstreamGoneTitle', { upstream: mark.upstream })
      return <span className={`${css.menuRowArrow} ${css.menuRowGone}`} role="img" aria-label={title} title={title}>!</span>
    }
    const { outgoing, incoming } = mark
    const outgoingTitle = outgoing === null ? '' : outgoing === 'unpublished'
      ? t('unpublishedTitle') : t(outgoing === 1 ? 'aheadTitle.one' : 'aheadTitle.other', { n: outgoing })
    const incomingTitle = incoming === null ? '' : t(incoming === 1 ? 'behindTitle.one' : 'behindTitle.other', { n: incoming })
    return (
      <>
        {outgoing !== null && (
          <span className={`${css.menuRowArrow} ${css.menuRowAhead}`} role="img" aria-label={outgoingTitle} title={outgoingTitle}>
            <span className={css.menuRowOutgoing}><FetchGlyph size={12} dashed={false} weight={ROW_MARK_WEIGHT} /></span>
            {outgoing !== 'unpublished' && outgoing}
          </span>
        )}
        {incoming !== null && (
          <span className={`${css.menuRowArrow} ${css.menuRowBehind}`} role="img" aria-label={incomingTitle} title={incomingTitle}>
            <FetchGlyph size={12} dashed={false} weight={ROW_MARK_WEIGHT} />
            {incoming}
          </span>
        )}
      </>
    )
  }

  /** A row's click behavior: with a dialog open (delete confirm or a
   * worktree pick), clicking a row re-picks it (the flyout re-anchors);
   * without one it just selects (Enter or the row menu executes the
   * selected row — 检出 directly, no dialog).
   * `el` is nullable like {@link pick}'s anchor: a row whose button is
   * already unmounted still selects/picks, it just re-anchors nothing. */
  const rowClick = (el: HTMLButtonElement | null, name: string): void => {
    if (graphOpen) { confirmRef.current?.onCancel(); setSelected(name) }
    else if (confirmOpen) pick(el, name)
    else setSelected(name)
  }

  /** Shared row pointer wiring — the three render shapes (tree leaf, flat
   * worktree row, search hit) bind ONE behavior set: hover tooltip gating,
   * click-select (with confirm-flyout re-anchor while it is open), and the
   * RIGHT-CLICK row menu. Execution lives on two channels: Enter (the
   * keyboard path, see the document keydown handler) and the context menu
   * (the mouse path — 检出/跳转 funnel through the same `pick` the removed
   * double-click used). The context menu only replaces the browser's native
   * one over rows (headers, toolbar, and the search field keep it) and
   * neither selects nor picks on open, so it adds a surface, never a second
   * semantics. No shift-guard arming: the menu moves nothing. */
  const rowEvents = (name: string): React.HTMLAttributes<HTMLButtonElement> => ({
    onClick: () => { if (guardActive()) return; rowClick(buttonOf(name), name) },
    onMouseEnter: (event) => { gateTooltip(event.currentTarget, name) },
    onMouseLeave: (event) => { clearTooltip(event.currentTarget) },
  })

  /** Wrap every case-insensitive occurrence of `needle` in `text` with the
   * search-mark span (IDEA-style hit highlight). */
  const renderLabel = (text: string): React.ReactNode => {
    if (needle === '') return text
    const out: React.ReactNode[] = []
    let rest = text
    let key = 0
    for (;;) {
      const idx = rest.toLowerCase().indexOf(needle)
      if (idx === -1) { out.push(rest); break }
      if (idx > 0) out.push(rest.slice(0, idx))
      out.push(<span key={key} className={css.menuSearchMark}>{rest.slice(idx, idx + needle.length)}</span>)
      key += 1
      rest = rest.slice(idx + needle.length)
    }
    return out
  }

  /** One top-level group header (local/remote branches): the folder-header
   * posture with its own open flag — toggling flips the flag, never a key
   * in the expanded path set. `menuGroupTop` lifts the tone above the
   * folder headers (see the CSS note). In the search view (onToggle
   * absent) it renders inert: the matched subtrees below are force-open
   * anyway. */
  const renderGroupHeader = (label: string, count: number, open: boolean, onToggle?: () => void): React.ReactNode => {
    const cls = `${css.menuGroup} ${css.menuGroupTop}`
    return (
      onToggle === undefined
        ? (
          <div className={cls} role="presentation" style={{ paddingLeft: 8 }}>
            <IconChevronDownOutlineRegular size={12} className={css.menuGroupChevron} />
            <span className={css.menuGroupLabel}>{label}</span>
            <span className={css.menuGroupCount}>({count})</span>
          </div>
        )
        : (
          <button
            type="button"
            className={cls}
            aria-expanded={open}
            onClick={() => {
              if (guardActive()) return
              onToggle()
              armShiftGuard()
            }}
          >
            <IconChevronRightOutlineRegular
              size={12}
              className={open ? `${css.menuGroupChevron} ${css.menuGroupChevronOpen}` : css.menuGroupChevron}
            />
            <span className={css.menuGroupLabel}>{label}</span>
            <span className={css.menuGroupCount}>({count})</span>
          </button>
        )
    )
  }

  /**
   * One tree group-header row: its own segment (a compressed chain's
   * walked segments join the label), a count badge, and a chevron that
   * turns for expansion. Clicking toggles. One color throughout — the
   * folder path is not color-distinguished from the name. `prefix` scopes
   * the expanded-key space to the owning group (see groupKey) and keeps
   * React keys unique across the two trees.
   */
  const renderHeader = (node: TreeNode, label: string, depth: number, prefix: string): React.ReactNode => {
    const isOpen = expanded.has(`${prefix}${node.path}`)
    return (
      <button
        key={`${prefix}group:${node.path}`}
        type="button"
        className={css.menuGroup}
        data-group={node.path}
        style={{ paddingLeft: 8 + depth * 12 }}
        aria-expanded={isOpen}
        onClick={() => {
          if (guardActive()) return
          toggle(`${prefix}${node.path}`)
          armShiftGuard()
        }}
      >
        <IconChevronRightOutlineRegular
          size={12}
          className={isOpen ? `${css.menuGroupChevron} ${css.menuGroupChevronOpen}` : css.menuGroupChevron}
        />
        <span className={css.menuGroupLabel}>{label}</span>
        <span className={css.menuGroupCount}>({node.total})</span>
      </button>
    )
  }

  /** One tree leaf row: under an expanded folder it shows only its own
   * segment (indentation carries the hierarchy — no repeated full path);
   * a compressed linear chain keeps its walked segments in the label so
   * the context survives without a pointless one-entry folder. The
   * data-branch key stays the group-local DISPLAY name — unique across
   * all groups (a remote display name can never equal a local row; a
   * worktree row's branch has left the local group) — which is what the
   * buttonOf/commitFirst/center lookups rely on. */
  /** Trailing `···` button on every actionable row: opens/toggles the same
   * context menu anchored to the button, giving touch and non-right-click
   * users full access to every verb without adding a second semantics. */
  /** Canonical favorite key for a row display name: full `<remote>/<branch>` for remote rows, local name otherwise. */
  const favoriteKeyFor = (row: BranchRow | null, displayName: string): string =>
    row?.kind === 'remote' ? (grouped.remoteNameMap.get(displayName) ?? displayName) : displayName

  /** Ordered visible favorite rows present in this menu snapshot (deduped by canonical key). */
  const favoriteEntries = (() => {
    if (favoriteKeys.length === 0) return [] as Array<{ row: BranchRow; displayName: string; actionKey: string }>
    const byKey = new Map<string, { row: BranchRow; displayName: string; actionKey: string }>()
    for (const row of grouped.localRows) {
      byKey.set(row.name, { row, displayName: row.name, actionKey: row.name })
    }
    for (const row of pickableWorktreeRows) {
      byKey.set(row.name, { row, displayName: row.name, actionKey: row.name })
    }
    for (const row of grouped.remoteDisplayRows) {
      const actionKey = grouped.remoteNameMap.get(row.name) ?? row.name
      byKey.set(actionKey, { row, displayName: row.name, actionKey })
    }
    const list: Array<{ row: BranchRow; displayName: string; actionKey: string }> = []
    for (const key of favoriteKeys) {
      const found = byKey.get(key)
      if (found !== undefined) list.push(found)
    }
    return list
  })()

  /** Trailing star button on every branch row (sibling to the menuitem button). */
  const renderStarButton = (row: BranchRow | null, displayName: string): React.ReactNode => {
    const actionKey = favoriteKeyFor(row, displayName)
    const starred = favoriteKeySet.has(actionKey)
    const aria = starred ? t('favoriteRemoveAria') : t('favoriteAddAria')
    return (
      <button
        type="button"
        tabIndex={-1}
        className={starred ? `${css.menuRowStar} ${css.menuRowStarActive}` : css.menuRowStar}
        data-branch-star={actionKey}
        aria-label={aria}
        title={aria}
        aria-pressed={starred}
        onClick={(event) => {
          event.stopPropagation()
          if (guardActive()) return
          toggleFavoriteBranch(favoriteScope, actionKey)
        }}
      >
        <StarGlyph filled={starred} size={13} />
      </button>
    )
  }

  const renderMoreButton = (row: BranchRow | null, name: string): React.ReactNode => (
    <button
      type="button"
      tabIndex={-1}
      className={css.menuRowMore}
      data-branch-more={name}
      aria-label={t('rowMoreActions')}
      title={t('rowMoreActions')}
      aria-haspopup="menu"
      aria-expanded={ctx?.name === name}
      onClick={(event) => {
        event.stopPropagation()
        if (guardActive()) return
        if (ctx?.name === name) {
          setCtx(null)
          return
        }
        setSelected(name)
        const rect = event.currentTarget.getBoundingClientRect()
        setCtx({ row, name, x: rect.right + 4, y: rect.top })
      }}
    >
      <MoreGlyph />
    </button>
  )

  const renderLeaf = (node: TreeNode, label: string, depth: number, prefix: string): React.ReactNode => (
    <div
      key={`${prefix}${node.path}`}
      className={rowClass(node.path)}
      onContextMenu={(event) => {
        event.preventDefault()
        setCtx({ row: node.leaf, name: node.path, x: event.clientX, y: event.clientY })
      }}
    >
      <button
        type="button"
        role="menuitem"
        data-branch={node.path}
        data-kind={node.leaf?.kind}
        className={css.menuRowButton}
        style={{ paddingLeft: 8 + depth * 12 + LEAF_CHEVRON_SLOT }}
        {...rowEvents(node.path)}
      >
        <span className={css.menuRowLabel}>{label}</span>
        {renderArrows(node.leaf)}
        {node.path === currentBranch && <IconCheckOutlineRegular size={14} />}
      </button>
      {renderStarButton(node.leaf, node.path)}
      {renderMoreButton(node.leaf, node.path)}
    </div>
  )

  const renderFavoriteLeaf = (entry: { row: BranchRow; displayName: string; actionKey: string }): React.ReactNode => {
    const { row, displayName, actionKey } = entry
    const shownLabel = row.kind === 'remote' ? actionKey : displayName
    const running = row.kind === 'worktree' && row.path !== undefined && worktreeRemovalBlocked(row.path)
    return (
      <div
        key={`fav:${actionKey}`}
        data-favorite-row="true"
        className={rowClass(displayName)}
        onContextMenu={(event) => {
          event.preventDefault()
          setCtx({ row, name: displayName, x: event.clientX, y: event.clientY })
        }}
      >
        <button
          type="button"
          role="menuitem"
          data-branch={displayName}
          data-kind={row.kind}
          data-favorite-branch={actionKey}
          className={css.menuRowButton}
          title={row.path}
          style={{ paddingLeft: 8 + 12 + LEAF_CHEVRON_SLOT }}
          {...rowEvents(displayName)}
        >
          {running && (
            <span
              className={css.menuRowRunningDot}
              data-worktree-running="true"
              title={t('manager.runningBadge')}
              aria-label={t('manager.runningBadge')}
            />
          )}
          <span className={css.menuRowLabel}>{renderLabel(shownLabel)}</span>
          {renderArrows(row)}
          {displayName === currentBranch && <IconCheckOutlineRegular size={14} />}
        </button>
        {renderStarButton(row, displayName)}
        {renderMoreButton(row, displayName)}
      </div>
    )
  }

  /** One flat worktree row: a direct hop target, one per linked worktree
   * — no tree (worktree names rarely fork, and the group is a launcher,
   * not a taxonomy), no confirm (the row menu's 跳到此工作树 IS the hop;
   * the owner picks it up through onSelect). The native title carries the
   * worktree DIRECTORY — the fact a branch row cannot show. The row the
   * session currently lives in keeps the trailing check + HEAD tint: it is
   * the "you are here" mark the local group no longer holds (its branch
   * was filed into THIS group). */
  const renderFlatLeaf = (row: BranchRow, prefix: string): React.ReactNode => {
    const running = row.kind === 'worktree' && row.path !== undefined && worktreeRemovalBlocked(row.path)
    return (
      <div
        key={`${prefix}${row.name}`}
        className={rowClass(row.name)}
        onContextMenu={(event) => {
          event.preventDefault()
          setCtx({ row, name: row.name, x: event.clientX, y: event.clientY })
        }}
      >
        <button
          type="button"
          role="menuitem"
          data-branch={row.name}
          data-kind={row.kind}
          className={css.menuRowButton}
          title={row.path}
          style={{ paddingLeft: 8 + 12 + LEAF_CHEVRON_SLOT }}
          {...rowEvents(row.name)}
        >
          {running && (
            <span
              className={css.menuRowRunningDot}
              data-worktree-running="true"
              title={t('manager.runningBadge')}
              aria-label={t('manager.runningBadge')}
            />
          )}
          <span className={css.menuRowLabel}>{row.name}</span>
          {renderArrows(row)}
          {row.name === currentBranch && <IconCheckOutlineRegular size={14} />}
        </button>
        {renderStarButton(row, row.name)}
        {renderMoreButton(row, row.name)}
      </div>
    )
  }

  /** Recursive tree renderer. Linear chains — nodes that are neither a
   * branch nor a real fork — compress into the next row's label, so
   * `feature/优化` stays a single flat row instead of a pointless one-entry
   * folder, while a real fork (`a/deep/tree` holding leaf1+leaf2) gets a
   * header whose children show only their own segments. */
  const renderTree = (nodes: TreeNode[], depth: number, prefix: string): React.ReactNode[] => {
    const out: React.ReactNode[] = []
    for (const node of nodes) {
      let cur = node
      const parts: string[] = []
      while (cur.leaf === null && cur.children.length === 1) {
        const next = cur.children[0]
        if (next === undefined) break
        parts.push(cur.segment)
        cur = next
      }
      const label = parts.length === 0 ? cur.segment : `${parts.join('/')}/${cur.segment}`
      if (cur.leaf !== null) {
        out.push(renderLeaf(cur, label, depth, prefix))
        // A branch that is also a folder path (`feature` next to
        // `feature/x`): keep the pickable row and fold the children under
        // a second, toggle-only header of the same name (rare coexistence).
        if (cur.children.length > 0) {
          out.push(renderHeader(cur, label, depth, prefix))
          if (expanded.has(`${prefix}${cur.path}`)) out.push(...renderTree(cur.children, depth + 1, prefix))
        }
      } else {
        out.push(renderHeader(cur, label, depth, prefix))
        if (expanded.has(`${prefix}${cur.path}`)) out.push(...renderTree(cur.children, depth + 1, prefix))
      }
    }
    return out
  }

  /** Single-pass bottom-up search tree render: keeps matching leaves and their
   * ancestor folders while computing exact match counts in O(N). */
  const renderSearchTree = (nodes: TreeNode[], depth: number, prefix: string): { items: React.ReactNode[]; count: number } => {
    const items: React.ReactNode[] = []
    let count = 0
    for (const node of nodes) {
      const leafHit = node.leaf !== null && node.leaf.name.toLowerCase().includes(needle)
      const childResult = node.children.length > 0
        ? renderSearchTree(node.children, depth + 1, prefix)
        : { items: [], count: 0 }
      if (leafHit) {
        count += 1
        items.push(
          <div
            key={`${prefix}${node.path}`}
            className={rowClass(node.path)}
            onContextMenu={(event) => {
              event.preventDefault()
              setCtx({ row: node.leaf, name: node.path, x: event.clientX, y: event.clientY })
            }}
          >
            <button
              type="button"
              role="menuitem"
              data-branch={node.path}
              data-kind={node.leaf?.kind}
              className={css.menuRowButton}
              style={{ paddingLeft: 8 + depth * 12 + LEAF_CHEVRON_SLOT }}
              {...rowEvents(node.path)}
            >
              <span className={css.menuRowLabel}>{renderLabel(node.segment)}</span>
              {renderArrows(node.leaf)}
              {node.path === currentBranch && <IconCheckOutlineRegular size={14} />}
            </button>
            {renderStarButton(node.leaf, node.path)}
            {renderMoreButton(node.leaf, node.path)}
          </div>,
        )
      }
      if (childResult.count > 0) {
        count += childResult.count
        items.push(
          <div
            key={`${prefix}search:${node.path}`}
            role="presentation"
            className={css.menuGroup}
            data-group={node.path}
            style={{ paddingLeft: 8 + depth * 12 }}
          >
            <IconChevronDownOutlineRegular size={12} className={css.menuGroupChevron} />
            <span className={css.menuGroupLabel}>{renderLabel(node.segment)}</span>
            <span className={css.menuGroupCount}>({childResult.count})</span>
          </div>,
        )
        items.push(...childResult.items)
      }
    }
    return { items, count }
  }

  /** The row context menu items, arranged in semantic groups separated by
   * dividers (empty groups collapse automatically):
   *   Branch row:
   *     1. Check out / New branch… (checkout toggle lives inside the flyout)
   *     2. Merge into current / Rebase current onto this (non-current branches)
   *     3. Create worktree… (blank sessions only; cutout toggle lives inside the flyout)
   *     4. Update / Push…
   *     5. Copy branch name / Send to chat
   *     6. Rename… / Delete branch (danger, always last)
   *   Worktree row:
   *     1. Go to this worktree
   *     2. Update / Push…
   *     3. Copy path / Send to chat
   *     4. Merge into current & clean up / Remove worktree (danger, always last) */
  type CtxMenuItem = { id: string; label: string; icon: React.ReactNode; disabled?: boolean; danger?: boolean; title?: string; run: () => void }
  const ctxGroups: CtxMenuItem[][] = []
  if (ctx !== null) {
    const { row, name, x, y } = ctx
    const isWorktree = row?.kind === 'worktree'
    const executable = name !== currentBranch
    const markPoint = (): void => { ctxPointRef.current = { x, y } }
    const syncVerbs = row === null ? [] : syncActions(row, currentBranch)
    const buildSyncGroup = (): CtxMenuItem[] => {
      const group: CtxMenuItem[] = []
      if (syncVerbs.includes('update')) {
        group.push({
          id: 'update',
          label: t('menuUpdate'),
          icon: <FetchGlyph size={14} dashed={false} />,
          run: () => { setCtx(null); onUpdate() },
        })
      }
      if (syncVerbs.includes('push')) {
        group.push({
          id: 'push',
          label: t('ctxPush'),
          icon: <IconRightUpOutlineRegular size={14} />,
          run: () => {
            confirmRef.current?.onCancel()
            setCreating(false)
            setRenaming(null)
            setCtx(null)
            onPush(name)
          },
        })
      }
      return group
    }
    const openCreate = (checkout: boolean): void => {
      confirmRef.current?.onCancel()
      setRenaming(null)
      markPoint()
      setCtx(null)
      setDraft('')
      setCreateBase(remoteNameMapRef.current.get(name) ?? name)
      setCreateCheckout(checkout)
      setCreating(true)
    }
    if (isWorktree) {
      const primaryGroup: CtxMenuItem[] = []
      if (executable) {
        primaryGroup.push({
          id: 'hop',
          label: t('ctxHop'),
          icon: <IconRightUpOutlineRegular size={14} />,
          run: () => {
            markPoint()
            setCtx(null)
            setSelected(name)
            pick(buttonOf(name), name, true)
          },
        })
      }
      const syncGroup = buildSyncGroup()
      const favKey = favoriteKeyFor(row, name)
      const isFav = favoriteKeySet.has(favKey)
      const utilityGroup: CtxMenuItem[] = [
        {
          id: 'favorite',
          label: isFav ? t('ctxUnfavorite') : t('ctxFavorite'),
          icon: <StarGlyph filled={isFav} size={14} />,
          run: () => {
            setCtx(null)
            toggleFavoriteBranch(favoriteScope, favKey)
          },
        },
        {
          id: 'copy',
          label: t('ctxCopyPath'),
          icon: <IconCopyOutlineRegular size={14} />,
          run: () => {
            setCtx(null)
            const text = row?.path !== undefined ? row.path : name
            void writeClipboard(text).then((ok) => {
              if (!ok) return
              if (hasGlobalToastHost()) emitToast(t('hover.copied'), 'success')
              else setCopiedSeq(Date.now())
            })
          },
        },
        {
          id: 'send-to-chat',
          label: t('ctxSendToChat'),
          icon: <ChatSendGlyph size={14} />,
          run: () => {
            setCtx(null)
            void sendReferenceToChat(formatBranchChatRef(name)).then((outcome) => {
              if (outcome === 'inserted') emitToast(t('sentToChat'), 'success')
              else if (outcome === 'copied') emitToast(t('copiedRefForChat'), 'success')
            })
          },
        },
      ]
      const maintenanceGroup: CtxMenuItem[] = []
      if (row?.path !== undefined && row.mainWorktree !== true) {
        const blocked = worktreeRemovalBlocked(row.path)
        if (!inWorktree && onMergeCleanup !== undefined) {
          maintenanceGroup.push({
            id: 'merge-cleanup',
            label: t('ctxMergeCleanup'),
            icon: <IconBranchOutlineRegular size={14} />,
            ...blocked ? { disabled: true, title: t('manager.running') } : {},
            run: () => {
              confirmRef.current?.onCancel()
              markPoint()
              setCtx(null)
              stagePending(buttonOf(name), name)
              onMergeCleanup(row.path ?? '', name)
            },
          })
        }
        maintenanceGroup.push({
          id: 'remove-worktree',
          label: t('worktreeRemove.menu'),
          icon: <IconTrashOutlineRegular size={14} />,
          danger: true,
          ...blocked ? { disabled: true, title: t('manager.running') } : {},
          run: () => {
            confirmRef.current?.onCancel()
            markPoint()
            setCtx(null)
            stagePending(buttonOf(name), name)
            onRemoveWorktree(row.path ?? '', name)
          },
        })
      }
      ctxGroups.push(primaryGroup, syncGroup, utilityGroup, maintenanceGroup)
    } else {
      const primaryGroup: CtxMenuItem[] = []
      if (executable) {
        primaryGroup.push({
          id: 'checkout',
          label: t('ctxCheckout'),
          icon: <IconBranchOutlineRegular size={14} />,
          run: () => {
            markPoint()
            setCtx(null)
            setSelected(name)
            pick(buttonOf(name), name, true)
          },
        })
      }
      if (canCreate) {
        primaryGroup.push({
          id: 'create',
          label: t('ctxCreate'),
          icon: <IconPlusOutlineRegular size={14} />,
          run: () => { openCreate(true) },
        })
      }
      const integrateGroup: CtxMenuItem[] = []
      if (executable && canCreate && onIntegrate !== undefined && currentBranch !== '' && currentBranch !== 'HEAD') {
        const targetRef = remoteNameMapRef.current.get(name) ?? name
        integrateGroup.push(
          {
            id: 'merge-into-current',
            label: t('ctxMergeIntoCurrent'),
            title: t('ctxMergeIntoCurrentTitle', { target: targetRef, current: currentBranch }),
            icon: <MergeGlyph size={14} />,
            run: () => {
              confirmRef.current?.onCancel()
              setCreating(false)
              setRenaming(null)
              setCtx(null)
              onIntegrate(targetRef, 'merge')
            },
          },
          {
            id: 'rebase-onto-branch',
            label: t('ctxRebaseOntoBranch'),
            title: t('ctxRebaseOntoBranchTitle', { current: currentBranch, target: targetRef }),
            icon: <RebaseGlyph size={14} />,
            run: () => {
              confirmRef.current?.onCancel()
              setCreating(false)
              setRenaming(null)
              setCtx(null)
              onIntegrate(targetRef, 'rebase')
            },
          },
        )
      }
      const worktreeGroup: CtxMenuItem[] = []
      if (canWorktree) {
        worktreeGroup.push({
          id: 'worktree',
          label: t('ctxWorktree'),
          icon: <IconProjectAddOutlineRegular size={14} />,
          run: () => {
            markPoint()
            setCtx(null)
            setSelected(name)
            stagePending(buttonOf(name), name)
            if (name === currentBranch) onCutWorktree(name)
            else onWorktree(name)
          },
        })
      }
      const syncGroup = buildSyncGroup()
      const favKey = favoriteKeyFor(row, name)
      const isFav = favoriteKeySet.has(favKey)
      const utilityGroup: CtxMenuItem[] = [
        {
          id: 'favorite',
          label: isFav ? t('ctxUnfavorite') : t('ctxFavorite'),
          icon: <StarGlyph filled={isFav} size={14} />,
          run: () => {
            setCtx(null)
            toggleFavoriteBranch(favoriteScope, favKey)
          },
        },
        {
          id: 'copy',
          label: t('ctxCopyName'),
          icon: <IconCopyOutlineRegular size={14} />,
          run: () => {
            setCtx(null)
            void writeClipboard(name).then((ok) => {
              if (!ok) return
              if (hasGlobalToastHost()) emitToast(t('hover.copied'), 'success')
              else setCopiedSeq(Date.now())
            })
          },
        },
        {
          id: 'send-to-chat',
          label: t('ctxSendToChat'),
          icon: <ChatSendGlyph size={14} />,
          run: () => {
            setCtx(null)
            void sendReferenceToChat(formatBranchChatRef(name)).then((outcome) => {
              if (outcome === 'inserted') emitToast(t('sentToChat'), 'success')
              else if (outcome === 'copied') emitToast(t('copiedRefForChat'), 'success')
            })
          },
        },
      ]
      const maintenanceGroup: CtxMenuItem[] = []
      if (canCreate && row?.kind !== 'remote') {
        maintenanceGroup.push({
          id: 'rename',
          label: t('ctxRename'),
          icon: <IconEditOutlineRegular size={14} />,
          run: () => {
            confirmRef.current?.onCancel()
            markPoint()
            setCtx(null)
            setCreating(false)
            setDraft('')
            setCreateBase(undefined)
            setCreateCheckout(false)
            setRenaming({ name, draft: name })
          },
        })
        if (name !== currentBranch) {
          maintenanceGroup.push({
            id: 'delete',
            label: t('ctxDelete'),
            icon: <IconTrashOutlineRegular size={14} />,
            danger: true,
            run: () => {
              confirmRef.current?.onCancel()
              markPoint()
              setCtx(null)
              stagePending(buttonOf(name), name)
              onDelete(name)
            },
          })
        }
      }
      if (canCreate && row?.kind === 'remote' && onDeleteRemote !== undefined) {
        const remoteFullName = remoteNameMapRef.current.get(name) ?? name
        maintenanceGroup.push({
          id: 'delete-remote',
          label: t('ctxDeleteRemote'),
          icon: <IconTrashOutlineRegular size={14} />,
          danger: true,
          run: () => {
            confirmRef.current?.onCancel()
            markPoint()
            setCtx(null)
            stagePending(buttonOf(name), name)
            onDeleteRemote(remoteFullName)
          },
        })
      }
      ctxGroups.push(primaryGroup, integrateGroup, worktreeGroup, syncGroup, utilityGroup, maintenanceGroup)
    }
  }
  const visibleCtxGroups = ctxGroups.filter(group => group.length > 0)

  /** The create flyout's ask line. The base branch is the whole difference
   * between "new branch" and "new branch from THAT row" — the row that was
   * right-clicked is no longer visible once the menu is replaced by this
   * flyout (and near a viewport edge the menu had already detached from
   * it), so the ask has to carry it. No base = the toolbar-era in-place
   * create, which has nothing to name. */
  const createBaseLabel = createBase === undefined
    ? ''
    : /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(createBase)
      ? createBase.slice(0, 7)
      : displayNameOf(createBase)
  const createAsk = createBase === undefined
    ? t('createFlyAsk')
    : t('createFlyAskFrom', { branch: createBaseLabel })

  /**
   * Arrow/Enter/Home/End inside the row menu. Items are read from the DOM
   * rather than from `ctxItems` so the focused item IS the source of truth
   * (no index state to drift). Wrapping at both ends: a six-item transient
   * is faster to cycle than to aim at. Escape is NOT handled here — the
   * document listener already unwinds the menu first, and its ordering
   * against the flyouts belongs in one place.
   */
  const ctxKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const key = event.key
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End' && key !== 'Enter') return
    const items = [...(ctxCardRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not([disabled])') ?? [])]
    if (items.length === 0) return
    if (key === 'Enter') {
      // Let the button's own click handling run: preventing it here would
      // swallow the activation the user just asked for.
      return
    }
    event.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = key === 'Home'
      ? 0
      : key === 'End'
        ? items.length - 1
        : key === 'ArrowDown'
          ? (at + 1) % items.length
          : (at <= 0 ? items.length - 1 : at - 1)
    items[next]?.focus()
  }

  return (
    <>
      {createPortal(
        <div
          ref={cardRef}
          className={`${css.menuCard} ${graphOpen ? css.menuCardGraph : ''}`}
          style={{ left: pos.left, bottom: pos.bottom, width: graphOpen ? pos.width : undefined, height: graphOpen ? pos.height : undefined, maxHeight: graphOpen ? pos.height : `max(0px, min(420px, 60vh, calc(100dvh - ${pos.bottom + MARGIN}px)))` }}
          role={graphOpen ? 'dialog' : 'menu'}
          aria-label={t('menuBranches')}
        >
          <div className={css.menuToolbar} role="toolbar" aria-label={t('menuBranches')}>
            <button type="button" className={`${css.menuToolButton} ${graphOpen ? css.menuToolActive : ''}`}
              title={t(graphOpen ? 'graphToggleClose' : 'graphToggleOpen')} aria-label={t(graphOpen ? 'graphToggleClose' : 'graphToggleOpen')} aria-pressed={graphOpen}
              onClick={() => {
                confirmRef.current?.onCancel(); setCreating(false); setRenaming(null); setCtx(null)
                changeGraphOpen(!graphOpen)
              }}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <path d="M4 4v8M12 4v2c0 3-8 1-8 5" /><circle cx="4" cy="3" r="1.8" /><circle cx="4" cy="13" r="1.8" /><circle cx="12" cy="3" r="1.8" />
              </svg>
            </button>
            {/* The toolbar's old plus (create from current) is GONE — branch
              * writing lives in the row context menu (新建 / 新建并检出 /
              * 重命名 / 删除), where the target branch is the row under the
              * cursor. The strip keeps the read-only tools: locate, update,
              * fetch, expand/collapse. */}
            <button
              type="button"
              className={css.menuToolButton}
              title={t('menuLocate')}
              aria-label={t('menuLocate')}
              onClick={locateCurrent}
            >
              <IconGoalOutlineRegular size={16} />
            </button>
            <button
              type="button"
              className={updateBusy ? `${css.menuToolButton} ${css.menuToolButtonRunning}` : css.menuToolButton}
              title={t('menuUpdate')}
              aria-label={t('menuUpdate')}
              disabled={busy || fetchBusy}
              onClick={() => {
                // A staged confirm must not ride out the update: while it
                // runs, busy would flip its labels into progress text for
                // an action nobody is running.
                confirmRef.current?.onCancel()
                onUpdate()
              }}
            >
              <FetchGlyph dashed={false} />
            </button>
            <button
              type="button"
              className={fetchBusy ? `${css.menuToolButton} ${css.menuToolButtonRunning}` : css.menuToolButton}
              title={t('menuFetch')}
              aria-label={t('menuFetch')}
              disabled={busy || updateBusy}
              onClick={() => {
                // A staged confirm must not ride out the sync: while the
                // fetch runs, busy would flip its labels into progress text
                // for an action nobody is running.
                confirmRef.current?.onCancel()
                onFetch()
              }}
            >
              <FetchGlyph />
            </button>
            {onCheckoutPr !== undefined && (
              <button
                type="button"
                className={css.menuToolButton}
                title={t('menuCheckoutPr')}
                aria-label={t('menuCheckoutPr')}
                disabled={busy}
                onClick={() => {
                  confirmRef.current?.onCancel()
                  setCreating(false)
                  setRenaming(null)
                  setCtx(null)
                  onCheckoutPr()
                }}
              >
                <PrCheckoutGlyph size={15} />
              </button>
            )}
            <button
              type="button"
              className={css.menuToolButton}
              title={allExpanded ? t('menuCollapseAll') : t('menuExpandAll')}
              aria-label={allExpanded ? t('menuCollapseAll') : t('menuExpandAll')}
              // The group headers fold too, so the tool stays live whenever
              // any row exists — folders alone no longer gate it. The
              // search view is the one exception: it renders a flat,
              // force-expanded list with no folders to fold, so the button
              // would toggle state nobody can see (and then surprise the
              // user with it once the query clears).
              disabled={rows.length === 0 || needle !== '' || (graphOpen && branchesHidden)}
              onClick={toggleAll}
            >
              {allExpanded ? <IconChevronUpOutlineRegular size={14} /> : <IconChevronDownOutlineRegular size={14} />}
            </button>
          </div>
          <div className={`${css.menuMain} ${graphOpen && branchesHidden ? css.menuMainHidden : ''}`}>
            <div className={css.menuHeading}>{t('menuBranches')}</div>
            {sandboxGitWriteRestricted && !sandboxNoticeDismissed && (
              <div className={css.menuSandboxNotice} role="status" data-sandbox-notice>
                <span className={css.menuSandboxNoticeText}>{t('sandboxWinWorktreeNotice')}</span>
                <button
                  type="button"
                  className={css.menuSandboxNoticeClose}
                  title={t('sandboxWinWorktreeNoticeDismiss')}
                  aria-label={t('sandboxWinWorktreeNoticeDismiss')}
                  onClick={() => {
                    dismissSandboxNotice()
                  }}
                >
                  ×
                </button>
              </div>
            )}
            <div className={css.menuRows} role="presentation" ref={holdRowsCenter}>
              {needle === '' ? (
                <>
                  {favoriteEntries.length > 0 && (
                    <>
                      {renderGroupHeader(t('menuFavorites'), favoriteEntries.length, favoritesGroupOpen,
                        () => setFavoritesGroupOpen(value => !value))}
                      {favoritesGroupOpen && favoriteEntries.map(renderFavoriteLeaf)}
                    </>
                  )}
                  {grouped.localRows.length > 0 && renderGroupHeader(t('menuLocalBranches'), grouped.localRows.length, localGroupOpen,
                    () => setLocalGroupOpen(value => !value))}
                  {localGroupOpen && renderTree(localTree, 1, 'local:')}
                  {pickableWorktreeRows.length > 0 && (
                    <>
                      {renderGroupHeader(t('menuWorktrees'), pickableWorktreeRows.length, worktreeGroupOpen,
                        () => setWorktreeGroupOpen(value => !value))}
                      {worktreeGroupOpen && pickableWorktreeRows.map(row => renderFlatLeaf(row, 'worktree:'))}
                    </>
                  )}
                  {grouped.remoteDisplayRows.length > 0 && (
                    <>
                      {renderGroupHeader(t('menuRemoteBranches'), grouped.remoteDisplayRows.length, remoteGroupOpen,
                        () => setRemoteGroupOpen(value => !value))}
                      {remoteGroupOpen && renderTree(remoteTree, 1, 'remote:')}
                    </>
                  )}
                </>
              ) : (() => {
                const favoriteMatches = favoriteEntries.filter(entry =>
                  entry.displayName.toLowerCase().includes(needle)
                  || entry.actionKey.toLowerCase().includes(needle),
                )
                const localSearch = renderSearchTree(localTree, 1, 'local:')
                const worktreeMatches = pickableWorktreeRows.filter(row => row.name.toLowerCase().includes(needle))
                const remoteSearch = renderSearchTree(remoteTree, 1, 'remote:')
                return (
                  <>
                    {favoriteMatches.length > 0 && (
                      <>
                        {renderGroupHeader(t('menuFavorites'), favoriteMatches.length, true)}
                        {favoriteMatches.map(renderFavoriteLeaf)}
                      </>
                    )}
                    {localSearch.count > 0 && (
                      <>
                        {renderGroupHeader(t('menuLocalBranches'), localSearch.count, true)}
                        {localSearch.items}
                      </>
                    )}
                    {worktreeMatches.length > 0 && (
                      <>
                        {renderGroupHeader(t('menuWorktrees'), worktreeMatches.length, true)}
                        {worktreeMatches.map(row => renderFlatLeaf(row, 'worktree:'))}
                      </>
                    )}
                    {remoteSearch.count > 0 && (
                      <>
                        {renderGroupHeader(t('menuRemoteBranches'), remoteSearch.count, true)}
                        {remoteSearch.items}
                      </>
                    )}
                  </>
                )
              })()}
              {/* Two distinct empties: a filter that matched nothing
                * ("no MATCHES") versus a menu with no rows at all — a
                * detached HEAD's started worktree session, or a freshly
                * initialized 0-commit repo (unborn HEAD) which offers an
                * explicit empty initial commit guide. */}
              {visible.length === 0 && (
                isEmptyRepo && needle === '' ? (
                  <div className={css.menuEmptyRepo} role="status" data-empty-repo-guide>
                    <p className={css.menuEmptyRepoText}>{t('emptyRepoMenuGuide')}</p>
                    {onInitialCommit !== undefined && (
                      confirmInitCommit ? (
                        <div className={css.menuEmptyRepoConfirm}>
                          <p className={css.menuEmptyRepoNote}>{t('emptyRepoInitConfirmNote')}</p>
                          <div className={css.menuEmptyRepoActions}>
                            <button
                              type="button"
                              className={css.menuEmptyRepoCancelBtn}
                              disabled={busy}
                              onClick={() => {
                                setConfirmInitCommit(false)
                                setInitCommitError(null)
                              }}
                            >
                              {t('actionCancel')}
                            </button>
                            <button
                              type="button"
                              className={css.menuEmptyRepoConfirmBtn}
                              disabled={busy}
                              onClick={() => {
                                setInitCommitError(null)
                                void onInitialCommit().then((err) => {
                                  if (err !== undefined) {
                                    setInitCommitError(err)
                                    return
                                  }
                                  setConfirmInitCommit(false)
                                })
                              }}
                            >
                              {busy ? t('emptyRepoInitBusy') : t('emptyRepoInitConfirmBtn')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={css.menuEmptyRepoTriggerBtn}
                          disabled={busy}
                          onClick={() => {
                            setInitCommitError(null)
                            setConfirmInitCommit(true)
                          }}
                        >
                          {t('emptyRepoInitTrigger')}
                        </button>
                      )
                    )}
                    {initCommitError !== null && (
                      <p className={css.menuCreateHintBad} role="alert">{initCommitError}</p>
                    )}
                  </div>
                ) : (
                  <div className={css.menuEmpty}>{rows.length === 0 ? t('menuNoBranches') : t('menuNoMatches')}</div>
                )
              )}
            </div>
            <div className={css.menuSearchWrap}>
              <input
                ref={holdSearchFocus}
                className={css.menuSearch}
                type="text"
                value={query}
                placeholder={t('menuSearchPlaceholder')}
                aria-label={t('menuSearchPlaceholder')}
                spellCheck={false}
                onChange={event => { setQuery(event.target.value) }}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.altKey) {
                    event.preventDefault()
                    if (graphOpen) setSelected(visible[0]?.name ?? null)
                    else commitFirst()
                  }
                }}
              />
            </div>
          </div>
          {graphOpen && (
            <CommitGraph
              repoPath={repoPath}
              branchRef={debouncedBrowsing.ref}
              branchEpoch={branchEpoch}
              branchesHidden={branchesHidden}
              onToggleBranches={() => { setBranchesHidden(hidden => !hidden) }}
              branch={debouncedBrowsing.branch}
              {...(canCreate
                ? {
                    onCreateBranchFromCommit: (oid: string, point?: { x: number; y: number }) => {
                      confirmRef.current?.onCancel()
                      setRenaming(null)
                      setCtx(null)
                      ctxPointRef.current = point ?? null
                      setDraft('')
                      setCreateBase(oid)
                      setCreateCheckout(true)
                      setCreating(true)
                    },
                  }
                : {})}
              {...(canWorktree
                ? {
                    onCreateWorktreeFromCommit: (oid: string, point?: { x: number; y: number }) => {
                      confirmRef.current?.onCancel()
                      setCreating(false)
                      setRenaming(null)
                      setCtx(null)
                      ctxPointRef.current = point ?? null
                      stagePending(null, oid)
                      onCutWorktree(oid)
                    },
                  }
                : {})}
              {...(onCherryPickCommit === undefined ? {} : { onCherryPickCommit })}
              {...(onRevertCommit === undefined ? {} : { onRevertCommit })}
              {...(onResetCommit === undefined ? {} : { onResetCommit })}
              {...(onUndoCommit === undefined ? {} : { onUndoCommit })}
              {...(onCreateTag === undefined ? {} : { onCreateTag })}
              escapeRef={graphEscapeRef}
              t={t}
              onClose={onClose}
            />
          )}
        </div>,
        document.body,
      )}
      {confirm !== null && createPortal(
        <div
          ref={flyRef}
          className={css.popCard}
          style={flyPos ?? FLY_MEASURE}
          role="dialog"
          aria-label={confirm.ask}
        >
          <PopConfirmBody {...confirm} draftInputRef={flyInputRef} />
          <div className={css.popActions}>
            <button type="button" disabled={confirm.busy} onClick={confirm.onCancel}>
              {confirm.cancelLabel}
            </button>
            <button
              ref={flyConfirmRef}
              type="button"
              className={confirm.danger === true ? css.popConfirmDanger : undefined}
              disabled={confirm.busy || confirm.draftInvalid === true}
              onClick={confirm.onConfirm}
            >
              {confirm.confirmLabel}
            </button>
          </div>
        </div>,
        document.body,
      )}
      {creating && createPortal(
        <div
          ref={createFlyRef}
          className={css.popCard}
          style={createFlyPos ?? FLY_MEASURE}
          role="dialog"
          aria-label={createAsk}
        >
          <p className={css.popAsk}>{createAsk}</p>
          <input
            ref={createInputRef}
            className={css.menuCreate}
            type="text"
            value={draft}
            placeholder={t('menuNewBranchPlaceholder')}
            aria-label={t('menuNewBranchPlaceholder')}
            aria-invalid={createIssue !== null && createIssue !== 'empty'}
            spellCheck={false}
            disabled={busy}
            onChange={event => { setDraft(event.target.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commitCreate()
              }
            }}
          />
          {showCreateHint && (
            <p className={css.menuCreateHintBad} role="status">{createHint}</p>
          )}
          <div className={css.popCheckboxRow}>
            <Checkbox
              className={css.popCheckbox}
              checked={createCheckout}
              onChange={setCreateCheckout}
              disabled={busy}
              label={t('createCheckoutLabel')}
            />
          </div>
          <div className={css.popActions}>
            <button
              type="button"
              disabled={busy}
              onClick={() => { setCreating(false); setDraft('') }}
            >
              {t('actionCancel')}
            </button>
            <button
              type="button"
              disabled={!createValid || busy}
              onClick={commitCreate}
            >
              {busy ? t('createBranchBusy') : createCheckout ? t('createCheckoutConfirm') : t('createBranchConfirm')}
            </button>
          </div>
        </div>,
        document.body,
      )}
      {renaming !== null && createPortal(
        <div
          ref={renameFlyRef}
          className={css.popCard}
          style={renameFlyPos ?? FLY_MEASURE}
          role="dialog"
          aria-label={t('renameBranchTitle', { branch: renaming.name })}
        >
          <p className={css.popAsk}>{t('renameBranchTitle', { branch: renaming.name })}</p>
          <input
            ref={renameInputRef}
            className={css.menuCreate}
            type="text"
            value={renaming.draft}
            placeholder={t('menuNewBranchPlaceholder')}
            aria-label={t('menuNewBranchPlaceholder')}
            aria-invalid={renameIssue !== null && renameIssue !== 'empty'}
            spellCheck={false}
            disabled={busy}
            onChange={event => { setRenaming(current => current === null ? current : { ...current, draft: event.target.value }) }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commitRename()
              }
            }}
          />
          {showRenameHint && (
            <p className={css.menuCreateHintBad} role="status">
              {renameDuplicate ? t('menuNewBranchExists') : t('menuNewBranchBad')}
            </p>
          )}
          <div className={css.popActions}>
            <button type="button" disabled={busy} onClick={() => { setRenaming(null) }}>
              {t('actionCancel')}
            </button>
            <button type="button" disabled={!renameValid || busy} onClick={commitRename}>
              {busy ? t('renameBranchBusy') : t('actionConfirm')}
            </button>
          </div>
        </div>,
        document.body,
      )}
      {ctx !== null && createPortal(
        <div
          ref={ctxCardRef}
          className={css.ctxCard}
          style={ctxPos ?? FLY_MEASURE}
          role="menu"
          aria-label={ctx.name}
          onKeyDown={ctxKeyDown}
        >
          {/* Whose row this is. The menu is cursor-anchored and clamped to
            * the viewport, so near an edge it detaches from the row that
            * opened it — and with the double-click gone this menu is the
            * only mouse path to every verb in it. Naming the target is what
            * keeps "delete branch" from being a guess. */}
          <div className={css.ctxHeader} title={ctx.name}>{ctx.name}</div>
          {visibleCtxGroups.map((group, groupIndex) => (
            <Fragment key={group[0]?.id ?? groupIndex}>
              {groupIndex > 0 && <div className={css.ctxSep} role="separator" />}
              {group.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={item.danger === true ? `${css.ctxItem} ${css.ctxItemDanger}` : css.ctxItem}
                  disabled={busy || item.disabled}
                  title={item.title}
                  onClick={item.run}
                >
                  {item.icon}
                  <span className={css.ctxItemLabel}>{item.label}</span>
                </button>
              ))}
            </Fragment>
          ))}
        </div>,
        document.body,
      )}
      {copiedSeq !== null && <Toast key={copiedSeq} text={t('hover.copied')} onDone={() => { setCopiedSeq(null) }} />}
    </>
  )
}
