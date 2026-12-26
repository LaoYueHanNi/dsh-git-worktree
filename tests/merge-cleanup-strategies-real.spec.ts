import { afterEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  childProcessExec,
  detectInProgressUpdateOp,
  type Exec,
} from '../src/git.ts'
import { buildDefaultSquashMessage } from '../src/normalize.ts'
import {
  handleCreateWorktree,
  handleInspectWorktree,
  handleMergeCleanup,
  handleRestoreBranch,
  handleUpdateAbort,
  handleUpdateContinue,
  handleUpdateResolve,
  type RouteDeps,
} from '../src/routes.ts'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

async function createRealRepo() {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-merge-cleanup-'))
  dirs.push(cwd)
  const exec: Exec = (file, args, options) => childProcessExec(
    file,
    ['-c', `core.hooksPath=${join(cwd, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args],
    options,
  )
  const git = async (targetDir: string, ...args: string[]): Promise<string> => {
    const res = await exec('git', args, { cwd: targetDir })
    if (res.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${res.stderr}`)
    return res.stdout.trim()
  }
  await git(cwd, 'init', '-b', 'main')
  await git(cwd, 'config', 'user.name', 'Test User')
  await git(cwd, 'config', 'user.email', 'test@example.invalid')
  await git(cwd, 'config', 'core.autocrlf', 'false')
  await writeFile(join(cwd, 'shared.txt'), 'line-1\nline-2\nline-3\n')
  await git(cwd, 'add', '.')
  await git(cwd, 'commit', '-m', 'init')
  const deps = (overrides: Partial<RouteDeps> = {}): RouteDeps => ({
    exec,
    sectionRootDir: () => undefined,
    sectionFetchBeforeCreate: () => false,
    home: () => cwd,
    envHome: () => undefined,
    ...overrides,
  })
  return { cwd, exec, git, deps }
}

describe('buildDefaultSquashMessage', () => {
  it('formats fallback, single-commit, multi-commit, and truncated summaries in plain text', () => {
    expect(buildDefaultSquashMessage('feat/x', [])).toBe("Squash merge branch 'feat/x'")
    expect(buildDefaultSquashMessage('feat/x', ['feat: add widget'])).toBe('feat: add widget')
    expect(buildDefaultSquashMessage('feat/x', ['feat: first', 'fix: second'])).toBe(
      "Squash merge branch 'feat/x' (2 commits)\n\n- feat: first\n- fix: second",
    )
    expect(buildDefaultSquashMessage('feat/x', ['feat: first', 'fix: second'], 5)).toBe(
      "Squash merge branch 'feat/x' (5 commits)\n\n- feat: first\n- fix: second\n- ... (+3 more)",
    )
  })
})

describe('Merge & cleanup strategies with real Git repositories', () => {
  it('previews fast-forward eligibility and pending commit subjects via /inspect includeMergePreview', async () => {
    const { cwd, git, deps } = await createRealRepo()

    const wtRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/preview' })
    expect(wtRes.status).toBe(200)
    const wtPath = (wtRes.body as { path: string }).path

    await writeFile(join(wtPath, 'a.txt'), 'one\n')
    await git(wtPath, 'add', '.')
    await git(wtPath, 'commit', '-m', 'feat: first step')

    await writeFile(join(wtPath, 'b.txt'), 'two\n')
    await git(wtPath, 'add', '.')
    await git(wtPath, 'commit', '-m', 'feat: second step')

    const linearPreview = await handleInspectWorktree(deps(), {
      path: wtPath,
      includeMergePreview: true,
      targetPath: cwd,
    })
    expect(linearPreview.status).toBe(200)
    expect(linearPreview.body).toMatchObject({
      dirty: 0,
      canFastForward: true,
      pendingCommits: ['feat: first step', 'feat: second step'],
      pendingCommitCount: 2,
    })

    // Advance main -> branches diverge -> canFastForward flips to false.
    await writeFile(join(cwd, 'main-only.txt'), 'main\n')
    await git(cwd, 'add', '.')
    await git(cwd, 'commit', '-m', 'chore: advance main')

    const divergedPreview = await handleInspectWorktree(deps(), {
      path: wtPath,
      includeMergePreview: true,
      targetPath: cwd,
    })
    expect(divergedPreview.status).toBe(200)
    expect(divergedPreview.body).toMatchObject({
      dirty: 0,
      canFastForward: false,
      pendingCommits: ['feat: first step', 'feat: second step'],
      pendingCommitCount: 2,
    })
  }, 30_000)

  it('rejects invalid strategy and supports --no-ff merge commit with clean cascade cleanup + undo restore', async () => {
    const { cwd, git, deps } = await createRealRepo()

    const wtRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/noff' })
    const wtPath = (wtRes.body as { path: string }).path

    await writeFile(join(wtPath, 'feature.txt'), 'hello\n')
    await git(wtPath, 'add', '.')
    await git(wtPath, 'commit', '-m', 'feat: add feature file')
    const branchTip = await git(wtPath, 'rev-parse', 'HEAD')

    const bad = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/noff',
      strategy: 'rebase',
    })
    expect(bad.status).toBe(400)

    // Diverge main without conflicting files.
    await writeFile(join(cwd, 'main-note.txt'), 'main side\n')
    await git(cwd, 'add', '.')
    await git(cwd, 'commit', '-m', 'chore: main note')

    // ff-only refuses cleanly.
    const ffRefused = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/noff',
      strategy: 'ff-only',
    })
    expect(ffRefused.status).toBe(400)
    expect(ffRefused.body).toMatchObject({ code: 'not_fast_forward' })
    expect(existsSync(wtPath)).toBe(true)

    // merge (--no-ff --no-edit) creates a 2-parent merge commit and cleans up.
    const merged = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/noff',
      strategy: 'merge',
    })
    expect(merged).toMatchObject({
      status: 200,
      body: {
        merged: true,
        strategy: 'merge',
        branch: 'feat/noff',
        targetBranch: 'main',
        branchDeleted: true,
        branchOid: branchTip,
      },
    })
    expect(existsSync(wtPath)).toBe(false)
    expect(await readFile(join(cwd, 'feature.txt'), 'utf8')).toBe('hello\n')

    // Verify true 2-parent merge commit on main.
    const parentsLine = await git(cwd, 'rev-list', '--parents', '-n', '1', 'HEAD')
    expect(parentsLine.split(/\s+/).length).toBe(3) // commit + 2 parents

    // Undo restore recreates deleted branch at original tip.
    const restored = await handleRestoreBranch(deps(), { repoPath: cwd, name: 'feat/noff', oid: branchTip })
    expect(restored.status).toBe(200)
    expect(await git(cwd, 'rev-parse', 'refs/heads/feat/noff')).toBe(branchTip)
  }, 30_000)

  it('squash-merges with default and custom commit messages, force-deletes squashed branch, and supports undo restore', async () => {
    const { cwd, git, deps } = await createRealRepo()

    // 1. Default commit message built from pending commit subjects.
    const wt1Res = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/squash-default' })
    const wt1Path = (wt1Res.body as { path: string }).path
    await writeFile(join(wt1Path, 'one.txt'), '1\n')
    await git(wt1Path, 'add', '.')
    await git(wt1Path, 'commit', '-m', 'feat: part one')
    await writeFile(join(wt1Path, 'two.txt'), '2\n')
    await git(wt1Path, 'add', '.')
    await git(wt1Path, 'commit', '-m', 'feat: part two')
    const tip1 = await git(wt1Path, 'rev-parse', 'HEAD')

    // Diverge main cleanly so squash is strictly non-ff.
    await writeFile(join(cwd, 'other.txt'), 'main\n')
    await git(cwd, 'add', '.')
    await git(cwd, 'commit', '-m', 'chore: main progress')

    // Refuse when main has uncommitted tracked edits.
    await writeFile(join(cwd, 'other.txt'), 'dirty main\n')
    const dirtyMain = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wt1Path,
      branch: 'feat/squash-default',
      strategy: 'squash',
    })
    expect(dirtyMain.status).toBe(400)
    expect(dirtyMain.body).toMatchObject({ code: 'main_dirty' })
    expect(existsSync(wt1Path)).toBe(true)
    await git(cwd, 'checkout', '--', 'other.txt')

    const sqDefault = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wt1Path,
      branch: 'feat/squash-default',
      strategy: 'squash',
    })
    expect(sqDefault).toMatchObject({
      status: 200,
      body: {
        merged: true,
        strategy: 'squash',
        branch: 'feat/squash-default',
        targetBranch: 'main',
        branchDeleted: true,
        branchOid: tip1,
      },
    })
    expect(existsSync(wt1Path)).toBe(false)
    expect(await readFile(join(cwd, 'one.txt'), 'utf8')).toBe('1\n')
    expect(await readFile(join(cwd, 'two.txt'), 'utf8')).toBe('2\n')

    // Single parent squash commit with plain-text default summary.
    const parents1 = await git(cwd, 'rev-list', '--parents', '-n', '1', 'HEAD')
    expect(parents1.split(/\s+/).length).toBe(2)
    const msg1 = await git(cwd, 'log', '-1', '--format=%B')
    expect(msg1).toContain("Squash merge branch 'feat/squash-default' (2 commits)")
    expect(msg1).toContain('- feat: part one')
    expect(msg1).toContain('- feat: part two')

    // Undo restore recovers the force-deleted squashed branch cleanly.
    const restored = await handleRestoreBranch(deps(), { repoPath: cwd, name: 'feat/squash-default', oid: tip1 })
    expect(restored.status).toBe(200)
    expect(await git(cwd, 'rev-parse', 'refs/heads/feat/squash-default')).toBe(tip1)

    // 2. Custom commit message.
    const wt2Res = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/squash-custom' })
    const wt2Path = (wt2Res.body as { path: string }).path
    await writeFile(join(wt2Path, 'three.txt'), '3\n')
    await git(wt2Path, 'add', '.')
    await git(wt2Path, 'commit', '-m', 'wip')

    const sqCustom = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wt2Path,
      branch: 'feat/squash-custom',
      strategy: 'squash',
      commitMessage: 'feat: custom squash title\n\nDetailed summary.',
    })
    expect(sqCustom.status).toBe(200)
    expect(existsSync(wt2Path)).toBe(false)
    expect(await git(cwd, 'log', '-1', '--format=%B')).toBe('feat: custom squash title\n\nDetailed summary.')
  }, 30_000)

  it('preserves Git conflict state and worktree on merge conflict, then settles cleanly via resolve+continue or abort', async () => {
    const { cwd, exec, git, deps } = await createRealRepo()

    const wtRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/merge-conflict' })
    const wtPath = (wtRes.body as { path: string }).path
    await writeFile(join(wtPath, 'shared.txt'), 'line-1\nbranch-version\nline-3\n')
    await git(wtPath, 'add', '.')
    await git(wtPath, 'commit', '-m', 'branch edits shared')

    await writeFile(join(cwd, 'shared.txt'), 'line-1\nmain-version\nline-3\n')
    await git(cwd, 'add', '.')
    await git(cwd, 'commit', '-m', 'main edits shared')

    const conflict = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/merge-conflict',
      strategy: 'merge',
    })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        source: 'integrate',
        operation: 'merge',
        branch: 'main',
        upstream: 'feat/merge-conflict',
        conflictedFiles: ['shared.txt'],
      },
    })
    // Worktree and branch MUST remain untouched on conflict.
    expect(existsSync(wtPath)).toBe(true)
    expect(await git(cwd, 'rev-parse', '--verify', 'refs/heads/feat/merge-conflict')).not.toBe('')
    expect(await detectInProgressUpdateOp(exec, cwd)).toBe('merge')

    // Re-entering merge-cleanup while conflict is in progress reports in_progress without deleting worktree.
    const reentry = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/merge-conflict',
      strategy: 'merge',
    })
    expect(reentry.status).toBe(409)
    expect(reentry.body).toMatchObject({
      code: 'update_in_progress',
      update: { kind: 'in_progress', operation: 'merge' },
    })
    expect(existsSync(wtPath)).toBe(true)

    // Resolve via Accept Theirs + continue finishes the merge commit cleanly.
    const resolved = await handleUpdateResolve(deps(), { repoPath: cwd, files: ['shared.txt'], side: 'theirs' })
    expect(resolved).toEqual({
      status: 200,
      body: { resolved: ['shared.txt'], side: 'theirs', remainingFiles: [], operation: 'merge' },
    })
    const continued = await handleUpdateContinue(deps(), { repoPath: cwd, operation: 'merge' })
    expect(continued).toEqual({ status: 200, body: { completed: true, operation: 'merge', branch: 'main' } })
    expect(await readFile(join(cwd, 'shared.txt'), 'utf8')).toBe('line-1\nbranch-version\nline-3\n')
    expect(await detectInProgressUpdateOp(exec, cwd)).toBeUndefined()
  }, 30_000)

  it('preserves squash conflict state + custom SQUASH_MSG without deleting worktree, supporting both abort and resolve+continue', async () => {
    const { cwd, exec, git, deps } = await createRealRepo()

    const wtRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/squash-conflict' })
    const wtPath = (wtRes.body as { path: string }).path
    await writeFile(join(wtPath, 'shared.txt'), 'line-1\nsquash-branch-edit\nline-3\n')
    await git(wtPath, 'add', '.')
    await git(wtPath, 'commit', '-m', 'squash branch edit')

    await writeFile(join(cwd, 'shared.txt'), 'line-1\nmain-edit\nline-3\n')
    await git(cwd, 'add', '.')
    await git(cwd, 'commit', '-m', 'main edit')

    // 1. Trigger squash conflict -> verify 409 conflict + preserved worktree -> abort restores clean state.
    const firstConflict = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/squash-conflict',
      strategy: 'squash',
      commitMessage: 'feat: custom squash after conflict',
    })
    expect(firstConflict.status).toBe(409)
    expect(firstConflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        source: 'integrate',
        operation: 'merge',
        branch: 'main',
        upstream: 'feat/squash-conflict',
        conflictedFiles: ['shared.txt'],
      },
    })
    expect(existsSync(wtPath)).toBe(true)
    expect(await detectInProgressUpdateOp(exec, cwd)).toBe('merge')

    const aborted = await handleUpdateAbort(deps(), { repoPath: cwd, operation: 'merge' })
    expect(aborted).toEqual({ status: 200, body: { aborted: true, operation: 'merge', branch: 'main' } })
    expect(await detectInProgressUpdateOp(exec, cwd)).toBeUndefined()
    expect(await git(cwd, 'status', '--porcelain')).toBe('')
    expect(await readFile(join(cwd, 'shared.txt'), 'utf8')).toBe('line-1\nmain-edit\nline-3\n')
    expect(existsSync(wtPath)).toBe(true)

    // 2. Trigger again -> resolve via Accept Theirs -> continue commits with saved SQUASH_MSG.
    const secondConflict = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/squash-conflict',
      strategy: 'squash',
      commitMessage: 'feat: custom squash after conflict',
    })
    expect(secondConflict.status).toBe(409)

    const resolved = await handleUpdateResolve(deps(), { repoPath: cwd, files: ['shared.txt'], side: 'theirs' })
    expect(resolved).toEqual({
      status: 200,
      body: { resolved: ['shared.txt'], side: 'theirs', remainingFiles: [], operation: 'merge' },
    })

    const continued = await handleUpdateContinue(deps(), { repoPath: cwd, operation: 'merge' })
    expect(continued).toEqual({ status: 200, body: { completed: true, operation: 'merge', branch: 'main' } })
    expect(await detectInProgressUpdateOp(exec, cwd)).toBeUndefined()
    expect(await readFile(join(cwd, 'shared.txt'), 'utf8')).toBe('line-1\nsquash-branch-edit\nline-3\n')
    expect(await git(cwd, 'log', '-1', '--format=%B')).toBe('feat: custom squash after conflict')
    expect(existsSync(join(cwd, '.git', 'SQUASH_MSG'))).toBe(false)
    expect(existsSync(wtPath)).toBe(true)
  }, 30_000)

  it('handles squash merge-cleanup cleanly when branch has no diff against target HEAD', async () => {
    const { cwd, git, deps } = await createRealRepo()

    const wtRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/no-diff' })
    const wtPath = (wtRes.body as { path: string }).path
    const beforeHead = await git(cwd, 'rev-parse', 'HEAD')

    const res = await handleMergeCleanup(deps(), {
      repoPath: cwd,
      worktreePath: wtPath,
      branch: 'feat/no-diff',
      strategy: 'squash',
    })
    expect(res).toMatchObject({
      status: 200,
      body: {
        merged: true,
        strategy: 'squash',
        branch: 'feat/no-diff',
        targetBranch: 'main',
        branchDeleted: true,
      },
    })
    expect(existsSync(wtPath)).toBe(false)
    expect(await git(cwd, 'rev-parse', 'HEAD')).toBe(beforeHead)
  }, 30_000)
})
