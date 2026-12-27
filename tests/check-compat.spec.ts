import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkCompat, parseCordisPatchEntries, parseUnionRange } from '../scripts/check-compat.mjs'

const tempDirs: string[] = []

function makeFixture(overrides: {
  pkg?: Record<string, unknown>
  patchYml?: string
  enJson?: Record<string, unknown> | null
  zhJson?: Record<string, unknown> | null
  clientIndex?: string
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-gwt-compat-'))
  tempDirs.push(root)
  mkdirSync(join(root, 'locale'), { recursive: true })
  mkdirSync(join(root, 'docs'), { recursive: true })
  mkdirSync(join(root, 'src', 'client'), { recursive: true })

  const basePkg = {
    name: '@laoyuehanni/dsh-git-worktree',
    version: '0.4.19',
    icon: './icon.svg',
    exports: {
      '.': './lib/index.js',
      './wire': './lib/wire.js',
      './client': './lib/client.js',
      './locale/*.json': './locale/*.json',
      './package.json': './package.json',
    },
    files: [
      'lib',
      'locale',
      'icon.svg',
      '!lib/**/*.map',
      'cordis.patch.yml',
      'README.md',
      'README.zh.md',
      'CHANGELOG.md',
      'docs/DETAIL.md',
      'docs/DETAIL.zh.md',
    ],
    dsh: {
      bundle: { patch: './cordis.patch.yml' },
      client: {
        platform: 'web',
        inject: [
          '@deepseek-ai/dsh-client-ui-conversation',
          '@deepseek-ai/dsh-client-ui-settings',
          '@deepseek-ai/dsh-client-ui-plugin-manager',
          '@deepseek-ai/dsh-client-ui-workspace',
        ],
      },
    },
    peerDependencies: {
      '@deepseek-ai/cordis': '^4.0.4',
      '@deepseek-ai/dsh-host-webserver': '>=0.3.0-rc.1 || >=0.4.0-alpha.1',
      '@deepseek-ai/dsh-settings': '>=0.3.0-rc.1 || >=0.4.0-alpha.1',
      '@deepseek-ai/schemastery': '^3.18.4',
    },
    devDependencies: {
      '@deepseek-ai/cordis': '^4.3.0',
      '@deepseek-ai/dsh-host-webserver': '0.4.0-rc.1',
      '@deepseek-ai/dsh-settings': '0.4.0-rc.1',
      '@deepseek-ai/schemastery': '^3.21.0',
      '@deepseek-ai/dsh-client-ui-conversation': '0.4.0-rc.1',
      '@deepseek-ai/dsh-client-ui-settings': '0.4.0-rc.1',
      '@deepseek-ai/dsh-client-ui-plugin-manager': '0.4.0-rc.1',
      '@deepseek-ai/dsh-client-ui-workspace': '0.4.0-rc.1',
    },
    engines: {
      node: '>=22.19',
      dsh: '>=0.3.0-rc.1',
    },
    ...overrides.pkg,
  }

  writeFileSync(join(root, 'package.json'), JSON.stringify(basePkg, null, 2))
  writeFileSync(join(root, 'icon.svg'), '<svg/>')
  writeFileSync(join(root, 'docs', 'DETAIL.md'), 'Detail EN\n')
  writeFileSync(join(root, 'docs', 'DETAIL.zh.md'), 'Detail ZH\n')
  writeFileSync(
    join(root, 'cordis.patch.yml'),
    overrides.patchYml ?? `- insert:\n    - id: git-worktree\n      name: '@laoyuehanni/dsh-git-worktree'\n`,
  )
  writeFileSync(
    join(root, 'src', 'client', 'index.ts'),
    overrides.clientIndex ?? [
      "import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'",
      "import type {} from '@deepseek-ai/dsh-client-ui-settings/client'",
      "import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'",
      "import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'",
    ].join('\n'),
  )
  if (overrides.enJson !== null) {
    writeFileSync(
      join(root, 'locale', 'en.json'),
      JSON.stringify(overrides.enJson ?? { meta: { title: 'Git worktree', description: 'desc', detail: 'docs/DETAIL.md' } }),
    )
  }
  if (overrides.zhJson !== null) {
    writeFileSync(
      join(root, 'locale', 'zh.json'),
      JSON.stringify(overrides.zhJson ?? { meta: { title: 'dsh git 工作树', description: '描述', detail: 'docs/DETAIL.zh.md' } }),
    )
  }
  return root
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('check-compat', () => {
  it('passes against the real repository workspace', () => {
    const result = checkCompat(resolve('.'))
    expect(result.ok, result.errors.join('\n')).toBe(true)
    expect(result.checks.map((c) => c.name)).toEqual([
      'engines-and-peers',
      'cordis-bundle-patch',
      'client-inject',
      'locale-symmetry',
      'decision-records',
    ])
  })

  it('parses multi-branch semver ranges and cordis patch entries', () => {
    const parsed = parseUnionRange('>=0.3.0-rc.1 || >=0.4.0-alpha.1')
    expect(parsed?.map((b) => b.core)).toEqual(['0.3.0-rc.1', '0.4.0-alpha.1'])
    expect(parseUnionRange('>=0.3.0 || ')).toBeNull()

    const patch = parseCordisPatchEntries(`# comment\n- insert:\n    - id: git-worktree\n      name: '@laoyuehanni/dsh-git-worktree'\n`)
    expect(patch.hasInsert).toBe(true)
    expect(patch.entries).toEqual([{ id: 'git-worktree', name: '@laoyuehanni/dsh-git-worktree' }])
  })

  it('rejects engines.dsh below the 0.3.0-rc.1 minimum window', () => {
    const root = makeFixture({
      pkg: {
        engines: { node: '>=22.19', dsh: '>=0.2.0-rc.1' },
        peerDependencies: {
          '@deepseek-ai/cordis': '^4.0.4',
          '@deepseek-ai/dsh-host-webserver': '>=0.2.0-rc.1 || >=0.3.0-rc.1 || >=0.4.0-alpha.1',
          '@deepseek-ai/dsh-settings': '>=0.2.0-rc.1 || >=0.3.0-rc.1 || >=0.4.0-alpha.1',
          '@deepseek-ai/schemastery': '^3.18.4',
        },
      },
    })
    const result = checkCompat(root, { skipDecisionCheck: true })
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('低于当前受支持下限'))).toBe(true)
  })

  it('detects engines.dsh and host peerDependencies mismatch', () => {
    const root = makeFixture({
      pkg: {
        engines: { node: '>=22.19', dsh: '>=0.4.0-alpha.1' },
      },
    })
    const result = checkCompat(root, { skipDecisionCheck: true })
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('engines.dsh 最低版本'))).toBe(true)
  })

  it('detects divergent host peerDependencies ranges', () => {
    const root = makeFixture({
      pkg: {
        peerDependencies: {
          '@deepseek-ai/cordis': '^4.0.4',
          '@deepseek-ai/dsh-host-webserver': '>=0.3.0-rc.1 || >=0.4.0-alpha.1',
          '@deepseek-ai/dsh-settings': '>=0.3.0-rc.1',
          '@deepseek-ai/schemastery': '^3.18.4',
        },
      },
    })
    const result = checkCompat(root, { skipDecisionCheck: true })
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('宿主 peerDependencies 范围不一致'))).toBe(true)
  })

  it('detects invalid cordis.patch.yml package name', () => {
    const root = makeFixture({
      patchYml: `- insert:\n    - id: git-worktree\n      name: 'wrong-package'\n`,
    })
    const result = checkCompat(root, { skipDecisionCheck: true })
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('cordis-bundle-patch'))).toBe(true)
  })

  it('detects missing or duplicate dsh.client.inject entries', () => {
    const root = makeFixture({
      pkg: {
        dsh: {
          bundle: { patch: './cordis.patch.yml' },
          client: {
            platform: 'web',
            inject: [
              '@deepseek-ai/dsh-client-ui-conversation',
              '@deepseek-ai/dsh-client-ui-conversation',
            ],
          },
        },
      },
    })
    const result = checkCompat(root, { skipDecisionCheck: true })
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('重复条目'))).toBe(true)
    expect(result.errors.some((e) => e.includes('缺少必需客户端宿主依赖'))).toBe(true)
  })

  it('detects asymmetric or blank locale keys', () => {
    const root = makeFixture({
      enJson: { meta: { title: 'Git worktree', description: '   ', detail: 'docs/DETAIL.md', extra: 'only-en' } },
      zhJson: { meta: { title: 'dsh git 工作树', description: '描述', detail: 'docs/DETAIL.zh.md' } },
    })
    const result = checkCompat(root, { skipDecisionCheck: true })
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('locale/zh.json 缺少键 "meta.extra"'))).toBe(true)
    expect(result.errors.some((e) => e.includes('locale/en.json 键 "meta.description" 必须是非空字符串'))).toBe(true)
  })
})
