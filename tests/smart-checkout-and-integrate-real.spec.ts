import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { childProcessExec, type Exec } from '../src/git.ts'
import {
  handleIntegrateBranch,
  handleSwitch,
  handleUpdateAbort,
  handleUpdateContinue,
  handleUpdateResolve,
  type RouteDeps,
} from '../src/routes.ts'

const cleanup: string[] = []
afterEach(async () => {
  for (const directory of cleanup.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

async function createRepo() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'dsh-smart-integrate-')))
  cleanup.push(directory)
  const local = join(directory, 'local')
  await mkdir(local)
  const exec: Exec = (file, args, options) => childProcessExec(
    file,
    ['-c', `core.hooksPath=${join(directory, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args],
    options,
  )
  const git = async (cwd: string, args: string[]) => {
    const res = await exec('git', args, { cwd })
    if (res.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${res.stderr}`)
    return res.stdout.trim()
  }

  await git(local, ['init', '-b', 'main'])
  await git(local, ['config', 'user.name', 'Test'])
  await git(local, ['config', 'user.email', 'test@example.invalid'])
  await writeFile(join(local, 'app.txt'), 'line1\nline2\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
  await git(local, ['add', 'app.txt'])
  await git(local, ['commit', '-m', 'initial'])

  const deps: RouteDeps = {
    exec,
    sectionRootDir: () => join(directory, 'wt-root'),
    sectionFetchBeforeCreate: () => false,
    home: () => directory,
    envHome: () => undefined,
  }

  return { directory, local, exec, git, deps }
}

describe('Smart Checkout with real Git repositories', () => {
  it('returns checkout_dirty on plain switch, then smart-checkouts preserving tracked and untracked edits', async () => {
    const { local, git, deps } = await createRepo()

    // Create feat/next modifying line1 so local edits on line7 block plain checkout.
    await git(local, ['switch', '-c', 'feat/next'])
    await writeFile(join(local, 'app.txt'), 'line1-feat\nline2\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await git(local, ['add', 'app.txt'])
    await git(local, ['commit', '-m', 'feat top edit'])

    await git(local, ['switch', 'main'])
    await writeFile(join(local, 'app.txt'), 'line1\nline2\nline3\nline4\nline5\nline6\nline7-dirty\n', 'utf8')
    await writeFile(join(local, 'scratch.txt'), 'untracked note\n', 'utf8')

    const blocked = await handleSwitch(deps, { repoPath: local, branch: 'feat/next' })
    expect(blocked.status).toBe(409)
    expect(blocked.body).toMatchObject({
      code: 'checkout_dirty',
      checkout: {
        kind: 'dirty',
        currentBranch: 'main',
        targetBranch: 'feat/next',
        dirty: 2,
        blockedFiles: ['app.txt'],
      },
    })

    const smart = await handleSwitch(deps, { repoPath: local, branch: 'feat/next', strategy: 'smart' })
    expect(smart).toEqual({ status: 200, body: { branch: 'feat/next', stashed: true } })
    expect(await git(local, ['branch', '--show-current'])).toBe('feat/next')
    expect(await readFile(join(local, 'app.txt'), 'utf8')).toBe('line1-feat\nline2\nline3\nline4\nline5\nline6\nline7-dirty\n')
    expect(await readFile(join(local, 'scratch.txt'), 'utf8')).toBe('untracked note\n')
    expect(await git(local, ['stash', 'list'])).toBe('')
  }, 30_000)

  it('restores stashed changes back onto the original branch when smart checkout switch fails', async () => {
    const { directory, local, git, deps } = await createRepo()

    await git(local, ['branch', 'feat/busy'])
    const wtDir = join(directory, 'occupied-wt')
    await git(local, ['worktree', 'add', wtDir, 'feat/busy'])

    await writeFile(join(local, 'app.txt'), 'line1\nlocal-work-must-survive\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await writeFile(join(local, 'notes.txt'), 'keep me\n', 'utf8')

    const failed = await handleSwitch(deps, { repoPath: local, branch: 'feat/busy', strategy: 'smart' })
    expect(failed.status).toBeGreaterThanOrEqual(400)
    expect((failed.body as { error: string }).error).toContain('already used by worktree')
    // Still on main, edits restored, and no leaked stash entry.
    expect(await git(local, ['branch', '--show-current'])).toBe('main')
    expect(await readFile(join(local, 'app.txt'), 'utf8')).toBe('line1\nlocal-work-must-survive\nline3\nline4\nline5\nline6\nline7\n')
    expect(await readFile(join(local, 'notes.txt'), 'utf8')).toBe('keep me\n')
    expect(await git(local, ['stash', 'list'])).toBe('')
  }, 30_000)

  it('surfaces structured stash_conflict when smart checkout pop conflicts and lets update-resolve settle it', async () => {
    const { local, git, deps } = await createRepo()

    await git(local, ['switch', '-c', 'feat/conflict'])
    await writeFile(join(local, 'app.txt'), 'line1\nfeat-line2\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await git(local, ['add', 'app.txt'])
    await git(local, ['commit', '-m', 'feat edit line2'])

    await git(local, ['switch', 'main'])
    await writeFile(join(local, 'app.txt'), 'line1\nmain-dirty-line2\nline3\nline4\nline5\nline6\nline7\n', 'utf8')

    const conflict = await handleSwitch(deps, { repoPath: local, branch: 'feat/conflict', strategy: 'smart' })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({
      code: 'update_stash_conflict',
      update: {
        kind: 'stash_conflict',
        source: 'checkout',
        branch: 'feat/conflict',
        upstream: 'main',
        conflictedFiles: ['app.txt'],
      },
    })
    // Already switched onto target branch; stash entry stays preserved in git stash.
    expect(await git(local, ['branch', '--show-current'])).toBe('feat/conflict')
    expect(await git(local, ['stash', 'list'])).not.toBe('')

    const resolved = await handleUpdateResolve(deps, {
      repoPath: local,
      files: ['app.txt'],
      side: 'ours',
    })
    expect(resolved).toEqual({
      status: 200,
      body: { resolved: ['app.txt'], side: 'ours', remainingFiles: [] },
    })
  }, 30_000)

  it('supports explicit force checkout to discard conflicting local changes and rejects invalid strategies', async () => {
    const { local, git, deps } = await createRepo()

    await git(local, ['switch', '-c', 'feat/force'])
    await writeFile(join(local, 'app.txt'), 'line1\nfrom-force-branch\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await git(local, ['add', 'app.txt'])
    await git(local, ['commit', '-m', 'force branch edit'])

    await git(local, ['switch', 'main'])
    await writeFile(join(local, 'app.txt'), 'line1\ndiscard-me\nline3\nline4\nline5\nline6\nline7\n', 'utf8')

    const badStrategy = await handleSwitch(deps, { repoPath: local, branch: 'feat/force', strategy: 'magic' })
    expect(badStrategy.status).toBe(400)

    const forced = await handleSwitch(deps, { repoPath: local, branch: 'feat/force', strategy: 'force' })
    expect(forced).toEqual({ status: 200, body: { branch: 'feat/force' } })
    expect(await git(local, ['branch', '--show-current'])).toBe('feat/force')
    expect(await readFile(join(local, 'app.txt'), 'utf8')).toBe('line1\nfrom-force-branch\nline3\nline4\nline5\nline6\nline7\n')
  }, 30_000)
})

describe('Branch-to-branch integration (merge & rebase) with real Git repositories', () => {
  it('merges another branch cleanly into current branch and reports updated=false when already contained', async () => {
    const { local, git, deps } = await createRepo()

    await git(local, ['switch', '-c', 'feat/add'])
    await writeFile(join(local, 'feature.txt'), 'hello feature\n', 'utf8')
    await git(local, ['add', 'feature.txt'])
    await git(local, ['commit', '-m', 'add feature file'])

    await git(local, ['switch', 'main'])
    await writeFile(join(local, 'main.txt'), 'hello main\n', 'utf8')
    await git(local, ['add', 'main.txt'])
    await git(local, ['commit', '-m', 'add main file'])

    const merged = await handleIntegrateBranch(deps, {
      repoPath: local,
      branch: 'feat/add',
      mode: 'merge',
    })
    expect(merged).toEqual({
      status: 200,
      body: { branch: 'main', target: 'feat/add', mode: 'merge', updated: true },
    })
    expect(await readFile(join(local, 'feature.txt'), 'utf8')).toBe('hello feature\n')
    expect(await readFile(join(local, 'main.txt'), 'utf8')).toBe('hello main\n')

    const second = await handleIntegrateBranch(deps, {
      repoPath: local,
      branch: 'feat/add',
      mode: 'merge',
    })
    expect(second).toEqual({
      status: 200,
      body: { branch: 'main', target: 'feat/add', mode: 'merge', updated: false },
    })
  }, 30_000)

  it('rebases current branch onto target branch cleanly and supports autostash on dirty working trees', async () => {
    const { local, git, deps } = await createRepo()

    await git(local, ['switch', '-c', 'feat/work'])
    await writeFile(join(local, 'work.txt'), 'work commit\n', 'utf8')
    await git(local, ['add', 'work.txt'])
    await git(local, ['commit', '-m', 'work commit'])

    await git(local, ['switch', 'main'])
    await writeFile(join(local, 'base.txt'), 'base update\n', 'utf8')
    await git(local, ['add', 'base.txt'])
    await git(local, ['commit', '-m', 'main advance'])

    await git(local, ['switch', 'feat/work'])
    await writeFile(join(local, 'app.txt'), 'line1\nline2\nline3\nline4\nline5\nline6\nline7-uncommitted\n', 'utf8')

    const dirtyBlocked = await handleIntegrateBranch(deps, {
      repoPath: local,
      branch: 'main',
      mode: 'rebase',
    })
    expect(dirtyBlocked.status).toBe(400)
    expect(dirtyBlocked.body).toMatchObject({
      code: 'update_dirty',
      update: {
        kind: 'dirty',
        source: 'integrate',
        operation: 'rebase',
        branch: 'feat/work',
        upstream: 'main',
        ahead: 1,
        behind: 1,
        dirty: 1,
      },
    })

    const rebased = await handleIntegrateBranch(deps, {
      repoPath: local,
      branch: 'main',
      mode: 'rebase',
      autostash: true,
    })
    expect(rebased).toEqual({
      status: 200,
      body: { branch: 'feat/work', target: 'main', mode: 'rebase', updated: true },
    })
    expect(await git(local, ['rev-parse', 'HEAD^'])).toBe(await git(local, ['rev-parse', 'main']))
    expect(await readFile(join(local, 'app.txt'), 'utf8')).toBe('line1\nline2\nline3\nline4\nline5\nline6\nline7-uncommitted\n')
  }, 30_000)

  it('reuses conflict resolution, continue, and abort routes for merge and rebase conflicts between branches', async () => {
    const { local, git, deps } = await createRepo()

    await git(local, ['switch', '-c', 'feat/side'])
    await writeFile(join(local, 'app.txt'), 'line1\nside-change\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await git(local, ['add', 'app.txt'])
    await git(local, ['commit', '-m', 'side edit'])

    await git(local, ['switch', 'main'])
    await writeFile(join(local, 'app.txt'), 'line1\nmain-change\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await git(local, ['add', 'app.txt'])
    await git(local, ['commit', '-m', 'main edit'])
    const mainBefore = await git(local, ['rev-parse', 'HEAD'])

    // 1) Merge conflict -> abort cleanly.
    const mergeConflict = await handleIntegrateBranch(deps, {
      repoPath: local,
      branch: 'feat/side',
      mode: 'merge',
    })
    expect(mergeConflict.status).toBe(409)
    expect(mergeConflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        source: 'integrate',
        operation: 'merge',
        branch: 'main',
        upstream: 'feat/side',
        conflictedFiles: ['app.txt'],
      },
    })

    const aborted = await handleUpdateAbort(deps, { repoPath: local, operation: 'merge' })
    expect(aborted).toEqual({ status: 200, body: { aborted: true, operation: 'merge', branch: 'main' } })
    expect(await git(local, ['rev-parse', 'HEAD'])).toBe(mainBefore)

    // 2) Rebase conflict -> resolve with user-facing 'ours' (keeps main-change) -> continue.
    const rebaseConflict = await handleIntegrateBranch(deps, {
      repoPath: local,
      branch: 'feat/side',
      mode: 'rebase',
    })
    expect(rebaseConflict.status).toBe(409)
    expect(rebaseConflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        source: 'integrate',
        operation: 'rebase',
        branch: 'main',
        upstream: 'feat/side',
        conflictedFiles: ['app.txt'],
      },
    })

    const resolved = await handleUpdateResolve(deps, {
      repoPath: local,
      files: ['app.txt'],
      side: 'ours',
    })
    expect(resolved).toEqual({
      status: 200,
      body: { resolved: ['app.txt'], side: 'ours', remainingFiles: [], operation: 'rebase' },
    })

    const continued = await handleUpdateContinue(deps, { repoPath: local, operation: 'rebase' })
    expect(continued).toEqual({
      status: 200,
      body: { completed: true, operation: 'rebase', branch: 'main' },
    })
    expect(await readFile(join(local, 'app.txt'), 'utf8')).toBe('line1\nmain-change\nline3\nline4\nline5\nline6\nline7\n')
    expect(await git(local, ['rev-parse', 'HEAD^'])).toBe(await git(local, ['rev-parse', 'feat/side']))
  }, 30_000)

  it('validates mode, flag-like branch names, self-integration, and missing branches', async () => {
    const { local, deps } = await createRepo()

    expect((await handleIntegrateBranch(deps, { repoPath: local, branch: 'feat/x', mode: 'cherry-pick' })).status).toBe(400)
    expect((await handleIntegrateBranch(deps, { repoPath: local, branch: '--all', mode: 'merge' })).status).toBe(400)
    expect((await handleIntegrateBranch(deps, { repoPath: local, branch: 'main', mode: 'merge' })).status).toBe(400)
    expect((await handleIntegrateBranch(deps, { repoPath: local, branch: 'no-such-branch', mode: 'merge' })).status).toBe(400)
  }, 20_000)
})
