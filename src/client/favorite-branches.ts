/**
 * Per-repository favorite (starred) branches persisted in `localStorage`, with
 * synchronous same-window subscription so multiple mounted BranchMenu instances
 * stay aligned immediately.
 *
 * Keys are stored by canonical repository root path (`repoRoot`) and canonical
 * branch identifier:
 *   - local / worktree branch: local branch name (e.g. `main`, `feat/login`)
 *   - remote branch: full `<remote>/<branch>` name (e.g. `origin/release/v1`)
 *
 * @module git-worktree/client/favorite-branches
 */

/** LocalStorage key holding the `Record<repoKey, string[]>` favorites map. */
export const FAVORITE_BRANCHES_STORAGE_KEY = 'dsh-git-worktree:favorite-branches:v1'

type FavoriteStore = Record<string, string[]>

let cache: FavoriteStore | null = null
const listeners = new Set<() => void>()

/** Normalize repository root path for consistent lookup across trailing slashes. */
export function normalizeFavoriteRepoKey(repoRoot: string): string {
  const trimmed = repoRoot.trim()
  if (trimmed === '' || trimmed === '/' || /^[a-zA-Z]:[\\/]?$/.test(trimmed)) return trimmed
  return trimmed.replace(/[\\/]+$/, '')
}

function readStorage(): FavoriteStore {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(FAVORITE_BRANCHES_STORAGE_KEY)
    if (raw === null || raw === '') return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const store: FavoriteStore = {}
    for (const [repo, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const deduped: string[] = []
      for (const item of list) {
        if (typeof item === 'string' && item !== '' && !deduped.includes(item)) {
          deduped.push(item)
        }
      }
      if (deduped.length > 0) store[normalizeFavoriteRepoKey(repo)] = deduped
    }
    return store
  } catch {
    return {}
  }
}

function persistStorage(store: FavoriteStore): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(FAVORITE_BRANCHES_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Storage unavailable (private mode / quota) — in-memory cache still holds for this session.
  }
}

function ensureStore(): FavoriteStore {
  if (cache === null) cache = readStorage()
  return cache
}

function notify(): void {
  for (const listener of listeners) listener()
}

/** Return the ordered list of favorite canonical branch keys for a repository. */
export function getFavoriteBranches(repoRoot: string): readonly string[] {
  const key = normalizeFavoriteRepoKey(repoRoot)
  if (key === '') return []
  return ensureStore()[key] ?? []
}

/** Check whether a canonical branch key is currently starred in `repoRoot`. */
export function isFavoriteBranch(repoRoot: string, branchKey: string): boolean {
  if (branchKey === '') return false
  return getFavoriteBranches(repoRoot).includes(branchKey)
}

/**
 * Toggle favorite status for `branchKey` in `repoRoot`.
 * @returns `true` if the branch is now starred, `false` if unstarred.
 */
export function toggleFavoriteBranch(repoRoot: string, branchKey: string): boolean {
  const repoKey = normalizeFavoriteRepoKey(repoRoot)
  if (repoKey === '' || branchKey === '') return false
  const store = ensureStore()
  const current = store[repoKey] ?? []
  const exists = current.includes(branchKey)
  const next = exists ? current.filter(item => item !== branchKey) : [...current, branchKey]
  if (next.length === 0) {
    delete store[repoKey]
  } else {
    store[repoKey] = next
  }
  persistStorage(store)
  notify()
  return !exists
}

/** Preserve favorite state and ordering when a local branch is renamed. */
export function renameFavoriteBranch(repoRoot: string, oldKey: string, newKey: string): void {
  const repoKey = normalizeFavoriteRepoKey(repoRoot)
  if (repoKey === '' || oldKey === '' || newKey === '' || oldKey === newKey) return
  const store = ensureStore()
  const current = store[repoKey]
  if (current === undefined || !current.includes(oldKey)) return
  const next: string[] = []
  for (const item of current) {
    const mapped = item === oldKey ? newKey : item
    if (!next.includes(mapped)) next.push(mapped)
  }
  store[repoKey] = next
  persistStorage(store)
  notify()
}

/** Remove one canonical branch key from a repository's favorites if present. */
export function removeFavoriteBranch(repoRoot: string, branchKey: string): void {
  const repoKey = normalizeFavoriteRepoKey(repoRoot)
  if (repoKey === '' || branchKey === '') return
  const store = ensureStore()
  const current = store[repoKey]
  if (current === undefined || !current.includes(branchKey)) return
  const next = current.filter(item => item !== branchKey)
  if (next.length === 0) delete store[repoKey]
  else store[repoKey] = next
  persistStorage(store)
  notify()
}

/** Subscribe to any favorite change in the current window. */
export function subscribeFavoriteBranches(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Reset the in-memory cache and listeners (used by unit tests). */
export function resetFavoriteBranchesForTest(): void {
  cache = null
  listeners.clear()
}
