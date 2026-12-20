/**
 * Send a Git reference (commit or branch) directly into the active conversation
 * composer, falling back to the system clipboard when no composer is mounted.
 */

import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives'

/** Format a commit reference suitable for pasting into a chat prompt. */
export function formatCommitChatRef(oid: string, subject: string): string {
  const short = oid.slice(0, 7)
  const cleanSubject = subject.replace(/\s+/g, ' ').trim().replace(/"/g, '\\"')
  return cleanSubject === '' ? `git commit ${short}` : `git commit ${short} "${cleanSubject}"`
}

/** Format a branch reference suitable for pasting into a chat prompt. */
export function formatBranchChatRef(branch: string): string {
  return `git branch ${branch}`
}

function isVisibleElement(el: HTMLElement): boolean {
  if (el.hidden) return false
  if (el.getAttribute('aria-hidden') === 'true') return false
  const style = typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
    ? window.getComputedStyle(el)
    : null
  if (style !== null && (style.display === 'none' || style.visibility === 'hidden')) return false
  return el.offsetParent !== null || (typeof el.getClientRects === 'function' && el.getClientRects().length > 0)
}

function isOutsideOverlay(el: HTMLElement): boolean {
  return el.closest('[role="dialog"], [role="menu"], [data-commit-history]') === null
}

function findComposerElement(): HTMLTextAreaElement | HTMLElement | null {
  if (typeof document === 'undefined') return null
  const selectors = [
    '[data-composer-card] textarea:not([disabled]):not([readonly])',
    '[data-composer-card] [contenteditable="true"]',
    'textarea:not([disabled]):not([readonly])',
    '[contenteditable="true"]',
  ]
  for (const selector of selectors) {
    const candidates = document.querySelectorAll<HTMLElement>(selector)
    for (const el of candidates) {
      if (!isOutsideOverlay(el)) continue
      if (!isVisibleElement(el)) continue
      return el
    }
  }
  return null
}

function appendText(existing: string, snippet: string): string {
  if (existing === '') return snippet
  const needsSpace = !/[\s\n]$/.test(existing)
  return needsSpace ? `${existing} ${snippet}` : `${existing}${snippet}`
}

function insertIntoTextarea(el: HTMLTextAreaElement, snippet: string): void {
  const next = appendText(el.value, snippet)
  const proto = typeof HTMLTextAreaElement !== 'undefined' ? HTMLTextAreaElement.prototype : null
  const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : undefined
  if (setter) setter.call(el, next)
  else el.value = next
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.focus()
  try {
    el.setSelectionRange(next.length, next.length)
  } catch {
    // Ignore selection errors in headless/stubbed DOM environments.
  }
}

function insertIntoContentEditable(el: HTMLElement, snippet: string): void {
  el.focus()
  const existing = el.textContent ?? ''
  const prefix = existing !== '' && !/[\s\n]$/.test(existing) ? ' ' : ''
  const payload = `${prefix}${snippet}`
  let inserted = false
  if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
    const selection = window.getSelection()
    if (selection !== null) {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      selection.removeAllRanges()
      selection.addRange(range)
    }
  }
  if (typeof document.execCommand === 'function') {
    try {
      inserted = document.execCommand('insertText', false, payload)
    } catch {
      inserted = false
    }
  }
  if (!inserted) {
    el.appendChild(document.createTextNode(payload))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/**
 * Insert `text` into the active chat composer when available; otherwise fall
 * back to writing it to the system clipboard.
 */
export async function sendReferenceToChat(text: string): Promise<'inserted' | 'copied' | 'failed'> {
  const composer = findComposerElement()
  if (composer !== null) {
    try {
      if (composer.tagName === 'TEXTAREA') {
        insertIntoTextarea(composer as HTMLTextAreaElement, text)
      } else {
        insertIntoContentEditable(composer, text)
      }
      return 'inserted'
    } catch {
      // Fall through to clipboard fallback if DOM insertion fails.
    }
  }
  const ok = await writeClipboard(text)
  return ok ? 'copied' : 'failed'
}
