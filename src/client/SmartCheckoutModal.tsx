/**
 * SmartCheckoutModal: IntelliJ IDEA–inspired compact recovery dialog shown when
 * a plain `git switch` is blocked by uncommitted working-tree changes.
 *
 * Offers:
 * - Smart Checkout (default): stash tracked + untracked edits, switch, and pop.
 * - Hand off to Agent: prefill a structured prompt in a fresh workspace session.
 * - Collapsible Force Checkout danger disclosure (`git switch --force`) with
 *   explicit risk acknowledgement.
 *
 * Shares visual tokens and layout geometry (420px) with {@link UpdateSyncModal}.
 *
 * @module git-worktree/client/SmartCheckoutModal
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconBranchOutlineRegular,
  IconChevronRightOutlineRegular,
  IconCloseOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { CheckoutFailureDetails } from '../wire.ts'
import { swallowMaskClick } from './PushDialog.tsx'
import { CompactCheckbox } from './UpdateSyncModal.tsx'
import { buildSmartCheckoutAgentPrompt } from './update-prompt.ts'
import css from './UpdateSyncModal.module.css'

export interface SmartCheckoutModalProps {
  /** Absolute path of the checkout directory. */
  readonly cwd: string
  /** Main repository display name. */
  readonly repoName: string
  /** Structured dirty-checkout failure facts returned by POST /switch. */
  readonly details: CheckoutFailureDetails
  /** Optional raw error text shown inside the modal when a follow-up action fails. */
  readonly error: string | null
  /** True while smart checkout, force checkout, or Agent handoff is running. */
  readonly busy: boolean
  /** Bound plugin translator. */
  readonly t: PropsLocale<'git-worktree'>['t']
  /** Execute `'smart'` (stash -> switch -> pop) or `'force'` (`switch --force`). */
  readonly onExecute: (strategy: 'smart' | 'force') => void
  /** Open a new session in this workspace and prefill the generated prompt. */
  readonly onHandoffAgent: (prompt: string) => void
  /** Close the modal without modifying the repository. */
  readonly onClose: () => void
}

type CheckoutChoice = 'smart' | 'agent'

export function SmartCheckoutModal({
  cwd,
  repoName,
  details,
  error,
  busy,
  t,
  onExecute,
  onHandoffAgent,
  onClose,
}: SmartCheckoutModalProps) {
  const [choice, setChoice] = useState<CheckoutChoice>('smart')
  const [dangerOpen, setDangerOpen] = useState(false)
  const [dangerAck, setDangerAck] = useState(false)
  const anchorRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const onCaptureClick = (event: MouseEvent) => {
      swallowMaskClick(event, anchorRef.current)
    }
    window.addEventListener('click', onCaptureClick, true)
    return () => { window.removeEventListener('click', onCaptureClick, true) }
  }, [])

  useEffect(() => {
    setChoice('smart')
    setDangerOpen(false)
    setDangerAck(false)
  }, [details.targetBranch, details.dirty])

  const promptText = useMemo(() => buildSmartCheckoutAgentPrompt(details, cwd, t), [details, cwd, t])

  const from = details.currentBranch || 'HEAD'
  const target = details.targetBranch
  const blocked = details.blockedFiles ?? []
  const blockedSummary = blocked.length === 0
    ? null
    : blocked.length <= 3
      ? t('smartCheckoutModal.blockedFiles', { files: blocked.join(', ') })
      : `${t('smartCheckoutModal.blockedFiles', { files: blocked.slice(0, 3).join(', ') })} ${t('smartCheckoutModal.blockedFilesMore', { n: blocked.length })}`

  const titleText = t('smartCheckoutModal.title')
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
            <span className={css.upstreamName} title={from}>{from}</span>
            <span className={css.arrow} aria-hidden="true">→</span>
            <span className={css.branchName} title={target}>{target}</span>
          </div>
          <div className={css.stats}>
            <span className={css.statDirty}>{t('updateModal.statDirty', { n: details.dirty })}</span>
          </div>
        </div>

        {blockedSummary !== null && (
          <p className={css.blockedFiles} title={blocked.join('\n')}>
            {blockedSummary}
          </p>
        )}

        <p className={css.sectionLabel}>{t('smartCheckoutModal.sectionStrategy')}</p>
        <div className={css.radioGroup} role="radiogroup" aria-label={t('smartCheckoutModal.strategyGroupAria')}>
          <label className={css.radioRow}>
            <input
              type="radio"
              name="smartCheckoutChoice"
              value="smart"
              checked={choice === 'smart'}
              disabled={busy}
              onChange={() => { setChoice('smart') }}
            />
            <div className={css.radioContent}>
              <div className={css.radioHead}>
                <span className={css.radioTitle}>{t('smartCheckoutModal.optionSmart')}</span>
                <span className={css.radioTag}>Smart Checkout</span>
              </div>
              <p className={css.radioDesc}>
                {t('smartCheckoutModal.optionSmartDesc', { n: details.dirty, target })}
              </p>
            </div>
          </label>

          <label className={css.radioRow}>
            <input
              type="radio"
              name="smartCheckoutChoice"
              value="agent"
              checked={choice === 'agent'}
              disabled={busy}
              onChange={() => { setChoice('agent') }}
            />
            <div className={css.radioContent}>
              <div className={css.radioHead}>
                <span className={css.radioTitle}>{t('smartCheckoutModal.optionAgent')}</span>
                <span className={css.radioTagAccent}>{t('updateModal.optionAgentBadge')}</span>
              </div>
              <p className={css.radioDesc}>{t('smartCheckoutModal.optionAgentDesc')}</p>
            </div>
          </label>
        </div>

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
              <span>{t('smartCheckoutModal.dangerToggle')}</span>
            </span>
            <span className={css.dangerToggleCmd}>switch --force</span>
          </button>
          {dangerOpen && (
            <div className={css.dangerPanel}>
              <p className={css.dangerWarn}>
                {t('smartCheckoutModal.forceWarn', { target })}
              </p>
              <div className={css.dangerFooter}>
                <CompactCheckbox
                  className={css.dangerAck ?? ''}
                  checked={dangerAck}
                  disabled={busy}
                  onChange={setDangerAck}
                  label={t('smartCheckoutModal.forceAck')}
                />
                <button
                  type="button"
                  className={css.dangerBtn}
                  disabled={busy || !dangerAck}
                  onClick={() => { onExecute('force') }}
                >
                  {busy ? t('updateModal.busy') : t('smartCheckoutModal.forceConfirm')}
                </button>
              </div>
            </div>
          )}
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
          disabled={busy}
          onClick={() => {
            if (choice === 'agent') onHandoffAgent(promptText)
            else onExecute('smart')
          }}
        >
          {busy
            ? t('updateModal.busy')
            : choice === 'agent'
              ? t('smartCheckoutModal.submitAgent')
              : t('smartCheckoutModal.submitSmart')}
        </Button>
      </footer>
    </Modal>
  )
}
