#!/usr/bin/env node
/**
 * Deterministic demo repository for README screenshots.
 *
 * Builds `<root>/acme-shop` (+ bare `<root>/origin.git`) with fictional authors,
 * a folder-style branch hierarchy, merge commits, ahead/behind/unpublished
 * tracking marks and one pre-existing linked worktree, so screenshots never
 * expose a real repository, author or path.
 *
 * Usage: node scripts/demo-repo.mjs [root]   (default: /tmp/dsh-gwt-demo)
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const DEMO_ROOT_DEFAULT = '/tmp/dsh-gwt-demo'
const NULL_DEV = process.platform === 'win32' ? 'NUL' : '/dev/null'

const AUTHORS = {
  mira: ['Mira Chen', 'mira@acme.example'],
  leo: ['Leo Alvarez', 'leo@acme.example'],
  sana: ['Sana Okafor', 'sana@acme.example'],
}

/** Builds the demo repo and returns its absolute path. */
export function buildDemoRepo(rootArg = DEMO_ROOT_DEFAULT) {
  const root = resolve(rootArg)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  const repo = join(root, 'acme-shop')
  const origin = join(root, 'origin.git')
  let tick = Date.parse('2026-11-02T09:00:00+08:00') / 1000

  const git = (cwd, args, author) => {
    const [name, email] = AUTHORS[author ?? 'mira']
    tick += 3600 * 5
    const date = `${tick} +0800`
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_COMMITTER_DATE: date,
        GIT_CONFIG_GLOBAL: NULL_DEV, GIT_CONFIG_SYSTEM: NULL_DEV,
      },
    })
  }
  const commit = (cwd, file, msg, author) => {
    writeFileSync(join(cwd, file), `${msg}\n${tick}\n`)
    git(cwd, ['add', '.'], author)
    git(cwd, ['commit', '-m', msg], author)
  }
  const merge = (cwd, branch, msg, author) => git(cwd, ['merge', '--no-ff', branch, '-m', msg], author)

  mkdirSync(repo, { recursive: true })
  mkdirSync(origin, { recursive: true })
  git(origin, ['init', '--bare', '-b', 'main'])
  git(repo, ['init', '-b', 'main'])
  git(repo, ['remote', 'add', 'origin', origin])

  commit(repo, 'README.md', 'chore: bootstrap storefront project', 'mira')
  commit(repo, 'catalog.ts', 'feat(catalog): list products with pagination', 'leo')
  commit(repo, 'cart.ts', 'feat(cart): add cart store and totals', 'mira')

  git(repo, ['switch', '-c', 'feature/checkout-flow'], 'mira')
  commit(repo, 'checkout.ts', 'feat(checkout): address and shipping step', 'sana')
  commit(repo, 'payment.ts', 'feat(checkout): payment method selector', 'sana')
  git(repo, ['switch', 'main'])
  commit(repo, 'search.ts', 'feat(search): debounce query input', 'leo')
  merge(repo, 'feature/checkout-flow', "Merge branch 'feature/checkout-flow'", 'mira')

  git(repo, ['switch', '-c', 'fix/cart-rounding'], 'leo')
  commit(repo, 'cart.ts', 'fix(cart): round totals half-up to 2 decimals', 'leo')
  git(repo, ['switch', 'main'])
  merge(repo, 'fix/cart-rounding', "Merge branch 'fix/cart-rounding'", 'mira')
  git(repo, ['tag', '-a', 'v1.4.0', '-m', 'Release 1.4.0'], 'mira')
  commit(repo, 'i18n.ts', 'feat(i18n): add zh-CN storefront copy', 'sana')

  git(repo, ['branch', 'release/1.4'], 'mira')
  git(repo, ['branch', 'release/1.5', 'feature/checkout-flow'], 'mira')
  commit(repo, 'orders.ts', 'feat(orders): order history page', 'mira')
  git(repo, ['branch', 'hotfix/payment-timeout', 'release/1.4'], 'leo')
  git(repo, ['switch', 'hotfix/payment-timeout'], 'leo')
  commit(repo, 'payment.ts', 'fix(payment): raise gateway timeout to 15s', 'leo')
  git(repo, ['switch', 'main'])

  // Published branches (in sync with origin).
  git(repo, ['branch', 'feature/search-suggest', 'main'])
  git(repo, ['switch', 'feature/search-suggest'], 'leo')
  commit(repo, 'suggest.ts', 'feat(search): typeahead suggestions', 'leo')
  commit(repo, 'suggest.ts', 'feat(search): highlight matched terms', 'leo')
  git(repo, ['switch', 'main'])
  git(repo, ['push', '-u', 'origin', '--all'])
  git(repo, ['push', 'origin', '--tags'])

  // Remote-only branches (another clone pushes them).
  const other = join(root, 'other-clone')
  git(root, ['clone', origin, other])
  git(other, ['switch', '-c', 'feature/wishlist'], 'sana')
  commit(other, 'wishlist.ts', 'feat(wishlist): save items for later', 'sana')
  git(other, ['push', 'origin', 'feature/wishlist'])
  git(other, ['switch', '-c', 'feature/reviews', 'main'], 'sana')
  commit(other, 'reviews.ts', 'feat(reviews): star rating widget', 'sana')
  git(other, ['push', 'origin', 'feature/reviews'])
  git(other, ['switch', 'main'])
  commit(other, 'banner.ts', 'feat(home): seasonal promo banner', 'sana')
  git(other, ['push', 'origin', 'main'])
  git(repo, ['fetch', 'origin'])

  // Local-only state: main behind 1 (↙1), feature/checkout-flow ahead 1 (↗1),
  // a never-published branch (bare ↗).
  git(repo, ['switch', 'feature/checkout-flow'], 'sana')
  commit(repo, 'checkout.ts', 'feat(checkout): order summary sidebar', 'sana')
  git(repo, ['push', '-u', 'origin', 'feature/checkout-flow'])
  commit(repo, 'checkout.ts', 'fix(checkout): keep coupon after reload', 'sana')
  git(repo, ['switch', '-c', 'feature/coupon-engine', 'main'], 'leo')
  commit(repo, 'coupon.ts', 'feat(coupon): percentage and fixed discounts', 'leo')
  git(repo, ['switch', 'main'])

  // Existing linked worktrees: one unmerged (ahead of main) and one merged
  // (already merged into main so Worktree Manager shows the "Merged" badge &
  // "Clean up merged" action).
  mkdirSync(join(repo, '.dsh', 'gitworktree'), { recursive: true })
  git(repo, ['worktree', 'add', join(repo, '.dsh', 'gitworktree', 'feature-search-suggest'), 'feature/search-suggest'])
  git(repo, ['worktree', 'add', join(repo, '.dsh', 'gitworktree', 'fix-cart-rounding'), 'fix/cart-rounding'])
  writeFileSync(join(repo, '.git', 'info', 'exclude'), '.dsh/gitworktree/\n', { flag: 'a' })
  return repo
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(buildDemoRepo(process.argv[2]))
}
