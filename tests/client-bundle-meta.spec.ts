/**
 * Verifies the built browser bundle (`lib/client.js`) against the DSH
 * client-module-metadata / DocumentStyles protocol (DSH >= 0.3.0-rc.1) in pure
 * Node without a DOM dependency.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'

interface LoadedManifest {
  readonly id: string
  readonly meta?: () => {
    readonly stylesheets?: Record<string, { readonly text: (ctx: { asset: (ref: string) => string }) => string }>
  }
  readonly factory: (require: (specifier: string) => unknown) => {
    readonly inject?: readonly string[]
    readonly apply?: (ctx: unknown, config?: unknown) => void
  }
}

const BUNDLE_PATH = resolve(import.meta.dirname, '..', 'lib', 'client.js')
const PLUGIN_ID = '@laoyuehanni/dsh-git-worktree'

function evaluateBundle(): LoadedManifest {
  const code = readFileSync(BUNDLE_PATH, 'utf8')
  let captured: LoadedManifest | undefined
  vi.stubGlobal('window', {
    __ModuleLoader__: {
      load(manifest: LoadedManifest) {
        captured = manifest
      },
    },
  })
  new Function(code)()
  if (captured === undefined) throw new Error('bundle did not invoke __ModuleLoader__.load')
  return captured
}

function stubPlatformRequire(specifier: string): unknown {
  if (specifier === 'react') return React
  if (specifier === 'react/jsx-runtime') return jsxRuntime
  return {}
}

function createFakeClientContext(): { ctx: Record<string, unknown>; dispose: () => void } {
  const cleanups: Array<() => void> = []
  const ctx: Record<string, unknown> = {
    locale: { register: vi.fn(() => () => {}) },
    slots: { inject: vi.fn(() => () => {}), register: vi.fn(() => () => {}) },
    workspaces: { list: { getSnapshot: () => ({ items: [], archivedSessionIds: [] }) } },
    sessions: { list: { getSnapshot: () => ({ byId: {} }) } },
    uiWorkspace: { startSession: vi.fn() },
    remote: { $host: { home: '/home/x', isLoopback: true } },
    configForms: {
      get: () => ({
        getSnapshot: () => ({ status: 'ready', value: {}, user: undefined, writable: true }),
        subscribe: () => () => {},
        set: async () => true,
        unset: async () => true,
      }),
      describe: () => ({
        getSnapshot: () => ({ status: 'ready', view: { namespaces: [] } }),
        subscribe: () => () => {},
        ensure: async () => {},
      }),
    },
    effect(fn: () => (() => void) | void) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
  }
  return {
    ctx,
    dispose() {
      while (cleanups.length > 0) cleanups.pop()?.()
    },
  }
}

describe.skipIf(!existsSync(BUNDLE_PATH))('built client bundle client-module-metadata', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('exposes meta().stylesheets and exports an apply() factory without DOM fallback', () => {
    const manifest = evaluateBundle()
    expect(manifest.id).toBe(PLUGIN_ID)
    expect(typeof manifest.meta).toBe('function')

    const meta = manifest.meta!()
    const sheets = meta.stylesheets ?? {}
    const paths = Object.keys(sheets)
    expect(paths).toContain('src/client/BranchChip.module.css')
    expect(paths).toContain('src/client/GitWorktreeCard.module.css')
    expect(paths.length).toBeGreaterThanOrEqual(6)
    for (const path of paths) {
      expect(sheets[path]!.text({ asset: ref => ref }).length).toBeGreaterThan(0)
    }

    const exports = manifest.factory(stubPlatformRequire)
    const { ctx, dispose } = createFakeClientContext()
    exports.apply?.(ctx, {
      openGraphByDefault: { get: () => false, subscribe: () => () => {} },
    })
    dispose()
  })
})
