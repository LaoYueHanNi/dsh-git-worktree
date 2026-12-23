/**
 * CommitResetModal: IntelliJ IDEA–inspired compact "Reset Current Branch to Here"
 * dialog offering Soft / Mixed / Hard modes with explicit risk acknowledgement
 * before enabling `--hard`.
 *
 * @module git-worktree/client/CommitResetModal
 */

import { useEffect, useRef, useState } from 'react'
import {
  Button,
  IconBranchOutlineRegular,
  IconCloseOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { CommitResetMode } from '../wire.ts'
import { swallowMaskClick } from './PushDialog.tsx'
import { CompactCheckbox } from './UpdateSyncModal.tsx'
import css from './UpdateSyncModal.module.css'

export interface CommitResetModalProps {
  readonly repoName: string
  readonly currentBranch: string
  readonly oid: string
  readonly subject: string
  readonly error: string | null
  readonly busy: boolean
  readonly t: PropsLocale<'git-worktree'>['t']
  readonly onConfirm: (mode: CommitResetMode) => void
  readonly onClose: () => void
}

export function CommitResetModal({
  repoName,
  currentBranch,
  oid,
  subject,
  error,
  busy,
  t,
  onConfirm,
  onClose,
}: CommitResetModalProps) {
  const [mode, setMode] = useState<CommitResetMode>('mixed')
  const [hardAck, setHardAck] = useState(false)
  const anchorRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const onCaptureClick = (event: MouseEvent) => {
      swallowMaskClick(event, anchorRef.current)
    }
    window.addEventListener('click', onCaptureClick, true)
    return () => { window.removeEventListener('click', onCaptureClick, true) }
  }, [])

  useEffect(() => {
    setMode('mixed')
    setHardAck(false)
  }, [oid])

  const shortSha = oid.slice(0, 7)
  const branchLabel = currentBranch || 'HEAD'
  const titleText = t('resetModal.title')
  const a11yTitle = `${titleText} · ${repoName}`

  const close = () => {
    if (busy) return
    onClose()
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
            <IconBranchOutlineRegular size={14} />
            <span className={css.branchName} title={branchLabel}>{branchLabel}</span>
            <span className={css.arrow} aria-hidden="true">→</span>
            <span className={css.upstreamName} title={oid}>{shortSha}</span>
          </div>
        </div>

        <p className={css.commitSummary} title={subject}>{subject}</p>

        <p className={css.sectionLabel}>{t('resetModal.sectionMode')}</p>
        <div className={css.radioGroup} role="radiogroup" aria-label={t('resetModal.modeGroupAria')}>
          <label className={css.radioRow}>
            <input
              type="radio"
              name="commitResetMode"
              value="soft"
              checked={mode === 'soft'}
              disabled={busy}
              onChange={() => { setMode('soft'); setHardAck(false) }}
            />
            <div className={css.radioContent}>
              <div className={css.radioHead}>
                <span className={css.radioTitle}>{t('resetModal.soft')}</span>
                <span className={css.radioTag}>--soft</span>
              </div>
              <p className={css.radioDesc}>{t('resetModal.softDesc')}</p>
            </div>
          </label>

          <label className={css.radioRow}>
            <input
              type="radio"
              name="commitResetMode"
              value="mixed"
              checked={mode === 'mixed'}
              disabled={busy}
              onChange={() => { setMode('mixed'); setHardAck(false) }}
            />
            <div className={css.radioContent}>
              <div className={css.radioHead}>
                <span className={css.radioTitle}>{t('resetModal.mixed')}</span>
                <span className={css.radioTag}>--mixed</span>
              </div>
              <p className={css.radioDesc}>{t('resetModal.mixedDesc')}</p>
            </div>
          </label>

          <label className={css.radioRow}>
            <input
              type="radio"
              name="commitResetMode"
              value="hard"
              checked={mode === 'hard'}
              disabled={busy}
              onChange={() => { setMode('hard') }}
            />
            <div className={css.radioContent}>
              <div className={css.radioHead}>
                <span className={css.radioTitle}>{t('resetModal.hard')}</span>
                <span className={css.radioTag}>--hard</span>
              </div>
              <p className={css.radioDesc}>{t('resetModal.hardDesc')}</p>
            </div>
          </label>
        </div>

        {mode === 'hard' && (
          <div className={css.dangerPanel}>
            <p className={css.dangerWarn}>
              {t('resetModal.hardWarn', { sha: shortSha })}
            </p>
            <CompactCheckbox
              className={css.dangerAck ?? ''}
              checked={hardAck}
              disabled={busy}
              onChange={setHardAck}
              label={t('resetModal.hardAck')}
            />
          </div>
        )}

        {error !== null && (
          <div className={css.error} role="alert">{error}</div>
        )}
      </div>

      <footer className={`${css.footer} ${css.footerEnd}`}>
        <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
          {t('cancel')}
        </Button>
        {mode === 'hard' ? (
          <button
            type="button"
            className={css.dangerBtn}
            disabled={busy || !hardAck}
            onClick={() => { onConfirm('hard') }}
          >
            {busy ? t('updateModal.busy') : t('resetModal.confirmHard')}
          </button>
        ) : (
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() => { onConfirm(mode) }}
          >
            {busy ? t('updateModal.busy') : t('resetModal.confirm')}
          </Button>
        )}
      </footer>
    </Modal>
  )
}
