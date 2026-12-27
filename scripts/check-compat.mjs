#!/usr/bin/env node
/**
 * 离线兼容门禁校验（纯 Node 零外部网络依赖）：
 *   1. package.json 的 engines.dsh 与 peerDependencies 兼容范围一致性及发布清单契约
 *   2. dsh.bundle.patch 指向的 cordis.patch.yml 存在且有效
 *   3. dsh.client.inject 声明完整性与客户端源码一致性
 *   4. locale/en.json 与 locale/zh.json 键集完全对称、无空值且 detail 路径有效
 *   5. 复核决策记录一致性（调用 docs/decisions/check.mjs）
 *
 * 用法：node scripts/check-compat.mjs
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, posix, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const REQUIRED_HOST_PEERS = [
  '@deepseek-ai/dsh-host-webserver',
  '@deepseek-ai/dsh-settings',
]

const REQUIRED_PEERS = [
  '@deepseek-ai/cordis',
  ...REQUIRED_HOST_PEERS,
  '@deepseek-ai/schemastery',
]

const REQUIRED_CLIENT_INJECTS = [
  '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-client-ui-plugin-manager',
  '@deepseek-ai/dsh-client-ui-workspace',
]

const REQUIRED_EXPORTS = [
  '.',
  './wire',
  './client',
  './locale/*.json',
  './package.json',
]

const SEMVER_LOWER_BOUND_RE = /^(?:>=|\^|~)?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/**
 * 解析单条 semver 下界表达式，返回主/次/修订号与规范化字符串；格式非法返回 null。
 * @param {string} expr
 */
export function parseLowerBound(expr) {
  const trimmed = String(expr ?? '').trim()
  const match = SEMVER_LOWER_BOUND_RE.exec(trimmed)
  if (match === null) return null
  return {
    raw: trimmed,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
    core: `${match[1]}.${match[2]}.${match[3]}${match[4] ? `-${match[4]}` : ''}`,
  }
}

/**
 * 解析以 `||` 拼接的 semver 范围，校验每个分支均合法且无空分支。
 * @param {string} range
 */
export function parseUnionRange(range) {
  if (typeof range !== 'string' || range.trim() === '') return null
  const branches = range.split('||').map((part) => part.trim())
  if (branches.some((b) => b === '')) return null
  const parsed = []
  for (const branch of branches) {
    // 允许单分支里带上限约束，例如 ">=0.3.0-rc.1 <0.5.0"；首段必须是合法下界。
    const tokens = branch.split(/\s+/).filter(Boolean)
    const lower = parseLowerBound(tokens[0])
    if (lower === null) return null
    parsed.push(lower)
  }
  return parsed
}

const MIN_SUPPORTED_DSH = {
  major: 0,
  minor: 3,
  patch: 0,
  prerelease: 'rc.1',
  core: '0.3.0-rc.1',
}

function compareCoreVersion(a, b) {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  if (a.patch !== b.patch) return a.patch - b.patch
  if (a.prerelease === b.prerelease) return 0
  if (a.prerelease === null) return 1
  if (b.prerelease === null) return -1
  return a.prerelease.localeCompare(b.prerelease)
}

/**
 * 递归扁平化 JSON 对象的全部叶子键路径，返回 Map<keyPath, value> 并收集空对象或非法值错误。
 * @param {unknown} obj
 * @param {string} prefix
 * @param {Map<string, unknown>} out
 * @param {string[]} issues
 */
export function flattenLocaleObject(obj, prefix = '', out = new Map(), issues = []) {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    issues.push(`${prefix || '<root>'}: 必须是非空 JSON 对象`)
    return { leaves: out, issues }
  }
  const entries = Object.entries(obj)
  if (entries.length === 0) {
    issues.push(`${prefix || '<root>'}: 不允许出现空对象`)
    return { leaves: out, issues }
  }
  for (const [key, value] of entries) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      flattenLocaleObject(value, path, out, issues)
    } else {
      out.set(path, value)
    }
  }
  return { leaves: out, issues }
}

/**
 * 归一化相对路径为 posix 形式（移除开头 `./`），便于与 package.json files 白名单核对。
 * @param {string} relPath
 */
function normalizeManifestPath(relPath) {
  return posix.normalize(String(relPath).replace(/\\/g, '/')).replace(/^\.\//, '')
}

function isIncludedInFiles(filesList, targetRelPath) {
  const normalized = normalizeManifestPath(targetRelPath)
  return filesList.some((entry) => {
    if (typeof entry !== 'string' || entry.startsWith('!')) return false
    const clean = normalizeManifestPath(entry).replace(/\/$/, '')
    return clean === normalized || normalized.startsWith(`${clean}/`)
  })
}

/**
 * 零依赖解析 cordis.patch.yml 的 insert 条目，提取 { id, name } 列表。
 * @param {string} yamlText
 */
export function parseCordisPatchEntries(yamlText) {
  const lines = yamlText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').trimEnd())
    .filter((line) => line.trim() !== '')

  const hasInsert = lines.some((line) => /^-\s+insert:\s*$/.test(line.trim()))
  const entries = []
  let current = null

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^-\s+insert:\s*$/.test(trimmed)) continue

    const itemMatch = /^-\s+([A-Za-z0-9_-]+):\s*(.*)$/.exec(trimmed)
    if (itemMatch !== null) {
      if (current !== null) entries.push(current)
      current = {}
      const key = itemMatch[1]
      const val = stripYamlQuotes(itemMatch[2])
      current[key] = val
      continue
    }

    const fieldMatch = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(trimmed)
    if (fieldMatch !== null && current !== null) {
      current[fieldMatch[1]] = stripYamlQuotes(fieldMatch[2])
    }
  }
  if (current !== null) entries.push(current)
  return { hasInsert, entries }
}

function stripYamlQuotes(raw) {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/**
 * 执行全部离线兼容门禁校验。
 * @param {string} [rootDir]
 * @param {{ skipDecisionCheck?: boolean }} [options]
 */
export function checkCompat(rootDir = DEFAULT_ROOT, options = {}) {
  const root = resolve(rootDir)
  const errors = []
  const checks = []

  const record = (name, localErrors) => {
    checks.push({ name, ok: localErrors.length === 0, errors: localErrors })
    for (const err of localErrors) errors.push(`[${name}] ${err}`)
  }

  // 读取 package.json
  const pkgPath = resolve(root, 'package.json')
  if (!existsSync(pkgPath)) {
    record('package.json', ['缺少根目录 package.json'])
    return { ok: false, errors, checks }
  }

  let pkg
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  } catch (error) {
    record('package.json', [`解析 package.json 失败: ${error instanceof Error ? error.message : String(error)}`])
    return { ok: false, errors, checks }
  }

  const filesList = Array.isArray(pkg.files) ? pkg.files : []
  const devDeps = pkg.devDependencies && typeof pkg.devDependencies === 'object' ? pkg.devDependencies : {}
  const peerDeps = pkg.peerDependencies && typeof pkg.peerDependencies === 'object' ? pkg.peerDependencies : {}
  const runtimeDeps = pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {}

  // 1. engines.dsh / peerDependencies 兼容范围与发布清单一致性
  {
    const errs = []
    const dshEngineRaw = pkg.engines?.dsh
    const dshEngineBounds = parseUnionRange(dshEngineRaw)
    if (dshEngineBounds === null) {
      errs.push(`engines.dsh 缺失或格式非法: ${JSON.stringify(dshEngineRaw)}`)
    }

    for (const dep of Object.keys(runtimeDeps)) {
      if (dep.startsWith('@deepseek-ai/')) {
        errs.push(`官方运行时包 ${dep} 不应放入 dependencies，请声明在 peerDependencies`)
      }
    }

    for (const peerName of REQUIRED_PEERS) {
      if (typeof peerDeps[peerName] !== 'string' || peerDeps[peerName].trim() === '') {
        errs.push(`peerDependencies 缺少必需依赖 ${peerName}`)
        continue
      }
      if (parseUnionRange(peerDeps[peerName]) === null) {
        errs.push(`peerDependencies["${peerName}"] 版本范围非法: ${peerDeps[peerName]}`)
      }
      if (typeof devDeps[peerName] !== 'string' || devDeps[peerName].trim() === '') {
        errs.push(`devDependencies 缺少 peerDependencies 镜像依赖 ${peerName}`)
      }
    }

    // 所有 peerDependencies 均需在 devDependencies 有镜像
    for (const peerName of Object.keys(peerDeps)) {
      if (typeof devDeps[peerName] !== 'string' || devDeps[peerName].trim() === '') {
        errs.push(`peerDependencies 中的 ${peerName} 未在 devDependencies 镜像声明`)
      }
    }

    // DSH 核心宿主 peer 范围互相一致，且覆盖 engines.dsh 的最低基线
    const hostPeerRanges = REQUIRED_HOST_PEERS.map((name) => [name, peerDeps[name]])
    const firstHostRange = hostPeerRanges[0]?.[1]
    for (const [name, range] of hostPeerRanges.slice(1)) {
      if (typeof firstHostRange === 'string' && typeof range === 'string' && range !== firstHostRange) {
        errs.push(
          `宿主 peerDependencies 范围不一致: ${hostPeerRanges[0][0]}="${firstHostRange}" vs ${name}="${range}"`,
        )
      }
    }

    if (dshEngineBounds !== null && typeof firstHostRange === 'string') {
      const hostBounds = parseUnionRange(firstHostRange)
      if (hostBounds !== null) {
        // 按版本号排序取最低下界
        const engineMin = [...dshEngineBounds].sort(compareCoreVersion)[0]
        const hostMin = [...hostBounds].sort(compareCoreVersion)[0]
        if (compareCoreVersion(engineMin, MIN_SUPPORTED_DSH) < 0) {
          errs.push(
            `engines.dsh 最低版本 (${engineMin.core}) 低于当前受支持下限 (${MIN_SUPPORTED_DSH.core})`,
          )
        }
        if (engineMin.core !== hostMin.core) {
          errs.push(
            `engines.dsh 最低版本 (${engineMin.core}) 与宿主 peerDependencies 最低版本 (${hostMin.core}) 不一致`,
          )
        }
        // 多段 || 分支须按主/次版本单调递增且不重复
        for (let i = 1; i < hostBounds.length; i++) {
          if (compareCoreVersion(hostBounds[i - 1], hostBounds[i]) >= 0) {
            errs.push(
              `宿主 peerDependencies 分支顺序应单调递增且不重复: "${firstHostRange}"`,
            )
            break
          }
        }
      }
    }

    // 发布白名单与 exports 关键契约
    const exportsObj = pkg.exports && typeof pkg.exports === 'object' ? pkg.exports : {}
    for (const expKey of REQUIRED_EXPORTS) {
      if (!(expKey in exportsObj)) {
        errs.push(`package.json exports 缺少必需入口 "${expKey}"`)
      }
    }
    if (!filesList.includes('!lib/**/*.map')) {
      errs.push('package.json files 缺少 "!lib/**/*.map" 排除项，会意外打包 sourcemap')
    }
    for (const mustFile of ['lib', 'locale', 'README.md', 'README.zh.md', 'CHANGELOG.md']) {
      if (!isIncludedInFiles(filesList, mustFile)) {
        errs.push(`package.json files 未收录 "${mustFile}"`)
      }
    }
    if (typeof pkg.icon === 'string' && pkg.icon.trim() !== '') {
      const iconPath = resolve(root, pkg.icon)
      if (!existsSync(iconPath)) {
        errs.push(`package.json icon 指向的文件不存在: ${pkg.icon}`)
      } else if (!isIncludedInFiles(filesList, pkg.icon)) {
        errs.push(`package.json files 未收录 icon 文件: ${pkg.icon}`)
      }
    }

    record('engines-and-peers', errs)
  }

  // 2. dsh.bundle.patch 指向 cordis.patch.yml 存在且有效
  {
    const errs = []
    const patchRel = pkg.dsh?.bundle?.patch
    if (typeof patchRel !== 'string' || patchRel.trim() === '') {
      errs.push('package.json 缺少 dsh.bundle.patch 声明')
    } else {
      const patchPath = resolve(root, patchRel)
      if (!existsSync(patchPath)) {
        errs.push(`dsh.bundle.patch 指向的文件不存在: ${patchRel}`)
      } else {
        if (!isIncludedInFiles(filesList, patchRel)) {
          errs.push(`dsh.bundle.patch (${patchRel}) 未列入 package.json files 白名单`)
        }
        const yamlText = readFileSync(patchPath, 'utf8')
        const { hasInsert, entries } = parseCordisPatchEntries(yamlText)
        if (!hasInsert) {
          errs.push(`${patchRel} 缺少 "- insert:" 声明`)
        }
        if (entries.length === 0) {
          errs.push(`${patchRel} 未包含任何 insert 条目`)
        } else {
          const matched = entries.find((e) => e.name === pkg.name)
          if (!matched) {
            errs.push(`${patchRel} 中没有 name 与 package.json name ("${pkg.name}") 匹配的条目`)
          } else if (!matched.id || matched.id.trim() === '') {
            errs.push(`${patchRel} 中对应 "${pkg.name}" 的条目缺少有效 id`)
          }
          for (const entry of entries) {
            if (!entry.id || !entry.name) {
              errs.push(`${patchRel} 存在缺少 id 或 name 的不完整条目: ${JSON.stringify(entry)}`)
            }
          }
        }
      }
    }
    record('cordis-bundle-patch', errs)
  }

  // 3. dsh.client.inject 声明完整性
  {
    const errs = []
    const clientMeta = pkg.dsh?.client
    if (!clientMeta || typeof clientMeta !== 'object') {
      errs.push('package.json 缺少 dsh.client 配置')
    } else {
      if (clientMeta.platform !== 'web') {
        errs.push(`dsh.client.platform 应为 "web"，当前为 ${JSON.stringify(clientMeta.platform)}`)
      }
      const inject = clientMeta.inject
      if (!Array.isArray(inject) || inject.length === 0) {
        errs.push('dsh.client.inject 必须为非空数组')
      } else {
        const seen = new Set()
        for (const item of inject) {
          if (typeof item !== 'string' || item.trim() === '') {
            errs.push(`dsh.client.inject 包含非法条目: ${JSON.stringify(item)}`)
            continue
          }
          if (seen.has(item)) {
            errs.push(`dsh.client.inject 存在重复条目: ${item}`)
          }
          seen.add(item)
          if (typeof devDeps[item] !== 'string' || devDeps[item].trim() === '') {
            errs.push(`dsh.client.inject 中的 "${item}" 未在 devDependencies 中声明`)
          }
        }
        for (const req of REQUIRED_CLIENT_INJECTS) {
          if (!seen.has(req)) {
            errs.push(`dsh.client.inject 缺少必需客户端宿主依赖 "${req}"`)
          }
        }

        // 若存在 src/client/index.ts，核对每条 inject 在客户端入口均有引用（防止残留无效 inject）
        const clientEntryPath = resolve(root, 'src/client/index.ts')
        if (existsSync(clientEntryPath)) {
          const clientEntry = readFileSync(clientEntryPath, 'utf8')
          for (const item of seen) {
            if (!clientEntry.includes(item)) {
              errs.push(`dsh.client.inject 声明了 "${item}"，但 src/client/index.ts 中未发现其引用`)
            }
          }
        }
      }
    }
    record('client-inject', errs)
  }

  // 4. locale/en.json 与 locale/zh.json 键集完全对称且无空值
  {
    const errs = []
    const enPath = resolve(root, 'locale/en.json')
    const zhPath = resolve(root, 'locale/zh.json')

    if (!existsSync(enPath)) errs.push('缺少 locale/en.json（宿主扫描锚点，缺失会导致中文词典静默失效）')
    if (!existsSync(zhPath)) errs.push('缺少 locale/zh.json')

    if (existsSync(enPath) && existsSync(zhPath)) {
      let enJson = null
      let zhJson = null
      try {
        enJson = JSON.parse(readFileSync(enPath, 'utf8'))
      } catch (error) {
        errs.push(`解析 locale/en.json 失败: ${error instanceof Error ? error.message : String(error)}`)
      }
      try {
        zhJson = JSON.parse(readFileSync(zhPath, 'utf8'))
      } catch (error) {
        errs.push(`解析 locale/zh.json 失败: ${error instanceof Error ? error.message : String(error)}`)
      }

      if (enJson !== null && zhJson !== null) {
        const enFlat = flattenLocaleObject(enJson)
        const zhFlat = flattenLocaleObject(zhJson)
        for (const issue of enFlat.issues) errs.push(`locale/en.json ${issue}`)
        for (const issue of zhFlat.issues) errs.push(`locale/zh.json ${issue}`)

        for (const [key, val] of enFlat.leaves) {
          if (!zhFlat.leaves.has(key)) {
            errs.push(`locale 键集不对称: locale/zh.json 缺少键 "${key}"`)
          }
          if (typeof val !== 'string' || val.trim() === '') {
            errs.push(`locale/en.json 键 "${key}" 必须是非空字符串`)
          }
        }
        for (const [key, val] of zhFlat.leaves) {
          if (!enFlat.leaves.has(key)) {
            errs.push(`locale 键集不对称: locale/en.json 缺少键 "${key}"`)
          }
          if (typeof val !== 'string' || val.trim() === '') {
            errs.push(`locale/zh.json 键 "${key}" 必须是非空字符串`)
          }
        }

        // 核对 meta.detail 指向的文档文件存在且在 files 白名单内
        for (const [label, flat] of [
          ['locale/en.json', enFlat.leaves],
          ['locale/zh.json', zhFlat.leaves],
        ]) {
          const detailRel = flat.get('meta.detail')
          if (typeof detailRel === 'string' && detailRel.trim() !== '') {
            const detailAbs = resolve(root, detailRel)
            if (!existsSync(detailAbs)) {
              errs.push(`${label} meta.detail 指向的文件不存在: ${detailRel}`)
            } else if (!isIncludedInFiles(filesList, detailRel)) {
              errs.push(`${label} meta.detail (${detailRel}) 未列入 package.json files 白名单`)
            }
          }
        }
      }
    }
    record('locale-symmetry', errs)
  }

  // 5. 复核决策记录一致性（调用 docs/decisions/check.mjs）
  if (!options.skipDecisionCheck) {
    const errs = []
    const decisionCheckPath = resolve(root, 'docs/decisions/check.mjs')
    if (!existsSync(decisionCheckPath)) {
      errs.push('缺少决策记录校验脚本 docs/decisions/check.mjs')
    } else {
      try {
        execFileSync(process.execPath, [decisionCheckPath], {
          cwd: root,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (error) {
        const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '').trim() : ''
        const stdout = error && typeof error === 'object' && 'stdout' in error ? String(error.stdout ?? '').trim() : ''
        const detail = stderr || stdout || (error instanceof Error ? error.message : String(error))
        errs.push(`决策记录校验未通过 (${relative(root, decisionCheckPath)}): ${detail}`)
      }
    }
    record('decision-records', errs)
  }

  return {
    ok: errors.length === 0,
    errors,
    checks,
  }
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const result = checkCompat(DEFAULT_ROOT)
  for (const item of result.checks) {
    console.log(`${item.ok ? 'ok' : 'FAIL'} ${item.name}`)
    for (const err of item.errors) {
      console.error(`  - ${err}`)
    }
  }
  if (!result.ok) {
    console.error(`\n兼容门禁校验失败（共 ${result.errors.length} 项错误）`)
    process.exit(1)
  }
  console.log(`\n兼容门禁校验通过（共 ${result.checks.length} 项检查）`)
}
