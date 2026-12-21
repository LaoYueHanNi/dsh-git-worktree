/**
 * Build structured, actionable prompts for handing a blocked Git branch update
 * or merge/rebase conflict to an Agent in a fresh session of the same workspace.
 *
 * Pure: no React, no DOM, no network.
 *
 * @module git-worktree/client/update-prompt
 */

import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { UpdateFailureDetails } from '../wire.ts'

type Translate = PropsLocale<'git-worktree'>['t']

/**
 * Assemble the prompt prefilled into a new session's composer when the user
 * clicks "Hand off to Agent" from the update recovery / conflict modal.
 * @param details - structured repository facts from the failed update.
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
  const files = details.conflictedFiles ?? []
  const fileList = files.map(file => `  - ${file}`).join('\n')

  if (details.kind === 'conflict' || details.kind === 'in_progress') {
    const op = details.operation === 'rebase' ? 'rebase' : 'merge'
    const opLabel = op === 'rebase' ? t('updateModal.opRebase') : t('updateModal.opMerge')
    const continueCmd = op === 'rebase' ? 'git rebase --continue' : 'git commit'
    const header = t('updatePrompt.conflictIntro', { op: opLabel })
    const lines = [
      header,
      t('updatePrompt.cwdLine', { cwd }),
      t('updatePrompt.branchLine', { branch, upstream }),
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
    const lines = [
      t('updatePrompt.stashConflictIntro'),
      t('updatePrompt.cwdLine', { cwd }),
      t('updatePrompt.branchLine', { branch, upstream }),
      ...(files.length > 0
        ? [t('updatePrompt.conflictFilesHeader', { n: files.length }), fileList]
        : []),
      '',
      t('updatePrompt.stashConflictAsk'),
    ]
    return lines.join('\n')
  }

  if (details.kind === 'dirty') {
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
