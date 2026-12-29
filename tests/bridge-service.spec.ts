import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply, createGitWorktreeBridgeService, type GitWorktreeBridgeService } from '../src/index.js'
import { childProcessExec } from '../src/git.js'
import type { RouteDeps } from '../src/routes.js'

const cleanupDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanupDirs.push(dir)
  return dir
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Author',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim()
}

function initRepo(dir: string, initialBranch = 'main'): void {
  mkdirSync(dir, { recursive: true })
  runGit(dir, ['init', '-b', initialBranch])
  runGit(dir, ['config', 'user.name', 'Test Author'])
  runGit(dir, ['config', 'user.email', 'test@example.com'])
  writeFileSync(join(dir, 'README.md'), '# demo\n', 'utf8')
  runGit(dir, ['add', 'README.md'])
  runGit(dir, ['commit', '-m', 'init'])
}

function makeDeps(overrides: Partial<RouteDeps> = {}): RouteDeps {
  return {
    exec: childProcessExec,
    sectionRootDir: () => undefined,
    sectionFetchBeforeCreate: () => false,
    sectionPostCreateCopyFiles: () => [],
    home: () => tmpdir(),
    envHome: () => undefined,
    ...overrides,
  }
}

afterEach(() => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('GitWorktreeBridgeService (apiVersion: 1)', () => {
  it('inspectRepo handles git repos, non-git directories, and missing paths cleanly', async () => {
    const root = makeTempDir('dsh-gw-bridge-inspect-')
    const repoDir = join(root, 'repo')
    const plainDir = join(root, 'docs')
    initRepo(repoDir, 'main')
    runGit(repoDir, ['branch', 'develop'])
    mkdirSync(plainDir, { recursive: true })

    const svc = createGitWorktreeBridgeService(() => makeDeps())
    expect(svc.apiVersion).toBe(1)

    const gitRes = await svc.inspectRepo(repoDir)
    expect(gitRes.isGitRepo).toBe(true)
    expect(gitRes.currentBranch).toBe('main')
    expect(gitRes.branches).toEqual(expect.arrayContaining(['main', 'develop']))

    const nonGitRes = await svc.inspectRepo(plainDir)
    expect(nonGitRes).toEqual({ isGitRepo: false })

    const missingRes = await svc.inspectRepo(join(root, 'does-not-exist'))
    expect(missingRes).toEqual({ isGitRepo: false })
  })

  it('ensureWorktree creates in .dsh/gitworktree/<sanitized>, writes exclude & copies .worktreeinclude, and reuses idempotently', async () => {
    const root = makeTempDir('dsh-gw-bridge-ensure-')
    const repoDir = join(root, 'app')
    initRepo(repoDir, 'main')
    runGit(repoDir, ['branch', 'release'])
    writeFileSync(join(repoDir, '.worktreeinclude'), '.env.local\n', 'utf8')
    writeFileSync(join(repoDir, '.env.local'), 'PORT=3000\n', 'utf8')

    const svc = createGitWorktreeBridgeService(() => makeDeps())

    // 1. Create new branch from explicit baseBranch.
    const created = await svc.ensureWorktree({
      repoPath: repoDir,
      branch: 'feat/weather-alert',
      baseBranch: 'release',
      registerWorkspace: false,
    })
    expect(created.reused).toBe(false)
    expect(created.branch).toBe('feat/weather-alert')
    expect(created.worktreePath.replace(/\\/g, '/')).toMatch(/\/\.dsh\/gitworktree\/feat-weather-alert$/)
    expect(existsSync(created.worktreePath)).toBe(true)
    expect(readFileSync(join(created.worktreePath, '.env.local'), 'utf8')).toBe('PORT=3000\n')

    const excludeText = readFileSync(join(repoDir, '.git', 'info', 'exclude'), 'utf8')
    expect(excludeText).toContain('/.dsh/gitworktree/')

    // 2. Calling again reuses the existing live linked worktree.
    const reused = await svc.ensureWorktree({
      repoPath: repoDir,
      branch: 'feat/weather-alert',
      registerWorkspace: false,
    })
    expect(reused.reused).toBe(true)
    expect(reused.worktreePath).toBe(created.worktreePath)

    // 3. Existing local branch without a worktree attaches cleanly without creating a duplicate branch.
    const existingLocal = await svc.ensureWorktree({
      repoPath: repoDir,
      branch: 'release',
      registerWorkspace: false,
    })
    expect(existingLocal.reused).toBe(false)
    expect(existingLocal.branch).toBe('release')
    expect(existsSync(existingLocal.worktreePath)).toBe(true)
  })

  it('ensureWorktree rejects branches already checked out in the main worktree instead of returning main repo path', async () => {
    const root = makeTempDir('dsh-gw-bridge-collision-')
    const repoDir = join(root, 'repo')
    initRepo(repoDir, 'main')

    const svc = createGitWorktreeBridgeService(() => makeDeps())

    await expect(
      svc.ensureWorktree({
        repoPath: repoDir,
        branch: 'main',
        registerWorkspace: false,
      }),
    ).rejects.toThrow(/already checked out in the main worktree/)
  })

  it('inspectWorktree reports dirty files, ahead count vs upstream, and missing directory gracefully', async () => {
    const root = makeTempDir('dsh-gw-bridge-status-')
    const bareRemote = join(root, 'origin.git')
    const repoDir = join(root, 'repo')
    mkdirSync(bareRemote, { recursive: true })
    runGit(bareRemote, ['init', '--bare'])
    initRepo(repoDir, 'main')
    runGit(repoDir, ['remote', 'add', 'origin', bareRemote])
    runGit(repoDir, ['push', '-u', 'origin', 'main'])

    const svc = createGitWorktreeBridgeService(() => makeDeps())
    const wt = await svc.ensureWorktree({
      repoPath: repoDir,
      branch: 'feat/alert',
      baseBranch: 'main',
      registerWorkspace: false,
    })
    runGit(wt.worktreePath, ['push', '-u', 'origin', 'feat/alert'])

    const clean = await svc.inspectWorktree(wt.worktreePath)
    expect(clean.exists).toBe(true)
    expect(clean.uncommittedCount).toBe(0)
    expect(clean.dirty).toBe(0)
    expect(clean.aheadCount).toBe(0)
    expect(clean.ahead).toBe(0)
    expect(clean.branch).toBe('feat/alert')

    // Add 1 commit ahead of upstream + 2 uncommitted files.
    writeFileSync(join(wt.worktreePath, 'committed.txt'), 'ok\n', 'utf8')
    runGit(wt.worktreePath, ['add', 'committed.txt'])
    runGit(wt.worktreePath, ['commit', '-m', 'ahead commit'])
    writeFileSync(join(wt.worktreePath, 'dirty-1.txt'), 'a\n', 'utf8')
    writeFileSync(join(wt.worktreePath, 'dirty-2.txt'), 'b\n', 'utf8')

    const dirty = await svc.inspectWorktree(wt.worktreePath)
    expect(dirty.exists).toBe(true)
    expect(dirty.uncommittedCount).toBe(2)
    expect(dirty.dirty).toBe(2)
    expect(dirty.aheadCount).toBe(1)
    expect(dirty.ahead).toBe(1)
    expect(dirty.branch).toBe('feat/alert')

    const missing = await svc.inspectWorktree(join(root, 'missing-wt'))
    expect(missing).toEqual({ exists: false, uncommittedCount: 0, dirty: 0 })
  })

  it('removeWorktree refuses dirty without force, removes with force while keeping local branch, and prunes stale slots', async () => {
    const root = makeTempDir('dsh-gw-bridge-remove-')
    const repoDir = join(root, 'repo')
    initRepo(repoDir, 'main')

    const svc = createGitWorktreeBridgeService(() => makeDeps())
    const wt = await svc.ensureWorktree({
      repoPath: repoDir,
      branch: 'feat/cleanup',
      baseBranch: 'main',
      registerWorkspace: false,
    })
    writeFileSync(join(wt.worktreePath, 'uncommitted.txt'), 'wip\n', 'utf8')

    // Without force, git refuses removing a dirty worktree.
    await expect(svc.removeWorktree({ worktreePath: wt.worktreePath })).rejects.toThrow()
    expect(existsSync(wt.worktreePath)).toBe(true)

    // With force, directory is removed and local branch stays intact.
    const removed = await svc.removeWorktree({ worktreePath: wt.worktreePath, force: true })
    expect(removed).toEqual({ removed: true })
    expect(existsSync(wt.worktreePath)).toBe(false)
    const branchesAfter = runGit(repoDir, ['branch', '--list', 'feat/cleanup'])
    expect(branchesAfter).toContain('feat/cleanup')

    // Stale slot manually deleted on disk is pruned cleanly via inferred repoRoot.
    const wt2 = await svc.ensureWorktree({
      repoPath: repoDir,
      branch: 'feat/stale',
      baseBranch: 'main',
      registerWorkspace: false,
    })
    rmSync(wt2.worktreePath, { recursive: true, force: true })
    const pruned = await svc.removeWorktree({ worktreePath: wt2.worktreePath })
    expect(pruned).toEqual({ removed: true })

    // Completely unrelated non-existent path answers `{ removed: false }` without throwing.
    expect(await svc.removeWorktree({ worktreePath: join(root, 'nowhere') })).toEqual({ removed: false })

    // Never allow removing the main checkout.
    await expect(svc.removeWorktree({ worktreePath: repoDir, force: true })).rejects.toThrow(/main worktree/)
  })

  it('mounts and unmounts gitWorktreeService via Cordis apply() without breaking minimal contexts', async () => {
    const ctx = new Context()
    let injectedService: GitWorktreeBridgeService | undefined
    ctx.inject(['gitWorktreeService'], (scope) => {
      injectedService = scope.gitWorktreeService
    })

    const plugin = await ctx.plugin({ name: 'dsh-git-worktree', apply }, {})
    expect(ctx.gitWorktreeService).toBeDefined()
    expect(ctx.gitWorktreeService?.apiVersion).toBe(1)
    expect(injectedService).toBe(ctx.gitWorktreeService)

    await plugin.dispose()
    expect(ctx.gitWorktreeService).toBeUndefined()
  })
})
