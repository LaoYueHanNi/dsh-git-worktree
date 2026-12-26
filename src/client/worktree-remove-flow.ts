/**
 * The FULL "remove a worktree" semantics, parameterized: git-side removal
 * first (with the Windows leftover-folder recovery the /remove route needs),
 * then the DSH-side follow-up — archive the directory's sessions, drop the
 * workspace registration. Every deletion entry funnels through here (the
 * sidebar's confirm dialog, the settings-page manager, the lazy auto-prune)
 * so the three surfaces cannot drift apart: git first, so a refused removal
 * leaves the workspace world untouched.
 *
 * @module git-worktree/client/worktree-remove-flow
 */

import { requestDeleteBranch } from './api.ts'

/** Outcome of attempting to delete a local branch after its worktree is gone. */
export type DeleteBranchAfterRemovalResult =
  | { readonly kind: 'deleted'; readonly oid?: string }
  | { readonly kind: 'unmerged'; readonly ahead?: number; readonly error: string }
  | { readonly kind: 'failed'; readonly error: string }

/**
 * Attempt to delete a local branch after its linked worktree has been removed.
 * Distinguishes unmerged `-d` refusals (`branch_not_merged`) so callers can
 * prompt for explicit `-D` confirmation.
 */
export async function deleteBranchAfterRemoval(
  repoRoot: string,
  branch: string,
  force = false,
): Promise<DeleteBranchAfterRemovalResult> {
  const res = await requestDeleteBranch(repoRoot, branch, force)
  if (res.ok) {
    return res.oid === undefined ? { kind: 'deleted' } : { kind: 'deleted', oid: res.oid }
  }
  if (res.code === 'branch_not_merged') {
    const ahead = typeof res.params?.ahead === 'number' ? res.params.ahead : undefined
    return {
      kind: 'unmerged',
      ...(ahead === undefined ? {} : { ahead }),
      error: res.error,
    }
  }
  return { kind: 'failed', error: res.error }
}

/** The browser-side actions the flow needs. Structural minimums so callers
 * pass their injected faces directly. */
export interface WorktreeRemoveDeps {
  /** Remove one linked worktree (git registration + folder); rejects with
   * the host error text. */
  readonly removeWorktree: (path: string, force: boolean) => Promise<void>
  /** Batch directory-existence probe; undefined = the probe itself failed.
   * Used ONLY to disambiguate a Windows half-removal (git unregistered and
   * emptied the folder, then lost the last rmdir to an OS handle). */
  readonly probeDirectories: (paths: readonly string[]) =>
    Promise<{ exists: Readonly<Record<string, boolean>> } | undefined>
  /** Archive one session of the directory's workspace. */
  readonly archiveSession: (sessionId: string) => Promise<unknown>
  /** Drop the workspace registration. */
  readonly deleteWorkspace: (workspaceId: string) => Promise<unknown>
}

/** One removal request. A target with no `workspaceId` (an orphan the
 * manager lists but no workspace account holds) stops after the git half —
 * there is nothing to archive or unregister. */
export interface WorktreeRemoveTarget {
  /** Absolute worktree directory. */
  readonly path: string
  /** Pass `--force` past uncommitted changes. The INTERACTIVE entries
   * (sidebar, manager) set this from the inspected dirty count — the confirm
   * dialog already showed it; the lazy auto-prune always passes false. */
  readonly force: boolean
  /** The workspace registration to drop after the folder is really gone. */
  readonly workspaceId?: string
  /**
   * Optional list of standalone workspace registrations pointing at this
   * worktree directory (DSH 0.4.0+ permits multiple Workspaces on one path).
   * When present and non-empty, supersedes single `workspaceId`.
   */
  readonly workspaceIds?: readonly string[]
  /** Sessions to archive between the two halves (everything visible: not
   * archived, not blank, not a subagent row — blank rows hold nothing worth
   * archiving and an Ungrouped blank stays hidden anyway, while subagent
   * rows are never the user's to manage here). */
  readonly archiveSessionIds?: readonly string[]
  /** Optional cascade local branch deletion flags (used when callers invoke
   * {@link runWorktreeRemoval}). */
  readonly deleteBranch?: boolean
  readonly repoRoot?: string
  readonly branch?: string | null
  readonly forceDeleteBranch?: boolean
}

/**
 * Execute only the DSH-side cleanup after a worktree has already been removed
 * on disk (e.g. by `/merge-cleanup`): archive associated sessions and drop the
 * standalone workspace registration without issuing another git remove.
 */
export async function cleanupWorktreeAfterRemoval(
  deps: Pick<WorktreeRemoveDeps, 'archiveSession' | 'deleteWorkspace'>,
  target: Pick<WorktreeRemoveTarget, 'workspaceId' | 'workspaceIds' | 'archiveSessionIds'>,
): Promise<void> {
  for (const sessionId of target.archiveSessionIds ?? []) {
    await deps.archiveSession(sessionId).catch((reason: unknown) => {
      console.warn('session archive rejected during worktree removal:', reason)
    })
  }
  const idsToDelete = target.workspaceIds !== undefined && target.workspaceIds.length > 0
    ? [...new Set(target.workspaceIds)]
    : (target.workspaceId === undefined ? [] : [target.workspaceId])
  for (const workspaceId of idsToDelete) {
    await deps.deleteWorkspace(workspaceId)
  }
}

/**
 * Remove one worktree completely. A refused git removal rethrows UNLESS the
 * directory is actually gone (the Windows half-removal shape: git already
 * unregistered and emptied the tree, then failed the final rmdir — the git
 * half is done, so the flow continues with the DSH half). Session archives
 * never abort the flow (a rejected archive is logged and skipped); a failed
 * workspace unregistration DOES reject — the caller's UI owns the retry.
 */
export async function removeWorktreeFully(deps: WorktreeRemoveDeps, target: WorktreeRemoveTarget): Promise<void> {
  try {
    await deps.removeWorktree(target.path, target.force)
  } catch (reason: unknown) {
    const probe = await deps.probeDirectories([target.path]).catch(() => undefined)
    if (probe?.exists[target.path] !== false) throw reason
  }
  await cleanupWorktreeAfterRemoval(deps, target)
}

/**
 * Remove a worktree completely and optionally cascade-delete its local branch.
 */
export async function runWorktreeRemoval(
  deps: WorktreeRemoveDeps,
  target: WorktreeRemoveTarget,
): Promise<{ readonly branchResult?: DeleteBranchAfterRemovalResult }> {
  await removeWorktreeFully(deps, target)
  if (
    target.deleteBranch === true
    && target.repoRoot !== undefined
    && target.repoRoot !== ''
    && target.branch !== undefined
    && target.branch !== null
    && target.branch !== ''
  ) {
    const branchResult = await deleteBranchAfterRemoval(
      target.repoRoot,
      target.branch,
      target.forceDeleteBranch === true,
    )
    return { branchResult }
  }
  return {}
}
