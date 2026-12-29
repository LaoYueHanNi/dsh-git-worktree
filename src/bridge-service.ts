/**
 * Headless Cordis bridge service (`ctx.gitWorktreeService`, `apiVersion: 1`) for
 * sibling plugins such as `@laoyuehanni/dsh-workspace-hub`.
 *
 * Reuses the plugin's `<repo>/.dsh/gitworktree/<sanitizedBranch>/` layout,
 * `.git/info/exclude` local ignore rule, `.worktreeinclude` file copy, pre-clean
 * inspection, and safe worktree removal without registering standalone DSH
 * Workspaces when callers pass `registerWorkspace: false`.
 */

import { realpathSync } from 'node:fs'
import { basename, dirname, join, normalize, resolve } from 'node:path'
import { runPostCreateCopy } from './copy-files.js'
import {
  addWorktree,
  addWorktreeCutout,
  appendWorktreeExclude,
  fsDirExists,
  fsExcludeSeams,
  inspectWorktree,
  isAbsoluteDir,
  listWorktrees,
  probeRepo,
  removeWorktree,
  writeWorktreeBaseBranch,
} from './git.js'
import { branchNameIssue, sanitizeBranchDir } from './normalize.js'
import { fsMkdirRecursive, fsStatDirectory, type RouteDeps } from './routes.js'
import type { UpdateInProgressOp } from './wire.js'

const PROJECT_LAYOUT_DIR = join('.dsh', 'gitworktree')

export interface GitWorktreeBridgeInspectRepoResult {
  readonly isGitRepo: boolean
  readonly currentBranch?: string
  readonly branches?: string[]
}

export interface GitWorktreeBridgeEnsureInput {
  readonly repoPath: string
  readonly branch: string
  readonly baseBranch?: string
  readonly registerWorkspace?: false
}

export interface GitWorktreeBridgeEnsureResult {
  readonly worktreePath: string
  readonly branch: string
  readonly reused: boolean
}

export interface GitWorktreeBridgeInspectWorktreeResult {
  readonly exists: boolean
  readonly uncommittedCount: number
  readonly dirty: number
  readonly aheadCount?: number
  readonly ahead?: number
  readonly branch?: string
  readonly inProgressOp?: UpdateInProgressOp
  readonly conflicted?: boolean
}

export interface GitWorktreeBridgeRemoveInput {
  readonly worktreePath: string
  readonly force?: boolean
}

export interface GitWorktreeBridgeRemoveResult {
  readonly removed: boolean
}

/**
 * Versioned headless worktree service exposed on Cordis `ctx.gitWorktreeService`.
 */
export interface GitWorktreeBridgeService {
  readonly apiVersion: 1
  inspectRepo(repoPath: string): Promise<GitWorktreeBridgeInspectRepoResult>
  ensureWorktree(input: GitWorktreeBridgeEnsureInput): Promise<GitWorktreeBridgeEnsureResult>
  inspectWorktree(worktreePath: string): Promise<GitWorktreeBridgeInspectWorktreeResult>
  removeWorktree(input: GitWorktreeBridgeRemoveInput): Promise<GitWorktreeBridgeRemoveResult>
}

function safeRealpath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/**
 * Infer the parent repository root for a missing slot living under
 * `<repo>/.dsh/gitworktree/<slot>` so stale registrations can still be pruned.
 */
function inferRepoRootFromMissingSlot(worktreePath: string): string | undefined {
  const canonical = resolve(worktreePath)
  const layoutDir = dirname(canonical)
  if (basename(layoutDir) !== 'gitworktree') return undefined
  const dshDir = dirname(layoutDir)
  if (basename(dshDir) !== '.dsh') return undefined
  return dirname(dshDir)
}

/**
 * Create the headless {@link GitWorktreeBridgeService} backed by live {@link RouteDeps}.
 * @param getDeps - lazy getter reading current volatile config & git seams.
 */
export function createGitWorktreeBridgeService(getDeps: () => RouteDeps): GitWorktreeBridgeService {
  return {
    apiVersion: 1,

    async inspectRepo(repoPath: string): Promise<GitWorktreeBridgeInspectRepoResult> {
      if (typeof repoPath !== 'string' || !isAbsoluteDir(repoPath)) {
        return { isGitRepo: false }
      }
      const deps = getDeps()
      const statDirectory = deps.statDirectory ?? fsStatDirectory
      if (!(await statDirectory(repoPath))) {
        return { isGitRepo: false }
      }
      const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
      if (facts === undefined) {
        return { isGitRepo: false }
      }
      const branches = facts.branches
        .filter(entry => entry.kind === 'local')
        .map(entry => entry.name)
      const currentBranch = facts.currentBranch !== '' && facts.currentBranch !== 'HEAD'
        ? facts.currentBranch
        : undefined
      return {
        isGitRepo: true,
        ...(currentBranch === undefined ? {} : { currentBranch }),
        branches,
      }
    },

    async ensureWorktree(input: GitWorktreeBridgeEnsureInput): Promise<GitWorktreeBridgeEnsureResult> {
      const repoPath = input.repoPath
      if (typeof repoPath !== 'string' || !isAbsoluteDir(repoPath)) {
        throw new Error('"repoPath" must be an absolute directory')
      }
      const branch = typeof input.branch === 'string' ? input.branch.trim() : ''
      if (branch === '' || branch.startsWith('-') || branchNameIssue(branch) !== null) {
        throw new Error(`Invalid worktree branch name: "${String(input.branch)}"`)
      }
      const baseBranch = typeof input.baseBranch === 'string' ? input.baseBranch.trim() : undefined
      if (baseBranch !== undefined && baseBranch !== '' && baseBranch.startsWith('-')) {
        throw new Error(`Invalid baseBranch name: "${baseBranch}"`)
      }

      const deps = getDeps()
      const dirExists = deps.dirExists ?? fsDirExists
      const mkdirRecursive = deps.mkdirRecursive ?? fsMkdirRecursive
      const facts = await probeRepo(deps.exec, repoPath, deps.dirExists)
      if (facts === undefined) {
        throw new Error(`"${repoPath}" is not inside a git repository`)
      }

      // Guard against main-worktree branch collisions: underlying `addWorktree`
      // returns any existing checkout of `branch` (including the main checkout),
      // which must never be returned as an isolated linked worktree.
      let worktrees = await listWorktrees(deps.exec, facts.repoRoot)
      const mainHolder = worktrees.find(w => w.main && w.branch === branch)
      if (mainHolder !== undefined) {
        throw new Error(
          `Branch "${branch}" is already checked out in the main worktree ("${mainHolder.path}")`,
        )
      }

      const existing = worktrees.find(w => !w.main && w.branch === branch)
      if (existing !== undefined && dirExists(existing.path)) {
        return {
          worktreePath: normalize(safeRealpath(existing.path)),
          branch,
          reused: true,
        }
      }
      if (existing !== undefined) {
        // Stale registration whose directory vanished on disk: prune before re-adding.
        await deps.exec('git', ['worktree', 'prune'], { cwd: facts.repoRoot })
        worktrees = await listWorktrees(deps.exec, facts.repoRoot)
        const afterPrune = worktrees.find(w => !w.main && w.branch === branch)
        if (afterPrune !== undefined && dirExists(afterPrune.path)) {
          return {
            worktreePath: normalize(safeRealpath(afterPrune.path)),
            branch,
            reused: true,
          }
        }
      }

      await appendWorktreeExclude(deps.excludeSeams ?? fsExcludeSeams, facts.repoRoot)

      const layoutRoot = join(facts.repoRoot, PROJECT_LAYOUT_DIR)
      const targetPath = normalize(join(layoutRoot, sanitizeBranchDir(branch)))
      await mkdirRecursive(layoutRoot)

      const hasLocalBranch = facts.branches.some(entry => entry.kind === 'local' && entry.name === branch)
      if (hasLocalBranch) {
        await addWorktree(deps.exec, facts.repoRoot, branch, targetPath, deps.dirExists)
      } else {
        const effectiveBase = baseBranch !== undefined && baseBranch !== ''
          ? baseBranch
          : (facts.currentBranch !== '' && facts.currentBranch !== 'HEAD' ? facts.currentBranch : 'HEAD')
        await addWorktreeCutout(deps.exec, facts.repoRoot, effectiveBase, branch, targetPath)
        await writeWorktreeBaseBranch(targetPath, effectiveBase)
      }

      // Best-effort copy of `.worktreeinclude` / configured files; never blocks creation.
      await runPostCreateCopy(deps, facts.repoRoot, targetPath).catch(() => undefined)

      return {
        worktreePath: normalize(safeRealpath(targetPath)),
        branch,
        reused: false,
      }
    },

    async inspectWorktree(worktreePath: string): Promise<GitWorktreeBridgeInspectWorktreeResult> {
      if (typeof worktreePath !== 'string' || !isAbsoluteDir(worktreePath)) {
        return { exists: false, uncommittedCount: 0, dirty: 0 }
      }
      const deps = getDeps()
      const statDirectory = deps.statDirectory ?? fsStatDirectory
      if (!(await statDirectory(worktreePath))) {
        return { exists: false, uncommittedCount: 0, dirty: 0 }
      }
      const facts = await probeRepo(deps.exec, worktreePath, deps.dirExists)
      if (facts === undefined) {
        return { exists: false, uncommittedCount: 0, dirty: 0 }
      }
      const inspected = await inspectWorktree(deps.exec, worktreePath)
      const branch = facts.currentBranch !== '' && facts.currentBranch !== 'HEAD'
        ? facts.currentBranch
        : undefined
      return {
        exists: true,
        uncommittedCount: inspected.dirty,
        dirty: inspected.dirty,
        ...(inspected.ahead === undefined ? {} : { aheadCount: inspected.ahead, ahead: inspected.ahead }),
        ...(branch === undefined ? {} : { branch }),
        ...(inspected.inProgressOp === undefined ? {} : { inProgressOp: inspected.inProgressOp }),
        ...(inspected.conflicted === true ? { conflicted: true } : {}),
      }
    },

    async removeWorktree(input: GitWorktreeBridgeRemoveInput): Promise<GitWorktreeBridgeRemoveResult> {
      const worktreePath = input.worktreePath
      if (typeof worktreePath !== 'string' || !isAbsoluteDir(worktreePath)) {
        throw new Error('"worktreePath" must be an absolute directory')
      }
      const deps = getDeps()
      const statDirectory = deps.statDirectory ?? fsStatDirectory
      const dirExists = deps.dirExists ?? fsDirExists
      const force = input.force === true

      const existsOnDisk = await statDirectory(worktreePath)
      if (existsOnDisk) {
        const facts = await probeRepo(deps.exec, worktreePath, deps.dirExists)
        if (facts === undefined) {
          return { removed: false }
        }
        await removeWorktree(deps.exec, facts.repoRoot, worktreePath, force, dirExists)
        return { removed: true }
      }

      // Directory already vanished on disk: attempt to prune a stale registration
      // when the path sits inside a repository's `<repo>/.dsh/gitworktree/<slot>`.
      const inferredRoot = inferRepoRootFromMissingSlot(worktreePath)
      if (inferredRoot !== undefined && await statDirectory(inferredRoot)) {
        const facts = await probeRepo(deps.exec, inferredRoot, deps.dirExists)
        if (facts !== undefined) {
          const slotName = basename(resolve(worktreePath))
          const realCandidate = normalize(join(safeRealpath(facts.repoRoot), PROJECT_LAYOUT_DIR, slotName))
          const candidates = realCandidate === normalize(worktreePath)
            ? [realCandidate]
            : [realCandidate, normalize(worktreePath)]
          for (const candidate of candidates) {
            try {
              await removeWorktree(deps.exec, facts.repoRoot, candidate, force, dirExists)
              return { removed: true }
            } catch {
              // Try next candidate path representation (e.g. symlink vs physical root).
            }
          }
          return { removed: false }
        }
      }
      return { removed: false }
    },
  }
}
