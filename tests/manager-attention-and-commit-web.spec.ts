import { afterEach, describe, expect, it, vi } from 'vitest'
import { realpathSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCommitWebUrl, isSafeHttpUrl } from '../src/commit-web-url.ts'
import {
  childProcessExec,
  detectWorktreeInProgressOp,
  hasPorcelainConflict,
  inspectWorktree,
  probeWorkspaceGit,
  type Exec,
} from '../src/git.ts'
import {
  buildCommitWebUrlFromRemote,
  resolveCommitWebTargetFromUrl,
  resolveRemoteCommitWebTarget,
  type ForgeServiceLike,
} from '../src/pr.ts'
import {
  handleHistory,
  handleInspectWorktree,
  handleWorktreesAll,
  type RouteDeps,
} from '../src/routes.ts'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

async function createTempRepo() {
  const cwd = realpathSync(await mkdtemp(join(tmpdir(), 'dsh-mgr-graph-')))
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
  await git('config', 'user.name', 'Tester')
  await git('config', 'user.email', 'tester@example.invalid')
  await git('config', 'core.autocrlf', 'false')
  await writeFile(join(cwd, 'file.txt'), 'init\n')
  await git('add', '.')
  await git('commit', '-m', 'initial commit')
  return { cwd, exec, git }
}

describe('low-cost worktree conflict and in-progress operation probes', () => {
  it('detects porcelain unmerged markers while ignoring normal modified/untracked lines', () => {
    expect(hasPorcelainConflict(' M src/a.ts\nA  src/b.ts\n?? temp.txt\n')).toBe(false)
    expect(hasPorcelainConflict('UU src/conflict.ts\n M src/other.ts\n')).toBe(true)
    expect(hasPorcelainConflict('AA both-added.ts\n')).toBe(true)
    expect(hasPorcelainConflict('DD both-deleted.ts\n')).toBe(true)
    expect(hasPorcelainConflict('DU deleted-by-us.ts\n')).toBe(true)
    expect(hasPorcelainConflict('UD deleted-by-them.ts\n')).toBe(true)
    expect(hasPorcelainConflict('AU added-by-us.ts\n')).toBe(true)
    expect(hasPorcelainConflict('UA added-by-them.ts\n')).toBe(true)
  })

  it('probes MERGE_HEAD / REBASE_HEAD / rebase-merge / rebase-apply / CHERRY_PICK_HEAD inside a linked worktree gitdir', async () => {
    const { cwd, exec, git } = await createTempRepo()
    const wtPath = join(cwd, '.dsh', 'gitworktree', 'feat-op')
    await mkdir(join(cwd, '.dsh', 'gitworktree'), { recursive: true })
    await git('worktree', 'add', '-b', 'feat-op', wtPath, 'HEAD')

    const wtGitDir = (await exec('git', ['rev-parse', '--git-dir'], { cwd: wtPath })).stdout.trim()
    expect(await detectWorktreeInProgressOp(wtPath)).toBeUndefined()

    // MERGE_HEAD
    await writeFile(join(wtGitDir, 'MERGE_HEAD'), `${'a'.repeat(40)}\n`)
    expect(await detectWorktreeInProgressOp(wtPath)).toBe('merge')
    const scanDuringMerge = await probeWorkspaceGit(exec, wtPath)
    expect(scanDuringMerge?.inProgressOp).toBe('merge')
    const routeDeps: RouteDeps = {
      exec,
      sectionRootDir: () => join(cwd, 'no-legacy'),
      sectionFetchBeforeCreate: () => false,
      home: () => cwd,
      envHome: () => undefined,
    }
    const allOutcome = await handleWorktreesAll(routeDeps, { workspaces: [cwd] })
    expect(allOutcome.status).toBe(200)
    const wtEntry = (allOutcome.body as { worktrees: Array<{ path: string; inProgressOp?: string }> }).worktrees
      .find(entry => entry.path === wtPath)
    expect(wtEntry?.inProgressOp).toBe('merge')
    await rm(join(wtGitDir, 'MERGE_HEAD'))

    // REBASE_HEAD
    await writeFile(join(wtGitDir, 'REBASE_HEAD'), `${'b'.repeat(40)}\n`)
    expect(await detectWorktreeInProgressOp(wtPath)).toBe('rebase')
    await rm(join(wtGitDir, 'REBASE_HEAD'))

    // rebase-merge directory
    await mkdir(join(wtGitDir, 'rebase-merge'))
    expect(await detectWorktreeInProgressOp(wtPath)).toBe('rebase')
    await rm(join(wtGitDir, 'rebase-merge'), { recursive: true })

    // rebase-apply directory
    await mkdir(join(wtGitDir, 'rebase-apply'))
    expect(await detectWorktreeInProgressOp(wtPath)).toBe('rebase')
    await rm(join(wtGitDir, 'rebase-apply'), { recursive: true })

    // CHERRY_PICK_HEAD
    await writeFile(join(wtGitDir, 'CHERRY_PICK_HEAD'), `${'c'.repeat(40)}\n`)
    expect(await detectWorktreeInProgressOp(wtPath)).toBe('cherry-pick')
    const inspectOutcome = await handleInspectWorktree(routeDeps, { path: wtPath })
    expect(inspectOutcome.status).toBe(200)
    expect(inspectOutcome.body).toMatchObject({ dirty: 0, inProgressOp: 'cherry-pick' })
    await rm(join(wtGitDir, 'CHERRY_PICK_HEAD'))
  }, 30_000)

  it('flags conflicted: true from porcelain output in inspectWorktree', async () => {
    const exec: Exec = vi.fn(async (_file, args) => {
      if (args[0] === 'status') return { code: 0, stdout: 'UU src/app.ts\n M src/ok.ts\n', stderr: '' }
      if (args[0] === 'rev-list') return { code: 0, stdout: '1\n', stderr: '' }
      return { code: 0, stdout: '', stderr: '' }
    })
    const result = await inspectWorktree(exec, '/virtual-wt')
    expect(result).toEqual({ dirty: 2, ahead: 1, conflicted: true })
  })
})

describe('multi-platform commit web URL construction and protocol safety', () => {
  const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'

  it('builds commit URLs for GitHub, GitLab (nested namespace), Gitea, Forgejo, Gitee, and forge-backed hosts', () => {
    expect(buildCommitWebUrlFromRemote('https://github.com/octo/demo.git', sha))
      .toBe(`https://github.com/octo/demo/commit/${sha}`)
    expect(buildCommitWebUrlFromRemote('git@github.com:octo/demo.git', sha))
      .toBe(`https://github.com/octo/demo/commit/${sha}`)
    expect(buildCommitWebUrlFromRemote('ssh://git@ssh.github.com:443/octo/demo.git', sha))
      .toBe(`https://github.com/octo/demo/commit/${sha}`)
    expect(buildCommitWebUrlFromRemote('git@gitlab.com:group/sub/service.git', sha))
      .toBe(`https://gitlab.com/group/sub/service/-/commit/${sha}`)
    expect(buildCommitWebUrlFromRemote('http://gitea.local:3000/team/app.git', sha))
      .toBe(`http://gitea.local:3000/team/app/commit/${sha}`)
    expect(buildCommitWebUrlFromRemote('https://forgejo.example.org/org/tool.git', sha))
      .toBe(`https://forgejo.example.org/org/tool/commit/${sha}`)
    expect(buildCommitWebUrlFromRemote('https://codeberg.org/dev/lib.git', sha))
      .toBe(`https://codeberg.org/dev/lib/commit/${sha}`)
    expect(buildCommitWebUrlFromRemote('https://gitee.com/org/repo.git', sha))
      .toBe(`https://gitee.com/org/repo/commit/${sha}`)

    // Strips embedded credentials from HTTPS remote URLs.
    expect(buildCommitWebUrlFromRemote('https://user:secret@github.com/octo/private.git', sha))
      .toBe(`https://github.com/octo/private/commit/${sha}`)

    // Custom enterprise host recognized through optional ctx.forge.
    const forge: ForgeServiceLike = {
      repositoryFromRemote: (url) => (url.includes('code.corp.internal')
        ? { forge: 'gitlab', host: 'code.corp.internal', owner: 'platform/core', name: 'engine' }
        : undefined),
      changeRequestFromUrl: () => undefined,
      changeRequestUrl: () => '',
      readiness: async () => ({ state: 'ready', message: null }),
    }
    expect(buildCommitWebUrlFromRemote('git@code.corp.internal:platform/core/engine.git', sha, forge))
      .toBe(`https://code.corp.internal/platform/core/engine/-/commit/${sha}`)
  })

  it('blocks unsafe protocols, unknown hosts, and malformed commit hashes', () => {
    expect(isSafeHttpUrl('https://github.com/a/b')).toBe(true)
    expect(isSafeHttpUrl('http://gitea.local:3000/a/b')).toBe(true)
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeHttpUrl('file:///etc/passwd')).toBe(false)
    expect(isSafeHttpUrl('https://github.com/a/b\nfoo')).toBe(false)
    expect(isSafeHttpUrl('https://user:secret@github.com/a/b')).toBe(false)
    expect(isSafeHttpUrl('https://token@github.com/a/b')).toBe(false)

    for (const malicious of [
      'javascript:alert(1)',
      'javascript:alert(1)/owner/repo',
      'data:text/html,owner/repo',
      'vbscript:msgbox(1)/a/b',
      'file:///tmp/owner/repo.git',
      'ftp://github.com/owner/repo.git',
      'https://unknown.example.com/owner/repo.git',
    ]) {
      expect(resolveCommitWebTargetFromUrl(malicious)).toBeNull()
      expect(buildCommitWebUrlFromRemote(malicious, sha)).toBeNull()
    }

    expect(buildCommitWebUrl({ provider: 'github', webBase: 'javascript:alert(1)' }, sha)).toBeNull()
    expect(buildCommitWebUrl({ provider: 'github', webBase: 'https://user:secret@github.com/octo/demo' }, sha)).toBeNull()
    expect(buildCommitWebUrl({ provider: 'github', webBase: 'https://github.com/octo/demo' }, '../etc/passwd')).toBeNull()
    expect(buildCommitWebUrl({ provider: 'github', webBase: 'https://github.com/octo/demo' }, '123')).toBeNull()
    expect(buildCommitWebUrl({ provider: 'github', webBase: 'https://github.com/octo/demo' }, `${sha}?x=1`)).toBeNull()
  })

  it('prefers explicit preferredRemote, then origin, then upstream, and exposes commitWebTarget on /history page 0', async () => {
    const remotes = [
      { name: 'upstream', url: 'https://github.com/org/app.git' },
      { name: 'origin', url: 'https://gitlab.com/fork/app.git' },
    ]
    expect(resolveRemoteCommitWebTarget(remotes)).toEqual({
      provider: 'gitlab',
      webBase: 'https://gitlab.com/fork/app',
    })
    expect(resolveRemoteCommitWebTarget(remotes, { preferredRemote: 'upstream' })).toEqual({
      provider: 'github',
      webBase: 'https://github.com/org/app',
    })

    const { cwd, exec, git } = await createTempRepo()
    await git('remote', 'add', 'origin', 'git@github.com:deepseek-ai/demo-repo.git')
    const deps = { exec } as RouteDeps
    const page0 = await handleHistory(deps, { repoPath: cwd, ref: 'refs/heads/main' })
    expect(page0.status).toBe(200)
    expect(page0.body).toMatchObject({
      commitWebTarget: {
        provider: 'github',
        webBase: 'https://github.com/deepseek-ai/demo-repo',
      },
    })

    // Subsequent pages do not re-query remotes.
    const tip = (page0.body as { tip: string }).tip
    const page1 = await handleHistory(deps, { repoPath: cwd, ref: 'refs/heads/main', tip, offset: '100' })
    expect(page1.status).toBe(200)
    expect((page1.body as { commitWebTarget?: unknown }).commitWebTarget).toBeUndefined()
  }, 30_000)
})
