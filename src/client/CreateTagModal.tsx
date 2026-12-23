/**
 * CreateTagModal: compact dialog for creating a lightweight or annotated Git
 * tag on a commit chosen from the commit graph.
 *
 * @module git-worktree/client/CreateTagModal
 */

import { useEffect, useRef, useState } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { branchNameIssue } from '../normalize.ts'
import { swallowMaskClick } from './PushDialog.tsx'
import css from './UpdateSyncModal.module.css'

export interface CreateTagModalProps {
  readonly repoName: string
  readonly oid: string
  readonly subject: string
  readonly error: string | null
  readonly busy: boolean
  readonly t: PropsLocale<'git-worktree'>['t']
  readonly onConfirm: (name: string, message?: string) => void
  readonly onClose: () => void
}

export function CreateTagModal({
  repoName,
  oid,
  subject,
  error,
  busy,
  t,
  onConfirm,
  onClose,
}: CreateTagModalProps) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const anchorRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onCaptureClick = (event: MouseEvent) => {
      swallowMaskClick(event, anchorRef.current)
    }
    window.addEventListener('click', onCaptureClick, true)
    return () => { window.removeEventListener('click', onCaptureClick, true) }
  }, [])

  useEffect(() => {
    setName('')
    setMessage('')
    inputRef.current?.focus()
  }, [oid])

  const trimmed = name.trim()
  const issue = trimmed === '' ? 'empty' : branchNameIssue(trimmed)
  const valid = issue === null
  const shortSha = oid.slice(0, 7)
  const titleText = t('tagModal.title')
  const a11yTitle = `${titleText} · ${repoName}`

  const close = () => {
    if (busy) return
    onClose()
  }

  const submit = () => {
    if (!valid || busy) return
    const trimmedMsg = message.trim()
    onConfirm(trimmed, trimmedMsg === '' ? undefined : trimmedMsg)
  }

  return (
    <Modal
      open
      headless
      className={css.dialog ?? ''}
      title={a11yTitle}
      onClose={close}
    >
      <header className={css.header} ref={anchorRef}>
        <div className={css.headerTitle}>
          <h2>
            {titleText} <span>· {repoName}</span>
          </h2>
        </div>
        <button
          type="button"
          className={css.close}
          aria-label={t('close')}
          disabled={busy}
          onClick={close}
        >
          <IconCloseOutlineRegular size={14} />
        </button>
      </header>

      <div className={css.body}>
        <div className={css.mapping}>
          <div className={css.branchPair}>
            <span className={css.branchName} title={oid}>{shortSha}</span>
            <span className={css.upstreamName} title={subject}>{subject}</span>
          </div>
        </div>

        <div className={css.fieldGroup}>
          <label className={css.fieldLabel} htmlFor="dsh-tag-name-input">{t('tagModal.nameLabel')}</label>
          <input
            id="dsh-tag-name-input"
            ref={inputRef}
            className={css.textInput}
            type="text"
            value={name}
            placeholder={t('tagModal.namePlaceholder')}
            aria-invalid={issue !== null && issue !== 'empty'}
            spellCheck={false}
            disabled={busy}
            onChange={event => { setName(event.target.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                submit()
              }
            }}
          />
          {issue !== null && issue !== 'empty' && (
            <p className={css.fieldHintBad} role="status">{t('tagModal.nameBad')}</p>
          )}
        </div>

        <div className={css.fieldGroup}>
          <label className={css.fieldLabel} htmlFor="dsh-tag-msg-input">{t('tagModal.messageLabel')}</label>
          <textarea
            id="dsh-tag-msg-input"
            className={css.textareaInput}
            value={message}
            placeholder={t('tagModal.messagePlaceholder')}
            disabled={busy}
            onChange={event => { setMessage(event.target.value) }}
          />
        </div>

        {error !== null && (
          <div className={css.error} role="alert">{error}</div>
        )}
      </div>

      <footer className={`${css.footer} ${css.footerEnd}`}>
        <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
          {t('cancel')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!valid || busy}
          onClick={submit}
        >
          {busy ? t('tagModal.busy') : t('tagModal.confirm')}
        </Button>
      </footer>
    </Modal>
  )
}
