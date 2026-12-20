/**
 * Global toast host mounted into `shell.overlay` so worktree notifications
 * survive session switches and modal closes.
 *
 * @module git-worktree/client/ToastHost
 */

import { useEffect, useState } from 'react'
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import { peekToast, registerToastHost, shiftToast, subscribeToasts, type QueuedToast } from './toast-bus.ts'

const ACTION_TOAST_DURATION_MS = 8_000

function ActionToast({ toast }: { readonly toast: QueuedToast }) {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => { shiftToast(toast.seq) }, ACTION_TOAST_DURATION_MS)
    return () => { clearTimeout(timer) }
  }, [toast.seq])

  const action = toast.action
  if (action === undefined) return null

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 24,
        transform: 'translateX(-50%)',
        zIndex: 1000,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        maxWidth: 'min(520px, calc(100vw - 32px))',
        padding: '8px 12px',
        borderRadius: 10,
        background: 'var(--dsw-alias-bg-float, #1e1f24)',
        color: 'var(--dsw-alias-text-primary, #f4f5f7)',
        border: '0.5px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.14))',
        boxShadow: 'var(--dsw-elevation-popover, 0 8px 24px rgba(0,0,0,0.22))',
        fontSize: 13,
        lineHeight: '18px',
        pointerEvents: 'auto',
      }}
    >
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{toast.text}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void Promise.resolve(action.onClick()).finally(() => {
            shiftToast(toast.seq)
          })
        }}
        style={{
          flexShrink: 0,
          border: '0.5px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.2))',
          background: 'var(--dsw-alias-state-business-primary, #3b82f6)',
          color: '#fff',
          borderRadius: 6,
          padding: '3px 9px',
          fontSize: 12,
          fontWeight: 500,
          cursor: busy ? 'default' : 'pointer',
          opacity: busy ? 0.65 : 1,
        }}
      >
        {action.label}
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => { shiftToast(toast.seq) }}
        style={{
          flexShrink: 0,
          border: 'none',
          background: 'transparent',
          color: 'var(--dsw-alias-text-secondary, #9ca3af)',
          cursor: 'pointer',
          padding: '0 2px',
          fontSize: 14,
          lineHeight: 1,
        }}
      >
        ×
      </button>
    </div>
  )
}

/** Render the head entry of the shared git-worktree toast queue. */
export function WorktreeToastHost() {
  const [head, setHead] = useState<QueuedToast | undefined>(() => peekToast())
  useEffect(() => {
    const unregister = registerToastHost()
    setHead(peekToast())
    const off = subscribeToasts(() => { setHead(peekToast()) })
    return () => {
      off()
      unregister()
    }
  }, [])
  if (head === undefined) return null
  if (head.action !== undefined) {
    return <ActionToast key={head.seq} toast={head} />
  }
  return (
    <Toast
      key={head.seq}
      text={head.text}
      {...(head.tone === undefined ? {} : { tone: head.tone })}
      onDone={() => { shiftToast(head.seq) }}
    />
  )
}
