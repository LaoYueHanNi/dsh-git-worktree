import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { childProcessExec, type Exec } from '../src/git.ts'
import { handleUpdate, handleUpdateAbort, handleUpdateContinue, handleUpdateResolve, type RouteDeps } from '../src/routes.ts'

const cleanup: string[] = []
afterEach(async () => {
  for (const directory of cleanup.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

async function createRepoPair() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'dsh-update-recovery-')))
  cleanup.push(directory)
  const remote = join(directory, 'remote.git')
  const local = join(directory, 'local')
  const peer = join(directory, 'peer')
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

  await git(directory, ['init', '--bare', '-b', 'main', remote])
  await git(local, ['init', '-b', 'main'])
  await git(local, ['config', 'user.name', 'Test'])
  await git(local, ['config', 'user.email', 'test@example.invalid'])
  await writeFile(join(local, 'shared.txt'), 'line1\nbase\nline3\n', 'utf8')
  await git(local, ['add', 'shared.txt'])
  await git(local, ['commit', '-m', 'initial'])
  await git(local, ['remote', 'add', 'origin', remote])
  await git(local, ['push', '-u', 'origin', 'main'])

  await git(directory, ['clone', '-b', 'main', remote, peer])
  await git(peer, ['config', 'user.name', 'Peer'])
  await git(peer, ['config', 'user.email', 'peer@example.invalid'])

  const deps: RouteDeps = {
    exec,
    sectionRootDir: () => join(directory, 'wt-root'),
    sectionFetchBeforeCreate: () => false,
    home: () => directory,
    envHome: () => undefined,
  }

  return { directory, remote, local, peer, exec, git, deps }
}

describe('update recovery & conflict handling with real Git repositories', () => {
  it('returns structured diverged details on ff-only failure, then merges cleanly without re-fetching', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(peer, 'remote-only.txt'), 'from remote\n', 'utf8')
    await git(peer, ['add', 'remote-only.txt'])
    await git(peer, ['commit', '-m', 'remote commit'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'local-only.txt'), 'from local\n', 'utf8')
    await git(local, ['add', 'local-only.txt'])
    await git(local, ['commit', '-m', 'local commit'])

    const ffOutcome = await handleUpdate(deps, { repoPath: local })
    expect(ffOutcome.status).toBe(400)
    expect(ffOutcome.body).toMatchObject({
      code: 'update_diverged',
      update: {
        kind: 'diverged',
        branch: 'main',
        upstream: 'origin/main',
        ahead: 1,
        behind: 1,
        dirty: 0,
      },
    })

    const merged = await handleUpdate(deps, {
      repoPath: local,
      strategy: 'merge',
      skipFetch: true,
    })
    expect(merged).toEqual({ status: 200, body: { branch: 'main', updated: true, strategy: 'merge' } })
    expect(await readFile(join(local, 'remote-only.txt'), 'utf8')).toBe('from remote\n')
    expect(await readFile(join(local, 'local-only.txt'), 'utf8')).toBe('from local\n')
  }, 30_000)

  it('rebases a diverged branch onto upstream with linear history and supports --autostash', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(peer, 'remote-file.txt'), 'remote\n', 'utf8')
    await git(peer, ['add', 'remote-file.txt'])
    await git(peer, ['commit', '-m', 'remote'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'local-file.txt'), 'local\n', 'utf8')
    await git(local, ['add', 'local-file.txt'])
    await git(local, ['commit', '-m', 'local'])
    // Add a tracked uncommitted edit on shared.txt.
    await writeFile(join(local, 'shared.txt'), 'line1\nbase-dirty\nline3\n', 'utf8')

    const ff = await handleUpdate(deps, { repoPath: local })
    expect(ff.status).toBe(400)
    expect(ff.body).toMatchObject({
      code: 'update_diverged',
      update: { kind: 'diverged', ahead: 1, behind: 1, dirty: 1 },
    })

    const rebased = await handleUpdate(deps, {
      repoPath: local,
      strategy: 'rebase',
      skipFetch: true,
      autostash: true,
    })
    expect(rebased).toEqual({ status: 200, body: { branch: 'main', updated: true, strategy: 'rebase' } })
    expect(await readFile(join(local, 'shared.txt'), 'utf8')).toBe('line1\nbase-dirty\nline3\n')
    expect(await readFile(join(local, 'remote-file.txt'), 'utf8')).toBe('remote\n')
    // Linear history: HEAD's parent is origin/main.
    expect(await git(local, ['rev-parse', 'HEAD^'])).toBe(await git(local, ['rev-parse', 'origin/main']))
  }, 30_000)

  it('reports dirty working tree blocking fast-forward and succeeds with autostash on non-overlapping edits', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(peer, 'shared.txt'), 'line1\nbase\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await git(peer, ['add', 'shared.txt'])
    await git(peer, ['commit', '-m', 'expand shared'])
    await git(peer, ['push', 'origin', 'main'])
    await handleUpdate(deps, { repoPath: local })

    await writeFile(join(peer, 'shared.txt'), 'line1-remote\nbase\nline3\nline4\nline5\nline6\nline7\n', 'utf8')
    await git(peer, ['add', 'shared.txt'])
    await git(peer, ['commit', '-m', 'remote top edit'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'shared.txt'), 'line1\nbase\nline3\nline4\nline5\nline6\nline7-local-dirty\n', 'utf8')

    const ff = await handleUpdate(deps, { repoPath: local })
    expect(ff.status).toBe(400)
    expect(ff.body).toMatchObject({
      code: 'update_dirty',
      update: { kind: 'dirty', branch: 'main', upstream: 'origin/main', ahead: 0, behind: 1, dirty: 1 },
    })

    const stashedFf = await handleUpdate(deps, {
      repoPath: local,
      strategy: 'ff-only',
      skipFetch: true,
      autostash: true,
    })
    expect(stashedFf).toEqual({ status: 200, body: { branch: 'main', updated: true, strategy: 'ff-only' } })
    expect(await readFile(join(local, 'shared.txt'), 'utf8')).toBe('line1-remote\nbase\nline3\nline4\nline5\nline6\nline7-local-dirty\n')
  }, 30_000)

  it('surfaces structured stash_conflict when autostash reapply conflicts after fast-forward', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(peer, 'shared.txt'), 'line1\nremote-updated\nline3\n', 'utf8')
    await git(peer, ['add', 'shared.txt'])
    await git(peer, ['commit', '-m', 'remote edit'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'shared.txt'), 'line1\nbase\nline3-local-dirty\n', 'utf8')
    await handleUpdate(deps, { repoPath: local })

    const stashConflict = await handleUpdate(deps, {
      repoPath: local,
      strategy: 'ff-only',
      skipFetch: true,
      autostash: true,
    })
    expect(stashConflict.status).toBe(409)
    expect(stashConflict.body).toMatchObject({
      code: 'update_stash_conflict',
      update: {
        kind: 'stash_conflict',
        branch: 'main',
        upstream: 'origin/main',
        conflictedFiles: ['shared.txt'],
      },
    })
  }, 30_000)

  it('preserves merge conflict state, reports in_progress on re-entry, and cleanly aborts', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(peer, 'shared.txt'), 'line1\nremote-side\nline3\n', 'utf8')
    await git(peer, ['add', 'shared.txt'])
    await git(peer, ['commit', '-m', 'remote conflict edit'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'shared.txt'), 'line1\nlocal-side\nline3\n', 'utf8')
    await git(local, ['add', 'shared.txt'])
    await git(local, ['commit', '-m', 'local conflict edit'])
    const beforeHead = await git(local, ['rev-parse', 'HEAD'])

    const ff = await handleUpdate(deps, { repoPath: local })
    expect(ff.status).toBe(400)

    const conflict = await handleUpdate(deps, { repoPath: local, strategy: 'merge', skipFetch: true })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        operation: 'merge',
        branch: 'main',
        upstream: 'origin/main',
        conflictedFiles: ['shared.txt'],
      },
    })

    // Re-running update while conflicted immediately surfaces in_progress.
    const inProgress = await handleUpdate(deps, { repoPath: local })
    expect(inProgress.status).toBe(409)
    expect(inProgress.body).toMatchObject({
      code: 'update_in_progress',
      update: {
        kind: 'in_progress',
        operation: 'merge',
        conflictedFiles: ['shared.txt'],
      },
    })

    // Aborting restores the pre-merge state cleanly.
    const aborted = await handleUpdateAbort(deps, { repoPath: local, operation: 'merge' })
    expect(aborted).toEqual({ status: 200, body: { aborted: true, operation: 'merge', branch: 'main' } })
    expect(await git(local, ['rev-parse', 'HEAD'])).toBe(beforeHead)
    expect(await readFile(join(local, 'shared.txt'), 'utf8')).toBe('line1\nlocal-side\nline3\n')
  }, 30_000)

  it('detects and aborts rebase conflicts inside a linked worktree', async () => {
    const { directory, local, peer, git, deps } = await createRepoPair()

    await git(local, ['branch', 'feat/wt'])
    await git(local, ['push', '-u', 'origin', 'feat/wt'])
    const wtPath = join(directory, 'linked-wt')
    await git(local, ['worktree', 'add', wtPath, 'feat/wt'])

    await git(peer, ['fetch', 'origin'])
    await git(peer, ['switch', 'feat/wt'])
    await writeFile(join(peer, 'shared.txt'), 'line1\npeer-wt-change\nline3\n', 'utf8')
    await git(peer, ['add', 'shared.txt'])
    await git(peer, ['commit', '-m', 'peer wt edit'])
    await git(peer, ['push', 'origin', 'feat/wt'])

    await writeFile(join(wtPath, 'shared.txt'), 'line1\nlocal-wt-change\nline3\n', 'utf8')
    await git(wtPath, ['add', 'shared.txt'])
    await git(wtPath, ['commit', '-m', 'local wt edit'])
    const beforeHead = await git(wtPath, ['rev-parse', 'HEAD'])

    const ff = await handleUpdate(deps, { repoPath: wtPath })
    expect(ff.status).toBe(400)
    expect(ff.body).toMatchObject({ code: 'update_diverged' })

    const conflict = await handleUpdate(deps, { repoPath: wtPath, strategy: 'rebase', skipFetch: true })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        operation: 'rebase',
        conflictedFiles: ['shared.txt'],
      },
    })

    const aborted = await handleUpdateAbort(deps, { repoPath: wtPath })
    expect(aborted).toEqual({ status: 200, body: { aborted: true, operation: 'rebase', branch: 'feat/wt' } })
    expect(await git(wtPath, ['rev-parse', 'HEAD'])).toBe(beforeHead)
  }, 30_000)

  it('supports explicit reset-hard to discard local commits and match upstream', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(peer, 'shared.txt'), 'line1\nremote-truth\nline3\n', 'utf8')
    await git(peer, ['add', 'shared.txt'])
    await git(peer, ['commit', '-m', 'remote truth'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'shared.txt'), 'line1\nlocal-discard\nline3\n', 'utf8')
    await git(local, ['add', 'shared.txt'])
    await git(local, ['commit', '-m', 'local discard'])

    await handleUpdate(deps, { repoPath: local })
    const reset = await handleUpdate(deps, { repoPath: local, strategy: 'reset-hard', skipFetch: true })
    expect(reset).toEqual({ status: 200, body: { branch: 'main', updated: true, strategy: 'reset-hard' } })
    expect(await git(local, ['rev-parse', 'HEAD'])).toBe(await git(local, ['rev-parse', 'origin/main']))
    expect(await readFile(join(local, 'shared.txt'), 'utf8')).toBe('line1\nremote-truth\nline3\n')
  }, 30_000)

  it('validates strategy and abort inputs cleanly', async () => {
    const { local, deps } = await createRepoPair()
    const badStrategy = await handleUpdate(deps, { repoPath: local, strategy: 'invalid' })
    expect(badStrategy.status).toBe(400)

    const badOp = await handleUpdateAbort(deps, { repoPath: local, operation: 'cherry-pick' })
    expect(badOp.status).toBe(400)

    const nothingToAbort = await handleUpdateAbort(deps, { repoPath: local })
    expect(nothingToAbort.status).toBe(400)

    const badSide = await handleUpdateResolve(deps, { repoPath: local, files: ['shared.txt'], side: 'both' })
    expect(badSide.status).toBe(400)

    const traversal = await handleUpdateResolve(deps, { repoPath: local, files: ['../escape.txt'], side: 'ours' })
    expect(traversal.status).toBe(400)

    const nothingToContinue = await handleUpdateContinue(deps, { repoPath: local })
    expect(nothingToContinue.status).toBe(400)
  }, 30_000)

  it('resolves multi-file merge conflicts via Accept Yours / Theirs and completes merge', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(local, 'second.txt'), 'a\nbase\nc\n', 'utf8')
    await git(local, ['add', 'second.txt'])
    await git(local, ['commit', '-m', 'add second'])
    await git(local, ['push', 'origin', 'main'])
    await git(peer, ['pull', '--ff-only'])

    await writeFile(join(peer, 'shared.txt'), 'line1\nremote-shared\nline3\n', 'utf8')
    await writeFile(join(peer, 'second.txt'), 'a\nremote-second\nc\n', 'utf8')
    await git(peer, ['add', 'shared.txt', 'second.txt'])
    await git(peer, ['commit', '-m', 'peer edits both'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'shared.txt'), 'line1\nlocal-shared\nline3\n', 'utf8')
    await writeFile(join(local, 'second.txt'), 'a\nlocal-second\nc\n', 'utf8')
    await git(local, ['add', 'shared.txt', 'second.txt'])
    await git(local, ['commit', '-m', 'local edits both'])

    await handleUpdate(deps, { repoPath: local })
    const conflict = await handleUpdate(deps, { repoPath: local, strategy: 'merge', skipFetch: true })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({
      code: 'update_conflict',
      update: { operation: 'merge', conflictedFiles: ['second.txt', 'shared.txt'] },
    })

    // Accept Yours (local) for shared.txt — second.txt remains conflicted.
    const r1 = await handleUpdateResolve(deps, { repoPath: local, files: ['shared.txt'], side: 'ours' })
    expect(r1).toEqual({
      status: 200,
      body: { resolved: ['shared.txt'], side: 'ours', remainingFiles: ['second.txt'], operation: 'merge' },
    })

    // Continuing while second.txt is still conflicted fails with 409.
    const earlyContinue = await handleUpdateContinue(deps, { repoPath: local, operation: 'merge' })
    expect(earlyContinue.status).toBe(409)

    // Accept Theirs (remote) for second.txt — zero conflicts remain.
    const r2 = await handleUpdateResolve(deps, { repoPath: local, files: ['second.txt'], side: 'theirs' })
    expect(r2).toEqual({
      status: 200,
      body: { resolved: ['second.txt'], side: 'theirs', remainingFiles: [], operation: 'merge' },
    })

    // Complete merge commit cleanly.
    const done = await handleUpdateContinue(deps, { repoPath: local, operation: 'merge' })
    expect(done).toEqual({ status: 200, body: { completed: true, operation: 'merge', branch: 'main' } })
    expect(await readFile(join(local, 'shared.txt'), 'utf8')).toBe('line1\nlocal-shared\nline3\n')
    expect(await readFile(join(local, 'second.txt'), 'utf8')).toBe('a\nremote-second\nc\n')
  }, 30_000)

  it('preserves user-facing Yours/Theirs semantics during rebase and finishes with continue', async () => {
    const { local, peer, git, deps } = await createRepoPair()

    await writeFile(join(local, 'second.txt'), 'a\nbase\nc\n', 'utf8')
    await git(local, ['add', 'second.txt'])
    await git(local, ['commit', '-m', 'add second'])
    await git(local, ['push', 'origin', 'main'])
    await git(peer, ['pull', '--ff-only'])

    await writeFile(join(peer, 'shared.txt'), 'line1\nremote-shared\nline3\n', 'utf8')
    await writeFile(join(peer, 'second.txt'), 'a\nremote-second\nc\n', 'utf8')
    await git(peer, ['add', 'shared.txt', 'second.txt'])
    await git(peer, ['commit', '-m', 'peer rebase base'])
    await git(peer, ['push', 'origin', 'main'])

    await writeFile(join(local, 'shared.txt'), 'line1\nlocal-shared\nline3\n', 'utf8')
    await writeFile(join(local, 'second.txt'), 'a\nlocal-second\nc\n', 'utf8')
    await git(local, ['add', 'shared.txt', 'second.txt'])
    await git(local, ['commit', '-m', 'local replayed commit'])

    await handleUpdate(deps, { repoPath: local })
    const conflict = await handleUpdate(deps, { repoPath: local, strategy: 'rebase', skipFetch: true })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({
      code: 'update_conflict',
      update: { operation: 'rebase', conflictedFiles: ['second.txt', 'shared.txt'] },
    })

    // In rebase, ours = Yours (local) and theirs = Theirs (remote) despite Git's internal inversion.
    const r1 = await handleUpdateResolve(deps, { repoPath: local, files: ['shared.txt'], side: 'ours' })
    expect(r1.status).toBe(200)
    const r2 = await handleUpdateResolve(deps, { repoPath: local, files: ['second.txt'], side: 'theirs' })
    expect(r2).toEqual({
      status: 200,
      body: { resolved: ['second.txt'], side: 'theirs', remainingFiles: [], operation: 'rebase' },
    })

    const done = await handleUpdateContinue(deps, { repoPath: local, operation: 'rebase' })
    expect(done).toEqual({ status: 200, body: { completed: true, operation: 'rebase', branch: 'main' } })
    expect(await readFile(join(local, 'shared.txt'), 'utf8')).toBe('line1\nlocal-shared\nline3\n')
    expect(await readFile(join(local, 'second.txt'), 'utf8')).toBe('a\nremote-second\nc\n')
    // Rebase keeps linear history (single parent) on top of origin/main.
    const parents = (await git(local, ['rev-list', '--parents', '-n', '1', 'HEAD'])).split(' ')
    expect(parents.length).toBe(2)
  }, 30_000)
})
