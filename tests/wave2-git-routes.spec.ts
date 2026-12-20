import { afterEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  carryUncommittedChanges,
  childProcessExec,
  isBranchMergedIntoHead,
  runPostCreateCommand,
  type Exec,
} from '../src/git.ts'
import {
  handleCreateWorktree,
  handleDeleteBranch,
  handleInspectWorktree,
  handleMergeCleanup,
  handleRestoreBranch,
  type RouteDeps,
} from '../src/routes.ts'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

async function createRealRepo() {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-wave2-'))
  dirs.push(cwd)
  const exec: Exec = (file, args, options) => childProcessExec(
    file,
    ['-c', `core.hooksPath=${join(cwd, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args],
    options,
  )
  const git = async (...args: string[]): Promise<string> => {
    const res = await exec('git', args, { cwd })
    if (res.code !== 0) throw new Error(res.stderr)
    return res.stdout.trim()
  }
  await git('init', '-b', 'main')
  await git('config', 'user.name', 'Test User')
  await git('config', 'user.email', 'test@example.invalid')
  await git('config', 'core.autocrlf', 'false')
  await writeFile(join(cwd, 'README.md'), 'hello\n')
  await git('add', '.')
  await git('commit', '-m', 'init')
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

describe('Wave 2 real git routes: force delete, undo restore, merge-cleanup, carryChanges, postCreateCommand', () => {
  it('refuses unmerged -d with structured code+ahead, force-deletes with OID, and restores branch via /branch-restore', async () => {
    const { cwd, git, deps } = await createRealRepo()
    await git('checkout', '-b', 'feat/undo')
    await writeFile(join(cwd, 'a.txt'), 'one\n')
    await git('add', '.')
    await git('commit', '-m', 'commit 1')
    await writeFile(join(cwd, 'b.txt'), 'two\n')
    await git('add', '.')
    await git('commit', '-m', 'commit 2')
    const tipOid = await git('rev-parse', 'HEAD')
    await git('checkout', 'main')

    const safe = await handleDeleteBranch(deps(), { repoPath: cwd, name: 'feat/undo' })
    expect(safe.status).toBe(400)
    expect(safe.body).toMatchObject({
      code: 'branch_not_merged',
      params: { branch: 'feat/undo', ahead: 2 },
    })

    const forced = await handleDeleteBranch(deps(), { repoPath: cwd, name: 'feat/undo', force: true })
    expect(forced.status).toBe(200)
    expect(forced.body).toEqual({ branch: 'feat/undo', oid: tipOid })

    const restored = await handleRestoreBranch(deps(), { repoPath: cwd, name: 'feat/undo', oid: tipOid })
    expect(restored.status).toBe(200)
    expect(restored.body).toEqual({ branch: 'feat/undo', oid: tipOid })
    expect(await git('rev-parse', 'refs/heads/feat/undo')).toBe(tipOid)

    // Restoring an already existing branch must fail without overwriting.
    const dup = await handleRestoreBranch(deps(), { repoPath: cwd, name: 'feat/undo', oid: tipOid })
    expect(dup.status).toBe(400)
  }, 30_000)

  it('fast-forward merges a clean worktree branch and cleans up worktree + local branch, refusing dirty or diverged trees', async () => {
    const { cwd, exec, git, deps } = await createRealRepo()

    // 1. Create a worktree from main with one commit ahead -> fast-forward possible.
    const wtRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/ff' })
    expect(wtRes.status).toBe(200)
    const wtPath = (wtRes.body as { path: string }).path
    await writeFile(join(wtPath, 'feature.txt'), 'ff work\n')
    const addRes = await exec('git', ['add', '.'], { cwd: wtPath })
    expect(addRes.code).toBe(0)
    const commitRes = await exec('git', ['commit', '-m', 'add feature'], { cwd: wtPath })
    expect(commitRes.code).toBe(0)

    // Dirty worktree must be refused cleanly.
    await writeFile(join(wtPath, 'scratch.txt'), 'uncommitted\n')
    const dirtyAttempt = await handleMergeCleanup(deps(), { repoPath: cwd, worktreePath: wtPath, branch: 'feat/ff' })
    expect(dirtyAttempt.status).toBe(400)
    expect(dirtyAttempt.body).toMatchObject({ code: 'worktree_dirty', params: { dirty: 1 } })
    expect(existsSync(wtPath)).toBe(true)

    // Remove dirty file -> fast-forward merge + cleanup succeeds.
    await rm(join(wtPath, 'scratch.txt'))
    const ok = await handleMergeCleanup(deps(), { repoPath: cwd, worktreePath: wtPath, branch: 'feat/ff' })
    expect(ok).toMatchObject({
      status: 200,
      body: {
        merged: true,
        branch: 'feat/ff',
        targetBranch: 'main',
        branchDeleted: true,
      },
    })
    expect(existsSync(wtPath)).toBe(false)
    expect(await readFile(join(cwd, 'feature.txt'), 'utf8')).toBe('ff work\n')

    // 2. Diverged worktree must be refused with not_fast_forward leaving both intact.
    const divRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/div' })
    const divPath = (divRes.body as { path: string }).path
    await writeFile(join(divPath, 'div.txt'), 'branch side\n')
    await exec('git', ['add', '.'], { cwd: divPath })
    await exec('git', ['commit', '-m', 'branch commit'], { cwd: divPath })

    await writeFile(join(cwd, 'main-side.txt'), 'main side\n')
    await git('add', '.')
    await git('commit', '-m', 'main commit')

    const divAttempt = await handleMergeCleanup(deps(), { repoPath: cwd, worktreePath: divPath, branch: 'feat/div' })
    expect(divAttempt.status).toBe(400)
    expect(divAttempt.body).toMatchObject({ code: 'not_fast_forward' })
    expect(existsSync(divPath)).toBe(true)
  }, 30_000)

  it('reports merged status via /inspect includeMerged=true', async () => {
    const { cwd, exec, deps } = await createRealRepo()
    const wtRes = await handleCreateWorktree(deps(), { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/merged-check' })
    const wtPath = (wtRes.body as { path: string }).path

    const mergedInspect = await handleInspectWorktree(deps(), { path: wtPath, includeMerged: true })
    expect(mergedInspect.status).toBe(200)
    expect(mergedInspect.body).toMatchObject({ dirty: 0, merged: true })
    expect(await isBranchMergedIntoHead(exec, cwd, 'feat/merged-check')).toBe(true)

    await writeFile(join(wtPath, 'extra.txt'), 'ahead\n')
    await exec('git', ['add', '.'], { cwd: wtPath })
    await exec('git', ['commit', '-m', 'unmerged commit'], { cwd: wtPath })

    const unmergedInspect = await handleInspectWorktree(deps(), { path: wtPath, includeMerged: true })
    expect(unmergedInspect.status).toBe(200)
    expect(unmergedInspect.body).toMatchObject({ dirty: 0, merged: false })
  }, 30_000)

  it('carries tracked diffs and untracked files into a new worktree without modifying the source checkout, and runs postCreateCommand', async () => {
    const { cwd, exec, deps } = await createRealRepo()
    await writeFile(join(cwd, 'README.md'), 'hello\nlocal edit\n')
    await mkdir(join(cwd, 'notes'), { recursive: true })
    await writeFile(join(cwd, 'notes', 'draft.txt'), 'untracked note\n')

    const res = await handleCreateWorktree(
      deps({
        sectionPostCreateCommand: () => 'node -e "require(\'node:fs\').writeFileSync(\'setup.ok\', \'done\')"',
      }),
      { repoPath: cwd, branch: 'main', cutout: true, name: 'feat/carry', carryChanges: true },
    )
    expect(res.status).toBe(200)
    const body = res.body as { path: string; created: boolean; carryWarning?: string; postCreateCommandWarning?: string }
    expect(body.created).toBe(true)
    expect(body.carryWarning).toBeUndefined()
    expect(body.postCreateCommandWarning).toBeUndefined()

    // New worktree received tracked edit, untracked file, and postCreateCommand side effect.
    expect(await readFile(join(body.path, 'README.md'), 'utf8')).toBe('hello\nlocal edit\n')
    expect(await readFile(join(body.path, 'notes', 'draft.txt'), 'utf8')).toBe('untracked note\n')
    expect(await readFile(join(body.path, 'setup.ok'), 'utf8')).toBe('done')

    // Source checkout remains untouched.
    expect(await readFile(join(cwd, 'README.md'), 'utf8')).toBe('hello\nlocal edit\n')
    expect(await readFile(join(cwd, 'notes', 'draft.txt'), 'utf8')).toBe('untracked note\n')

    // Failing postCreateCommand reports warning without throwing.
    const warn = await runPostCreateCommand('node -e "console.error(\'boom\'); process.exit(2)"', body.path)
    expect(warn).toContain('exited 2')
    expect(warn).toContain('boom')

    // carryUncommittedChanges on a clean directory returns undefined.
    const cleanWarn = await carryUncommittedChanges(exec, body.path, body.path)
    expect(cleanWarn).toBeUndefined()
  }, 30_000)
})
