/**
 * Pure, runtime-agnostic helpers for constructing and validating remote web
 * URLs for Git commits. Shared by both the host routes and the browser client
 * so protocol validation cannot drift across the wire boundary.
 */

import type { CommitWebTarget, PrProviderKind } from './wire.js'

const COMMIT_OID_PATTERN = /^[0-9a-f]{7,64}$/i
const CONTROL_OR_SPACE_PATTERN = /[\u0000-\u001f\u007f\s]/
const SUPPORTED_PROVIDERS: ReadonlySet<PrProviderKind> = new Set([
  'github',
  'gitlab',
  'gitea',
  'gitee',
])

/**
 * Strictly verify that a URL uses an `http:` or `https:` scheme with a
 * non-empty hostname, no embedded credentials, and no control/whitespace
 * characters.
 */
export function isSafeHttpUrl(rawUrl: string): boolean {
  if (rawUrl === '' || CONTROL_OR_SPACE_PATTERN.test(rawUrl)) return false
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  const protocol = parsed.protocol.toLowerCase()
  if (protocol !== 'https:' && protocol !== 'http:') return false
  if (parsed.username !== '' || parsed.password !== '') return false
  return parsed.hostname !== ''
}

/**
 * Build the browser commit URL from a validated {@link CommitWebTarget} and a
 * commit hash.
 * - GitHub / Gitea / Forgejo / Gitee: `<webBase>/commit/<hash>`
 * - GitLab: `<webBase>/-/commit/<hash>`
 * Returns `null` when the provider is unsupported, the hash is malformed, or
 * the resulting URL fails strict `http:` / `https:` validation.
 */
export function buildCommitWebUrl(target: CommitWebTarget, oid: string): string | null {
  if (!SUPPORTED_PROVIDERS.has(target.provider)) return null
  const trimmedOid = oid.trim()
  if (!COMMIT_OID_PATTERN.test(trimmedOid)) return null
  const trimmedBase = target.webBase.trim().replace(/\/+$/, '')
  if (!isSafeHttpUrl(trimmedBase)) return null
  const url = target.provider === 'gitlab'
    ? `${trimmedBase}/-/commit/${trimmedOid}`
    : `${trimmedBase}/commit/${trimmedOid}`
  return isSafeHttpUrl(url) ? url : null
}
