import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { childProcessExec, type Exec } from '../src/git.ts'
import { resetAuthorCache } from '../src/history.ts'
import {
  handleAuthors,
  handleCherryPickCommit,
  handleCreateTag,
  handleHistory,
  handleResetCommit,
  handleRevertCommit,
  handleUpdateAbort,
  handleUpdateContinue,
  handleUpdateResolve,
  type RouteDeps,
} from '../src/routes.ts'
import type { AuthorList, CommitHistory } from '../src/wire.ts'

const cleanup: string[] = []
afterEach(async () => {
  resetAuthorCache()
  for (const directory of cleanup.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

async function createRepo() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'dsh-commit-actions-')))
  cleanup.push(directory)
  const local = join(directory, 'local')
  const remote = join(directory, 'remote.git')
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
  await git(local, ['config', 'user.name', 'Alice'])
  await git(local, ['config', 'user.email', 'alice@example.invalid'])
  await writeFile(join(local, 'file.txt'), 'base\n', 'utf8')
  await git(local, ['add', 'file.txt'])
  await git(local, ['commit', '-m', 'initial'])
  await git(local, ['remote', 'add', 'origin', remote])
  await git(local, ['push', '-u', 'origin', 'main'])

  const deps: RouteDeps = {
    exec,
    sectionRootDir: () => join(directory, 'wt-root'),
    sectionFetchBeforeCreate: () => false,
    home: () => directory,
    envHome: () => undefined,
  }

  return { directory, local, remote, exec, git, deps }
}

describe('Commit graph decorations & all-branches view with real Git', () => {
  it('returns structured head/local/tag/remote ref badges and supports all-branches history & authors', async () => {
    const { local, git, deps } = await createRepo()
    const baseOid = await git(local, ['rev-parse', 'HEAD'])

    // Create a tag on base, plus a feature branch authored by Bob.
    await git(local, ['tag', 'v0.1.0', baseOid])
    await git(local, ['switch', '-c', 'feat/bob'])
    await git(local, ['config', 'user.name', 'Bob'])
    await writeFile(join(local, 'bob.txt'), 'bob work\n', 'utf8')
    await git(local, ['add', 'bob.txt'])
    await git(local, ['commit', '-m', 'bob commit'])
    const bobOid = await git(local, ['rev-parse', 'HEAD'])

    await git(local, ['switch', 'main'])
    await git(local, ['config', 'user.name', 'Alice'])
    // Add a stash entry to confirm refs/stash is excluded from all-branches view.
    await writeFile(join(local, 'file.txt'), 'stashed edit\n', 'utf8')
    await git(local, ['stash', 'push', '-m', 'temp stash'])

    const mainHistory = await handleHistory(deps, { repoPath: local, ref: 'refs/heads/main' })
    expect(mainHistory.status).toBe(200)
    const mainBody = mainHistory.body as CommitHistory
    expect(mainBody.commits.map(c => c.oid)).toEqual([baseOid])
    expect(mainBody.commits[0]?.refs).toEqual([
      { kind: 'head', name: 'main' },
      { kind: 'tag', name: 'v0.1.0' },
      { kind: 'remote', name: 'origin/main' },
    ])

    const allHistory = await handleHistory(deps, { repoPath: local, ref: 'refs/heads/main', all: true })
    expect(allHistory.status).toBe(200)
    const allBody = allHistory.body as CommitHistory
    expect(allBody.commits.map(c => c.oid)).toContain(bobOid)
    expect(allBody.commits.map(c => c.oid)).toContain(baseOid)
    expect(allBody.commits.every(c => !c.subject.includes('temp stash'))).toBe(true)
    const bobCommit = allBody.commits.find(c => c.oid === bobOid)
    expect(bobCommit?.refs).toEqual([{ kind: 'local', name: 'feat/bob' }])

    const allAuthors = await handleAuthors(deps, { repoPath: local, ref: 'refs/heads/main', tip: allBody.tip!, all: true })
    expect(allAuthors.status).toBe(200)
    expect((allAuthors.body as AuthorList).authors).toEqual(['Alice', 'Bob'])
  }, 30_000)
})

describe('Commit actions (cherry-pick, revert, reset, tag) with real Git', () => {
  it('cherry-picks cleanly, handles conflicts through update-resolve + continue, and aborts cleanly', async () => {
    const { local, git, deps } = await createRepo()

    await git(local, ['switch', '-c', 'feat/pick'])
    await writeFile(join(local, 'extra.txt'), 'clean pick\n', 'utf8')
    await git(local, ['add', 'extra.txt'])
    await git(local, ['commit', '-m', 'add extra'])
    const cleanOid = await git(local, ['rev-parse', 'HEAD'])

    await writeFile(join(local, 'file.txt'), 'feat version\n', 'utf8')
    await git(local, ['add', 'file.txt'])
    await git(local, ['commit', '-m', 'conflict edit'])
    const conflictOid = await git(local, ['rev-parse', 'HEAD'])

    await git(local, ['switch', 'main'])
    await writeFile(join(local, 'file.txt'), 'main version\n', 'utf8')
    await git(local, ['add', 'file.txt'])
    await git(local, ['commit', '-m', 'main edit'])

    // 1) Clean cherry-pick
    const picked = await handleCherryPickCommit(deps, { repoPath: local, oid: cleanOid })
    expect(picked.status).toBe(200)
    expect(await readFile(join(local, 'extra.txt'), 'utf8')).toBe('clean pick\n')
    const beforeConflictHead = await git(local, ['rev-parse', 'HEAD'])

    // 2) Conflicting cherry-pick -> abort restores state
    const conflict = await handleCherryPickCommit(deps, { repoPath: local, oid: conflictOid })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        source: 'commit',
        operation: 'cherry-pick',
        conflictedFiles: ['file.txt'],
      },
    })
    const aborted = await handleUpdateAbort(deps, { repoPath: local, operation: 'cherry-pick' })
    expect(aborted).toEqual({ status: 200, body: { aborted: true, operation: 'cherry-pick', branch: 'main' } })
    expect(await git(local, ['rev-parse', 'HEAD'])).toBe(beforeConflictHead)

    // 3) Conflicting cherry-pick -> resolve with 'theirs' -> continue
    const conflict2 = await handleCherryPickCommit(deps, { repoPath: local, oid: conflictOid })
    expect(conflict2.status).toBe(409)
    const resolved = await handleUpdateResolve(deps, { repoPath: local, files: ['file.txt'], side: 'theirs' })
    expect(resolved).toEqual({
      status: 200,
      body: { resolved: ['file.txt'], side: 'theirs', remainingFiles: [], operation: 'cherry-pick' },
    })
    const continued = await handleUpdateContinue(deps, { repoPath: local, operation: 'cherry-pick' })
    expect(continued).toEqual({ status: 200, body: { completed: true, operation: 'cherry-pick', branch: 'main' } })
    expect(await readFile(join(local, 'file.txt'), 'utf8')).toBe('feat version\n')
  }, 30_000)

  it('reverts regular & merge commits cleanly and routes revert conflicts into shared resolver', async () => {
    const { local, git, deps } = await createRepo()

    await writeFile(join(local, 'revert-me.txt'), 'to be reverted\n', 'utf8')
    await git(local, ['add', 'revert-me.txt'])
    await git(local, ['commit', '-m', 'add revert-me'])
    const addedOid = await git(local, ['rev-parse', 'HEAD'])

    const reverted = await handleRevertCommit(deps, { repoPath: local, oid: addedOid })
    expect(reverted.status).toBe(200)
    expect(await git(local, ['ls-files', 'revert-me.txt'])).toBe('')

    // Conflicting revert: modify file.txt in commit A, then modify again in commit B, then revert A.
    await writeFile(join(local, 'file.txt'), 'step-1\n', 'utf8')
    await git(local, ['add', 'file.txt'])
    await git(local, ['commit', '-m', 'step 1'])
    const step1Oid = await git(local, ['rev-parse', 'HEAD'])

    await writeFile(join(local, 'file.txt'), 'step-2\n', 'utf8')
    await git(local, ['add', 'file.txt'])
    await git(local, ['commit', '-m', 'step 2'])

    const revertConflict = await handleRevertCommit(deps, { repoPath: local, oid: step1Oid })
    expect(revertConflict.status).toBe(409)
    expect(revertConflict.body).toMatchObject({
      code: 'update_conflict',
      update: {
        kind: 'conflict',
        source: 'commit',
        operation: 'revert',
        conflictedFiles: ['file.txt'],
      },
    })

    const aborted = await handleUpdateAbort(deps, { repoPath: local, operation: 'revert' })
    expect(aborted).toEqual({ status: 200, body: { aborted: true, operation: 'revert', branch: 'main' } })
    expect(await readFile(join(local, 'file.txt'), 'utf8')).toBe('step-2\n')
  }, 30_000)

  it('resets current branch with soft, mixed, and hard modes and creates lightweight/annotated tags', async () => {
    const { local, git, deps } = await createRepo()
    const baseOid = await git(local, ['rev-parse', 'HEAD'])

    await writeFile(join(local, 'file.txt'), 'second commit\n', 'utf8')
    await git(local, ['add', 'file.txt'])
    await git(local, ['commit', '-m', 'second'])
    const secondOid = await git(local, ['rev-parse', 'HEAD'])

    // Soft reset (also powers Undo Commit): keeps file.txt staged.
    const soft = await handleResetCommit(deps, { repoPath: local, oid: baseOid, mode: 'soft' })
    expect(soft).toEqual({ status: 200, body: { branch: 'main', oid: baseOid, mode: 'soft' } })
    expect(await git(local, ['rev-parse', 'HEAD'])).toBe(baseOid)
    expect(await git(local, ['diff', '--cached', '--name-only'])).toBe('file.txt')

    // Re-commit, then mixed reset: unstaged modification kept in working tree.
    await git(local, ['commit', '-m', 'second again'])
    const mixed = await handleResetCommit(deps, { repoPath: local, oid: baseOid, mode: 'mixed' })
    expect(mixed).toEqual({ status: 200, body: { branch: 'main', oid: baseOid, mode: 'mixed' } })
    expect(await git(local, ['diff', '--cached', '--name-only'])).toBe('')
    expect(await readFile(join(local, 'file.txt'), 'utf8')).toBe('second commit\n')

    // Hard reset: discards working-tree modification.
    const hard = await handleResetCommit(deps, { repoPath: local, oid: baseOid, mode: 'hard' })
    expect(hard).toEqual({ status: 200, body: { branch: 'main', oid: baseOid, mode: 'hard' } })
    expect(await readFile(join(local, 'file.txt'), 'utf8')).toBe('base\n')

    // Create lightweight and annotated tags.
    const lightTag = await handleCreateTag(deps, { repoPath: local, name: 'v1.0.0', oid: baseOid })
    expect(lightTag).toEqual({ status: 200, body: { tag: 'v1.0.0', oid: baseOid, annotated: false } })
    expect(await git(local, ['cat-file', '-t', 'v1.0.0'])).toBe('commit')

    const annotatedTag = await handleCreateTag(deps, {
      repoPath: local,
      name: 'v1.0.1',
      oid: baseOid,
      message: 'Release 1.0.1',
    })
    expect(annotatedTag).toEqual({ status: 200, body: { tag: 'v1.0.1', oid: baseOid, annotated: true } })
    expect(await git(local, ['cat-file', '-t', 'v1.0.1'])).toBe('tag')

    // Validation guards.
    expect((await handleResetCommit(deps, { repoPath: local, oid: secondOid, mode: 'magic' })).status).toBe(400)
    expect((await handleResetCommit(deps, { repoPath: local, oid: 'not-an-oid', mode: 'soft' })).status).toBe(400)
    expect((await handleCreateTag(deps, { repoPath: local, name: '-bad', oid: baseOid })).status).toBe(400)
    expect((await handleCreateTag(deps, { repoPath: local, name: 'v1.0.0', oid: baseOid })).status).toBe(400)
  }, 30_000)
})
