/**
 * UpdateSyncModal: interactive recovery dialog shown when a fast-forward update
 * cannot proceed directly (branch diverged, dirty working tree, merge/rebase
 * conflict, or unfinished merge/rebase state).
 *
 * Allows choosing Rebase, Merge, Autostash, collapsible Hard Reset (with
 * explicit acknowledgement), Abort, or handing off to a new session of the same
 * workspace with a prefilled prompt.
 *
 * @module git-worktree/client/UpdateSyncModal
 */

import { useEffect, useMemo, useState } from 'react'
import {
  Button,
  Checkbox,
  IconBranchOutlineRegular,
  IconChevronRightOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { UpdateFailureDetails, UpdateInProgressOp, UpdateStrategy } from '../wire.ts'
import { buildUpdateAgentPrompt } from './update-prompt.ts'
import css from './UpdateSyncModal.module.css'

export interface UpdateSyncModalProps {
  /** Absolute path of the checkout / linked worktree being updated. */
  readonly cwd: string
  /** Main repository display name. */
  readonly repoName: string
  /** Structured failure state returned by POST /update. */
  readonly details: UpdateFailureDetails
  /** Optional raw error text shown inside the modal when a follow-up action fails. */
  readonly error: string | null
  /** True while an execute / abort / handoff request is in flight. */
  readonly busy: boolean
  /** Bound plugin translator. */
  readonly t: PropsLocale<'git-worktree'>['t']
  /** Execute an explicit update strategy (`ff-only`, `merge`, `rebase`, `reset-hard`). */
  readonly onExecute: (strategy: UpdateStrategy, autostash: boolean) => void
  /** Abort an in-progress merge or rebase and restore the pre-sync state. */
  readonly onAbort: (operation: UpdateInProgressOp) => void
  /** Open a new session in this workspace and prefill the generated prompt. */
  readonly onHandoffAgent: (prompt: string) => void
  /** Close the modal without modifying the repository. */
  readonly onClose: () => void
}

type DivergedChoice = 'rebase' | 'merge' | 'agent'
type DirtyChoice = 'autostash' | 'agent'

export function UpdateSyncModal({
  cwd,
  repoName,
  details,
  error,
  busy,
  t,
  onExecute,
  onAbort,
  onHandoffAgent,
  onClose,
}: UpdateSyncModalProps) {
  const isConflictView = details.kind === 'conflict' || details.kind === 'in_progress' || details.kind === 'stash_conflict'
  const isDirtyOnlyView = details.kind === 'dirty'
  const [divergedChoice, setDivergedChoice] = useState<DivergedChoice>('rebase')
  const [dirtyChoice, setDirtyChoice] = useState<DirtyChoice>('autostash')
  const [autostash, setAutostash] = useState<boolean>(details.dirty > 0)
  const [dangerOpen, setDangerOpen] = useState(false)
  const [dangerAck, setDangerAck] = useState(false)
  const [promptPreviewOpen, setPromptPreviewOpen] = useState(false)

  useEffect(() => {
    setAutostash(details.dirty > 0)
    setDangerOpen(false)
    setDangerAck(false)
    setPromptPreviewOpen(false)
  }, [details.kind, details.dirty, details.operation])

  const branch = details.branch || 'HEAD'
  const upstream = details.upstream ?? '@{u}'
  const operation: UpdateInProgressOp = details.operation ?? 'merge'
  const opLabel = operation === 'rebase' ? t('updateModal.opRebase') : t('updateModal.opMerge')
  const conflictedFiles = details.conflictedFiles ?? []
  const promptText = useMemo(() => buildUpdateAgentPrompt(details, cwd, t), [details, cwd, t])

  const title = isConflictView
    ? details.kind === 'stash_conflict'
      ? t('updateModal.titleStashConflict', { repo: repoName })
      : t('updateModal.titleConflict', { op: opLabel, repo: repoName })
    : isDirtyOnlyView
      ? t('updateModal.titleDirty', { repo: repoName })
      : t('updateModal.titleDiverged', { repo: repoName })

  const conflictBadge = details.kind === 'stash_conflict'
    ? t('updateModal.badgeStashConflict')
    : operation === 'rebase'
      ? t('updateModal.badgeRebasing')
      : t('updateModal.badgeMerging')

  const renderDangerReset = () => {
    const lossText = details.ahead > 0 && details.dirty > 0
      ? t('updateModal.resetLossBoth', { ahead: details.ahead, dirty: details.dirty })
      : details.ahead > 0
        ? t('updateModal.resetLossAhead', { ahead: details.ahead })
        : details.dirty > 0
          ? t('updateModal.resetLossDirty', { dirty: details.dirty })
          : t('updateModal.resetLossGeneric')

    return (
      <div className={css.dangerSection}>
        <button
          type="button"
          className={css.dangerToggle}
          aria-expanded={dangerOpen}
          disabled={busy}
          onClick={() => {
            setDangerOpen(open => {
              if (open) setDangerAck(false)
              return !open
            })
          }}
        >
          <span className={css.dangerToggleLeft}>
            <span className={`${css.chevron} ${dangerOpen ? css.chevronOpen : ''}`} aria-hidden="true">
              <IconChevronRightOutlineRegular size={12} />
            </span>
            <span>{t('updateModal.dangerToggle')}</span>
          </span>
          <span className={css.dangerToggleCmd}>reset --hard</span>
        </button>
        {dangerOpen && (
          <div className={css.dangerPanel}>
            <p className={css.dangerNote}>
              <span className={css.dotWarn} aria-hidden="true" />
              <span>{t('updateModal.resetWarn', { upstream, loss: lossText })}</span>
            </p>
            <div className={css.dangerFooter}>
              <Checkbox
                className={css.dangerAck}
                checked={dangerAck}
                disabled={busy}
                onChange={setDangerAck}
                label={t('updateModal.resetAck')}
              />
              <Button
                variant="outline"
                className={css.dangerButton}
                disabled={busy || !dangerAck}
                onClick={() => { onExecute('reset-hard', false) }}
              >
                {busy ? t('updateModal.busy') : t('updateModal.resetConfirm')}
              </Button>
            </div>
          </div>
        )}
      </div>
    )
  }

  const renderFooter = () => {
    if (isConflictView) {
      return (
        <div className={css.footerRow}>
          {details.kind !== 'stash_conflict' && (
            <Button
              variant="outline"
              className={css.dangerButton}
              disabled={busy}
              onClick={() => { onAbort(operation) }}
            >
              {busy ? t('updateModal.busy') : t('updateModal.abortBtn', { op: opLabel })}
            </Button>
          )}
          <div className={css.footerRight}>
            <Button variant="outline" disabled={busy} onClick={onClose}>
              {t('updateModal.laterBtn')}
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => { onHandoffAgent(promptText) }}
            >
              {t('updateModal.handoffConflictBtn')}
            </Button>
          </div>
        </div>
      )
    }

    if (isDirtyOnlyView) {
      const submitLabel = dirtyChoice === 'agent'
        ? t('updateModal.submitAgent')
        : t('updateModal.submitDirtyAutostash')
      return (
        <>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              if (dirtyChoice === 'agent') onHandoffAgent(promptText)
              else onExecute('ff-only', true)
            }}
          >
            {busy ? t('updateModal.busy') : submitLabel}
          </Button>
        </>
      )
    }

    const submitLabel = divergedChoice === 'rebase'
      ? t('updateModal.submitRebase')
      : divergedChoice === 'merge'
        ? t('updateModal.submitMerge')
        : t('updateModal.submitAgent')

    return (
      <>
        <Button variant="outline" disabled={busy} onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => {
            if (divergedChoice === 'agent') onHandoffAgent(promptText)
            else onExecute(divergedChoice, autostash)
          }}
        >
          {busy ? t('updateModal.busy') : submitLabel}
        </Button>
      </>
    )
  }

  return (
    <Modal
      open
      {...(css.dialog === undefined ? {} : { className: css.dialog })}
      closeLabel={t('close')}
      title={title}
      onClose={() => {
        if (busy) return
        onClose()
      }}
      footer={renderFooter()}
    >
      <div className={css.body}>
        <div className={css.mapping}>
          <div className={css.branchPair}>
            <IconBranchOutlineRegular size={14} />
            <span className={css.branchName} title={branch}>{branch}</span>
            <span className={css.arrow} aria-hidden="true">←</span>
            <span className={css.upstreamName} title={upstream}>{upstream}</span>
          </div>
          <div className={css.badges}>
            {!isConflictView && details.ahead > 0 && (
              <span className={css.badgeAhead}>↑ {details.ahead}</span>
            )}
            {!isConflictView && details.behind > 0 && (
              <span className={css.badgeBehind}>↓ {details.behind}</span>
            )}
            {!isConflictView && details.dirty > 0 && (
              <span className={css.badgeDirty}>{t('updateModal.badgeDirty', { n: details.dirty })}</span>
            )}
            {isConflictView && (
              <span className={css.badgeConflict}>{conflictBadge}</span>
            )}
          </div>
        </div>

        {isConflictView ? (
          <>
            <div className={css.warnBanner} role="alert">
              <span className={css.dotWarn} aria-hidden="true" />
              <div className={css.warnText}>
                <span className={css.warnTitle}>
                  {details.kind === 'stash_conflict'
                    ? t('updateModal.stashConflictTitle')
                    : details.kind === 'in_progress'
                      ? t('updateModal.inProgressTitle', { op: opLabel })
                      : t('updateModal.conflictKeptTitle')}
                </span>
                <span>
                  {details.kind === 'stash_conflict'
                    ? t('updateModal.stashConflictDesc')
                    : t('updateModal.conflictKeptDesc', { op: opLabel })}
                </span>
              </div>
            </div>

            {conflictedFiles.length > 0 && (
              <div className={css.conflictBox}>
                <div className={css.conflictHead}>
                  {t('updateModal.conflictFilesCount', { n: conflictedFiles.length })}
                </div>
                <ul className={css.conflictList}>
                  {conflictedFiles.map(file => (
                    <li key={file} className={css.conflictItem}>
                      <span className={css.conflictMark} aria-hidden="true">U</span>
                      <span className={css.conflictPath} title={file}>{file}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <button
                type="button"
                className={css.promptToggle}
                aria-expanded={promptPreviewOpen}
                onClick={() => { setPromptPreviewOpen(open => !open) }}
              >
                <span className={`${css.chevron} ${promptPreviewOpen ? css.chevronOpen : ''}`} aria-hidden="true">
                  <IconChevronRightOutlineRegular size={12} />
                </span>
                <span>{t('updateModal.previewPrompt')}</span>
              </button>
              {promptPreviewOpen && (
                <pre className={css.promptPreview}>{promptText}</pre>
              )}
            </div>
          </>
        ) : isDirtyOnlyView ? (
          <>
            <p className={css.lead}>
              {t('updateModal.dirtyLead', { upstream, n: details.dirty })}
            </p>
            <div className={css.options} role="radiogroup" aria-label={t('updateModal.strategyGroupAria')}>
              <label className={`${css.radioCard} ${dirtyChoice === 'autostash' ? css.radioCardSelected : ''}`}>
                <input
                  type="radio"
                  name="updateDirtyChoice"
                  value="autostash"
                  checked={dirtyChoice === 'autostash'}
                  disabled={busy}
                  onChange={() => { setDirtyChoice('autostash') }}
                />
                <div className={css.radioContent}>
                  <div className={css.radioHead}>
                    <span className={css.radioTitle}>{t('updateModal.optionDirtyAutostash')}</span>
                    <span className={css.radioHintTag}>--autostash</span>
                  </div>
                  <p className={css.radioDesc}>{t('updateModal.optionDirtyAutostashDesc')}</p>
                </div>
              </label>

              <label className={`${css.radioCard} ${dirtyChoice === 'agent' ? css.radioCardSelected : ''}`}>
                <input
                  type="radio"
                  name="updateDirtyChoice"
                  value="agent"
                  checked={dirtyChoice === 'agent'}
                  disabled={busy}
                  onChange={() => { setDirtyChoice('agent') }}
                />
                <div className={css.radioContent}>
                  <div className={css.radioHead}>
                    <span className={css.radioTitle}>{t('updateModal.optionAgent')}</span>
                    <span className={css.radioHintAccent}>{t('updateModal.optionAgentBadge')}</span>
                  </div>
                  <p className={css.radioDesc}>{t('updateModal.optionDirtyAgentDesc')}</p>
                </div>
              </label>
            </div>
            {renderDangerReset()}
          </>
        ) : (
          <>
            <p className={css.lead}>{t('updateModal.divergedLead')}</p>
            <div className={css.options} role="radiogroup" aria-label={t('updateModal.strategyGroupAria')}>
              <label className={`${css.radioCard} ${divergedChoice === 'rebase' ? css.radioCardSelected : ''}`}>
                <input
                  type="radio"
                  name="updateDivergedChoice"
                  value="rebase"
                  checked={divergedChoice === 'rebase'}
                  disabled={busy}
                  onChange={() => { setDivergedChoice('rebase') }}
                />
                <div className={css.radioContent}>
                  <div className={css.radioHead}>
                    <span className={css.radioTitle}>{t('updateModal.optionRebase')}</span>
                    <span className={css.radioHintTag}>git rebase</span>
                  </div>
                  <p className={css.radioDesc}>
                    {details.ahead > 0
                      ? t('updateModal.optionRebaseDescCount', { n: details.ahead, upstream })
                      : t('updateModal.optionRebaseDesc', { upstream })}
                  </p>
                </div>
              </label>

              <label className={`${css.radioCard} ${divergedChoice === 'merge' ? css.radioCardSelected : ''}`}>
                <input
                  type="radio"
                  name="updateDivergedChoice"
                  value="merge"
                  checked={divergedChoice === 'merge'}
                  disabled={busy}
                  onChange={() => { setDivergedChoice('merge') }}
                />
                <div className={css.radioContent}>
                  <div className={css.radioHead}>
                    <span className={css.radioTitle}>{t('updateModal.optionMerge')}</span>
                    <span className={css.radioHintTag}>git merge</span>
                  </div>
                  <p className={css.radioDesc}>{t('updateModal.optionMergeDesc', { upstream })}</p>
                </div>
              </label>

              <label className={`${css.radioCard} ${divergedChoice === 'agent' ? css.radioCardSelected : ''}`}>
                <input
                  type="radio"
                  name="updateDivergedChoice"
                  value="agent"
                  checked={divergedChoice === 'agent'}
                  disabled={busy}
                  onChange={() => { setDivergedChoice('agent') }}
                />
                <div className={css.radioContent}>
                  <div className={css.radioHead}>
                    <span className={css.radioTitle}>{t('updateModal.optionAgent')}</span>
                    <span className={css.radioHintAccent}>{t('updateModal.optionAgentBadge')}</span>
                  </div>
                  <p className={css.radioDesc}>{t('updateModal.optionAgentDesc')}</p>
                </div>
              </label>
            </div>

            {divergedChoice !== 'agent' && (
              <div className={`${css.autostashBox} ${details.dirty > 0 ? css.autostashBoxWarn : ''}`}>
                <Checkbox
                  className={css.autostashCheck}
                  checked={autostash}
                  disabled={busy}
                  onChange={setAutostash}
                  label={t('updateModal.autostashLabel')}
                />
                <p className={css.autostashDesc}>
                  {details.dirty > 0
                    ? t('updateModal.autostashDirtyHint', { n: details.dirty })
                    : t('updateModal.autostashCleanHint')}
                </p>
              </div>
            )}

            {renderDangerReset()}
          </>
        )}

        {error !== null && (
          <div className={css.error} role="alert">{error}</div>
        )}
      </div>
    </Modal>
  )
}
