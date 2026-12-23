/**
 * Build structured, actionable prompts for handing a blocked Git branch update,
 * branch merge/rebase, or smart checkout conflict to an Agent in a fresh
 * session of the same workspace.
 *
 * Pure: no React, no DOM, no network.
 *
 * @module git-worktree/client/update-prompt
 */

import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { CheckoutFailureDetails, UpdateFailureDetails } from '../wire.ts'

type Translate = PropsLocale<'git-worktree'>['t']

/**
 * Assemble the prompt prefilled into a new session's composer when the user
 * clicks "Hand off to Agent" from the update / integration / conflict modal.
 * @param details - structured repository facts from the failed operation.
 * @param cwd - absolute directory of the checkout / linked worktree.
 * @param t - the plugin's bound locale translator.
 */
export function buildUpdateAgentPrompt(
  details: UpdateFailureDetails,
  cwd: string,
  t: Translate,
): string {
  const branch = details.branch || 'HEAD'
  const upstream = details.upstream ?? '@{u}'
  const source = details.source ?? 'update'
  const files = details.conflictedFiles ?? []
  const fileList = files.map(file => `  - ${file}`).join('\n')

  if (details.kind === 'conflict' || details.kind === 'in_progress') {
    const op = details.operation ?? 'merge'
    const opLabel = op === 'rebase'
      ? t('updateModal.opRebase')
      : op === 'cherry-pick'
        ? t('updateModal.opCherryPick')
        : op === 'revert'
          ? t('updateModal.opRevert')
          : t('updateModal.opMerge')
    const continueCmd = op === 'rebase'
      ? 'git rebase --continue'
      : op === 'cherry-pick'
        ? 'git cherry-pick --continue'
        : op === 'revert'
          ? 'git revert --continue'
          : 'git commit'
    const header = source === 'commit'
      ? t('updatePrompt.commitConflictIntro', { op: opLabel })
      : source === 'integrate'
        ? t('updatePrompt.integrateConflictIntro', { op: opLabel })
        : t('updatePrompt.conflictIntro', { op: opLabel })
    const branchLine = source === 'commit'
      ? t('updatePrompt.commitTargetLine', { branch, target: upstream })
      : source === 'integrate'
        ? t('updatePrompt.integrateBranchLine', { branch, target: upstream })
        : t('updatePrompt.branchLine', { branch, upstream })
    const lines = [
      header,
      t('updatePrompt.cwdLine', { cwd }),
      branchLine,
      t('updatePrompt.stateConflictLine', { state: op.toUpperCase() }),
      ...(files.length > 0
        ? [t('updatePrompt.conflictFilesHeader', { n: files.length }), fileList]
        : []),
      '',
      t('updatePrompt.conflictAsk', { cmd: continueCmd }),
    ]
    return lines.join('\n')
  }

  if (details.kind === 'stash_conflict') {
    const intro = source === 'checkout'
      ? t('updatePrompt.checkoutStashIntro', { branch })
      : t('updatePrompt.stashConflictIntro')
    const branchLine = source === 'checkout'
      ? t('updatePrompt.checkoutBranchLine', { from: upstream, to: branch })
      : source === 'integrate'
        ? t('updatePrompt.integrateBranchLine', { branch, target: upstream })
        : t('updatePrompt.branchLine', { branch, upstream })
    const lines = [
      intro,
      t('updatePrompt.cwdLine', { cwd }),
      branchLine,
      ...(files.length > 0
        ? [t('updatePrompt.conflictFilesHeader', { n: files.length }), fileList]
        : []),
      '',
      t('updatePrompt.stashConflictAsk'),
    ]
    return lines.join('\n')
  }

  if (details.kind === 'dirty') {
    if (source === 'integrate') {
      const opLabel = details.operation === 'rebase' ? t('updateModal.opRebase') : t('updateModal.opMerge')
      const lines = [
        t('updatePrompt.integrateDirtyIntro', { op: opLabel }),
        t('updatePrompt.cwdLine', { cwd }),
        t('updatePrompt.integrateBranchLine', { branch, target: upstream }),
        t('updatePrompt.dirtyCountLine', { dirty: details.dirty }),
        '',
        t('updatePrompt.integrateDirtyAsk', { op: opLabel, target: upstream }),
      ]
      return lines.join('\n')
    }
    const lines = [
      t('updatePrompt.dirtyIntro'),
      t('updatePrompt.cwdLine', { cwd }),
      t('updatePrompt.branchBehindLine', { branch, upstream, behind: details.behind }),
      t('updatePrompt.dirtyCountLine', { dirty: details.dirty }),
      '',
      t('updatePrompt.dirtyAsk', { upstream }),
    ]
    return lines.join('\n')
  }

  const divergedDetail = details.dirty > 0
    ? t('updatePrompt.divergedStateDirty', { ahead: details.ahead, behind: details.behind, dirty: details.dirty })
    : t('updatePrompt.divergedState', { ahead: details.ahead, behind: details.behind })
  const lines = [
    t('updatePrompt.divergedIntro'),
    t('updatePrompt.cwdLine', { cwd }),
    t('updatePrompt.branchLine', { branch, upstream }),
    divergedDetail,
    '',
    details.dirty > 0
      ? t('updatePrompt.divergedAskDirty', { upstream })
      : t('updatePrompt.divergedAsk', { upstream }),
  ]
  return lines.join('\n')
}

/**
 * Assemble the prompt prefilled into a new session's composer when a plain
 * branch checkout is blocked by uncommitted local changes and the user hands
 * off to an Agent.
 * @param details - structured checkout failure details.
 * @param cwd - absolute directory of the checkout.
 * @param t - the plugin's bound locale translator.
 */
export function buildSmartCheckoutAgentPrompt(
  details: CheckoutFailureDetails,
  cwd: string,
  t: Translate,
): string {
  const from = details.currentBranch || 'HEAD'
  const to = details.targetBranch
  const blocked = details.blockedFiles ?? []
  const fileList = blocked.map(file => `  - ${file}`).join('\n')
  const lines = [
    t('updatePrompt.smartCheckoutDirtyIntro'),
    t('updatePrompt.cwdLine', { cwd }),
    t('updatePrompt.checkoutBranchLine', { from, to }),
    t('updatePrompt.dirtyCountLine', { dirty: details.dirty }),
    ...(blocked.length > 0
      ? [t('updatePrompt.smartCheckoutBlockedFiles', { n: blocked.length }), fileList]
      : []),
    '',
    t('updatePrompt.smartCheckoutDirtyAsk', { target: to }),
  ]
  return lines.join('\n')
}
