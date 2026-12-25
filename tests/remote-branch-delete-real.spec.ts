import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { childProcessExec, parseRemoteBranchName, type Exec } from '../src/git.ts'
import { handleDeleteRemoteBranch, type RouteDeps } from '../src/routes.ts'
import type { DeleteRemoteBranchResult } from '../src/wire.ts'

const cleanup: string[] = []
afterEach(async () => {
  for (const directory of cleanup.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

async function createRepoWithRemotes() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'dsh-remote-del-')))
  cleanup.push(directory)
  const local = join(directory, 'local')
  const originBare = join(directory, 'origin.git')
  const mirrorBare = join(directory, 'mirror.git')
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

  await git(directory, ['init', '--bare', '-b', 'main', originBare])
  await git(directory, ['init', '--bare', '-b', 'main', mirrorBare])
  await git(local, ['init', '-b', 'main'])
  await git(local, ['config', 'user.name', 'Alice'])
  await git(local, ['config', 'user.email', 'alice@example.invalid'])
  await writeFile(join(local, 'file.txt'), 'init\n', 'utf8')
  await git(local, ['add', 'file.txt'])
  await git(local, ['commit', '-m', 'initial'])
  await git(local, ['remote', 'add', 'origin', originBare])
  await git(local, ['push', '-u', 'origin', 'main'])

  const deps: RouteDeps = {
    exec,
    sectionRootDir: () => join(directory, 'wt-root'),
    sectionFetchBeforeCreate: () => false,
    home: () => directory,
    envHome: () => undefined,
  }

  return { directory, local, originBare, mirrorBare, exec, git, deps }
}

describe('parseRemoteBranchName', () => {
  it('matches remotes using longest prefix first and rejects invalid names', () => {
    expect(parseRemoteBranchName(['origin', 'origin/mirror'], 'origin/mirror/feat/a')).toEqual({
      remote: 'origin/mirror',
      branch: 'feat/a',
    })
    expect(parseRemoteBranchName(['origin', 'origin/mirror'], 'origin/feat/a')).toEqual({
      remote: 'origin',
      branch: 'feat/a',
    })
    expect(parseRemoteBranchName(['origin'], 'origin/HEAD')).toBeNull()
    expect(parseRemoteBranchName(['origin'], 'origin/')).toBeNull()
    expect(parseRemoteBranchName(['origin'], 'origin/-bad')).toBeNull()
    expect(parseRemoteBranchName(['origin'], 'unknown/main')).toBeNull()
    expect(parseRemoteBranchName(['origin'], '-origin/main')).toBeNull()
  })
})

describe('POST /remote-branch-delete with real Git', () => {
  it('deletes a nested remote branch without affecting a same-named remote tag', async () => {
    const { local, originBare, git, deps } = await createRepoWithRemotes()

    await git(local, ['switch', '-c', 'feat/wave4/demo'])
    await writeFile(join(local, 'demo.txt'), 'demo\n', 'utf8')
    await git(local, ['add', 'demo.txt'])
    await git(local, ['commit', '-m', 'demo commit'])
    await git(local, ['push', '-u', 'origin', 'feat/wave4/demo'])
    // Also push a tag with the exact same short name to verify refs/heads/ scoping.
    await git(local, ['tag', 'feat/wave4/demo'])
    await git(local, ['push', 'origin', 'refs/tags/feat/wave4/demo'])
    await git(local, ['switch', 'main'])
    await git(local, ['branch', '-D', 'feat/wave4/demo'])

    const outcome = await handleDeleteRemoteBranch(deps, {
      repoPath: local,
      branch: 'origin/feat/wave4/demo',
    })
    expect(outcome.status).toBe(200)
    expect(outcome.body as DeleteRemoteBranchResult).toEqual({
      remote: 'origin',
      branch: 'feat/wave4/demo',
      fullName: 'origin/feat/wave4/demo',
    })

    // Remote head is gone; same-named remote tag stays intact; local tracking ref is pruned.
    const remoteHeads = await git(originBare, ['for-each-ref', '--format=%(refname)', 'refs/heads'])
    expect(remoteHeads.split('\n')).not.toContain('refs/heads/feat/wave4/demo')
    const remoteTags = await git(originBare, ['for-each-ref', '--format=%(refname)', 'refs/tags'])
    expect(remoteTags.split('\n')).toContain('refs/tags/feat/wave4/demo')
    const localTracking = await git(local, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin'])
    expect(localTracking.split('\n')).not.toContain('refs/remotes/origin/feat/wave4/demo')
  }, 30_000)

  it('resolves slash-containing remote names cleanly', async () => {
    const { local, originBare, mirrorBare, git, deps } = await createRepoWithRemotes()
    // Use a distinct slash-containing remote name (`team/mirror`) rather than `origin/mirror`,
    // which newer Git versions reject as a subset of the existing `origin` remote.
    await git(local, ['remote', 'add', 'team/mirror', mirrorBare])
    await git(local, ['push', 'team/mirror', 'main:release/v1'])
    await git(local, ['push', 'origin', 'main:release/v1'])

    const outcome = await handleDeleteRemoteBranch(deps, {
      repoPath: local,
      branch: 'team/mirror/release/v1',
    })
    expect(outcome.status).toBe(200)
    expect(outcome.body as DeleteRemoteBranchResult).toEqual({
      remote: 'team/mirror',
      branch: 'release/v1',
      fullName: 'team/mirror/release/v1',
    })

    // Deleted from team/mirror, untouched on origin.
    const mirrorHeads = await git(mirrorBare, ['for-each-ref', '--format=%(refname)', 'refs/heads'])
    expect(mirrorHeads.split('\n')).not.toContain('refs/heads/release/v1')
    const originHeads = await git(originBare, ['for-each-ref', '--format=%(refname)', 'refs/heads'])
    expect(originHeads.split('\n')).toContain('refs/heads/release/v1')
  }, 30_000)

  it('rejects invalid input, HEAD refs, unknown remotes, and cleans stale local tracking refs idempotently', async () => {
    const { local, originBare, git, deps } = await createRepoWithRemotes()

    expect((await handleDeleteRemoteBranch(deps, { repoPath: local, branch: '' })).status).toBe(400)
    expect((await handleDeleteRemoteBranch(deps, { repoPath: local, branch: '-origin/main' })).status).toBe(400)
    expect((await handleDeleteRemoteBranch(deps, { repoPath: local, branch: 'main' })).status).toBe(400)
    expect((await handleDeleteRemoteBranch(deps, { repoPath: local, branch: 'origin/HEAD' })).status).toBe(400)
    expect((await handleDeleteRemoteBranch(deps, { repoPath: local, branch: 'upstream/main' })).status).toBe(400)

    // Create a stale local remote-tracking ref for a branch already absent on origin.
    const headOid = await git(local, ['rev-parse', 'HEAD'])
    await git(local, ['update-ref', 'refs/remotes/origin/stale-gone', headOid])
    const staleOutcome = await handleDeleteRemoteBranch(deps, { repoPath: local, branch: 'origin/stale-gone' })
    expect(staleOutcome.status).toBe(200)
    const localTracking = await git(local, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin'])
    expect(localTracking.split('\n')).not.toContain('refs/remotes/origin/stale-gone')

    // Deleting the checked-out HEAD branch on a non-bare remote or failing push returns an error.
    // Point origin to a missing bare path to verify remote error propagation cleanly across platforms.
    await rm(originBare, { recursive: true, force: true })
    const failed = await handleDeleteRemoteBranch(deps, { repoPath: local, branch: 'origin/main' })
    expect(failed.status).toBeGreaterThanOrEqual(400)
    expect((failed.body as { error: string }).error).toBeTruthy()
  }, 30_000)
})
