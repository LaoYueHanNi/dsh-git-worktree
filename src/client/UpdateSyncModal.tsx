/**
 * UpdateSyncModal: IntelliJ IDEA–inspired compact update & conflict resolution
 * dialog shown when a fast-forward update cannot proceed directly.
 *
 * - Strategy mode (420px, matching PushDialog): compact IDEA Update Project
 *   radio list (Merge / Rebase / Hand off to Agent), inline `--autostash`
 *   checkbox, and collapsible `reset --hard` disclosure with acknowledgement.
 * - Conflicts mode (560px): classic IDEA Conflicts split layout — selectable
 *   conflicted-file table (Name / Directory / Status) on the left and
 *   Accept Yours / Accept Theirs / Merge with Agent actions on the right, plus
 *   Complete merge / Continue rebase once all conflicts are resolved.
 *
 * @module git-worktree/client/UpdateSyncModal
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconBranchOutlineRegular,
  IconCheckOutlineRegular,
  IconChevronRightOutlineRegular,
  IconCloseOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { UpdateConflictSide, UpdateFailureDetails, UpdateInProgressOp, UpdateStrategy } from '../wire.ts'
import { swallowMaskClick } from './PushDialog.tsx'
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
  /** True while an execute / resolve / continue / abort / handoff request is in flight. */
  readonly busy: boolean
  /** Files already resolved in this dialog session, mapped to the accepted side. */
  readonly resolvedBySide?: Readonly<Record<string, UpdateConflictSide>>
  /** Bound plugin translator. */
  readonly t: PropsLocale<'git-worktree'>['t']
  /** Execute an explicit update strategy (`ff-only`, `merge`, `rebase`, `reset-hard`). */
  readonly onExecute: (strategy: UpdateStrategy, autostash: boolean) => void
  /** Resolve selected conflicted files using local (`ours`) or remote (`theirs`). */
  readonly onResolveFiles: (files: readonly string[], side: UpdateConflictSide) => void
  /** Finish the in-progress merge (`commit --no-edit`) or rebase (`rebase --continue`). */
  readonly onContinue: (operation: UpdateInProgressOp) => void
  /** Abort an in-progress merge or rebase and restore the pre-sync state. */
  readonly onAbort: (operation: UpdateInProgressOp) => void
  /** Open a new session in this workspace and prefill the generated prompt. */
  readonly onHandoffAgent: (prompt: string) => void
  /** Close the modal without modifying the repository. */
  readonly onClose: () => void
}

type DivergedChoice = 'merge' | 'rebase' | 'agent'
type DirtyChoice = 'autostash' | 'agent'

function splitRepoPath(file: string): { readonly name: string; readonly dir: string } {
  const normalized = file.replace(/\\/g, '/')
  const idx = normalized.lastIndexOf('/')
  if (idx === -1) return { name: normalized, dir: '.' }
  return {
    name: normalized.slice(idx + 1),
    dir: normalized.slice(0, idx),
  }
}

interface CompactCheckboxProps {
  readonly checked: boolean
  readonly indeterminate?: boolean
  readonly disabled?: boolean
  readonly label?: string
  readonly ariaLabel?: string
  readonly className?: string
  readonly onChange: (next: boolean) => void
}

/** 14px checkbox styled to match the dialog's custom 14px radio controls and DSH brand token. */
export function CompactCheckbox({
  checked,
  indeterminate = false,
  disabled = false,
  label,
  ariaLabel,
  className,
  onChange,
}: CompactCheckboxProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (inputRef.current !== null) {
      inputRef.current.indeterminate = indeterminate
    }
  }, [indeterminate])

  const control = (
    <span className={css.checkControl}>
      <input
        ref={inputRef}
        type="checkbox"
        className={css.checkInput}
        checked={checked}
        disabled={disabled}
        aria-label={label === undefined ? ariaLabel : undefined}
        onChange={event => { onChange(event.target.checked) }}
      />
      <span className={css.checkMark} aria-hidden="true">
        <IconCheckOutlineRegular size={10} />
      </span>
      <span className={css.checkDash} aria-hidden="true" />
    </span>
  )

  if (label === undefined) {
    return (
      <span className={`${css.checkBoxOnly ?? ''} ${className ?? ''}`.trim()}>
        {control}
      </span>
    )
  }

  return (
    <label className={`${css.checkLabel ?? ''} ${className ?? ''}`.trim()}>
      {control}
      <span>{label}</span>
    </label>
  )
}

export function UpdateSyncModal({
  cwd,
  repoName,
  details,
  error,
  busy,
  resolvedBySide,
  t,
  onExecute,
  onResolveFiles,
  onContinue,
  onAbort,
  onHandoffAgent,
  onClose,
}: UpdateSyncModalProps) {
  const isConflictView = details.kind === 'conflict' || details.kind === 'in_progress' || details.kind === 'stash_conflict'
  const isDirtyOnlyView = details.kind === 'dirty'
  const isIntegrate = details.source === 'integrate'
  const isCheckout = details.source === 'checkout'
  const isCommitOp = details.source === 'commit'

  const [divergedChoice, setDivergedChoice] = useState<DivergedChoice>('rebase')
  const [dirtyChoice, setDirtyChoice] = useState<DirtyChoice>('autostash')
  const [autostash, setAutostash] = useState<boolean>(details.dirty > 0)
  const [dangerOpen, setDangerOpen] = useState(false)
  const [dangerAck, setDangerAck] = useState(false)
  const [promptPreviewOpen, setPromptPreviewOpen] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState<readonly string[]>([])

  const anchorRef = useRef<HTMLElement>(null)

  const unresolvedFiles = useMemo(() => details.conflictedFiles ?? [], [details.conflictedFiles])

  // Build unified table rows: unresolved files first, then files resolved during this dialog.
  const conflictRows = useMemo(() => {
    const unresolvedSet = new Set(unresolvedFiles)
    const rows: {
      readonly path: string
      readonly name: string
      readonly dir: string
      readonly status: 'conflict' | UpdateConflictSide
    }[] = []
    for (const file of unresolvedFiles) {
      const { name, dir } = splitRepoPath(file)
      rows.push({ path: file, name, dir, status: 'conflict' })
    }
    if (resolvedBySide !== undefined) {
      const resolvedPaths = Object.keys(resolvedBySide)
        .filter(path => !unresolvedSet.has(path))
        .sort((a, b) => a.localeCompare(b))
      for (const file of resolvedPaths) {
        const side = resolvedBySide[file]
        if (side === undefined) continue
        const { name, dir } = splitRepoPath(file)
        rows.push({ path: file, name, dir, status: side })
      }
    }
    return rows
  }, [unresolvedFiles, resolvedBySide])

  // Prevent accidental backdrop clicks from dismissing the modal (matching PushDialog).
  useEffect(() => {
    const onCaptureClick = (event: MouseEvent) => {
      swallowMaskClick(event, anchorRef.current)
    }
    window.addEventListener('click', onCaptureClick, true)
    return () => { window.removeEventListener('click', onCaptureClick, true) }
  }, [])

  useEffect(() => {
    setAutostash(details.dirty > 0)
    setDangerOpen(false)
    setDangerAck(false)
    setPromptPreviewOpen(false)
  }, [details.kind, details.dirty, details.operation])

  // Keep selection valid as conflicts resolve; auto-select the next unresolved file like IDEA.
  useEffect(() => {
    if (!isConflictView) {
      setSelectedFiles([])
      return
    }
    setSelectedFiles(prev => {
      const valid = prev.filter(file => unresolvedFiles.includes(file))
      if (valid.length > 0) return valid
      const first = unresolvedFiles[0]
      return first === undefined ? [] : [first]
    })
  }, [isConflictView, unresolvedFiles])

  const selectAllIndeterminate = selectedFiles.length > 0 && selectedFiles.length < unresolvedFiles.length

  const branch = details.branch || 'HEAD'
  const upstream = details.upstream ?? '@{u}'
  const operation: UpdateInProgressOp = details.operation ?? 'merge'
  const opLabel = operation === 'rebase'
    ? t('updateModal.opRebase')
    : operation === 'cherry-pick'
      ? t('updateModal.opCherryPick')
      : operation === 'revert'
        ? t('updateModal.opRevert')
        : t('updateModal.opMerge')
  const opPill = details.kind === 'stash_conflict'
    ? t('updateModal.opStash')
    : operation === 'rebase'
      ? 'Rebase'
      : operation === 'cherry-pick'
        ? 'Cherry-Pick'
        : operation === 'revert'
          ? 'Revert'
          : 'Merge'
  const promptText = useMemo(() => buildUpdateAgentPrompt(details, cwd, t), [details, cwd, t])

  const allResolved = isConflictView && unresolvedFiles.length === 0
  const hasActiveOp = details.kind !== 'stash_conflict'
  const titleText = isConflictView
    ? t('updateModal.titleConflicts')
    : isIntegrate
      ? (operation === 'rebase' ? t('updateModal.titleIntegrateRebase') : t('updateModal.titleIntegrateMerge'))
      : t('updateModal.titleUpdate')
  const a11yTitle = `${titleText} · ${repoName}`
  const theirsActionLabel = isIntegrate || isCheckout || isCommitOp ? t('updateModal.acceptTheirsIncoming') : t('updateModal.acceptTheirs')
  const theirsStatusLabel = isIntegrate || isCheckout || isCommitOp ? t('updateModal.statusTheirsIncoming') : t('updateModal.statusTheirs')
  const stashResolvedLabel = isCheckout ? t('updateModal.checkoutStashResolved') : t('updateModal.stashAllResolved')

  const dialogClassName = isConflictView
    ? `${css.dialog ?? ''} ${css.dialogConflicts ?? ''}`.trim()
    : (css.dialog ?? '')

  const close = () => {
    if (busy) return
    onClose()
  }

  const toggleFileSelection = (path: string) => {
    if (busy) return
    setSelectedFiles(prev => (
      prev.includes(path) ? prev.filter(item => item !== path) : [...prev, path]
    ))
  }

  const toggleSelectAll = (checked: boolean) => {
    if (busy) return
    setSelectedFiles(checked ? [...unresolvedFiles] : [])
  }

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
            <p className={css.dangerWarn}>
              {t('updateModal.resetWarn', { upstream, loss: lossText })}
            </p>
            <div className={css.dangerFooter}>
              <CompactCheckbox
                className={css.dangerAck ?? ''}
                checked={dangerAck}
                disabled={busy}
                onChange={setDangerAck}
                label={t('updateModal.resetAck')}
              />
              <button
                type="button"
                className={css.dangerBtn}
                disabled={busy || !dangerAck}
                onClick={() => { onExecute('reset-hard', false) }}
              >
                {busy ? t('updateModal.busy') : t('updateModal.resetConfirm')}
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  const renderFooter = () => {
    if (isConflictView) {
      return (
        <footer className={css.footer}>
          {hasActiveOp ? (
            <button
              type="button"
              className={css.dangerBtn}
              disabled={busy}
              onClick={() => { onAbort(operation) }}
            >
              {busy ? t('updateModal.busy') : t('updateModal.abortBtn', { op: opLabel })}
            </button>
          ) : (
            <span />
          )}
          <div className={css.footerRight}>
            <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
              {t('updateModal.laterBtn')}
            </Button>
            {allResolved && hasActiveOp && (
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => { onContinue(operation) }}
              >
                {busy
                  ? t('updateModal.busy')
                  : operation === 'rebase'
                    ? t('updateModal.continueRebaseBtn')
                    : operation === 'cherry-pick'
                      ? t('updateModal.continueCherryPickBtn')
                      : operation === 'revert'
                        ? t('updateModal.continueRevertBtn')
                        : t('updateModal.finishMergeBtn')}
              </Button>
            )}
            {allResolved && !hasActiveOp && (
              <Button size="sm" variant="primary" disabled={busy} onClick={close}>
                {t('updateModal.doneCloseBtn')}
              </Button>
            )}
          </div>
        </footer>
      )
    }

    if (isDirtyOnlyView) {
      const submitLabel = dirtyChoice === 'agent'
        ? t('updateModal.submitAgent')
        : isIntegrate
          ? (operation === 'rebase' ? t('updateModal.submitDirtyIntegrateRebase') : t('updateModal.submitDirtyIntegrateMerge'))
          : t('updateModal.submitDirtyAutostash')
      return (
        <footer className={`${css.footer} ${css.footerEnd}`}>
          <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
            {t('cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() => {
              if (dirtyChoice === 'agent') onHandoffAgent(promptText)
              else onExecute(isIntegrate ? (operation === 'rebase' ? 'rebase' : 'merge') : 'ff-only', true)
            }}
          >
            {busy ? t('updateModal.busy') : submitLabel}
          </Button>
        </footer>
      )
    }

    const submitLabel = divergedChoice === 'rebase'
      ? t('updateModal.submitRebase')
      : divergedChoice === 'merge'
        ? t('updateModal.submitMerge')
        : t('updateModal.submitAgent')

    return (
      <footer className={`${css.footer} ${css.footerEnd}`}>
        <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
          {t('cancel')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          onClick={() => {
            if (divergedChoice === 'agent') onHandoffAgent(promptText)
            else onExecute(divergedChoice, autostash)
          }}
        >
          {busy ? t('updateModal.busy') : submitLabel}
        </Button>
      </footer>
    )
  }

  return (
    <Modal
      open
      headless
      {...(dialogClassName === '' ? {} : { className: dialogClassName })}
      title={a11yTitle}
      onClose={close}
    >
      <header className={css.header} ref={anchorRef}>
        <div className={css.headerTitle}>
          <h2>
            {titleText} <span>· {repoName}</span>
          </h2>
          {isConflictView && <span className={css.opPill}>{opPill}</span>}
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
            {isCheckout ? (
              <>
                <span className={css.upstreamName} title={upstream}>{upstream}</span>
                <span className={css.arrow} aria-hidden="true">→</span>
                <span className={css.branchName} title={branch}>{branch}</span>
              </>
            ) : (
              <>
                <span className={css.branchName} title={branch}>{branch}</span>
                <span className={css.arrow} aria-hidden="true">←</span>
                <span className={css.upstreamName} title={upstream}>{upstream}</span>
              </>
            )}
          </div>
          {isConflictView ? (
            <span className={`${css.conflictStatus} ${allResolved ? css.conflictStatusDone : ''}`}>
              {allResolved
                ? (hasActiveOp ? t('updateModal.conflictAllResolved') : stashResolvedLabel)
                : t('updateModal.conflictRemaining', { n: unresolvedFiles.length })}
            </span>
          ) : (
            <div className={css.stats}>
              {details.ahead > 0 && <span className={css.statAhead}>↑{details.ahead}</span>}
              {details.behind > 0 && <span className={css.statBehind}>↓{details.behind}</span>}
              {details.dirty > 0 && (
                <span className={css.statDirty}>{t('updateModal.statDirty', { n: details.dirty })}</span>
              )}
            </div>
          )}
        </div>

        {isConflictView ? (
          <>
            <div className={css.conflictSplit}>
              <div className={css.conflictTable}>
                <div className={css.conflictTableHead}>
                  <CompactCheckbox
                    checked={unresolvedFiles.length > 0 && selectedFiles.length === unresolvedFiles.length}
                    indeterminate={selectAllIndeterminate}
                    disabled={busy || unresolvedFiles.length === 0}
                    ariaLabel={t('updateModal.selectAllAria')}
                    onChange={toggleSelectAll}
                  />
                  <span>{t('updateModal.colName')}</span>
                  <span>{t('updateModal.colDirectory')}</span>
                  <span className={css.colRight}>{t('updateModal.colStatus')}</span>
                </div>
                <div className={css.conflictRows}>
                  {conflictRows.length === 0 ? (
                    <div className={css.conflictEmpty}>
                      {hasActiveOp ? t('updateModal.conflictAllResolved') : stashResolvedLabel}
                    </div>
                  ) : (
                    conflictRows.map(row => {
                      const isUnresolved = row.status === 'conflict'
                      const selected = isUnresolved && selectedFiles.includes(row.path)
                      return (
                        <div
                          key={row.path}
                          className={`${css.conflictRow} ${selected ? css.conflictRowSelected : ''} ${!isUnresolved ? css.conflictRowResolved : ''}`}
                          onClick={event => {
                            if (!isUnresolved || busy) return
                            if ((event.target as HTMLElement).tagName === 'INPUT') return
                            toggleFileSelection(row.path)
                          }}
                        >
                          <CompactCheckbox
                            checked={selected}
                            disabled={busy || !isUnresolved}
                            ariaLabel={row.path}
                            onChange={() => { toggleFileSelection(row.path) }}
                          />
                          <span className={css.fileName} title={row.path}>{row.name}</span>
                          <span className={css.fileDir} title={row.dir}>{row.dir}</span>
                          {row.status === 'conflict' ? (
                            <span className={css.statusConflict}>{t('updateModal.statusConflict')}</span>
                          ) : (
                            <span className={css.statusResolved}>
                              {row.status === 'ours' ? t('updateModal.statusOurs') : theirsStatusLabel}
                            </span>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              </div>

              <div className={css.conflictActions}>
                <Button
                  size="sm"
                  variant="outline"
                  className={css.actionBtn}
                  disabled={busy || selectedFiles.length === 0}
                  onClick={() => { onResolveFiles(selectedFiles, 'ours') }}
                >
                  {t('updateModal.acceptYours')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className={css.actionBtn}
                  disabled={busy || selectedFiles.length === 0}
                  onClick={() => { onResolveFiles(selectedFiles, 'theirs') }}
                >
                  {theirsActionLabel}
                </Button>
                <div className={css.actionDivider} aria-hidden="true" />
                <Button
                  size="sm"
                  variant="primary"
                  className={css.actionBtn}
                  disabled={busy || allResolved}
                  onClick={() => { onHandoffAgent(promptText) }}
                >
                  {t('updateModal.mergeWithAgent')}
                </Button>
                <p className={css.rightPaneHint}>{t('updateModal.rightPaneHint')}</p>
              </div>
            </div>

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
                <pre className={css.promptPreview}>
                  {allResolved ? t('updateModal.promptAllResolvedNote') : promptText}
                </pre>
              )}
            </div>
          </>
        ) : isDirtyOnlyView ? (
          <>
            <p className={css.sectionLabel}>{t('updateModal.sectionStrategy')}</p>
            <div className={css.radioGroup} role="radiogroup" aria-label={t('updateModal.strategyGroupAria')}>
              <label className={css.radioRow}>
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
                    <span className={css.radioTitle}>
                      {isIntegrate
                        ? (operation === 'rebase' ? t('updateModal.optionDirtyIntegrateRebase') : t('updateModal.optionDirtyIntegrateMerge'))
                        : t('updateModal.optionDirtyAutostash')}
                    </span>
                    <span className={css.radioTag}>--autostash</span>
                  </div>
                  <p className={css.radioDesc}>
                    {isIntegrate
                      ? t('updateModal.optionDirtyIntegrateDesc', { n: details.dirty, op: opLabel, target: upstream })
                      : t('updateModal.optionDirtyAutostashDesc', { n: details.dirty })}
                  </p>
                </div>
              </label>

              <label className={css.radioRow}>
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
                    <span className={css.radioTagAccent}>{t('updateModal.optionAgentBadge')}</span>
                  </div>
                  <p className={css.radioDesc}>{t('updateModal.optionDirtyAgentDesc')}</p>
                </div>
              </label>
            </div>
            {!isIntegrate && renderDangerReset()}
          </>
        ) : (
          <>
            <p className={css.sectionLabel}>{t('updateModal.sectionStrategy')}</p>
            <div className={css.radioGroup} role="radiogroup" aria-label={t('updateModal.strategyGroupAria')}>
              <label className={css.radioRow}>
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
                    <span className={css.radioTag}>Merge</span>
                  </div>
                  <p className={css.radioDesc}>{t('updateModal.optionMergeDesc', { upstream })}</p>
                </div>
              </label>

              <label className={css.radioRow}>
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
                    <span className={css.radioTag}>Rebase</span>
                  </div>
                  <p className={css.radioDesc}>
                    {details.ahead > 0
                      ? t('updateModal.optionRebaseDescCount', { n: details.ahead, upstream })
                      : t('updateModal.optionRebaseDesc', { upstream })}
                  </p>
                </div>
              </label>

              <label className={css.radioRow}>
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
                    <span className={css.radioTagAccent}>{t('updateModal.optionAgentBadge')}</span>
                  </div>
                  <p className={css.radioDesc}>{t('updateModal.optionAgentDesc')}</p>
                </div>
              </label>
            </div>

            {divergedChoice !== 'agent' && (
              <div className={css.autostashRow}>
                <CompactCheckbox
                  className={css.autostashCheck ?? ''}
                  checked={autostash}
                  disabled={busy}
                  onChange={setAutostash}
                  label={t('updateModal.autostashLabel')}
                />
              </div>
            )}

            {renderDangerReset()}
          </>
        )}

        {error !== null && (
          <div className={css.error} role="alert">{error}</div>
        )}
      </div>

      {renderFooter()}
    </Modal>
  )
}
