import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  childProcessExec,
  FETCH_BASE_TIMEOUT_MS,
  probeRepo,
  probeWorkspaceGit,
  type Exec,
} from '../src/git.ts'
import {
  handleCreateWorktree,
  handleInitialCommit,
  handleStatus,
  type RouteDeps,
} from '../src/routes.ts'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

async function makeTempDir(prefix: string): Promise<string> {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), prefix)))
  dirs.push(dir)
  return dir
}

function makeSafeExec(hooksRoot: string, recorder?: Array<{ args: readonly string[]; timeoutMs?: number; nonInteractive?: boolean }>): Exec {
  return (file, args, options) => {
    if (file === 'git' && recorder !== undefined) {
      recorder.push({
        args: [...args],
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        ...(options.nonInteractive === undefined ? {} : { nonInteractive: options.nonInteractive }),
      })
    }
    return childProcessExec(
      file,
      ['-c', `core.hooksPath=${join(hooksRoot, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args],
      options,
    )
  }
}

async function runGit(exec: Exec, cwd: string, ...args: string[]): Promise<string> {
  const res = await exec('git', args, { cwd })
  if (res.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${res.stderr}`)
  return res.stdout.trim()
}

async function setupRemoteAndClone() {
  const root = await makeTempDir('dsh-create-polish-')
  const bareDir = join(root, 'origin.git')
  const seedDir = join(root, 'seed')
  const localDir = join(root, 'local')
  const recorded: Array<{ args: readonly string[]; timeoutMs?: number; nonInteractive?: boolean }> = []
  const exec = makeSafeExec(root, recorded)

  await runGit(exec, root, 'init', '--bare', '-b', 'main', bareDir)
  await runGit(exec, root, 'init', '-b', 'main', seedDir)
  await runGit(exec, seedDir, 'config', 'user.name', 'Test User')
  await runGit(exec, seedDir, 'config', 'user.email', 'test@example.invalid')
  await runGit(exec, seedDir, 'config', 'core.autocrlf', 'false')
  await writeFile(join(seedDir, 'README.md'), 'v1\n')
  await runGit(exec, seedDir, 'add', '.')
  await runGit(exec, seedDir, 'commit', '-m', 'init')
  await runGit(exec, seedDir, 'remote', 'add', 'origin', bareDir)
  await runGit(exec, seedDir, 'push', '-u', 'origin', 'main')

  // Create two extra remote branches on origin.
  await runGit(exec, seedDir, 'checkout', '-b', 'feat/remote-base')
  await writeFile(join(seedDir, 'feat.txt'), 'remote v1\n')
  await runGit(exec, seedDir, 'add', '.')
  await runGit(exec, seedDir, 'commit', '-m', 'remote feat v1')
  await runGit(exec, seedDir, 'push', '-u', 'origin', 'feat/remote-base')

  await runGit(exec, seedDir, 'checkout', 'main')
  await runGit(exec, seedDir, 'checkout', '-b', 'other-branch')
  await writeFile(join(seedDir, 'other.txt'), 'other v1\n')
  await runGit(exec, seedDir, 'add', '.')
  await runGit(exec, seedDir, 'commit', '-m', 'other v1')
  await runGit(exec, seedDir, 'push', '-u', 'origin', 'other-branch')

  // Clone into localDir.
  await runGit(exec, root, 'clone', bareDir, localDir)
  await runGit(exec, localDir, 'config', 'user.name', 'Test User')
  await runGit(exec, localDir, 'config', 'user.email', 'test@example.invalid')
  await runGit(exec, localDir, 'config', 'core.autocrlf', 'false')

  // Advance all three branches on origin via seedDir without fetching in localDir.
  await runGit(exec, seedDir, 'checkout', 'main')
  await writeFile(join(seedDir, 'README.md'), 'v2 from remote\n')
  await runGit(exec, seedDir, 'add', '.')
  await runGit(exec, seedDir, 'commit', '-m', 'main v2')
  await runGit(exec, seedDir, 'push', 'origin', 'main')
  const remoteMainV2 = await runGit(exec, seedDir, 'rev-parse', 'HEAD')

  await runGit(exec, seedDir, 'checkout', 'feat/remote-base')
  await writeFile(join(seedDir, 'feat.txt'), 'remote v2\n')
  await runGit(exec, seedDir, 'add', '.')
  await runGit(exec, seedDir, 'commit', '-m', 'remote feat v2')
  await runGit(exec, seedDir, 'push', 'origin', 'feat/remote-base')
  const remoteFeatV2 = await runGit(exec, seedDir, 'rev-parse', 'HEAD')

  await runGit(exec, seedDir, 'checkout', 'other-branch')
  await writeFile(join(seedDir, 'other.txt'), 'other v2\n')
  await runGit(exec, seedDir, 'add', '.')
  await runGit(exec, seedDir, 'commit', '-m', 'other v2')
  await runGit(exec, seedDir, 'push', 'origin', 'other-branch')
  const remoteOtherV2 = await runGit(exec, seedDir, 'rev-parse', 'HEAD')

  // Remove FETCH_HEAD left by clone so we can verify --no-write-fetch-head.
  await rm(join(localDir, '.git', 'FETCH_HEAD'), { force: true }).catch(() => {})
  recorded.length = 0

  const deps = (overrides: Partial<RouteDeps> = {}): RouteDeps => ({
    exec,
    sectionRootDir: () => undefined,
    sectionFetchBeforeCreate: () => false,
    home: () => root,
    envHome: () => undefined,
    ...overrides,
  })

  return { root, bareDir, seedDir, localDir, exec, recorded, deps, remoteMainV2, remoteFeatV2, remoteOtherV2 }
}

describe('Create worktree polish — targeted base fetch (real git)', () => {
  it('fetches only the targeted remote branch with exact safe flags and creates worktree at latest tip', async () => {
    const { localDir, exec, recorded, deps, remoteFeatV2, remoteOtherV2 } = await setupRemoteAndClone()
    const otherBefore = await runGit(exec, localDir, 'rev-parse', 'refs/remotes/origin/other-branch')
    expect(otherBefore).not.toBe(remoteOtherV2)

    const res = await handleCreateWorktree(deps(), {
      repoPath: localDir,
      branch: 'origin/feat/remote-base',
      fetchBase: true,
    })
    expect(res.status).toBe(200)
    const body = res.body as { path: string; created: boolean }
    expect(body.created).toBe(true)

    // Verify exact argv array, non-interactive guard, and timeout protection.
    const fetchCall = recorded.find(call => call.args[0] === 'fetch')
    expect(fetchCall).toBeDefined()
    expect(fetchCall!.args).toEqual([
      'fetch',
      '--no-tags',
      '--no-recurse-submodules',
      '--no-write-fetch-head',
      '--no-auto-maintenance',
      'origin',
      '+refs/heads/feat/remote-base:refs/remotes/origin/feat/remote-base',
    ])
    expect(fetchCall!.nonInteractive).toBe(true)
    expect(fetchCall!.timeoutMs).toBe(FETCH_BASE_TIMEOUT_MS)

    // New worktree sits on latest remote commit.
    expect(await runGit(exec, body.path, 'rev-parse', 'HEAD')).toBe(remoteFeatV2)
    expect(await readFile(join(body.path, 'feat.txt'), 'utf8')).toBe('remote v2\n')

    // Unrelated remote branch was NOT fetched and FETCH_HEAD was NOT written.
    expect(await runGit(exec, localDir, 'rev-parse', 'refs/remotes/origin/other-branch')).toBe(otherBefore)
    expect(existsSync(join(localDir, '.git', 'FETCH_HEAD'))).toBe(false)
  }, 30_000)

  it('fetches upstream for a tracked local branch on cutout without touching main checkout, and preserves ahead local commits', async () => {
    const { localDir, exec, deps, remoteMainV2 } = await setupRemoteAndClone()
    const mainBefore = await runGit(exec, localDir, 'rev-parse', 'HEAD')
    expect(mainBefore).not.toBe(remoteMainV2)

    // Cutout from tracked local main -> new branch gets latest origin/main while main checkout stays untouched.
    const cutRes = await handleCreateWorktree(deps(), {
      repoPath: localDir,
      branch: 'main',
      cutout: true,
      name: 'feat/from-latest-main',
      fetchBase: true,
    })
    expect(cutRes.status).toBe(200)
    const cutPath = (cutRes.body as { path: string }).path
    expect(await runGit(exec, cutPath, 'rev-parse', 'HEAD')).toBe(remoteMainV2)
    expect(await readFile(join(cutPath, 'README.md'), 'utf8')).toBe('v2 from remote\n')
    expect(await runGit(exec, localDir, 'rev-parse', 'HEAD')).toBe(mainBefore)

    // When local branch is ahead of upstream, cutout keeps local ahead commit.
    await runGit(exec, localDir, 'merge', '--ff-only', 'origin/main')
    await writeFile(join(localDir, 'local-only.txt'), 'ahead\n')
    await runGit(exec, localDir, 'add', '.')
    await runGit(exec, localDir, 'commit', '-m', 'local ahead')
    const aheadOid = await runGit(exec, localDir, 'rev-parse', 'HEAD')

    const aheadCut = await handleCreateWorktree(deps(), {
      repoPath: localDir,
      branch: 'main',
      cutout: true,
      name: 'feat/from-ahead-main',
      fetchBase: true,
    })
    expect(aheadCut.status).toBe(200)
    const aheadPath = (aheadCut.body as { path: string }).path
    expect(await runGit(exec, aheadPath, 'rev-parse', 'HEAD')).toBe(aheadOid)
  }, 30_000)

  it('fast-forwards an unchecked-out tracked local branch cleanly when fetchBase=true and cutout=false', async () => {
    const { localDir, exec, deps, remoteOtherV2 } = await setupRemoteAndClone()
    // Create local tracking branch at old origin/other-branch commit without checking it out.
    await runGit(exec, localDir, 'branch', '--track', 'other-branch', 'origin/other-branch')
    const oldLocal = await runGit(exec, localDir, 'rev-parse', 'refs/heads/other-branch')
    expect(oldLocal).not.toBe(remoteOtherV2)

    const res = await handleCreateWorktree(deps(), {
      repoPath: localDir,
      branch: 'other-branch',
      fetchBase: true,
    })
    expect(res.status).toBe(200)
    const wtPath = (res.body as { path: string }).path
    expect(await runGit(exec, wtPath, 'rev-parse', 'HEAD')).toBe(remoteOtherV2)
  }, 30_000)

  it('aborts worktree creation cleanly without leaving partial directories or branches when fetchBase fails', async () => {
    const { localDir, exec, deps } = await setupRemoteAndClone()
    const missingRemotePath = join(localDir, '..', 'does-not-exist.git')
    await runGit(exec, localDir, 'remote', 'set-url', 'origin', missingRemotePath)

    const res = await handleCreateWorktree(deps(), {
      repoPath: localDir,
      branch: 'origin/feat/remote-base',
      fetchBase: true,
    })
    expect(res.status).toBeGreaterThanOrEqual(400)
    const errorMsg = (res.body as { error: string }).error
    expect(errorMsg).toContain('remote "origin"')

    // Zero leftover directories, worktrees, or local twin branches.
    expect(existsSync(join(localDir, '.dsh', 'gitworktree'))).toBe(false)
    const wtList = await runGit(exec, localDir, 'worktree', 'list', '--porcelain')
    expect(wtList.split('\n').filter(line => line.startsWith('worktree '))).toHaveLength(1)
    const localRefs = await runGit(exec, localDir, 'for-each-ref', 'refs/heads', '--format=%(refname:short)')
    expect(localRefs.split('\n')).toEqual(['main'])
  }, 30_000)

  it('returns 504 on fetchBase timeout and leaves no partial directory behind', async () => {
    const { localDir, exec, deps } = await setupRemoteAndClone()
    const timeoutExec: Exec = (file, args, options) => {
      if (file === 'git' && args[0] === 'fetch') {
        return Promise.resolve({
          code: 1,
          stdout: '',
          stderr: 'Git command timed out; check the remote before retrying.',
        })
      }
      return exec(file, args, options)
    }

    const res = await handleCreateWorktree(deps({ exec: timeoutExec }), {
      repoPath: localDir,
      branch: 'main',
      cutout: true,
      name: 'feat/timed-out',
      fetchBase: true,
    })
    expect(res.status).toBe(504)
    expect((res.body as { error: string }).error).toContain('timed out')
    expect(existsSync(join(localDir, '.dsh', 'gitworktree'))).toBe(false)
  }, 30_000)
})

describe('Create worktree polish — unborn HEAD / 0-commit repo recovery (real git)', () => {
  it('detects unborn HEAD, creates an explicit empty initial commit without touching existing/staged files, and unlocks worktree creation', async () => {
    const root = await makeTempDir('dsh-unborn-')
    const exec = makeSafeExec(root)
    await runGit(exec, root, 'init', '-b', 'main')
    await runGit(exec, root, 'config', 'user.name', 'Test User')
    await runGit(exec, root, 'config', 'user.email', 'test@example.invalid')

    // Populate working tree with BOTH an untracked file and a staged file.
    await writeFile(join(root, 'untracked.txt'), 'keep untracked\n')
    await writeFile(join(root, 'staged.txt'), 'keep staged\n')
    await runGit(exec, root, 'add', 'staged.txt')

    // 1. Probes and /status recognize the unborn repo instead of returning repo: false.
    const probed = await probeRepo(exec, root)
    expect(probed).toBeDefined()
    expect(probed!.unborn).toBe(true)
    expect(probed!.currentBranch).toBe('main')
    expect(probed!.branches).toEqual([])

    const wsFacts = await probeWorkspaceGit(exec, root)
    expect(wsFacts).toBeDefined()
    expect(wsFacts!.main).toBe(true)
    expect(wsFacts!.branch).toBeNull()

    const deps: RouteDeps = {
      exec,
      sectionRootDir: () => undefined,
      sectionFetchBeforeCreate: () => false,
      home: () => root,
      envHome: () => undefined,
    }
    const beforeStatus = await handleStatus(deps, root)
    expect(beforeStatus.status).toBe(200)
    expect(beforeStatus.body).toMatchObject({
      repo: true,
      unborn: true,
      currentBranch: 'main',
      branches: [],
    })

    // 2. Explicit empty initial commit succeeds without committing staged or untracked files.
    const initRes = await handleInitialCommit(deps, { repoPath: root })
    expect(initRes.status).toBe(200)
    const initBody = initRes.body as { branch: string; oid: string }
    expect(initBody.branch).toBe('main')
    expect(initBody.oid).toMatch(/^[0-9a-f]{40}$/)

    expect(await runGit(exec, root, 'log', '-1', '--pretty=%s')).toBe('Initial commit')
    const committedFiles = await runGit(exec, root, 'diff-tree', '--no-commit-id', '--name-only', '-r', '--root', 'HEAD')
    expect(committedFiles).toBe('')

    const statusPorcelain = await runGit(exec, root, 'status', '--porcelain')
    expect(statusPorcelain).toContain('A  staged.txt')
    expect(statusPorcelain).toContain('?? untracked.txt')

    // 3. Re-running /initial-commit on a non-empty repo is rejected with 400.
    const secondInit = await handleInitialCommit(deps, { repoPath: root })
    expect(secondInit.status).toBe(400)

    // 4. Subsequent /status clears unborn and worktree creation succeeds cleanly.
    const afterStatus = await handleStatus(deps, root)
    expect(afterStatus.status).toBe(200)
    expect(afterStatus.body).toMatchObject({
      repo: true,
      currentBranch: 'main',
    })
    expect((afterStatus.body as { unborn?: boolean }).unborn).toBeUndefined()
    expect((afterStatus.body as { branches: Array<{ name: string }> }).branches.map(b => b.name)).toContain('main')

    const wtRes = await handleCreateWorktree(deps, {
      repoPath: root,
      branch: 'main',
      cutout: true,
      name: 'feat/first-wt',
    })
    expect(wtRes.status).toBe(200)
    expect((wtRes.body as { created: boolean }).created).toBe(true)
  }, 30_000)
})
