import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { childProcessExec, type Exec } from '../src/git.ts'
import { readHistory, resetAuthorCache } from '../src/history.ts'
import { buildCanonicalPrUrl, classifyRemotes, formatPrBranchName, parsePrInput, resolvePrTarget, type ForgeServiceLike } from '../src/pr.ts'
import { handleHistory, handlePrResolve, type RouteDeps } from '../src/routes.ts'

const dirs: string[] = []
afterEach(async () => {
  resetAuthorCache()
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }).catch(() => {})
})

async function makeRepo() {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-wave3-'))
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
  await git('config', 'core.autocrlf', 'false')
  return { cwd, exec, git }
}

describe('Wave 3 server-side history search (query, hash prefix, exact author)', () => {
  it('filters across full branch history by subject text, exact author, and short commit hash', async () => {
    const { cwd, exec, git } = await makeRepo()
    await git('config', 'user.email', 'a@example.invalid')
    await git('config', 'user.name', 'Alice')
    await writeFile(join(cwd, 'a.txt'), '1\n')
    await git('add', '.')
    await git('commit', '-m', 'feat(auth): add login flow')
    const loginOid = await git('rev-parse', 'HEAD')

    await git('config', 'user.name', 'Alice Smith')
    await writeFile(join(cwd, 'b.txt'), '2\n')
    await git('add', '.')
    await git('commit', '-m', 'fix(cart): rounding issue')

    await git('config', 'user.name', 'Bob')
    await writeFile(join(cwd, 'c.txt'), '3\n')
    await git('add', '.')
    await git('commit', '-m', 'docs: update readme')

    // Exact author filter must match Alice only, NOT Alice Smith.
    const byAlice = await readHistory(exec, cwd, 'refs/heads/main', undefined, 0, undefined, { author: 'Alice' })
    expect(byAlice.commits.map(c => c.author)).toEqual(['Alice'])

    // Case-insensitive subject grep via route handler.
    const byQuery = await handleHistory({ exec } as RouteDeps, {
      repoPath: cwd,
      ref: 'refs/heads/main',
      query: 'ROUNDING',
    })
    expect(byQuery.status).toBe(200)
    expect((byQuery.body as { commits: { subject: string }[] }).commits.map(c => c.subject)).toEqual(['fix(cart): rounding issue'])

    // Short hash prefix search finds the exact commit.
    const byHash = await readHistory(exec, cwd, 'refs/heads/main', undefined, 0, undefined, { query: loginOid.slice(0, 7) })
    expect(byHash.commits[0]?.oid).toBe(loginOid)
  }, 30_000)
})

describe('Wave 3 PR/MR extended providers (Gitea, Forgejo, Gitee), SSH aliases, custom ports, and existing worktree meta', () => {
  it('parses Gitea/Forgejo and Gitee pull URLs and builds canonical URLs preserving custom port and protocol', () => {
    const giteaUrl = parsePrInput('http://gitea.local:3000/team/app/pulls/12/files')
    expect(giteaUrl).toEqual({
      kind: 'url',
      provider: 'gitea',
      host: 'gitea.local',
      owner: 'team',
      repo: 'app',
      number: 12,
      canonicalUrl: 'http://gitea.local:3000/team/app/pulls/12',
    })
    expect(formatPrBranchName('gitea', 12)).toBe('gitea-pr-12')

    const giteeUrl = parsePrInput('https://gitee.com/org/repo/pulls/88')
    expect(giteeUrl).toEqual({
      kind: 'url',
      provider: 'gitee',
      host: 'gitee.com',
      owner: 'org',
      repo: 'repo',
      number: 88,
      canonicalUrl: 'https://gitee.com/org/repo/pulls/88',
    })
    expect(formatPrBranchName('gitee', 88)).toBe('gitee-pr-88')

    const remotes = classifyRemotes([{ name: 'origin', url: 'http://gitea.local:3000/team/app.git' }])
    expect(remotes[0]?.provider).toBe('gitea')
    expect(buildCanonicalPrUrl(remotes[0]!, 'gitea', 12)).toBe('http://gitea.local:3000/team/app/pulls/12')
  })

  it('matches GitHub web URLs against SSH host aliases like ssh.github.com and github-work', () => {
    const remotes = classifyRemotes([{ name: 'origin', url: 'git@github-work:acme/shop.git' }])
    const resolved = resolvePrTarget({
      repoRoot: '/repo',
      input: 'https://github.com/acme/shop/pull/42',
      remotes,
      worktrees: [],
      localBranches: ['main'],
    })
    expect(resolved.provider).toBe('github')
    expect(resolved.number).toBe(42)
    expect(resolved.remote).toBe('origin')
    expect(resolved.localBranch).toBe('github-pr-42')
  })

  it('still fetches PR metadata via forge for an already-checked-out PR worktree', async () => {
    const fetchChecks = vi.fn(async () => ({
      url: 'https://github.com/acme/shop/pull/7',
      title: 'Fix checkout totals',
      state: 'merged' as const,
      draft: false,
      author: 'alice',
      headBranch: 'fix-totals',
      baseBranch: 'main',
    }))
    const forge: ForgeServiceLike = {
      repositoryFromRemote: () => ({ forge: 'github', host: 'github.com', owner: 'acme', name: 'shop' }),
      changeRequestFromUrl: () => undefined,
      changeRequestUrl: ref => `https://${ref.repository.host}/${ref.repository.owner}/${ref.repository.name}/pull/${ref.number}`,
      readiness: async () => ({ state: 'ready', message: null }),
      fetchChecks,
    }
    const exec = vi.fn<Exec>(async (_f, args) => {
      const cmd = args.join(' ')
      if (cmd.startsWith('rev-parse --show-toplevel')) return { code: 0, stdout: '/repo\n/repo/.git\nmain\n', stderr: '' }
      if (cmd.startsWith('for-each-ref refs/heads')) return { code: 0, stdout: 'main\ngithub-pr-7\n', stderr: '' }
      if (cmd.startsWith('for-each-ref refs/remotes')) return { code: 0, stdout: 'origin/main\n', stderr: '' }
      if (cmd.startsWith('worktree list')) {
        return {
          code: 0,
          stdout: 'worktree /repo\nHEAD 111\nbranch refs/heads/main\n\nworktree /repo/.dsh/gitworktree/github-pr-7\nHEAD 222\nbranch refs/heads/github-pr-7\n',
          stderr: '',
        }
      }
      if (cmd.startsWith('remote -v')) return { code: 0, stdout: 'origin\thttps://github.com/acme/shop.git (fetch)\n', stderr: '' }
      return { code: 0, stdout: '', stderr: '' }
    })
    const deps: RouteDeps = {
      exec,
      sectionRootDir: () => undefined,
      sectionFetchBeforeCreate: () => false,
      forge: () => forge,
      home: () => '/home',
      envHome: () => undefined,
      dirExists: () => true,
    }
    const res = await handlePrResolve(deps, { repoPath: '/repo', input: '7' })
    expect(res.status).toBe(200)
    expect(fetchChecks).toHaveBeenCalledTimes(1)
    expect(res.body).toMatchObject({
      existingWorktreePath: join('/repo', '.dsh', 'gitworktree', 'github-pr-7'),
      meta: { title: 'Fix checkout totals', state: 'merged' },
    })
  })
})
