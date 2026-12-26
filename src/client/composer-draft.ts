/**
 * Short-lived draft carry state when a user types a prompt in a blank session
 * and then creates a worktree that navigates into a new workspace/session.
 *
 * Pure state machine + bounded DOM delivery retry so the destination composer
 * receives the draft only when it is mounted and empty, never overwrites
 * existing content, and expires stale drafts automatically.
 */

import { setComposerDraftIfEmpty } from './composer-insert.ts'
import { pathKey } from './worktree-prune.ts'

/** Default expiration window for a staged cross-session draft carry. */
export const PENDING_DRAFT_TTL_MS = 15_000

/** A staged composer draft waiting for its target workspace/session to mount. */
export interface PendingComposerDraft {
  readonly text: string
  readonly targetPath: string
  readonly targetSessionId?: string
  readonly createdAt: number
  readonly expiresAt: number
}

/** Candidate destination session/directory checked when consuming a staged draft. */
export interface DraftMatchCandidate {
  readonly sessionId?: string | undefined
  readonly cwd?: string | undefined
}

/**
 * Single-slot pending draft store with TTL pruning and session/path matching.
 * Exported as a class so unit tests can instantiate isolated instances without
 * global state leaks.
 */
export class ComposerDraftCarry {
  private pending: PendingComposerDraft | null = null

  /**
   * Stage a draft for the upcoming destination session/directory. Blank or
   * whitespace-only input clears any existing staged draft and returns null.
   */
  stage(
    text: string,
    target: { readonly targetPath: string; readonly targetSessionId?: string | undefined },
    now = Date.now(),
    ttlMs = PENDING_DRAFT_TTL_MS,
  ): PendingComposerDraft | null {
    if (text.trim() === '' || target.targetPath.trim() === '') {
      this.pending = null
      return null
    }
    const safeTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : PENDING_DRAFT_TTL_MS
    const entry: PendingComposerDraft = {
      text,
      targetPath: target.targetPath,
      ...(target.targetSessionId !== undefined && target.targetSessionId !== ''
        ? { targetSessionId: target.targetSessionId }
        : {}),
      createdAt: now,
      expiresAt: now + safeTtl,
    }
    this.pending = entry
    return entry
  }

  /** Inspect the currently staged draft, automatically clearing it if expired. */
  peek(now = Date.now()): PendingComposerDraft | null {
    if (this.pending === null) return null
    if (now >= this.pending.expiresAt) {
      this.pending = null
      return null
    }
    return this.pending
  }

  /** Whether a staged draft matches the given mounted session/directory. */
  matches(draft: PendingComposerDraft, candidate: DraftMatchCandidate): boolean {
    if (draft.targetSessionId !== undefined) {
      return candidate.sessionId !== undefined && candidate.sessionId === draft.targetSessionId
    }
    if (candidate.cwd === undefined || candidate.cwd.trim() === '') return false
    return pathKey(candidate.cwd) === pathKey(draft.targetPath)
  }

  /**
   * Consume the staged draft if unexpired and matching `candidate`.
   * A matching entry is removed immediately so it is applied at most once;
   * a non-matching unexpired entry stays staged for the actual target session.
   */
  consume(candidate: DraftMatchCandidate, now = Date.now()): PendingComposerDraft | null {
    const current = this.peek(now)
    if (current === null) return null
    if (!this.matches(current, candidate)) return null
    this.pending = null
    return current
  }

  /** Explicitly clear any staged draft. */
  clear(): void {
    this.pending = null
  }
}

/** Shared client-side singleton used across BranchChip and WorktreeActionHost. */
export const composerDraftCarry = new ComposerDraftCarry()

export interface DeliverDraftOptions {
  readonly apply?: (text: string) => 'applied' | 'preserved' | 'missing'
  readonly maxAttempts?: number
  readonly intervalMs?: number
  readonly schedule?: (fn: () => void, delayMs: number) => unknown
  readonly cancel?: (handle: unknown) => void
  readonly onSettled?: (outcome: 'applied' | 'preserved' | 'timeout') => void
}

/**
 * Deliver a carried draft into the mounted destination composer once the
 * element becomes available and is still empty. Stops immediately on
 * `'applied'`, `'preserved'` (never overwrites), cancellation, or retry cap.
 * Returns a disposer function that cancels any pending retry timer.
 */
export function deliverPendingDraftToComposer(
  text: string,
  options: DeliverDraftOptions = {},
): () => void {
  if (text.trim() === '') {
    options.onSettled?.('preserved')
    return () => {}
  }
  const apply = options.apply ?? setComposerDraftIfEmpty
  const maxAttempts = Math.max(1, options.maxAttempts ?? 25)
  const intervalMs = Math.max(0, options.intervalMs ?? 60)
  const schedule = options.schedule ?? ((fn: () => void, delayMs: number) => setTimeout(fn, delayMs))
  const cancel = options.cancel ?? ((handle: unknown) => { clearTimeout(handle as ReturnType<typeof setTimeout>) })

  let disposed = false
  let attempts = 0
  let timer: unknown

  const attempt = (): void => {
    if (disposed) return
    attempts += 1
    const outcome = apply(text)
    if (outcome === 'applied' || outcome === 'preserved') {
      disposed = true
      options.onSettled?.(outcome)
      return
    }
    if (attempts >= maxAttempts) {
      disposed = true
      options.onSettled?.('timeout')
      return
    }
    timer = schedule(attempt, intervalMs)
  }

  // Defer the very first check by one tick/frame so React finishes mounting the
  // destination session's composer before we probe the DOM.
  timer = schedule(attempt, 0)

  return () => {
    disposed = true
    if (timer !== undefined) {
      cancel(timer)
      timer = undefined
    }
  }
}
