/**
 * Locale dictionaries for the git-worktree plugin. zh is the key source; en
 * is `Record<GitWorktreeKey, string>`, so a missing translation fails the
 * build instead of surfacing a raw key.
 */

/** Every copy key the plugin surfaces (chip, dialogs, settings card). */
export type GitWorktreeKey =
  | 'graphTitle'
  | 'graphDetail'
  | 'graphNoBody'
  | 'graphExpandBody'
  | 'graphCollapseBody'
  | 'graphNoFiles'
  | 'graphFiles'
  | 'graphBinary'
  | 'graphRefresh'
  | 'graphCloseWindow'
  | 'graphToggleOpen'
  | 'graphToggleClose'
  | 'graphShowBranches'
  | 'graphHideBranches'
  | 'graphSearch'
  | 'graphSearchPlaceholder'
  | 'graphAuthorFilter'
  | 'graphAllAuthors'
  | 'graphAuthorsFailed'
  | 'graphColumn'
  | 'graphCommit'
  | 'graphAuthor'
  | 'graphDate'
  | 'graphCommits'
  | 'graphNoMatches'
  | 'graphEmpty'
  | 'graphLoading'
  | 'graphLoaded'
  | 'graphRetry'
  | 'graphMore'
  | 'menuBranches'
  | 'menuLocalBranches'
  | 'menuWorktrees'
  | 'menuRemoteBranches'
  | 'menuSearchPlaceholder'
  | 'menuNoMatches'
  | 'menuNoBranches'
  | 'menuLocate'
  | 'menuExpandAll'
  | 'menuCollapseAll'
  | 'menuNewBranchPlaceholder'
  | 'cutoutNewBranchPlaceholder'
  | 'menuNewBranchBad'
  | 'menuNewBranchExists'
  | 'menuFetch'
  | 'menuUpdate'
  | 'rowMoreActions'
  | 'sandboxWinWorktreeNotice'
  | 'sandboxWinWorktreeNoticeDismiss'
  | 'ctxCheckout'
  | 'ctxMergeIntoCurrent'
  | 'ctxMergeIntoCurrentTitle'
  | 'ctxRebaseOntoBranch'
  | 'ctxRebaseOntoBranchTitle'
  | 'ctxHop'
  | 'ctxWorktree'
  | 'ctxCreate'
  | 'ctxRename'
  | 'ctxDelete'
  | 'ctxCopyName'
  | 'ctxCopyPath'
  | 'renameBranchTitle'
  | 'renameBranchBusy'
  | 'createFlyAsk'
  | 'createFlyAskFrom'
  | 'createCheckoutLabel'
  | 'createBranchConfirm'
  | 'cutoutFlyAsk'
  | 'worktreeCutoutOption'
  | 'worktreeCutoutCurrentHint'
  | 'createCheckoutConfirm'
  | 'deleteBranchAsk'
  | 'deleteBranchBusy'
  | 'fetchDone'
  | 'updateDone'
  | 'updateUpToDate'
  | 'updateFailDiverged'
  | 'updateFailDirty'
  | 'updateFailNoUpstream'
  | 'fetchFailRemotePathMissing'
  | 'fetchFailRemoteNotFound'
  | 'fetchFailRemoteAuthFailed'
  | 'fetchFailRemoteUnreachable'
  | 'fetchFailRemoteUnknown'
  | 'fetchFailRemoteUnnamed'
  | 'syncTitleFetch'
  | 'syncTitleUpdate'
  | 'syncTitlePush'
  | 'syncConnecting'
  | 'syncMerging'
  | 'syncCancel'
  | 'fetchCancelled'
  | 'updateCancelled'
  | 'pushCancelled'
  | 'aheadTitle.one'
  | 'aheadTitle.other'
  | 'behindTitle.one'
  | 'behindTitle.other'
  | 'unpublishedTitle'
  | 'upstreamGoneTitle'
  | 'ctxPush'
  | 'pushTitle'
  | 'pushEditTarget'
  | 'pushEditTargetClose'
  | 'pushApplyEnter'
  | 'pushNew'
  | 'pushEmpty'
  | 'pushNewEmpty'
  | 'pushCommitCount.one'
  | 'pushCommitCount.other'
  | 'pushFailBehind'
  | 'pushFailStale'
  | 'pushFailHook'
  | 'pushFailRefused'
  | 'pushFailAuth'
  | 'pushCommitList'
  | 'pushTruncated'
  | 'pushTags'
  | 'pushTagsAll'
  | 'pushTagsFollow'
  | 'pushTagsAllHint'
  | 'pushTagsFollowHint'
  | 'pushForce'
  | 'pushForceHint'
  | 'pushOptions'
  | 'pushRefresh'
  | 'pushBranch'
  | 'pushPlanning'
  | 'pushCheckingRemote'
  | 'pushLocalChecking'
  | 'pushLocalUnverified'
  | 'pushLocalEmpty'
  | 'pushReadingCommits'
  | 'pushBusy'
  | 'pushDone'
  | 'worktreeAskNew'
  | 'worktreeAskRemote'
  | 'worktreeAskReuse'
  | 'worktreeBusy'
  | 'createBranchBusy'
  | 'actionCancel'
  | 'actionConfirm'
  | 'errorGeneric'
  | 'cardDescription'
  | 'cardReadOnly'
  | 'cardRootDirLabel'
  | 'cardLegacyUnused'
  | 'cardRootDirHint'
  | 'cardOverridden'
  | 'cardSaveFailed'
  | 'cardDiscard'
  | 'cardSave'
  | 'cardSaving'
  | 'cardSwitchFailed'
  | 'cardOpenGraphLabel'
  | 'cardOpenGraphHint'
  | 'cardHideOfficialWorktreeLabel'
  | 'cardHideOfficialWorktreeHint'
  | 'cardSwitchSessionDirLabel'
  | 'cardSwitchSessionDirHint'
  | 'cardManageOfficialWorktreesLabel'
  | 'cardManageOfficialWorktreesHint'
  | 'cardManageWorktrees'
  | 'cardManageHint'
  | 'cardFetchBeforeCreateLabel'
  | 'cardFetchBeforeCreateHint'
  | 'cardAutoPruneLabel'
  | 'cardAutoPruneHint'
  | 'cardKeepWorktreesLabel'
  | 'cardKeepWorktreesHint'
  | 'cardKeepWorktreesBad'
  | 'cardPostCreateCopyFilesLabel'
  | 'cardPostCreateCopyFilesPlaceholder'
  | 'cardPostCreateCopyFilesHint'
  | 'cardPostCreateCopyFilesBad'
  | 'cardPruneHistoryLabel'
  | 'cardPruneHistoryEmpty'
  | 'cardPruneHistoryRun'
  | 'cardPruneHistoryNone'
  | 'cardPruneHistorySkipped'
  | 'cardPruneHistoryFailed'
  | 'cardPruneHistoryMore'
  | 'cardPruneHistoryLess'
  | 'cardSectionEntry'
  | 'cardSectionAutomation'
  | 'manager.title'
  | 'manager.loading'
  | 'manager.loadFailed'
  | 'manager.empty'
  | 'manager.count'
  | 'manager.truncated'
  | 'manager.countOrphans'
  | 'manager.orphans'
  | 'manager.sourceProject'
  | 'manager.sourceOfficial'
  | 'manager.sourceLegacy'
  | 'manager.modeStandalone'
  | 'manager.modeSession'
  | 'manager.activityNever'
  | 'manager.dirty.one'
  | 'manager.dirty.other'
  | 'manager.running'
  | 'manager.runningBadge'
  | 'manager.purgeMenu'
  | 'manager.purgeAria'
  | 'worktreePurge.title'
  | 'worktreePurge.desc'
  | 'worktreePurge.busy'
  | 'manager.removeAria'
  | 'manager.refresh'
  | 'manager.openSession'
  | 'manager.openSessionOfficialHint'
  | 'manager.copyPath'
  | 'manager.openFailed'
  | 'manager.scopeRepo'
  | 'manager.showAllRepos'
  | 'manager.scopeBack'
  | 'manager.emptyScoped'
  | 'contextMenu.newWorktree'
  | 'contextMenu.checkoutPr'
  | 'contextMenu.manageWorktrees'
  | 'contextMenu.removeWorktree'
  | 'contextMenu.removeDone'
  | 'menuCheckoutPr'
  | 'prModal.title'
  | 'prModal.subtitle'
  | 'prModal.loading'
  | 'prModal.loadingRemote'
  | 'prModal.loadFailed'
  | 'prModal.inputPlaceholder'
  | 'prModal.remoteLabel'
  | 'prModal.providerLabel'
  | 'prModal.providerGithub'
  | 'prModal.providerGitlab'
  | 'prModal.forgeUnauth'
  | 'prModal.forgeListUnsupported'
  | 'prModal.forgeUnavailable'
  | 'prModal.forgeUnavailableWithReason'
  | 'prModal.filterAll'
  | 'prModal.filterReviewRequested'
  | 'prModal.filterAuthored'
  | 'prModal.filterInvolved'
  | 'prModal.refreshCandidates'
  | 'prModal.emptyRepoCandidates'
  | 'prModal.noCandidates'
  | 'prModal.tagDraft'
  | 'prModal.tagMerged'
  | 'prModal.tagClosed'
  | 'prModal.tagWorktree'
  | 'prModal.ciSuccess'
  | 'prModal.ciPending'
  | 'prModal.ciFailure'
  | 'prModal.resolving'
  | 'prModal.previewHeading'
  | 'prModal.previewRef'
  | 'prModal.previewBranch'
  | 'prModal.previewPath'
  | 'prModal.labelRef'
  | 'prModal.labelBranch'
  | 'prModal.labelPath'
  | 'prModal.labelExistingPath'
  | 'prModal.existingHeading'
  | 'prModal.existingReuse'
  | 'prModal.existingUpdate'
  | 'prModal.divergedTitle'
  | 'prModal.divergedDesc'
  | 'prModal.divergedKeep'
  | 'prModal.divergedReset'
  | 'prModal.occupiedByMain'
  | 'prModal.autoTrack'
  | 'prModal.submitCreate'
  | 'prModal.submitOpen'
  | 'prModal.submitUpdate'
  | 'prModal.stageFetch'
  | 'prModal.stageWorktree'
  | 'prModal.stageCopy'
  | 'prModal.busy'
  | 'prModal.busyOpen'
  | 'prModal.busyUpdate'
  | 'prModal.updatedToast'
  | 'prModal.forceUpdatedToast'
  | 'prModal.resetToast'
  | 'prModal.upToDateToast'
  | 'prModal.preservedLocalBranchToast'
  | 'prModal.forkPushNote'
  | 'prModal.noRemotes'
  | 'prModal.errNoRemotes'
  | 'prModal.errEmptyInput'
  | 'prModal.errInvalidInput'
  | 'prModal.errUnsupportedProvider'
  | 'prModal.errUrlRepoMismatch'
  | 'prModal.errRemoteNotFound'
  | 'prModal.errProviderUndetected'
  | 'prModal.errWorktreeDirty'
  | 'prModal.errPrRefNotFound'
  | 'prModal.errPrAuthFailed'
  | 'prModal.errPrTimeout'
  | 'prModal.errPrNetworkFailed'
  | 'forgeSlot.checkoutTooltip'
  | 'forgeSlot.checkoutLabel'
  | 'forgeSlot.syncTooltip'
  | 'forgeSlot.syncLabel'
  | 'sidebar.worktreeBadge'
  | 'sidebar.worktreeBadgeWithBranch'
  | 'sidebar.worktreeHover'
  | 'sidebar.worktreeHoverWithBranch'
  | 'sidebar.worktreeHoverLabel'
  | 'sidebar.worktreeHoverFrom'
  | 'sidebar.worktreeHoverPr'
  | 'createModal.title'
  | 'createModal.loading'
  | 'createModal.loadFailed'
  | 'createModal.searchPlaceholder'
  | 'createModal.cutFromBranch'
  | 'createModal.noMatches'
  | 'createModal.tagCurrent'
  | 'createModal.tagWorktree'
  | 'createModal.tagRemote'
  | 'createModal.creating'
  | 'createModal.baseBranchLabel'
  | 'createModal.cutoutHint'
  | 'deferred.armedTitle'
  | 'deferred.armedRandom'
  | 'deferred.armedCutout'
  | 'deferred.armedBranch'
  | 'deferred.armedPr'
  | 'deferred.armedCancel'
  | 'deferred.runningTitle'
  | 'deferred.failedTitle'
  | 'deferred.phaseFetch'
  | 'deferred.phaseCreate'
  | 'deferred.phaseCopy'
  | 'deferred.phaseSwitch'
  | 'deferred.labelBranch'
  | 'deferred.labelBase'
  | 'deferred.labelReason'
  | 'deferred.waitingNote'
  | 'deferred.retry'
  | 'deferred.withdraw'
  | 'fetchWarning'
  | 'excludeWarning'
  | 'copyWarning'
  | 'gitFailSwitchDirty'
  | 'gitFailSwitchMissing'
  | 'gitFailDeleteUnmerged'
  | 'gitFailDeleteCheckedOut'
  | 'gitFailWorktreeOccupied'
  | 'gitFailWorktreePathExists'
  | 'pruneDone'
  | 'pruneFailed'
  | 'worktreeRemove.menu'
  | 'worktreeRemove.title'
  | 'worktreeRemove.desc'
  | 'worktreeRemove.branchKeptBadge'
  | 'worktreeRemove.descBranch'
  | 'worktreeRemove.inspecting'
  | 'worktreeRemove.dirty.one'
  | 'worktreeRemove.dirty.other'
  | 'worktreeRemove.clean'
  | 'worktreeRemove.ahead'
  | 'worktreeRemove.sessions.one'
  | 'worktreeRemove.sessions.other'
  | 'worktreeRemove.busy'
  | 'hover.copied'
  | 'time.now'
  | 'time.minutes'
  | 'time.hours'
  | 'time.days'
  | 'time.months'
  | 'time.years'
  | 'copy'
  | 'close'
  | 'cancel'
  | 'worktreeRemove.deleteBranch'
  | 'worktreeRemove.branchDeletedBadge'
  | 'worktreeRemove.removedWithBranch'
  | 'worktreeRemove.removedBranchKept'
  | 'worktreeRemove.forceBranchTitle'
  | 'worktreeRemove.forceBranchDesc'
  | 'worktreeRemove.forceBranchAhead'
  | 'worktreeRemove.forceDeleteBtn'
  | 'worktreeRemove.keepBranchBtn'
  | 'ctxMergeCleanup'
  | 'mergeCleanup.title'
  | 'mergeCleanup.desc'
  | 'mergeCleanup.confirm'
  | 'mergeCleanup.busy'
  | 'mergeCleanup.done'
  | 'mergeCleanup.doneMerge'
  | 'mergeCleanup.doneSquash'
  | 'mergeCleanup.doneBranchKept'
  | 'mergeCleanup.dirtyBlocked'
  | 'mergeCleanup.notFastForward'
  | 'mergeCleanup.mainDirty'
  | 'mergeCleanup.pendingCommits'
  | 'mergeCleanup.divergedHint'
  | 'mergeCleanup.strategyLabel'
  | 'mergeCleanup.strategyGroupAria'
  | 'mergeCleanup.strategyFfOnly'
  | 'mergeCleanup.strategyFfOnlyDesc'
  | 'mergeCleanup.strategyFfOnlyDivergedBadge'
  | 'mergeCleanup.strategyMerge'
  | 'mergeCleanup.strategyMergeDesc'
  | 'mergeCleanup.strategySquash'
  | 'mergeCleanup.strategySquashDesc'
  | 'mergeCleanup.squashMessageLabel'
  | 'mergeCleanup.squashMessagePlaceholder'
  | 'mergeCleanup.squashDeleteNote'
  | 'deleteBranchForceAsk'
  | 'deleteBranchForceAskUnknown'
  | 'deleteBranchForceConfirm'
  | 'deleteBranchDone'
  | 'undoAction'
  | 'restoreBranchDone'
  | 'restoreBranchFailed'
  | 'carryChangesLabel'
  | 'carryChangesHint'
  | 'carryWarning'
  | 'fetchBaseLabel'
  | 'fetchBaseHint'
  | 'postCreateCommandWarning'
  | 'cardPostCreateCommandLabel'
  | 'cardPostCreateCommandPlaceholder'
  | 'cardPostCreateCommandHint'
  | 'emptyRepoWorktreeHint'
  | 'emptyRepoMenuGuide'
  | 'emptyRepoInitTrigger'
  | 'emptyRepoInitConfirmNote'
  | 'emptyRepoInitConfirmBtn'
  | 'emptyRepoInitBusy'
  | 'emptyRepoInitDone'
  | 'manager.cleanMerged'
  | 'manager.cleanMergedTitle'
  | 'manager.cleanMergedDesc'
  | 'manager.cleanMergedEmpty'
  | 'manager.cleanMergedConfirm'
  | 'manager.cleanMergedBusy'
  | 'manager.cleanMergedDone'
  | 'manager.cleanMergedPartial'
  | 'manager.mergedBadge'
  | 'graphCopySha'
  | 'graphCopyMessage'
  | 'graphCreateBranchFromCommit'
  | 'graphCreateWorktreeFromCommit'
  | 'graphSendToChat'
  | 'ctxSendToChat'
  | 'sentToChat'
  | 'copiedRefForChat'
  | 'pushApply'
  | 'prModal.providerGitea'
  | 'prModal.providerGitee'
  | 'updateDoneMerge'
  | 'updateDoneRebase'
  | 'updateDoneResetHard'
  | 'updateAbortDone'
  | 'updateResolveDone'
  | 'updateResolveSideOurs'
  | 'updateResolveSideTheirs'
  | 'updateAgentPrefilled'
  | 'updateAgentInserted'
  | 'updateAgentCopied'
  | 'updateModal.titleUpdate'
  | 'updateModal.titleConflicts'
  | 'updateModal.titleDiverged'
  | 'updateModal.titleDirty'
  | 'updateModal.titleConflict'
  | 'updateModal.titleStashConflict'
  | 'updateModal.opMerge'
  | 'updateModal.opRebase'
  | 'updateModal.opStash'
  | 'updateModal.sectionStrategy'
  | 'updateModal.statDirty'
  | 'updateModal.badgeDirty'
  | 'updateModal.badgeMerging'
  | 'updateModal.badgeRebasing'
  | 'updateModal.badgeStashConflict'
  | 'updateModal.strategyGroupAria'
  | 'updateModal.divergedLead'
  | 'updateModal.dirtyLead'
  | 'updateModal.optionRebase'
  | 'updateModal.optionRebaseDesc'
  | 'updateModal.optionRebaseDescCount'
  | 'updateModal.optionMerge'
  | 'updateModal.optionMergeDesc'
  | 'updateModal.optionAgent'
  | 'updateModal.optionAgentBadge'
  | 'updateModal.optionAgentDesc'
  | 'updateModal.optionDirtyAutostash'
  | 'updateModal.optionDirtyAutostashDesc'
  | 'updateModal.optionDirtyAgentDesc'
  | 'updateModal.autostashLabel'
  | 'updateModal.autostashDirtyHint'
  | 'updateModal.autostashCleanHint'
  | 'updateModal.dangerToggle'
  | 'updateModal.resetLossBoth'
  | 'updateModal.resetLossAhead'
  | 'updateModal.resetLossDirty'
  | 'updateModal.resetLossGeneric'
  | 'updateModal.resetWarn'
  | 'updateModal.resetAck'
  | 'updateModal.resetConfirm'
  | 'updateModal.submitRebase'
  | 'updateModal.submitMerge'
  | 'updateModal.submitAgent'
  | 'updateModal.submitDirtyAutostash'
  | 'updateModal.busy'
  | 'updateModal.conflictRemaining'
  | 'updateModal.conflictAllResolved'
  | 'updateModal.stashAllResolved'
  | 'updateModal.colName'
  | 'updateModal.colDirectory'
  | 'updateModal.colStatus'
  | 'updateModal.selectAllAria'
  | 'updateModal.statusConflict'
  | 'updateModal.statusOurs'
  | 'updateModal.statusTheirs'
  | 'updateModal.acceptYours'
  | 'updateModal.acceptTheirs'
  | 'updateModal.mergeWithAgent'
  | 'updateModal.rightPaneHint'
  | 'updateModal.finishMergeBtn'
  | 'updateModal.continueRebaseBtn'
  | 'updateModal.doneCloseBtn'
  | 'updateModal.conflictKeptTitle'
  | 'updateModal.inProgressTitle'
  | 'updateModal.conflictKeptDesc'
  | 'updateModal.stashConflictTitle'
  | 'updateModal.stashConflictDesc'
  | 'updateModal.conflictFilesCount'
  | 'updateModal.previewPrompt'
  | 'updateModal.promptAllResolvedNote'
  | 'updateModal.abortBtn'
  | 'updateModal.laterBtn'
  | 'updateModal.handoffConflictBtn'
  | 'updatePrompt.conflictIntro'
  | 'updatePrompt.stashConflictIntro'
  | 'updatePrompt.dirtyIntro'
  | 'updatePrompt.divergedIntro'
  | 'updatePrompt.cwdLine'
  | 'updatePrompt.branchLine'
  | 'updatePrompt.branchBehindLine'
  | 'updatePrompt.stateConflictLine'
  | 'updatePrompt.conflictFilesHeader'
  | 'updatePrompt.dirtyCountLine'
  | 'updatePrompt.divergedState'
  | 'updatePrompt.divergedStateDirty'
  | 'updatePrompt.conflictAsk'
  | 'updatePrompt.stashConflictAsk'
  | 'updatePrompt.dirtyAsk'
  | 'updatePrompt.divergedAsk'
  | 'updatePrompt.divergedAskDirty'
  | 'switchSmartDone'
  | 'switchForceDone'
  | 'integrateMergeDone'
  | 'integrateMergeUpToDate'
  | 'integrateRebaseDone'
  | 'integrateRebaseUpToDate'
  | 'smartCheckoutModal.title'
  | 'smartCheckoutModal.sectionStrategy'
  | 'smartCheckoutModal.strategyGroupAria'
  | 'smartCheckoutModal.blockedFiles'
  | 'smartCheckoutModal.blockedFilesMore'
  | 'smartCheckoutModal.optionSmart'
  | 'smartCheckoutModal.optionSmartDesc'
  | 'smartCheckoutModal.optionAgent'
  | 'smartCheckoutModal.optionAgentDesc'
  | 'smartCheckoutModal.dangerToggle'
  | 'smartCheckoutModal.forceWarn'
  | 'smartCheckoutModal.forceAck'
  | 'smartCheckoutModal.forceConfirm'
  | 'smartCheckoutModal.submitSmart'
  | 'smartCheckoutModal.submitAgent'
  | 'updateModal.titleIntegrateMerge'
  | 'updateModal.titleIntegrateRebase'
  | 'updateModal.optionDirtyIntegrateMerge'
  | 'updateModal.optionDirtyIntegrateRebase'
  | 'updateModal.optionDirtyIntegrateDesc'
  | 'updateModal.submitDirtyIntegrateMerge'
  | 'updateModal.submitDirtyIntegrateRebase'
  | 'updateModal.acceptTheirsIncoming'
  | 'updateModal.statusTheirsIncoming'
  | 'updateModal.checkoutStashResolved'
  | 'updatePrompt.integrateConflictIntro'
  | 'updatePrompt.integrateBranchLine'
  | 'updatePrompt.integrateDirtyIntro'
  | 'updatePrompt.integrateDirtyAsk'
  | 'updatePrompt.checkoutStashIntro'
  | 'updatePrompt.checkoutBranchLine'
  | 'updatePrompt.smartCheckoutDirtyIntro'
  | 'updatePrompt.smartCheckoutBlockedFiles'
  | 'updatePrompt.smartCheckoutDirtyAsk'
  | 'graphAllBranches'
  | 'graphAllBranchesTitle'
  | 'graphCherryPick'
  | 'graphRevertCommit'
  | 'graphResetCurrentHere'
  | 'graphUndoCommit'
  | 'graphUndoCommitTitle'
  | 'graphCreateTag'
  | 'cherryPickDone'
  | 'revertDone'
  | 'resetDone'
  | 'undoCommitDone'
  | 'createTagDone'
  | 'updateModal.opCherryPick'
  | 'updateModal.opRevert'
  | 'updateModal.continueCherryPickBtn'
  | 'updateModal.continueRevertBtn'
  | 'updateDoneCherryPick'
  | 'updateDoneRevert'
  | 'updatePrompt.commitConflictIntro'
  | 'updatePrompt.commitTargetLine'
  | 'resetModal.title'
  | 'resetModal.sectionMode'
  | 'resetModal.modeGroupAria'
  | 'resetModal.soft'
  | 'resetModal.softDesc'
  | 'resetModal.mixed'
  | 'resetModal.mixedDesc'
  | 'resetModal.hard'
  | 'resetModal.hardDesc'
  | 'resetModal.hardWarn'
  | 'resetModal.hardAck'
  | 'resetModal.confirm'
  | 'resetModal.confirmHard'
  | 'tagModal.title'
  | 'tagModal.nameLabel'
  | 'tagModal.namePlaceholder'
  | 'tagModal.nameBad'
  | 'tagModal.messageLabel'
  | 'tagModal.messagePlaceholder'
  | 'tagModal.confirm'
  | 'tagModal.busy'
  | 'menuFavorites'
  | 'favoriteAddAria'
  | 'favoriteRemoveAria'
  | 'ctxFavorite'
  | 'ctxUnfavorite'
  | 'ctxDeleteRemote'
  | 'deleteRemoteBranchAsk'
  | 'deleteRemoteBranchBadge'
  | 'deleteRemoteBranchWarn'
  | 'deleteRemoteBranchConfirm'
  | 'deleteRemoteBranchBusy'
  | 'deleteRemoteBranchDone'
  | 'deleteRemoteFailRefused'
  | 'deleteRemoteFailNotFound'
  | 'manager.filterAll'
  | 'manager.filterAttention'
  | 'manager.filterMerged'
  | 'manager.filterEmpty'
  | 'manager.filterReset'
  | 'manager.ahead.one'
  | 'manager.ahead.other'
  | 'manager.conflictedBadge'
  | 'manager.opMerge'
  | 'manager.opRebase'
  | 'manager.opCherryPick'
  | 'manager.opRevert'
  | 'manager.opMergeConflict'
  | 'manager.opRebaseConflict'
  | 'manager.opCherryPickConflict'
  | 'manager.opRevertConflict'
  | 'graphOpenCommitInBrowser'

/** English dictionary — complete by construction. */
export const en: Record<GitWorktreeKey, string> = {
  graphTitle: 'Commit graph',
  graphDetail: 'Commit details',
  graphNoBody: 'This commit has no body',
  graphExpandBody: 'Expand body',
  graphCollapseBody: 'Collapse body',
  graphNoFiles: 'No file changes',
  graphFiles: '{count} files',
  graphBinary: '{count} binary files',
  graphRefresh: 'Refresh history',
  graphCloseWindow: 'Close popup',
  graphToggleOpen: 'Open graph',
  graphToggleClose: 'Close graph',
  graphShowBranches: 'Show branches',
  graphHideBranches: 'Hide branches',
  graphSearch: 'Search',
  graphSearchPlaceholder: 'Text or hash',
  graphAuthorFilter: 'Filter by author',
  graphAllAuthors: 'All authors',
  graphAuthorsFailed: 'Authors unavailable',
  graphColumn: 'Graph',
  graphCommit: 'Commit',
  graphAuthor: 'Author',
  graphDate: 'Date',
  graphCommits: 'Commit history',
  graphNoMatches: 'No matching commits',
  graphEmpty: 'No commits on this branch',
  graphLoading: 'Loading commits…',
  graphLoaded: '{count} commits loaded',
  graphRetry: 'Retry',
  graphMore: 'Load more',
  menuBranches: 'Branches',
  menuLocalBranches: 'Local branches',
  menuWorktrees: 'Worktrees',
  menuRemoteBranches: 'Remote branches',
  menuSearchPlaceholder: 'Search branches',
  menuNoMatches: 'No matching branches',
  menuNoBranches: 'No branches yet',
  menuLocate: 'Locate current branch',
  menuExpandAll: 'Expand all',
  menuCollapseAll: 'Collapse all',
  menuNewBranchPlaceholder: 'New branch name',
  cutoutNewBranchPlaceholder: 'New branch name (blank = random)',
  menuNewBranchBad: 'Git will not accept this name',
  menuNewBranchExists: 'A branch with this name already exists',
  menuFetch: 'Fetch',
  menuUpdate: 'Update',
  rowMoreActions: 'More actions',
  sandboxWinWorktreeNotice: 'In Windows sandbox mode, Git metadata writes (e.g. git commit) in a linked worktree may be blocked. Switch to a less restricted permission mode or run them in the main repository terminal.',
  sandboxWinWorktreeNoticeDismiss: 'Do not show again',
  ctxCheckout: 'Check out',
  ctxMergeIntoCurrent: 'Merge into current',
  ctxMergeIntoCurrentTitle: 'Merge {target} into {current}',
  ctxRebaseOntoBranch: 'Rebase current onto this',
  ctxRebaseOntoBranchTitle: 'Rebase {current} onto {target}',
  ctxHop: 'Go to this worktree',
  ctxWorktree: 'Create worktree…',
  ctxCreate: 'New branch…',
  ctxRename: 'Rename…',
  ctxDelete: 'Delete branch',
  ctxCopyName: 'Copy branch name',
  ctxCopyPath: 'Copy path',
  renameBranchTitle: 'Rename {branch}',
  renameBranchBusy: 'Renaming…',
  createFlyAsk: 'Enter a new branch name',
  createFlyAskFrom: 'New branch from {branch}',
  createCheckoutLabel: 'Check out branch',
  createBranchConfirm: 'Create',
  cutoutFlyAsk: 'Cut a new branch from {branch} into a worktree',
  worktreeCutoutOption: 'Create a new branch from here',
  worktreeCutoutCurrentHint: 'Checked out in the main repository; a new branch will be created',
  createCheckoutConfirm: 'Create and check out',
  deleteBranchAsk: 'Delete branch {branch}? Unmerged branches are refused.',
  deleteBranchBusy: 'Deleting…',
  fetchDone: 'Remote branches synced',
  updateDone: '{branch} fast-forwarded to its upstream',
  updateUpToDate: 'Already up to date',
  updateFailDiverged: 'The branch has diverged. Merge or rebase its upstream first.',
  updateFailDirty: 'Uncommitted changes would be overwritten by the fast-forward. Commit or stash them, then update again.',
  updateFailNoUpstream: 'This branch has no upstream to update from. Push it and set an upstream first.',
  fetchFailRemotePathMissing: 'Remote {remote} points at a folder that is gone or is not a Git repository: {path}. Point it at a valid address (git remote set-url {remote} <url>), or leave it out of bulk fetches (git config remote.{remote}.skipFetchAll true).',
  fetchFailRemoteNotFound: 'Remote {remote} was not found at {url}. Check the address, or that you still have access.',
  fetchFailRemoteAuthFailed: 'Remote {remote} refused the connection: authentication failed. Check your credentials or SSH key.',
  fetchFailRemoteUnreachable: 'Remote {remote} could not be reached: {url}. Check the network and the address.',
  fetchFailRemoteUnknown: 'Remote {remote} could not be fetched.',
  fetchFailRemoteUnnamed: 'repository',
  syncTitleFetch: 'Fetching remote branches',
  syncTitleUpdate: 'Updating {branch}',
  syncTitlePush: 'Pushing {branch}',
  syncConnecting: 'Connecting to the remote…',
  syncMerging: 'Fast-forwarding {branch}…',
  syncCancel: 'Cancel',
  fetchCancelled: 'Fetch cancelled',
  updateCancelled: 'Update cancelled',
  pushCancelled: 'Push cancelled',
  'aheadTitle.one': '{n} commit ahead of upstream',
  'aheadTitle.other': '{n} commits ahead of upstream',
  'behindTitle.one': '{n} commit behind upstream',
  'behindTitle.other': '{n} commits behind upstream',
  unpublishedTitle: 'Not pushed — no upstream configured',
  upstreamGoneTitle: 'Upstream {upstream} no longer exists; choose a push destination',
  ctxPush: 'Push…',
  pushTitle: 'Push',
  pushEditTarget: 'Edit target branch',
  pushEditTargetClose: 'Close without applying',
  pushApplyEnter: 'Press Enter to apply',
  pushNew: 'New',
  pushEmpty: 'No commits to push',
  pushNewEmpty: 'This branch will be created on the remote',
  'pushCommitCount.one': '{n} commit',
  'pushCommitCount.other': '{n} commits',
  pushFailBehind: 'The remote branch has commits you do not have locally. Update the branch first, or use Force push to overwrite them.',
  pushFailStale: 'The remote branch changed after the preview. The preview was refreshed; review it and push again.',
  pushFailHook: 'A local pre-push hook refused this push. See the details below.',
  pushFailRefused: 'The remote refused the update (for example a protected branch or a server-side hook). See the details below.',
  pushFailAuth: 'Authentication failed. Check your Git credentials or SSH key; the plugin cannot prompt for a password.',
  pushCommitList: 'Commits to push',
  pushTruncated: 'Showing the first {n} commits',
  pushTags: 'Push tags',
  pushTagsAll: 'All',
  pushTagsFollow: 'Follow commits',
  pushTagsAllHint: 'Push all local Git tags, including tags unrelated to this branch',
  pushTagsFollowHint: 'Push missing annotated tags reachable from the pushed history; excludes lightweight tags',
  pushForce: 'Force push',
  pushForceHint: 'Uses force-with-lease; refuses to overwrite remote changes made after preview',
  pushOptions: 'Push options',
  pushRefresh: 'Refresh push preview',
  pushBranch: 'Remote branch name',
  pushPlanning: 'Reading local commits…',
  pushCheckingRemote: 'Checking remote destination…',
  pushLocalChecking: 'Local preview · checking remote…',
  pushLocalUnverified: 'Local preview · remote unverified',
  pushLocalEmpty: 'No commits found in the local preview',
  pushReadingCommits: 'Reading commit messages…',
  pushBusy: 'Pushing…',
  pushDone: '{branch} pushed to {remote}/{target}',
  worktreeAskNew: 'Create a worktree from {branch}?',
  worktreeAskRemote: 'Create a worktree from this remote branch?',
  worktreeAskReuse: 'Switch to the {branch} worktree?',
  worktreeBusy: 'Creating…',
  createBranchBusy: 'Creating…',
  actionCancel: 'Cancel',
  actionConfirm: 'Confirm',
  errorGeneric: 'Git worktree: {message}',
  cardDescription: 'Branch visibility and git worktree isolation for sessions; new worktrees are created inside their repository.',
  cardReadOnly: 'The settings document is read-only; edits cannot be saved.',
  cardRootDirLabel: 'Legacy storage folder',
  cardLegacyUnused: 'not in use (empty historical location)',
  cardRootDirHint: 'Historical central location, kept only for the worktrees already living there. New worktrees are created at <repo>/.dsh/gitworktree/<branch> inside their repository and locally ignored through .git/info/exclude.',
  cardOverridden: '(custom location)',
  cardSaveFailed: 'The change did not save. Check the path is absolute and try again.',
  cardDiscard: 'Discard',
  cardSave: 'Save',
  cardSaving: 'Saving…',
  cardSwitchFailed: 'This switch did not save. Try again.',
  cardOpenGraphLabel: 'Open the commit graph by default',
  cardOpenGraphHint: 'Clicking the branch button in the composer opens the graph.',
  cardHideOfficialWorktreeLabel: 'Take over official new-worktree entry',
  cardHideOfficialWorktreeHint: 'Hide the default new-worktree control in the top-right of blank sessions and manage worktrees from this plugin instead (keeps the right-side changes & review panel).',
  cardSwitchSessionDirLabel: 'Switch worktree directory in current workspace (DSH official style)',
  cardSwitchSessionDirHint: 'Open worktrees by switching the session working directory under its repository workspace instead of creating extra sidebar workspaces. New worktrees are created lazily when the first message is sent.',
  cardManageOfficialWorktreesLabel: 'Manage official worktrees',
  cardManageOfficialWorktreesHint: 'Include worktrees under <repo>/.agents/worktrees in the worktree manager for browsing, opening, or manual removal (never touched by auto-prune).',
  cardManageWorktrees: 'Manage worktrees…',
  cardManageHint: 'Browse and remove worktrees across repositories — including directories never registered as workspaces.',
  cardFetchBeforeCreateLabel: 'Fetch upstream before creating',
  cardFetchBeforeCreateHint: 'Runs fetch --all --prune before each worktree creation. A failed sync never blocks the creation.',
  cardAutoPruneLabel: 'Auto-remove stale worktrees',
  cardAutoPruneHint: 'Over the cap, creating a worktree removes the least recently used ones (folders only — branches are kept). Uncommitted changes or a running session are never removed.',
  cardKeepWorktreesLabel: 'Worktrees to keep',
  cardKeepWorktreesHint: 'Global cap across all repositories, minimum 1.',
  cardKeepWorktreesBad: 'Enter an integer of at least 1',
  cardPostCreateCopyFilesLabel: 'Inherit configuration files (global fallback)',
  cardPostCreateCopyFilesPlaceholder: 'e.g.:\n.env\nconfig/secrets.json',
  cardPostCreateCopyFilesHint: 'One relative path per line. Only used when .worktreeinclude is absent from repository root; if present, .worktreeinclude takes precedence.',
  cardPostCreateCopyFilesBad: 'Use relative paths inside the repository; absolute paths and “..” are not allowed.',
  cardPruneHistoryLabel: 'Prune history',
  cardPruneHistoryEmpty: 'No prune runs yet',
  cardPruneHistoryRun: 'Removed {n}:',
  cardPruneHistoryNone: 'Nothing to remove this round',
  cardPruneHistorySkipped: '{n} skipped (uncommitted changes)',
  cardPruneHistoryFailed: '{n} failed',
  cardPruneHistoryMore: 'Show all {n}',
  cardPruneHistoryLess: 'Show less',
  cardSectionEntry: 'Workspace & entry',
  cardSectionAutomation: 'Sync & automation',
  'manager.title': 'Manage worktrees',
  'manager.loading': 'Scanning worktrees…',
  'manager.loadFailed': 'Scan failed: {message}',
  'manager.empty': 'The worktree storage root is empty.',
  'manager.count': '{n} worktree(s)',
  'manager.truncated': 'Too many directories to scan; showing the first batch. Check that the storage folder is set correctly.',
  'manager.countOrphans': ', {n} unrecognized',
  'manager.orphans': 'Unrecognized directories',
  'manager.sourceProject': 'in project',
  'manager.sourceOfficial': 'DSH official',
  'manager.sourceLegacy': 'legacy location',
  'manager.modeStandalone': 'Standalone workspace',
  'manager.modeSession': 'Session dir',
  'manager.activityNever': 'no sessions',
  'manager.dirty.one': '{n} uncommitted file',
  'manager.dirty.other': '{n} uncommitted files',
  'manager.running': 'A session is running here; removal is unavailable',
  'manager.runningBadge': 'Active session',
  'manager.purgeMenu': 'Delete folder',
  'manager.purgeAria': 'Delete the leftover folder “{path}”',
  'worktreePurge.title': 'Delete leftover folder',
  'worktreePurge.desc': 'This directory has no git record anymore. It will be deleted along with everything in it. This cannot be undone.',
  'worktreePurge.busy': 'Deleting folder…',
  'manager.removeAria': 'Remove the worktree “{path}”',
  'manager.refresh': 'Refresh',
  'manager.openSession': 'Open session in this worktree',
  'manager.openSessionOfficialHint': 'Reuse the native DSH worktree directory to continue the conversation',
  'manager.copyPath': 'Copy path',
  'manager.openFailed': 'Could not open worktree: {message}',
  'manager.scopeRepo': 'Current repository',
  'manager.showAllRepos': 'Show all repositories',
  'manager.scopeBack': 'Only {repo}',
  'manager.emptyScoped': 'No worktrees found for {repo}.',
  'contextMenu.newWorktree': 'New worktree from branch…',
  'contextMenu.checkoutPr': 'Checkout PR / MR…',
  'contextMenu.manageWorktrees': 'Manage worktrees…',
  'contextMenu.removeWorktree': 'Remove this worktree…',
  'contextMenu.removeDone': 'Worktree removed',
  menuCheckoutPr: 'Checkout PR / MR',
  'prModal.title': 'Checkout PR / MR to worktree · {repo}',
  'prModal.subtitle': 'Fetches into an isolated worktree without touching the main checkout or uncommitted changes.',
  'prModal.loading': 'Loading repository remotes…',
  'prModal.loadingRemote': 'Loading PR/MR list for {remote}…',
  'prModal.loadFailed': 'Could not load PR/MR context: {message}',
  'prModal.inputPlaceholder': 'Enter PR/MR number (e.g. 42), paste URL, or filter list…',
  'prModal.remoteLabel': 'Remote',
  'prModal.providerLabel': 'Host type',
  'prModal.providerGithub': 'GitHub PR',
  'prModal.providerGitlab': 'GitLab MR',
  'prModal.forgeUnauth': 'Code host sign-in needed for the PR list — you can still checkout by number or URL',
  'prModal.forgeListUnsupported': 'Current DSH Forge version does not support PR lists yet — you can still checkout by number or URL',
  'prModal.forgeUnavailable': 'Code host PR list is currently unavailable — you can still checkout by number or URL',
  'prModal.forgeUnavailableWithReason': 'Code host PR list unavailable ({message}) — you can still checkout by number or URL',
  'prModal.filterAll': 'All ({n})',
  'prModal.filterReviewRequested': 'Review requested ({n})',
  'prModal.filterAuthored': 'Created by me ({n})',
  'prModal.filterInvolved': 'Involved ({n})',
  'prModal.refreshCandidates': 'Refresh',
  'prModal.emptyRepoCandidates': 'No open PRs or MRs involving you in this repository. Enter a number or paste a URL above to checkout.',
  'prModal.noCandidates': 'No matching PRs or MRs in this filter. You can still enter a number or URL above.',
  'prModal.tagDraft': 'Draft',
  'prModal.tagMerged': 'Merged',
  'prModal.tagClosed': 'Closed',
  'prModal.tagWorktree': 'Worktree exists',
  'prModal.ciSuccess': 'Checks passed',
  'prModal.ciPending': 'Checks running',
  'prModal.ciFailure': 'Checks failed',
  'prModal.resolving': 'Checking remote PR/MR…',
  'prModal.previewHeading': 'Isolated worktree preview',
  'prModal.previewRef': 'Fetch ref: {ref}',
  'prModal.previewBranch': 'Local branch: {branch}',
  'prModal.previewPath': 'Worktree folder: {path}',
  'prModal.labelRef': 'Fetch ref',
  'prModal.labelBranch': 'Local branch',
  'prModal.labelPath': 'Worktree folder',
  'prModal.labelExistingPath': 'Existing folder',
  'prModal.existingHeading': 'Existing worktree found for {branch}',
  'prModal.existingReuse': 'Open existing worktree (no Git writes)',
  'prModal.existingUpdate': 'Fetch latest commits and sync (clean worktree; auto-syncs remote force-push)',
  'prModal.divergedTitle': 'Local commits found on {branch}',
  'prModal.divergedDesc': 'The remote PR/MR diverged from your local commits. Open as-is to keep them, or reset to the latest PR/MR commit (discards local-only commits on this branch).',
  'prModal.divergedKeep': 'Keep local & open',
  'prModal.divergedReset': 'Reset to latest PR/MR',
  'prModal.occupiedByMain': 'Branch {branch} is currently checked out in the main repository. Switch the main checkout to another branch first.',
  'prModal.autoTrack': 'Bind this PR/MR to the session’s change request panel',
  'prModal.submitCreate': 'Checkout to worktree',
  'prModal.submitOpen': 'Open worktree',
  'prModal.submitUpdate': 'Update & open worktree',
  'prModal.stageFetch': 'Fetching PR/MR ref…',
  'prModal.stageWorktree': 'Creating isolated worktree…',
  'prModal.stageCopy': 'Copying configuration files…',
  'prModal.busy': 'Checking out…',
  'prModal.busyOpen': 'Opening…',
  'prModal.busyUpdate': 'Updating…',
  'prModal.updatedToast': 'Updated {branch} to the latest PR/MR commit',
  'prModal.forceUpdatedToast': 'Remote PR/MR was force-pushed; synced {branch} to the latest commit',
  'prModal.resetToast': 'Reset {branch} to the latest PR/MR commit',
  'prModal.upToDateToast': '{branch} is already up to date',
  'prModal.preservedLocalBranchToast': 'Existing local branch {branch} had local commits and was kept intact',
  'prModal.forkPushNote': 'Checked-out PR worktrees are intended for local review and testing; pushing depends on remote permissions.',
  'prModal.noRemotes': 'This repository has no configured Git remotes.',
  'prModal.errNoRemotes': 'This repository has no configured Git remotes.',
  'prModal.errEmptyInput': 'Enter a PR/MR number or URL.',
  'prModal.errInvalidInput': 'Enter a valid PR/MR number (e.g. 42) or a GitHub/GitLab PR/MR URL.',
  'prModal.errUnsupportedProvider': 'Unsupported code host "{provider}". Only GitHub and GitLab are supported.',
  'prModal.errUrlRepoMismatch': 'This URL points to {owner}/{repo} ({host}), which does not match any remote in this repository.',
  'prModal.errRemoteNotFound': 'Remote "{remote}" was not found in this repository.',
  'prModal.errProviderUndetected': 'Could not detect whether remote "{remote}" hosts GitHub PRs or GitLab MRs. Select a host type or paste the full URL.',
  'prModal.errWorktreeDirty': 'The PR worktree has uncommitted changes. Commit or stash them before updating.',
  'prModal.errPrRefNotFound': 'Could not find {ref} on remote "{remote}". Check the PR/MR number, remote, and host type.',
  'prModal.errPrAuthFailed': 'Authentication failed when fetching from remote "{remote}". Check your Git credentials or SSH key.',
  'prModal.errPrTimeout': 'Timed out connecting to remote "{remote}". Check your network or proxy and try again.',
  'prModal.errPrNetworkFailed': 'Could not reach remote "{remote}". Check your network connection and remote URL.',
  'forgeSlot.checkoutTooltip': 'Checkout PR/MR to isolated worktree',
  'forgeSlot.checkoutLabel': 'Checkout to worktree',
  'forgeSlot.syncTooltip': 'Sync this PR/MR worktree to latest',
  'forgeSlot.syncLabel': 'Sync PR/MR worktree',
  'sidebar.worktreeBadge': 'Git worktree · {repo}',
  'sidebar.worktreeBadgeWithBranch': 'Git worktree · {repo} ({branch})',
  'sidebar.worktreeHover': 'Worktree · {repo}',
  'sidebar.worktreeHoverWithBranch': 'Worktree · {repo} / {branch}',
  'sidebar.worktreeHoverLabel': 'Worktree',
  'sidebar.worktreeHoverFrom': 'Worktree · from {base}',
  'sidebar.worktreeHoverPr': 'Worktree · {label}',
  'createModal.title': 'New worktree · {repo}',
  'createModal.loading': 'Loading branches…',
  'createModal.loadFailed': 'Could not load branches: {message}',
  'createModal.searchPlaceholder': 'Search existing branches',
  'createModal.cutFromBranch': 'New branch and worktree from {base}…',
  'createModal.noMatches': 'No matching branches',
  'createModal.tagCurrent': 'current',
  'createModal.tagWorktree': 'worktree',
  'createModal.tagRemote': 'remote',
  'createModal.creating': 'Creating worktree…',
  'createModal.baseBranchLabel': 'Base branch',
  'createModal.cutoutHint': 'Leave the name blank to generate a random branch name automatically.',
  'deferred.armedTitle': 'Will create a worktree when you send the first message',
  'deferred.armedRandom': 'Random branch from {base}',
  'deferred.armedCutout': 'New branch {name} from {base}',
  'deferred.armedBranch': 'Branch {branch}',
  'deferred.armedPr': 'PR / MR · {branch}',
  'deferred.armedCancel': 'Cancel',
  'deferred.runningTitle': 'Creating worktree',
  'deferred.failedTitle': 'Failed to create worktree',
  'deferred.phaseFetch': 'Syncing upstream remotes',
  'deferred.phaseCreate': 'Creating branch and worktree',
  'deferred.phaseCopy': 'Copying configuration files',
  'deferred.phaseSwitch': 'Switching session directory',
  'deferred.labelBranch': 'Branch',
  'deferred.labelBase': 'Base',
  'deferred.labelReason': 'Reason',
  'deferred.waitingNote': 'Your message will be sent once the worktree is ready',
  'deferred.retry': 'Retry',
  'deferred.withdraw': 'Continue without worktree',
  fetchWarning: 'Upstream sync failed; created from the local state: {message}',
  excludeWarning: 'The ignore rule for the repository could not be written; `.dsh/` will show as untracked: {message}',
  copyWarning: 'Some configuration files could not be copied: {message}',
  gitFailSwitchDirty: 'Uncommitted changes would be overwritten by switching branches. Commit or stash them, then try again.',
  gitFailSwitchMissing: 'That branch no longer exists. Refresh the list and try again.',
  gitFailDeleteUnmerged: 'Branch {branch} is not fully merged yet and was not deleted.',
  gitFailDeleteCheckedOut: 'Branch {branch} is currently checked out and cannot be deleted.',
  gitFailWorktreeOccupied: 'Branch {branch} is already checked out in another worktree.',
  gitFailWorktreePathExists: 'The target worktree directory already exists and is not empty.',
  pruneDone: 'Auto-removed {n} stale worktree(s)',
  pruneFailed: '{n} worktree(s) could not be auto-removed',
  'worktreeRemove.menu': 'Remove worktree',
  'worktreeRemove.title': 'Remove worktree',
  'worktreeRemove.desc': 'Removes this worktree from git and deletes its directory on disk.',
  'worktreeRemove.branchKeptBadge': 'Branch kept',
  'worktreeRemove.descBranch': 'The branch {branch} is kept.',
  'worktreeRemove.inspecting': 'Inspecting worktree…',
  'worktreeRemove.dirty.one': '{n} uncommitted file will be deleted with the folder.',
  'worktreeRemove.dirty.other': '{n} uncommitted files will be deleted with the folder.',
  'worktreeRemove.clean': 'No uncommitted changes.',
  'worktreeRemove.ahead': '{n} commits ahead of upstream, kept on the branch.',
  'worktreeRemove.sessions.one': '{n} session associated with this worktree will be archived too.',
  'worktreeRemove.sessions.other': '{n} sessions associated with this worktree will be archived too.',
  'worktreeRemove.busy': 'Removing…',
  'hover.copied': 'Copied',
  'time.now': 'now',
  'time.minutes': '{n}min',
  'time.hours': '{n}h',
  'time.days': '{n}d',
  'time.months': '{n}mo',
  'time.years': '{n}y',
  copy: 'Copy',
  close: 'Close',
  cancel: 'Cancel',
  'worktreeRemove.deleteBranch': 'Also delete local branch {branch}',
  'worktreeRemove.branchDeletedBadge': 'Branch will be deleted',
  'worktreeRemove.removedWithBranch': 'Removed worktree and deleted branch {branch}',
  'worktreeRemove.removedBranchKept': 'Removed worktree; local branch {branch} was kept',
  'worktreeRemove.forceBranchTitle': 'Force-delete unmerged branch?',
  'worktreeRemove.forceBranchDesc': 'Branch {branch} is not fully merged. Force-deleting removes the branch ref (you can undo immediately).',
  'worktreeRemove.forceBranchAhead': 'Branch {branch} has {n} unmerged commit(s). Force-delete anyway?',
  'worktreeRemove.forceDeleteBtn': 'Force delete branch',
  'worktreeRemove.keepBranchBtn': 'Keep branch',
  ctxMergeCleanup: 'Merge into current & clean up',
  'mergeCleanup.title': 'Merge & clean up worktree',
  'mergeCleanup.desc': 'Merge {branch} into {target}, then remove the worktree and delete the local branch.',
  'mergeCleanup.confirm': 'Merge & clean up',
  'mergeCleanup.busy': 'Merging & cleaning…',
  'mergeCleanup.done': 'Fast-forwarded {branch} into {target} and cleaned up worktree & branch',
  'mergeCleanup.doneMerge': 'Merged {branch} into {target} and cleaned up worktree & branch',
  'mergeCleanup.doneSquash': 'Squash-merged {branch} into {target} and cleaned up worktree & branch',
  'mergeCleanup.doneBranchKept': 'Merged {branch} into {target} and removed worktree, but branch was not deleted: {warning}',
  'mergeCleanup.dirtyBlocked': 'Worktree has {n} uncommitted file(s). Commit or discard changes before merging.',
  'mergeCleanup.notFastForward': 'Branch {branch} has diverged and cannot fast-forward. Switch to Merge commit or Squash merge below.',
  'mergeCleanup.mainDirty': 'Current checkout has uncommitted changes that would conflict. Clean or commit them first.',
  'mergeCleanup.pendingCommits': '{n} commit(s) to merge',
  'mergeCleanup.divergedHint': 'Branch {branch} has diverged from {target} and cannot fast-forward. Choose Merge commit or Squash merge instead.',
  'mergeCleanup.strategyLabel': 'Merge strategy',
  'mergeCleanup.strategyGroupAria': 'Merge strategy',
  'mergeCleanup.strategyFfOnly': 'Fast-forward',
  'mergeCleanup.strategyFfOnlyDesc': 'Advance the target branch linearly with no merge commit. Available only when not diverged.',
  'mergeCleanup.strategyFfOnlyDivergedBadge': 'Diverged',
  'mergeCleanup.strategyMerge': 'Merge commit',
  'mergeCleanup.strategyMergeDesc': 'Create a merge commit preserving branch history. Conflicts open the resolver without removing the worktree.',
  'mergeCleanup.strategySquash': 'Squash merge',
  'mergeCleanup.strategySquashDesc': 'Combine all branch changes into a single commit on the target branch.',
  'mergeCleanup.squashMessageLabel': 'Commit message',
  'mergeCleanup.squashMessagePlaceholder': 'Leave blank to use the default message from pending commit titles',
  'mergeCleanup.squashDeleteNote': 'After squashing, Git does not treat {branch} as merged; cleanup removes it via git branch -D (undoable for 8s).',
  deleteBranchForceAsk: 'Branch {branch} is not fully merged ({n} commit(s) ahead). Force-delete?',
  deleteBranchForceAskUnknown: 'Branch {branch} is not fully merged. Force-delete?',
  deleteBranchForceConfirm: 'Force delete',
  deleteBranchDone: 'Deleted local branch {branch}',
  undoAction: 'Undo',
  restoreBranchDone: 'Restored branch {branch}',
  restoreBranchFailed: 'Failed to restore branch {branch}: {message}',
  carryChangesLabel: 'Carry uncommitted changes',
  carryChangesHint: 'Copies tracked diffs and untracked files into the new worktree without modifying the source checkout.',
  carryWarning: 'Some uncommitted changes could not be carried: {message}',
  fetchBaseLabel: 'Fetch latest base commits before creating',
  fetchBaseHint: 'Fetches only the selected base branch from its remote first; aborts creation cleanly if the fetch fails.',
  postCreateCommandWarning: 'Post-create command did not succeed: {message}',
  cardPostCreateCommandLabel: 'Post-create command',
  cardPostCreateCommandPlaceholder: 'Leave blank to disable, e.g. pnpm install',
  cardPostCreateCommandHint: 'Shell command run inside freshly created worktrees (60s timeout; read only from this setting, never from repository files).',
  emptyRepoWorktreeHint: 'This repository has no commits yet. Create an initial commit before adding an isolated worktree.',
  emptyRepoMenuGuide: 'This repository has no commits yet (unborn HEAD). Create an empty initial commit to start branching or adding worktrees.',
  emptyRepoInitTrigger: 'Create initial empty commit…',
  emptyRepoInitConfirmNote: 'Runs `git commit --allow-empty -m "Initial commit"`. Existing working-tree and staged files will NOT be added or committed.',
  emptyRepoInitConfirmBtn: 'Confirm empty commit',
  emptyRepoInitBusy: 'Creating initial commit…',
  emptyRepoInitDone: 'Initial empty commit created',
  'manager.cleanMerged': 'Clean merged',
  'manager.cleanMergedTitle': 'Clean up merged worktrees',
  'manager.cleanMergedDesc': 'These worktrees are clean, idle, plugin-managed, and fully merged into main HEAD. Their worktrees and local branches will be removed.',
  'manager.cleanMergedEmpty': 'No clean, merged worktrees eligible for batch cleanup.',
  'manager.cleanMergedConfirm': 'Clean {n} worktrees',
  'manager.cleanMergedBusy': 'Cleaning…',
  'manager.cleanMergedDone': 'Cleaned {removed} merged worktree(s)',
  'manager.cleanMergedPartial': 'Cleaned {removed} worktree(s), {failed} failed',
  'manager.mergedBadge': 'Merged',
  graphCopySha: 'Copy full SHA',
  graphCopyMessage: 'Copy commit message',
  graphCreateBranchFromCommit: 'New branch from commit…',
  graphCreateWorktreeFromCommit: 'New worktree from commit',
  graphSendToChat: 'Send to chat',
  ctxSendToChat: 'Send to chat',
  sentToChat: 'Inserted reference into chat input',
  copiedRefForChat: 'Copied reference to clipboard',
  pushApply: 'Apply',
  'prModal.providerGitea': 'Gitea / Forgejo',
  'prModal.providerGitee': 'Gitee',
  updateDoneMerge: 'Merged upstream into {branch}',
  updateDoneRebase: 'Rebased {branch} onto its upstream',
  updateDoneResetHard: 'Reset {branch} to match its upstream',
  updateAbortDone: 'Aborted {op} and restored pre-sync state',
  updateResolveDone: 'Resolved {n} file(s) using {side}',
  updateResolveSideOurs: 'Yours (local)',
  updateResolveSideTheirs: 'Theirs (remote)',
  updateAgentPrefilled: 'Opened a new session in this workspace with the prompt prefilled',
  updateAgentInserted: 'Inserted the sync prompt into the chat input',
  updateAgentCopied: 'Copied the sync prompt to clipboard',
  'updateModal.titleUpdate': 'Update branch',
  'updateModal.titleConflicts': 'Conflicts',
  'updateModal.titleDiverged': 'Cannot fast-forward · {repo}',
  'updateModal.titleDirty': 'Uncommitted changes block update · {repo}',
  'updateModal.titleConflict': '{op} has conflicts · {repo}',
  'updateModal.titleStashConflict': 'Autostash reapply has conflicts · {repo}',
  'updateModal.opMerge': 'Merge',
  'updateModal.opRebase': 'Rebase',
  'updateModal.opStash': 'Stash',
  'updateModal.sectionStrategy': 'Update type',
  'updateModal.statDirty': '{n} modified',
  'updateModal.badgeDirty': '{n} uncommitted',
  'updateModal.badgeMerging': 'MERGING',
  'updateModal.badgeRebasing': 'REBASING',
  'updateModal.badgeStashConflict': 'STASH CONFLICT',
  'updateModal.strategyGroupAria': 'Branch sync strategy',
  'updateModal.divergedLead': 'Remotes have been fetched. Local and upstream commits have diverged—choose how to sync:',
  'updateModal.dirtyLead': 'No local commits diverge from {upstream}, but {n} uncommitted change(s) would be overwritten:',
  'updateModal.optionRebase': 'Rebase the current branch on top of incoming changes',
  'updateModal.optionRebaseDesc': 'Replay local commits on top of {upstream}.',
  'updateModal.optionRebaseDescCount': 'Replay {n} local commit(s) on top of {upstream}.',
  'updateModal.optionMerge': 'Merge the incoming changes into the current branch',
  'updateModal.optionMergeDesc': 'Preserve local history and create a merge commit with {upstream}.',
  'updateModal.optionAgent': 'Hand off to Agent',
  'updateModal.optionAgentBadge': 'New session',
  'updateModal.optionAgentDesc': 'Skip Git writes and prefill a prompt in a new session of this workspace.',
  'updateModal.optionDirtyAutostash': 'Autostash and fast-forward',
  'updateModal.optionDirtyAutostashDesc': 'Stash {n} uncommitted change(s), fast-forward, and reapply automatically.',
  'updateModal.optionDirtyAgentDesc': 'Prefill a prompt in a new session so the Agent can review or commit changes first.',
  'updateModal.autostashLabel': 'Stash local changes before updating (--autostash)',
  'updateModal.autostashDirtyHint': '{n} uncommitted change(s) detected: stash before syncing and reapply automatically afterward.',
  'updateModal.autostashCleanHint': 'Stash tracked working-tree changes before syncing and reapply them afterward (no-op when clean).',
  'updateModal.dangerToggle': 'Reset branch to match remote',
  'updateModal.resetLossBoth': '{ahead} unpushed commit(s) and {dirty} uncommitted change(s)',
  'updateModal.resetLossAhead': '{ahead} unpushed commit(s)',
  'updateModal.resetLossDirty': '{dirty} uncommitted change(s)',
  'updateModal.resetLossGeneric': 'local changes diverging from upstream',
  'updateModal.resetWarn': 'Running git reset --hard {upstream} permanently discards {loss}.',
  'updateModal.resetAck': 'Discard local changes',
  'updateModal.resetConfirm': 'Force reset',
  'updateModal.submitRebase': 'Rebase',
  'updateModal.submitMerge': 'Merge',
  'updateModal.submitAgent': 'Open new session',
  'updateModal.submitDirtyAutostash': 'Stash & update',
  'updateModal.busy': 'Running…',
  'updateModal.conflictRemaining': '{n} conflicted file(s) remaining',
  'updateModal.conflictAllResolved': 'All conflicts resolved, ready to finish',
  'updateModal.stashAllResolved': 'All stash conflicts resolved',
  'updateModal.colName': 'Name',
  'updateModal.colDirectory': 'Directory',
  'updateModal.colStatus': 'Status',
  'updateModal.selectAllAria': 'Select all unresolved files',
  'updateModal.statusConflict': 'Conflict',
  'updateModal.statusOurs': 'Yours',
  'updateModal.statusTheirs': 'Theirs',
  'updateModal.acceptYours': 'Accept Yours',
  'updateModal.acceptTheirs': 'Accept Theirs',
  'updateModal.mergeWithAgent': 'Merge with Agent…',
  'updateModal.rightPaneHint': 'Select file(s) to accept one side, or hand remaining conflicts to Agent.',
  'updateModal.finishMergeBtn': 'Complete merge',
  'updateModal.continueRebaseBtn': 'Continue rebase',
  'updateModal.doneCloseBtn': 'Done',
  'updateModal.conflictKeptTitle': 'Conflict state preserved for resolution',
  'updateModal.inProgressTitle': 'An unfinished {op} is already in progress',
  'updateModal.conflictKeptDesc': 'Hand off to an Agent in a new session of this workspace to resolve conflicts, or abort this {op} to restore the previous state.',
  'updateModal.stashConflictTitle': 'Branch updated, but reapplying stashed changes conflicted',
  'updateModal.stashConflictDesc': 'Your branch has already moved to upstream and your stash entry is still preserved. Hand off to an Agent in a new session to resolve the conflicts safely.',
  'updateModal.conflictFilesCount': 'Conflicted files ({n})',
  'updateModal.previewPrompt': 'Preview prompt for Agent',
  'updateModal.promptAllResolvedNote': 'No unresolved conflicts remain. Click the primary button below to finish.',
  'updateModal.abortBtn': 'Abort {op}',
  'updateModal.laterBtn': 'Close',
  'updateModal.handoffConflictBtn': 'Merge with Agent…',
  'updatePrompt.conflictIntro': 'Please help resolve the Git {op} conflicts from syncing this branch:',
  'updatePrompt.stashConflictIntro': 'Please help resolve the working-tree conflicts caused by reapplying --autostash after updating this branch:',
  'updatePrompt.dirtyIntro': 'Please help sync this branch with its remote upstream (uncommitted changes blocked fast-forward):',
  'updatePrompt.divergedIntro': 'Please help sync this diverged branch with its remote upstream:',
  'updatePrompt.cwdLine': '- Working directory: {cwd}',
  'updatePrompt.branchLine': '- Branch: {branch} (upstream: {upstream})',
  'updatePrompt.branchBehindLine': '- Branch: {branch} (upstream: {upstream}, behind by {behind} commit(s))',
  'updatePrompt.stateConflictLine': '- Git state: {state} in progress with conflict markers preserved',
  'updatePrompt.conflictFilesHeader': '- Conflicted files ({n}):',
  'updatePrompt.dirtyCountLine': '- Working tree: {dirty} uncommitted change(s)',
  'updatePrompt.divergedState': '- Divergence: ahead by {ahead} commit(s), behind by {behind} commit(s)',
  'updatePrompt.divergedStateDirty': '- Divergence: ahead by {ahead} commit(s), behind by {behind} commit(s), plus {dirty} uncommitted change(s)',
  'updatePrompt.conflictAsk': 'Please inspect `git status` and each conflicted diff, resolve all conflicts while preserving necessary local changes and incoming upstream updates, run relevant checks, and finish with `{cmd}`. Ask me first if any semantic trade-off is unclear.',
  'updatePrompt.stashConflictAsk': 'Please inspect `git status`, `git diff`, and `git stash list`, resolve the working-tree conflicts without losing intended changes, and clean up the stash entry once verified.',
  'updatePrompt.dirtyAsk': 'Please inspect `git status` and `git diff`, decide whether to stash or commit these local changes first, sync the branch to {upstream}, and restore any stashed changes cleanly. Ask me first if anything is ambiguous.',
  'updatePrompt.divergedAsk': 'Please inspect both sides (`git log --oneline --left-right --graph HEAD...{upstream}`), recommend merge or rebase, complete the sync safely, and resolve any conflicts that arise.',
  'updatePrompt.divergedAskDirty': 'Please inspect both sides (`git log --oneline --left-right --graph HEAD...{upstream}`) and the uncommitted working-tree changes, recommend merge or rebase, complete the sync safely, and resolve any conflicts that arise.',
  switchSmartDone: 'Smart checked out {branch} and restored uncommitted changes',
  switchForceDone: 'Force checked out {branch}',
  integrateMergeDone: 'Merged {target} into {branch}',
  integrateMergeUpToDate: '{branch} already contains {target}',
  integrateRebaseDone: 'Rebased {branch} onto {target}',
  integrateRebaseUpToDate: '{branch} is already up to date with {target}',
  'smartCheckoutModal.title': 'Uncommitted changes block checkout',
  'smartCheckoutModal.sectionStrategy': 'Choose how to proceed',
  'smartCheckoutModal.strategyGroupAria': 'Smart checkout options',
  'smartCheckoutModal.blockedFiles': 'Blocking files: {files}',
  'smartCheckoutModal.blockedFilesMore': 'and {n} more',
  'smartCheckoutModal.optionSmart': 'Smart Checkout (stash & reapply)',
  'smartCheckoutModal.optionSmartDesc': 'Automatically stash {n} uncommitted change(s), check out {target}, and reapply them.',
  'smartCheckoutModal.optionAgent': 'Hand off to Agent',
  'smartCheckoutModal.optionAgentDesc': 'Keep the working tree untouched and prefill a prompt in a new session.',
  'smartCheckoutModal.dangerToggle': 'Force check out and discard conflicting edits',
  'smartCheckoutModal.forceWarn': 'Running git switch --force {target} permanently discards conflicting local edits and cannot be undone through normal checkout.',
  'smartCheckoutModal.forceAck': 'Discard conflicting local changes',
  'smartCheckoutModal.forceConfirm': 'Force check out',
  'smartCheckoutModal.submitSmart': 'Smart Checkout',
  'smartCheckoutModal.submitAgent': 'Open new session',
  'updateModal.titleIntegrateMerge': 'Merge branch',
  'updateModal.titleIntegrateRebase': 'Rebase branch',
  'updateModal.optionDirtyIntegrateMerge': 'Autostash and merge',
  'updateModal.optionDirtyIntegrateRebase': 'Autostash and rebase',
  'updateModal.optionDirtyIntegrateDesc': 'Stash {n} uncommitted change(s), run {op} with {target}, and reapply automatically.',
  'updateModal.submitDirtyIntegrateMerge': 'Stash & merge',
  'updateModal.submitDirtyIntegrateRebase': 'Stash & rebase',
  'updateModal.acceptTheirsIncoming': 'Accept Theirs',
  'updateModal.statusTheirsIncoming': 'Theirs',
  'updateModal.checkoutStashResolved': 'All smart checkout stash conflicts resolved',
  'updatePrompt.integrateConflictIntro': 'Please help resolve the Git {op} conflicts between branches:',
  'updatePrompt.integrateBranchLine': '- Branch integration: current {branch} ← target {target}',
  'updatePrompt.integrateDirtyIntro': 'Please help complete a branch {op} (uncommitted changes blocked execution):',
  'updatePrompt.integrateDirtyAsk': 'Please inspect `git status` and `git diff`, decide whether to stash or commit local edits first, complete the {op} with {target}, and restore the changes cleanly. Ask me first if anything is ambiguous.',
  'updatePrompt.checkoutStashIntro': 'Please help resolve the working-tree conflicts after Smart Checkout switched to {branch} and popped stashed edits:',
  'updatePrompt.checkoutBranchLine': '- Checkout direction: {from} → {to}',
  'updatePrompt.smartCheckoutDirtyIntro': 'Please help check out the target branch safely (uncommitted changes blocked switching):',
  'updatePrompt.smartCheckoutBlockedFiles': '- Blocking files ({n}):',
  'updatePrompt.smartCheckoutDirtyAsk': 'Please inspect `git status` and `git diff`, decide whether to commit or stash the local changes, check out {target} safely, and restore edits cleanly. Ask me before discarding any work.',
  graphAllBranches: 'All branches',
  graphAllBranchesTitle: 'Show commits across all local and remote branches',
  graphCherryPick: 'Cherry-Pick',
  graphRevertCommit: 'Revert commit',
  graphResetCurrentHere: 'Reset current branch to here…',
  graphUndoCommit: 'Undo commit',
  graphUndoCommitTitle: 'Soft-reset to the parent commit, keeping changes staged',
  graphCreateTag: 'New tag…',
  cherryPickDone: 'Cherry-picked {sha} onto {branch}',
  revertDone: 'Reverted commit {sha}',
  resetDone: 'Reset {branch} to {sha} ({mode})',
  undoCommitDone: 'Undid last commit; changes are kept in the staging area',
  createTagDone: 'Created tag {tag}',
  'updateModal.opCherryPick': 'Cherry-Pick',
  'updateModal.opRevert': 'Revert',
  'updateModal.continueCherryPickBtn': 'Continue cherry-pick',
  'updateModal.continueRevertBtn': 'Continue revert',
  updateDoneCherryPick: 'Completed cherry-pick on {branch}',
  updateDoneRevert: 'Completed revert on {branch}',
  'updatePrompt.commitConflictIntro': 'Please help resolve the Git {op} conflict on this commit:',
  'updatePrompt.commitTargetLine': '- Target: current branch {branch} ← commit {target}',
  'resetModal.title': 'Reset current branch',
  'resetModal.sectionMode': 'Reset mode',
  'resetModal.modeGroupAria': 'Git reset mode',
  'resetModal.soft': 'Soft',
  'resetModal.softDesc': 'Move the branch pointer only; keep all changes staged.',
  'resetModal.mixed': 'Mixed',
  'resetModal.mixedDesc': 'Keep working-tree edits and unstage index changes (Git default).',
  'resetModal.hard': 'Hard',
  'resetModal.hardDesc': 'Discard all staged and unstaged changes in the working tree.',
  'resetModal.hardWarn': 'Running git reset --hard {sha} permanently discards uncommitted staged and working-tree edits.',
  'resetModal.hardAck': 'Discard uncommitted local changes',
  'resetModal.confirm': 'Reset',
  'resetModal.confirmHard': 'Hard reset',
  'tagModal.title': 'New tag',
  'tagModal.nameLabel': 'Tag name',
  'tagModal.namePlaceholder': 'e.g. v1.2.0',
  'tagModal.nameBad': 'Git will not accept this tag name',
  'tagModal.messageLabel': 'Message (optional)',
  'tagModal.messagePlaceholder': 'Leave blank for a lightweight tag, or add text for an annotated tag',
  'tagModal.confirm': 'Create tag',
  'tagModal.busy': 'Creating…',
  menuFavorites: 'Favorites',
  favoriteAddAria: 'Add to favorites',
  favoriteRemoveAria: 'Remove from favorites',
  ctxFavorite: 'Add to favorites',
  ctxUnfavorite: 'Remove from favorites',
  ctxDeleteRemote: 'Delete remote branch…',
  deleteRemoteBranchAsk: 'Permanently delete this remote branch?',
  deleteRemoteBranchBadge: 'Remote',
  deleteRemoteBranchWarn: 'This removes {branch} from the remote repository and cannot be undone here. Collaborators will no longer be able to fetch it.',
  deleteRemoteBranchConfirm: 'Delete remote branch',
  deleteRemoteBranchBusy: 'Deleting…',
  deleteRemoteBranchDone: 'Deleted remote branch {branch}',
  deleteRemoteFailRefused: 'The remote refused to delete this branch (it may be protected or blocked by a server hook): {detail}',
  deleteRemoteFailNotFound: 'Remote branch {branch} no longer exists on the remote.',
  'manager.filterAll': 'All',
  'manager.filterAttention': 'Needs attention',
  'manager.filterMerged': 'Merged',
  'manager.filterEmpty': 'No worktrees match this filter.',
  'manager.filterReset': 'Show all',
  'manager.ahead.one': '{n} unpushed',
  'manager.ahead.other': '{n} unpushed',
  'manager.conflictedBadge': 'Conflicted',
  'manager.opMerge': 'Merging',
  'manager.opRebase': 'Rebasing',
  'manager.opCherryPick': 'Cherry-picking',
  'manager.opRevert': 'Reverting',
  'manager.opMergeConflict': 'Merge conflict',
  'manager.opRebaseConflict': 'Rebase conflict',
  'manager.opCherryPickConflict': 'Cherry-pick conflict',
  'manager.opRevertConflict': 'Revert conflict',
  graphOpenCommitInBrowser: 'Open commit in browser',
}

/** 中文词典。 */
export const zh: Record<GitWorktreeKey, string> = {
  graphTitle: '提交图谱',
  graphDetail: '提交详情',
  graphNoBody: '此提交没有正文',
  graphExpandBody: '展开正文',
  graphCollapseBody: '收起正文',
  graphNoFiles: '无文件变更',
  graphFiles: '{count} 个文件',
  graphBinary: '{count} 个二进制文件',
  graphRefresh: '刷新提交历史',
  graphCloseWindow: '关闭提交图谱',
  graphToggleOpen: '打开图谱',
  graphToggleClose: '关闭图谱',
  graphShowBranches: '显示分支列表',
  graphHideBranches: '收起分支列表',
  graphSearch: '搜索',
  graphSearchPlaceholder: '文本或哈希',
  graphAuthorFilter: '作者筛选',
  graphAllAuthors: '全部作者',
  graphAuthorsFailed: '作者列表加载失败',
  graphColumn: '图谱',
  graphCommit: '提交',
  graphAuthor: '作者',
  graphDate: '日期',
  graphCommits: '提交历史',
  graphNoMatches: '没有匹配的提交',
  graphEmpty: '此分支暂无提交',
  graphLoading: '正在读取提交…',
  graphLoaded: '已加载 {count} 条提交',
  graphRetry: '重试',
  graphMore: '加载更多',
  menuBranches: '分支',
  menuLocalBranches: '本地分支',
  menuWorktrees: '工作树',
  menuRemoteBranches: '远程分支',
  menuSearchPlaceholder: '搜索分支',
  menuNoMatches: '没有匹配的分支',
  menuNoBranches: '暂无分支',
  menuLocate: '定位当前分支',
  menuExpandAll: '全部展开',
  menuCollapseAll: '全部折叠',
  menuNewBranchPlaceholder: '新分支名称',
  cutoutNewBranchPlaceholder: '新分支名（留空随机生成）',
  menuNewBranchBad: 'Git 不接受该名称',
  menuNewBranchExists: '同名分支已存在',
  menuFetch: '提取',
  menuUpdate: '更新',
  rowMoreActions: '更多操作',
  sandboxWinWorktreeNotice: 'Windows 沙箱模式下，关联工作树内执行 git commit 等写操作可能被拒绝；请切换更高权限/审批模式，或在主仓库终端执行。',
  sandboxWinWorktreeNoticeDismiss: '不再提示',
  ctxCheckout: '检出',
  ctxMergeIntoCurrent: '合并到当前分支',
  ctxMergeIntoCurrentTitle: '将 {target} 合并到 {current}',
  ctxRebaseOntoBranch: '当前分支变基到此',
  ctxRebaseOntoBranchTitle: '将 {current} 变基到 {target}',
  ctxHop: '跳到此工作树',
  ctxWorktree: '创建工作树…',
  ctxCreate: '新建分支…',
  ctxRename: '重命名…',
  ctxDelete: '删除分支',
  ctxCopyName: '复制分支名',
  ctxCopyPath: '复制路径',
  renameBranchTitle: '重命名 {branch}',
  renameBranchBusy: '重命名中…',
  createFlyAsk: '输入新分支名称',
  createFlyAskFrom: '从 {branch} 新建分支',
  createCheckoutLabel: '检出分支',
  createBranchConfirm: '新建',
  cutoutFlyAsk: '从 {branch} 切出新分支并创建工作树',
  worktreeCutoutOption: '基于此分支切出新分支',
  worktreeCutoutCurrentHint: '当前分支已在主仓库检出，将切出新分支',
  createCheckoutConfirm: '新建并检出',
  deleteBranchAsk: '是否删除分支 {branch}？未合并的分支会被拒绝。',
  deleteBranchBusy: '删除中…',
  fetchDone: '远程分支已同步',
  updateDone: '{branch} 已快进到远程最新',
  updateUpToDate: '已是最新',
  updateFailDiverged: '分支已分叉，请先合并或变基上游。',
  updateFailDirty: '工作区有未提交的改动，快进会覆盖它们。请先提交或暂存这些改动，再更新。',
  updateFailNoUpstream: '当前分支没有可用的上游，无法更新。请先推送并设置上游。',
  fetchFailRemotePathMissing: '远程仓库{remote}的地址指向的目录已不存在或不是 Git 仓库：{path}。请把它指向有效地址（git remote set-url {remote} <地址>），或让它不再参与批量抓取（git config remote.{remote}.skipFetchAll true）。',
  fetchFailRemoteNotFound: '远程仓库{remote}在 {url} 上不存在。请检查地址，或确认你仍有访问权限。',
  fetchFailRemoteAuthFailed: '远程仓库{remote}拒绝了连接：认证失败。请检查凭据或 SSH 私钥。',
  fetchFailRemoteUnreachable: '远程仓库{remote}无法访问：{url}。请检查网络与地址。',
  fetchFailRemoteUnknown: '远程仓库{remote}抓取失败。',
  fetchFailRemoteUnnamed: '',
  syncTitleFetch: '正在提取远程分支',
  syncTitleUpdate: '正在更新 {branch}',
  syncTitlePush: '正在推送 {branch}',
  syncConnecting: '正在连接远程…',
  syncMerging: '正在快进 {branch}…',
  syncCancel: '取消',
  fetchCancelled: '已取消提取',
  updateCancelled: '已取消更新',
  pushCancelled: '已取消推送',
  'aheadTitle.one': '领先上游 {n} 个提交',
  'aheadTitle.other': '领先上游 {n} 个提交',
  'behindTitle.one': '落后上游 {n} 个提交',
  'behindTitle.other': '落后上游 {n} 个提交',
  unpublishedTitle: '尚未推送：未配置上游分支',
  upstreamGoneTitle: '上游 {upstream} 已失效，请重新选择推送目标',
  ctxPush: '推送…',
  pushTitle: '推送',
  pushEditTarget: '修改目标分支',
  pushEditTargetClose: '关闭且不应用',
  pushApplyEnter: '按 Enter 应用',
  pushNew: '新建',
  pushEmpty: '没有待推送的提交',
  pushNewEmpty: '将在远程新建此分支',
  'pushCommitCount.one': '{n} 个提交',
  'pushCommitCount.other': '{n} 个提交',
  pushFailBehind: '远程分支有本地没有的提交。请先更新该分支，或使用“强制推送”覆盖它们。',
  pushFailStale: '预览之后远程分支又有更新，预览已刷新。请确认后重新推送。',
  pushFailHook: '本地的 pre-push 钩子拒绝了这次推送。详情见下方。',
  pushFailRefused: '远程拒绝了本次更新（例如受保护分支或服务端钩子）。详情见下方。',
  pushFailAuth: '认证失败。请检查 Git 凭据或 SSH 密钥；插件无法弹出密码输入。',
  pushCommitList: '待推送提交列表',
  pushTruncated: '仅显示前 {n} 条提交',
  pushTags: '推送标记',
  pushTagsAll: '所有',
  pushTagsFollow: '跟随提交',
  pushTagsAllHint: '推送所有本地 Git 标记，包括与当前分支无关的标记',
  pushTagsFollowHint: '仅推送远程缺少、且指向本次推送提交历史的附注标记，不含轻量标记',
  pushForce: '强制推送',
  pushForceHint: '使用 force-with-lease；远程在预览后有更新时拒绝覆盖',
  pushOptions: '推送选项',
  pushRefresh: '刷新推送预览',
  pushBranch: '远程分支名称',
  pushPlanning: '正在读取本地提交…',
  pushCheckingRemote: '正在校验远程目标…',
  pushLocalChecking: '本地预览 · 正在校验远程…',
  pushLocalUnverified: '本地预览 · 远程尚未校验',
  pushLocalEmpty: '本地预览暂无待推送提交',
  pushReadingCommits: '正在读取提交消息…',
  pushBusy: '正在推送…',
  pushDone: '已将 {branch} 推送到 {remote}/{target}',
  worktreeAskNew: '是否从 {branch} 新建工作树？',
  worktreeAskRemote: '从该远程分支新建工作树？',
  worktreeAskReuse: '是否切到 {branch} 工作树？',
  worktreeBusy: '创建中…',
  createBranchBusy: '创建中…',
  actionCancel: '取消',
  actionConfirm: '确认',
  errorGeneric: 'Git 工作树：{message}',
  cardDescription: '为会话提供分支可见性与 git 工作树隔离；新建工作树落在各仓库内。',
  cardReadOnly: '设置文档为只读，修改无法保存。',
  cardRootDirLabel: '历史存放目录',
  cardLegacyUnused: '未使用（历史位置为空）',
  cardRootDirHint: '历史集中位置，仅为已有工作树保留。新建工作树落在各仓库内 <repo>/.dsh/gitworktree/<branch>，并通过 .git/info/exclude 本地忽略。',
  cardOverridden: '（已自定义位置）',
  cardSaveFailed: '保存未生效，请检查路径是否为绝对路径后重试。',
  cardDiscard: '放弃',
  cardSave: '保存',
  cardSaving: '保存中…',
  cardSwitchFailed: '该开关未保存，请重试。',
  cardOpenGraphLabel: '默认展开 Git 图谱',
  cardOpenGraphHint: '点击对话框里的分支图标时直接打开提交图谱。',
  cardHideOfficialWorktreeLabel: '接管官方新建工作树入口',
  cardHideOfficialWorktreeHint: '隐藏空白会话右上角默认的新建工作树按钮，统一由左下角分支菜单管理（不影响右侧变更与评审面板）。',
  cardSwitchSessionDirLabel: '在当前工作区下切换工作树目录（同 DSH 官方方式）',
  cardSwitchSessionDirHint: '新建或打开工作树时不再新增侧边栏工作区，直接在所属仓库下切换会话工作目录；新建工作树将在发送首条消息时延迟创建（已有独立工作区不受影响）。',
  cardManageOfficialWorktreesLabel: '管理官方创建的工作树',
  cardManageOfficialWorktreesHint: '在工作树管理弹窗中一并扫描并管理 <repo>/.agents/worktrees 下的官方工作树（仅支持查看、打开与手动删除，不参与自动清理）。',
  cardManageWorktrees: '管理工作树…',
  cardManageHint: '跨仓库查看并删除全部工作树，包含从未注册为工作区的目录。',
  cardFetchBeforeCreateLabel: '创建工作树前同步上游',
  cardFetchBeforeCreateHint: '每次创建工作树前先执行 fetch --all --prune 同步远程引用；同步失败不会阻断创建。',
  cardAutoPruneLabel: '自动删除旧工作树',
  cardAutoPruneHint: '超出保留数量时，新建工作树后自动删除最久未用的（只删目录，保留分支）。有未提交改动或进行中会话的不会被删。',
  cardKeepWorktreesLabel: '保留工作树数量',
  cardKeepWorktreesHint: '所有仓库合计的全局上限，最小为 1。',
  cardKeepWorktreesBad: '请输入不小于 1 的整数',
  cardPostCreateCopyFilesLabel: '新建工作树配置文件继承（全局后备）',
  cardPostCreateCopyFilesPlaceholder: '例如：\n.env\nconfig/secrets.json',
  cardPostCreateCopyFilesHint: '每行一个相对路径。仅在仓库根目录不存在 .worktreeinclude 时生效；若仓库存在 .worktreeinclude，则优先使用该文件。',
  cardPostCreateCopyFilesBad: '请仅填写仓库内的相对路径，不允许绝对路径或包含“..”。',
  cardPruneHistoryLabel: '清理记录',
  cardPruneHistoryEmpty: '暂无清理记录',
  cardPruneHistoryRun: '清理了 {n} 个：',
  cardPruneHistoryNone: '本轮无需清理',
  cardPruneHistorySkipped: '{n} 个因未提交改动跳过',
  cardPruneHistoryFailed: '{n} 个失败',
  cardPruneHistoryMore: '展开全部 {n} 条',
  cardPruneHistoryLess: '收起',
  cardSectionEntry: '工作区与入口',
  cardSectionAutomation: '同步与自动维护',
  'manager.title': '管理工作树',
  'manager.loading': '正在扫描工作树…',
  'manager.loadFailed': '扫描失败：{message}',
  'manager.empty': '工作树存放目录暂无内容。',
  'manager.count': '{n} 个工作树',
  'manager.truncated': '目录过多，仅显示前一批。请检查存放目录是否设置正确。',
  'manager.countOrphans': '，{n} 个无法识别',
  'manager.orphans': '无法识别的目录',
  'manager.sourceProject': '项目内',
  'manager.sourceOfficial': 'DSH 官方',
  'manager.sourceLegacy': '历史位置',
  'manager.modeStandalone': '独立工作区',
  'manager.modeSession': '会话目录',
  'manager.activityNever': '无会话',
  'manager.dirty.one': '{n} 个未提交文件',
  'manager.dirty.other': '{n} 个未提交文件',
  'manager.running': '有进行中的会话，暂不能删除',
  'manager.runningBadge': '会话运行中',
  'manager.purgeMenu': '删除文件夹',
  'manager.purgeAria': '删除残留文件夹“{path}”',
  'worktreePurge.title': '删除残留文件夹',
  'worktreePurge.desc': '该目录已无 git 记录，将连同全部内容一并删除，此操作不可恢复。',
  'worktreePurge.busy': '正在删除文件夹…',
  'manager.removeAria': '删除工作树“{path}”',
  'manager.refresh': '刷新',
  'manager.openSession': '在此工作树中打开会话',
  'manager.openSessionOfficialHint': '复用 DSH 原生工作树目录继续对话',
  'manager.copyPath': '复制路径',
  'manager.openFailed': '无法打开工作树：{message}',
  'manager.scopeRepo': '当前仓库',
  'manager.showAllRepos': '显示全部仓库',
  'manager.scopeBack': '仅看 {repo}',
  'manager.emptyScoped': '当前仓库 {repo} 暂无工作树。',
  'contextMenu.newWorktree': '从分支新建工作树…',
  'contextMenu.checkoutPr': '检出 PR / MR…',
  'contextMenu.manageWorktrees': '管理工作树…',
  'contextMenu.removeWorktree': '删除此工作树…',
  'contextMenu.removeDone': '已删除工作树',
  menuCheckoutPr: '检出 PR / MR',
  'prModal.title': '检出 PR / MR 到隔离工作树 · {repo}',
  'prModal.subtitle': '拉取到独立工作树分支，不改动主仓库当前分支与未提交修改。',
  'prModal.loading': '正在读取仓库远程信息…',
  'prModal.loadingRemote': '正在加载 {remote} 的候选列表…',
  'prModal.loadFailed': '加载 PR / MR 上下文失败：{message}',
  'prModal.inputPlaceholder': '输入 PR / MR 编号（如 42）、粘贴链接或筛选列表…',
  'prModal.remoteLabel': 'Remote',
  'prModal.providerLabel': '平台类型',
  'prModal.providerGithub': 'GitHub PR',
  'prModal.providerGitlab': 'GitLab MR',
  'prModal.forgeUnauth': '代码托管平台未登录（暂不展示候选列表）— 仍可直接输入编号或链接检出',
  'prModal.forgeListUnsupported': '当前 DSH 版本的官方 Forge 暂不支持拉取 PR 列表 — 仍可直接输入编号或链接检出',
  'prModal.forgeUnavailable': '代码托管平台暂不可用（无法加载候选列表）— 仍可直接输入编号或链接检出',
  'prModal.forgeUnavailableWithReason': '无法加载候选列表（{message}）— 仍可直接输入编号或链接检出',
  'prModal.filterAll': '全部 ({n})',
  'prModal.filterReviewRequested': '待我评审 ({n})',
  'prModal.filterAuthored': '我创建的 ({n})',
  'prModal.filterInvolved': '与我有关 ({n})',
  'prModal.refreshCandidates': '刷新',
  'prModal.emptyRepoCandidates': '当前仓库暂无与你相关的开放 PR / MR，可直接输入编号或粘贴链接检出。',
  'prModal.noCandidates': '当前筛选下没有匹配的 PR / MR，仍可直接在上方输入编号或链接检出。',
  'prModal.tagDraft': '草稿',
  'prModal.tagMerged': '已合并',
  'prModal.tagClosed': '已关闭',
  'prModal.tagWorktree': '已有工作树',
  'prModal.ciSuccess': '检查通过',
  'prModal.ciPending': '检查进行中',
  'prModal.ciFailure': '检查失败',
  'prModal.resolving': '正在校验远端 PR / MR…',
  'prModal.previewHeading': '隔离工作树落盘预览',
  'prModal.previewRef': '拉取引用：{ref}',
  'prModal.previewBranch': '本地分支：{branch}',
  'prModal.previewPath': '工作树目录：{path}',
  'prModal.labelRef': '拉取引用',
  'prModal.labelBranch': '本地分支',
  'prModal.labelPath': '工作树目录',
  'prModal.labelExistingPath': '工作树目录',
  'prModal.existingHeading': '检测到 {branch} 已有本地工作树',
  'prModal.existingReuse': '直接打开已有工作树（零 Git 写入）',
  'prModal.existingUpdate': '拉取最新提交并同步更新（仅干净工作树；远端强制推送时自动同步）',
  'prModal.divergedTitle': '分支 {branch} 包含未合并的本地提交',
  'prModal.divergedDesc': '远端 PR / MR 与你的本地提交已分叉。可直接打开以保留本地提交，或重置到 PR / MR 最新提交（将丢弃该分支上的本地提交）。',
  'prModal.divergedKeep': '保留本地直接打开',
  'prModal.divergedReset': '重置到 PR / MR 最新',
  'prModal.occupiedByMain': '主仓库当前正检出分支 {branch}，请先在主仓库切换其他分支后再检出此 PR / MR。',
  'prModal.autoTrack': '检出后自动关联到会话的变更请求面板',
  'prModal.submitCreate': '检出并进入工作树',
  'prModal.submitOpen': '打开已有工作树',
  'prModal.submitUpdate': '更新并打开工作树',
  'prModal.stageFetch': '正在拉取 PR / MR 引用…',
  'prModal.stageWorktree': '正在创建隔离工作树…',
  'prModal.stageCopy': '正在复制配置文件…',
  'prModal.busy': '正在检出…',
  'prModal.busyOpen': '正在打开…',
  'prModal.busyUpdate': '正在更新…',
  'prModal.updatedToast': '已将 {branch} 更新到最新提交',
  'prModal.forceUpdatedToast': '远端 PR / MR 已强制更新，已将 {branch} 同步到最新提交',
  'prModal.resetToast': '已将 {branch} 重置到 PR / MR 最新提交',
  'prModal.upToDateToast': '{branch} 已是最新提交',
  'prModal.preservedLocalBranchToast': '本地分支 {branch} 包含未合并的本地提交，已原样保留',
  'prModal.forkPushNote': '检出的 PR 工作树主要用于本地审阅与测试；直接推送受远端权限限制。',
  'prModal.noRemotes': '当前仓库尚未配置任何 Git Remote。',
  'prModal.errNoRemotes': '当前仓库尚未配置任何 Git Remote。',
  'prModal.errEmptyInput': '请输入 PR / MR 编号或完整链接。',
  'prModal.errInvalidInput': '请输入有效的 PR / MR 编号（如 42）或 GitHub / GitLab PR / MR 链接。',
  'prModal.errUnsupportedProvider': '暂不支持代码托管平台“{provider}”，目前仅支持 GitHub 与 GitLab。',
  'prModal.errUrlRepoMismatch': '该链接指向 {owner}/{repo}（{host}），与当前仓库配置的任何 Remote 均不匹配。',
  'prModal.errRemoteNotFound': '当前仓库未找到名为“{remote}”的 Remote。',
  'prModal.errProviderUndetected': '无法自动判断 Remote“{remote}”属于 GitHub 还是 GitLab，请手动选择平台类型或粘贴完整链接。',
  'prModal.errWorktreeDirty': '该 PR 工作树存在未提交改动，请先提交或暂存后再更新。',
  'prModal.errPrRefNotFound': '在 Remote“{remote}”上未找到引用 {ref}，请确认 PR / MR 编号、Remote 和平台类型是否正确。',
  'prModal.errPrAuthFailed': '从 Remote“{remote}”拉取失败：认证未通过。请检查 Git 凭据或 SSH 密钥配置。',
  'prModal.errPrTimeout': '连接 Remote“{remote}”超时，请检查网络或代理后重试。',
  'prModal.errPrNetworkFailed': '无法连接到 Remote“{remote}”，请检查网络连接与远端地址。',
  'forgeSlot.checkoutTooltip': '检出 PR / MR 到隔离工作树',
  'forgeSlot.checkoutLabel': '检出到工作树',
  'forgeSlot.syncTooltip': '同步此 PR / MR 工作树到最新',
  'forgeSlot.syncLabel': '同步 PR / MR 工作树',
  'sidebar.worktreeBadge': 'Git 工作树 · {repo}',
  'sidebar.worktreeBadgeWithBranch': 'Git 工作树 · {repo}（{branch}）',
  'sidebar.worktreeHover': '工作树 · {repo}',
  'sidebar.worktreeHoverWithBranch': '工作树 · {repo} / {branch}',
  'sidebar.worktreeHoverLabel': '工作树',
  'sidebar.worktreeHoverFrom': '工作树 · 基于 {base}',
  'sidebar.worktreeHoverPr': '工作树 · {label}',
  'createModal.title': '新建工作树 · {repo}',
  'createModal.loading': '正在加载分支…',
  'createModal.loadFailed': '分支加载失败：{message}',
  'createModal.searchPlaceholder': '搜索已有分支',
  'createModal.cutFromBranch': '从 {base} 新建分支并创建工作树…',
  'createModal.noMatches': '没有匹配的分支',
  'createModal.tagCurrent': '当前',
  'createModal.tagWorktree': '已有工作树',
  'createModal.tagRemote': '远程',
  'createModal.creating': '正在创建工作树…',
  'createModal.baseBranchLabel': '基准分支',
  'createModal.cutoutHint': '留空将自动随机生成一个新分支名。',
  'deferred.armedTitle': '将在发送首条消息时创建工作树',
  'deferred.armedRandom': '基于 {base} 随机生成分支',
  'deferred.armedCutout': '基于 {base} 新建分支 {name}',
  'deferred.armedBranch': '分支 {branch}',
  'deferred.armedPr': 'PR / MR · {branch}',
  'deferred.armedCancel': '取消',
  'deferred.runningTitle': '正在创建工作树',
  'deferred.failedTitle': '创建工作树失败',
  'deferred.phaseFetch': '同步上游远程分支',
  'deferred.phaseCreate': '创建分支与工作树',
  'deferred.phaseCopy': '复制配置文件',
  'deferred.phaseSwitch': '切换会话工作目录',
  'deferred.labelBranch': '分支',
  'deferred.labelBase': '基于',
  'deferred.labelReason': '原因',
  'deferred.waitingNote': '消息会在工作树建好后发送',
  'deferred.retry': '重试',
  'deferred.withdraw': '不使用工作树',
  fetchWarning: '上游同步失败，已按本地状态创建：{message}',
  excludeWarning: '仓库忽略规则写入失败，`.dsh/` 将显示为未跟踪目录：{message}',
  copyWarning: '部分配置文件未能复制到新工作树：{message}',
  gitFailSwitchDirty: '工作区有未提交的改动，切换分支会覆盖它们。请先提交或暂存后再试。',
  gitFailSwitchMissing: '目标分支已不存在，请刷新分支列表后重试。',
  gitFailDeleteUnmerged: '分支 {branch} 尚未完全合并，已拒绝安全删除。',
  gitFailDeleteCheckedOut: '分支 {branch} 正在被当前或其他工作树检出，无法删除。',
  gitFailWorktreeOccupied: '分支 {branch} 已被其他工作树占用，请直接跳转到该工作树或切出新分支。',
  gitFailWorktreePathExists: '目标工作树目录已存在且非空，请清理后重试。',
  pruneDone: '已自动清理 {n} 个旧工作树',
  pruneFailed: '{n} 个工作树自动清理失败',
  'worktreeRemove.menu': '删除工作树',
  'worktreeRemove.title': '删除工作树',
  'worktreeRemove.desc': '将从 Git 移除该工作树登记并删除其本地目录。',
  'worktreeRemove.branchKeptBadge': '分支将保留',
  'worktreeRemove.descBranch': '分支 {branch} 将保留。',
  'worktreeRemove.inspecting': '正在检查工作树…',
  'worktreeRemove.dirty.one': '{n} 个未提交文件将随目录一并删除。',
  'worktreeRemove.dirty.other': '{n} 个未提交文件将随目录一并删除。',
  'worktreeRemove.clean': '无未提交改动。',
  'worktreeRemove.ahead': '分支领先上游 {n} 个提交，提交将保留在分支上。',
  'worktreeRemove.sessions.one': '此工作树关联的 {n} 个会话将一并归档。',
  'worktreeRemove.sessions.other': '此工作树关联的 {n} 个会话将一并归档。',
  'worktreeRemove.busy': '删除中…',
  'hover.copied': '已复制',
  'time.now': '刚刚',
  'time.minutes': '{n}分钟',
  'time.hours': '{n}小时',
  'time.days': '{n}天',
  'time.months': '{n}个月',
  'time.years': '{n}年',
  copy: '复制',
  close: '关闭',
  cancel: '取消',
  'worktreeRemove.deleteBranch': '同时删除本地分支 {branch}',
  'worktreeRemove.branchDeletedBadge': '分支将一并删除',
  'worktreeRemove.removedWithBranch': '已删除工作树及本地分支 {branch}',
  'worktreeRemove.removedBranchKept': '已删除工作树，本地分支 {branch} 已保留',
  'worktreeRemove.forceBranchTitle': '强制删除未合并分支？',
  'worktreeRemove.forceBranchDesc': '分支 {branch} 尚未完全合并，强制删除将移除该分支指针（可通过撤回恢复）。',
  'worktreeRemove.forceBranchAhead': '分支 {branch} 还有 {n} 个未合并提交，确定要强制删除吗？',
  'worktreeRemove.forceDeleteBtn': '强制删除分支',
  'worktreeRemove.keepBranchBtn': '保留分支',
  ctxMergeCleanup: '合并到当前分支并清理',
  'mergeCleanup.title': '合并并清理工作树',
  'mergeCleanup.desc': '将 {branch} 合并到当前分支 {target}，成功后移除工作树并删除本地分支。',
  'mergeCleanup.confirm': '合并并清理',
  'mergeCleanup.busy': '合并清理中…',
  'mergeCleanup.done': '已将 {branch} 快进合并到 {target} 并清理工作树与分支',
  'mergeCleanup.doneMerge': '已将 {branch} 合并到 {target} 并清理工作树与分支',
  'mergeCleanup.doneSquash': '已将 {branch} 压缩合并到 {target} 并清理工作树与分支',
  'mergeCleanup.doneBranchKept': '已将 {branch} 合并到 {target} 并移除工作树，但未能删除分支：{warning}',
  'mergeCleanup.dirtyBlocked': '工作树存在 {n} 个未提交文件，无法合并并清理。请先提交或清理改动。',
  'mergeCleanup.notFastForward': '分支 {branch} 与当前分支已分叉，无法快进合并，请在下方改选「合并提交」或「压缩为单次提交」。',
  'mergeCleanup.mainDirty': '当前工作区有未提交改动会与合并冲突，请先处理当前目录的改动。',
  'mergeCleanup.pendingCommits': '待合入 {n} 个提交',
  'mergeCleanup.divergedHint': '分支 {branch} 与 {target} 已分叉，无法快进合并，请选择「合并提交」或「压缩为单次提交」。',
  'mergeCleanup.strategyLabel': '合并策略',
  'mergeCleanup.strategyGroupAria': '合并策略',
  'mergeCleanup.strategyFfOnly': '快进合并',
  'mergeCleanup.strategyFfOnlyDesc': '线性推进目标分支，不产生合并提交；仅在未分叉时可用。',
  'mergeCleanup.strategyFfOnlyDivergedBadge': '已分叉',
  'mergeCleanup.strategyMerge': '合并提交',
  'mergeCleanup.strategyMergeDesc': '保留分支提交历史并生成合并提交；遇冲突保留现场并进入冲突解决界面，绝不误删工作树。',
  'mergeCleanup.strategySquash': '压缩为单次提交',
  'mergeCleanup.strategySquashDesc': '将分支全部改动压缩为目标分支上的一次新提交。',
  'mergeCleanup.squashMessageLabel': '提交说明',
  'mergeCleanup.squashMessagePlaceholder': '留空则按待合入提交标题自动拼接纯文本说明',
  'mergeCleanup.squashDeleteNote': '压缩合并后 Git 不会将 {branch} 识别为已合并，清理阶段将通过 -D 移除该已压缩分支（清理后 8 秒内仍可点击「撤回」恢复）。',
  deleteBranchForceAsk: '分支 {branch} 尚未完全合并（领先 {n} 个提交）。确认强制删除？',
  deleteBranchForceAskUnknown: '分支 {branch} 尚未完全合并。确认强制删除？',
  deleteBranchForceConfirm: '强制删除',
  deleteBranchDone: '已删除本地分支 {branch}',
  undoAction: '撤回',
  restoreBranchDone: '已恢复分支 {branch}',
  restoreBranchFailed: '恢复分支 {branch} 失败：{message}',
  carryChangesLabel: '带入当前未提交改动',
  carryChangesHint: '将当前目录的修改与未跟踪文件复制到新工作树，不改动主仓库现场。',
  carryWarning: '部分未提交改动未能带入新工作树：{message}',
  fetchBaseLabel: '创建前先拉取基线最新提交',
  fetchBaseHint: '仅拉取所选基线对应的单个远程分支；若拉取失败将中止创建且不留残余目录。',
  postCreateCommandWarning: '新建工作树初始化命令未成功执行：{message}',
  cardPostCreateCommandLabel: '创建后初始化命令',
  cardPostCreateCommandPlaceholder: '留空关闭，例如 pnpm install',
  cardPostCreateCommandHint: '新建工作树后自动在其中运行的本机命令（60 秒超时；仅从此处全局配置读取，不会自动执行仓库脚本）。',
  emptyRepoWorktreeHint: '当前仓库还没有任何提交，请先完成首次提交后再创建隔离工作树。',
  emptyRepoMenuGuide: '当前仓库刚初始化，尚无任何提交（unborn HEAD）。创建初始空提交后即可正常建树或新建分支。',
  emptyRepoInitTrigger: '创建初始空提交…',
  emptyRepoInitConfirmNote: '将执行 `git commit --allow-empty -m "Initial commit"`，绝不会暂存或提交工作区已有文件。',
  emptyRepoInitConfirmBtn: '确认创建空提交',
  emptyRepoInitBusy: '正在创建初始空提交…',
  emptyRepoInitDone: '已创建初始空提交',
  'manager.cleanMerged': '清理已合并',
  'manager.cleanMergedTitle': '清理已合并的工作树',
  'manager.cleanMergedDesc': '以下工作树干净、非运行中、非官方创建，且分支已完全合并到主仓库 HEAD，将一并移除并删除其本地分支。',
  'manager.cleanMergedEmpty': '当前没有可自动清理的已合并干净工作树。',
  'manager.cleanMergedConfirm': '清理 {n} 个工作树',
  'manager.cleanMergedBusy': '正在清理…',
  'manager.cleanMergedDone': '已清理 {removed} 个已合并工作树',
  'manager.cleanMergedPartial': '已清理 {removed} 个工作树，{failed} 个失败',
  'manager.mergedBadge': '已合并',
  graphCopySha: '复制完整哈希',
  graphCopyMessage: '复制提交信息',
  graphCreateBranchFromCommit: '从此提交新建分支…',
  graphCreateWorktreeFromCommit: '从此提交创建工作树',
  graphSendToChat: '发送到对话',
  ctxSendToChat: '发送到对话',
  sentToChat: '已插入引用到对话输入框',
  copiedRefForChat: '已复制引用到剪贴板',
  pushApply: '应用',
  'prModal.providerGitea': 'Gitea / Forgejo',
  'prModal.providerGitee': 'Gitee',
  updateDoneMerge: '已合并上游并更新 {branch}',
  updateDoneRebase: '已将 {branch} 变基到远程最新',
  updateDoneResetHard: '已将 {branch} 重置为与远程一致',
  updateAbortDone: '已中止{op}并恢复同步前状态',
  updateResolveDone: '已对 {n} 个文件采用{side}',
  updateResolveSideOurs: '本地版本 (Yours)',
  updateResolveSideTheirs: '远程版本 (Theirs)',
  updateAgentPrefilled: '已在本工作区新会话中预填提示词',
  updateAgentInserted: '已将同步提示词插入对话输入框',
  updateAgentCopied: '已将同步提示词复制到剪贴板',
  'updateModal.titleUpdate': '更新分支',
  'updateModal.titleConflicts': '冲突',
  'updateModal.titleDiverged': '无法快进更新 · {repo}',
  'updateModal.titleDirty': '未提交改动阻挡更新 · {repo}',
  'updateModal.titleConflict': '{op}存在冲突 · {repo}',
  'updateModal.titleStashConflict': '恢复暂存改动存在冲突 · {repo}',
  'updateModal.opMerge': '合并',
  'updateModal.opRebase': '变基',
  'updateModal.opStash': '暂存恢复',
  'updateModal.sectionStrategy': '更新方式',
  'updateModal.statDirty': '{n} 改动',
  'updateModal.badgeDirty': '{n} 处未提交',
  'updateModal.badgeMerging': 'MERGING · 冲突中',
  'updateModal.badgeRebasing': 'REBASING · 冲突中',
  'updateModal.badgeStashConflict': '暂存恢复冲突',
  'updateModal.strategyGroupAria': '分支同步策略',
  'updateModal.divergedLead': '远程已拉取完毕，本地与上游存在分叉，请选择同步方式：',
  'updateModal.dirtyLead': '当前分支没有本地分叉提交，可直接快进到 {upstream}，但工作区 {n} 处未提交改动会被覆盖：',
  'updateModal.optionRebase': '将当前分支变基到传入更改之上',
  'updateModal.optionRebaseDesc': '将本地提交重放到 {upstream} 之上。',
  'updateModal.optionRebaseDescCount': '将本地 {n} 个提交重放到 {upstream} 之上。',
  'updateModal.optionMerge': '合并传入更改到当前分支',
  'updateModal.optionMergeDesc': '保留完整本地提交历史，与 {upstream} 生成合并提交。',
  'updateModal.optionAgent': '交由 Agent 处理',
  'updateModal.optionAgentBadge': '新会话预填',
  'updateModal.optionAgentDesc': '不写入 Git，带上下文预填提示词供确认后发送。',
  'updateModal.optionDirtyAutostash': '自动暂存后快进更新',
  'updateModal.optionDirtyAutostashDesc': '先暂存 {n} 处未提交改动，快进后自动恢复。',
  'updateModal.optionDirtyAgentDesc': '先由 Agent 审查或提交本地改动后再同步。',
  'updateModal.autostashLabel': '同步前自动暂存本地改动（--autostash）',
  'updateModal.autostashDirtyHint': '检测到 {n} 处未提交改动：勾选后同步前自动暂存，完成后自动恢复。',
  'updateModal.autostashCleanHint': '同步前自动暂存工作区已跟踪修改，完成后自动恢复（当前工作区干净时无副作用）。',
  'updateModal.dangerToggle': '重置分支以匹配远程',
  'updateModal.resetLossBoth': '本地未推送的 {ahead} 个提交与 {dirty} 处未提交改动',
  'updateModal.resetLossAhead': '本地未推送的 {ahead} 个提交',
  'updateModal.resetLossDirty': '工作区 {dirty} 处未提交改动',
  'updateModal.resetLossGeneric': '本地偏离远程的改动',
  'updateModal.resetWarn': '执行 git reset --hard {upstream} 将永久丢弃{loss}，无法通过常规撤销找回。',
  'updateModal.resetAck': '确认放弃本地改动',
  'updateModal.resetConfirm': '强制重置',
  'updateModal.submitRebase': '变基',
  'updateModal.submitMerge': '合并',
  'updateModal.submitAgent': '打开新会话',
  'updateModal.submitDirtyAutostash': '暂存并更新',
  'updateModal.busy': '执行中…',
  'updateModal.conflictRemaining': '剩余 {n} 个冲突文件',
  'updateModal.conflictAllResolved': '全部冲突已解决，等待完成提交',
  'updateModal.stashAllResolved': '暂存恢复冲突已全部解决',
  'updateModal.colName': '名称',
  'updateModal.colDirectory': '目录',
  'updateModal.colStatus': '状态',
  'updateModal.selectAllAria': '全选未解决文件',
  'updateModal.statusConflict': '冲突',
  'updateModal.statusOurs': '已用本地',
  'updateModal.statusTheirs': '已用远程',
  'updateModal.acceptYours': '采用本地 (Yours)',
  'updateModal.acceptTheirs': '采用远程 (Theirs)',
  'updateModal.mergeWithAgent': '交给 Agent 合并…',
  'updateModal.rightPaneHint': '支持勾选文件快速取舍，复杂冲突一键交给 Agent。',
  'updateModal.finishMergeBtn': '完成合并',
  'updateModal.continueRebaseBtn': '继续变基',
  'updateModal.doneCloseBtn': '完成',
  'updateModal.conflictKeptTitle': '已保留冲突现场，等待解决或中止',
  'updateModal.inProgressTitle': '检测到未完成的{op}现场',
  'updateModal.conflictKeptDesc': '可一键带上下文提示词跳转到本工作区新会话交由 Agent 解决冲突，或中止本次{op}以恢复操作前状态。',
  'updateModal.stashConflictTitle': '分支已更新到远程最新，但恢复暂存改动时存在冲突',
  'updateModal.stashConflictDesc': '暂存记录仍安全保留在 Git stash 中，建议一键交给本工作区新会话的 Agent 协助解决冲突。',
  'updateModal.conflictFilesCount': '冲突文件（{n}）',
  'updateModal.previewPrompt': '预览预填给 Agent 的提示词',
  'updateModal.promptAllResolvedNote': '当前已无未解决的冲突文件，可直接点击下方主按钮完成操作。',
  'updateModal.abortBtn': '中止{op}',
  'updateModal.laterBtn': '关闭',
  'updateModal.handoffConflictBtn': '交给 Agent 合并…',
  'updatePrompt.conflictIntro': '请协助解决当前分支同步产生的 Git {op}冲突：',
  'updatePrompt.stashConflictIntro': '请协助解决分支更新后自动恢复暂存改动（--autostash）产生的冲突：',
  'updatePrompt.dirtyIntro': '请协助完成当前分支的远程代码同步（工作区存在未提交改动阻挡快进）：',
  'updatePrompt.divergedIntro': '请协助同步当前分支与远程上游的分叉提交：',
  'updatePrompt.cwdLine': '- 工作目录：{cwd}',
  'updatePrompt.branchLine': '- 当前分支：{branch}（上游：{upstream}）',
  'updatePrompt.branchBehindLine': '- 当前分支：{branch}（上游：{upstream}，落后 {behind} 个提交）',
  'updatePrompt.stateConflictLine': '- 当前状态：{state} 冲突已保留现场',
  'updatePrompt.conflictFilesHeader': '- 冲突文件（{n} 个）：',
  'updatePrompt.dirtyCountLine': '- 工作区状态：存在 {dirty} 处未提交改动',
  'updatePrompt.divergedState': '- 分叉状态：本地领先 {ahead} 个提交，远程领先 {behind} 个提交',
  'updatePrompt.divergedStateDirty': '- 分叉状态：本地领先 {ahead} 个提交，远程领先 {behind} 个提交；另有 {dirty} 处未提交改动',
  'updatePrompt.conflictAsk': '请先检查 `git status` 与各冲突文件的 diff，在尽量保留本地有效改动并吸收远程更新的前提下解决所有冲突；解决后运行相关检查确认无破坏，再完成 `{cmd}`。如果存在语义取舍不明确的地方，先向我确认。',
  'updatePrompt.stashConflictAsk': '请先检查 `git status`、`git diff` 和 `git stash list`，妥善解决工作区冲突且不要丢失本地有效改动；确认无误后再清理对应的 stash 记录。',
  'updatePrompt.dirtyAsk': '请先查看 `git status` 和 `git diff`，评估这些未提交改动应暂存（stash）还是先整理提交，再将当前分支同步到 {upstream} 并妥善恢复改动。如有冲突或取舍不明确之处，先向我确认。',
  'updatePrompt.divergedAsk': '请先查看双方提交历史（`git log --oneline --left-right --graph HEAD...{upstream}`），给出推荐的同步方式（merge 或 rebase）并在确认安全后完成同步；若遇冲突请一并协助解决。',
  'updatePrompt.divergedAskDirty': '请先查看双方提交历史（`git log --oneline --left-right --graph HEAD...{upstream}`）及工作区未提交改动，给出推荐的同步方式（merge 或 rebase）并在确认安全后完成同步；若遇冲突请一并协助解决。',
  switchSmartDone: '已智能检出到 {branch} 并恢复未提交改动',
  switchForceDone: '已强制检出到 {branch}',
  integrateMergeDone: '已将 {target} 合并到 {branch}',
  integrateMergeUpToDate: '{branch} 已包含 {target}，无需合并',
  integrateRebaseDone: '已将 {branch} 变基到 {target}',
  integrateRebaseUpToDate: '{branch} 已基于 {target} 最新提交',
  'smartCheckoutModal.title': '未提交改动阻挡检出',
  'smartCheckoutModal.sectionStrategy': '处理方式',
  'smartCheckoutModal.strategyGroupAria': '智能检出策略',
  'smartCheckoutModal.blockedFiles': '冲突文件：{files}',
  'smartCheckoutModal.blockedFilesMore': '等共 {n} 个文件',
  'smartCheckoutModal.optionSmart': '智能检出（暂存并恢复）',
  'smartCheckoutModal.optionSmartDesc': '自动暂存本地 {n} 处未提交改动，检出到 {target} 后再自动恢复。',
  'smartCheckoutModal.optionAgent': '交由 Agent 处理',
  'smartCheckoutModal.optionAgentDesc': '不改动当前工作区，带上下文预填提示词到新会话供确认。',
  'smartCheckoutModal.dangerToggle': '强制检出并丢弃冲突改动',
  'smartCheckoutModal.forceWarn': '执行 git switch --force {target} 将永久丢弃与目标分支冲突的本地改动，无法通过常规撤销找回。',
  'smartCheckoutModal.forceAck': '确认放弃冲突的本地改动',
  'smartCheckoutModal.forceConfirm': '强制检出',
  'smartCheckoutModal.submitSmart': '智能检出',
  'smartCheckoutModal.submitAgent': '打开新会话',
  'updateModal.titleIntegrateMerge': '合并分支',
  'updateModal.titleIntegrateRebase': '变基分支',
  'updateModal.optionDirtyIntegrateMerge': '自动暂存后合并',
  'updateModal.optionDirtyIntegrateRebase': '自动暂存后变基',
  'updateModal.optionDirtyIntegrateDesc': '先暂存 {n} 处未提交改动，与 {target} 执行{op}后自动恢复。',
  'updateModal.submitDirtyIntegrateMerge': '暂存并合并',
  'updateModal.submitDirtyIntegrateRebase': '暂存并变基',
  'updateModal.acceptTheirsIncoming': '采用传入 (Theirs)',
  'updateModal.statusTheirsIncoming': '已用传入',
  'updateModal.checkoutStashResolved': '智能检出暂存冲突已全部解决',
  'updatePrompt.integrateConflictIntro': '请协助解决分支间 Git {op}冲突：',
  'updatePrompt.integrateBranchLine': '- 分支操作：当前分支 {branch} ← 目标分支 {target}',
  'updatePrompt.integrateDirtyIntro': '请协助完成分支间{op}（工作区存在未提交改动阻挡执行）：',
  'updatePrompt.integrateDirtyAsk': '请先查看 `git status` 和 `git diff`，评估这些未提交改动应暂存（stash）还是先整理提交，再与 {target} 完成{op}并妥善恢复改动。如有冲突或取舍不明确之处，先向我确认。',
  'updatePrompt.checkoutStashIntro': '请协助解决智能检出（Smart Checkout）切换到分支 {branch} 后恢复暂存改动产生的冲突：',
  'updatePrompt.checkoutBranchLine': '- 切换方向：{from} → {to}',
  'updatePrompt.smartCheckoutDirtyIntro': '请协助安全检出到目标分支（当前工作区未提交改动阻挡切换）：',
  'updatePrompt.smartCheckoutBlockedFiles': '- 冲突阻挡文件（{n} 个）：',
  'updatePrompt.smartCheckoutDirtyAsk': '请先查看 `git status` 和 `git diff`，评估这些未提交改动应先提交、暂存（stash）还是整理，再安全检出到 {target} 并妥善恢复改动。在丢弃任何工作区改动前请先向我确认。',
  graphAllBranches: '全部分支',
  graphAllBranchesTitle: '切换查看全部本地与远程分支提交历史',
  graphCherryPick: '拣选到当前分支 (Cherry-Pick)',
  graphRevertCommit: '还原此提交 (Revert)',
  graphResetCurrentHere: '重置当前分支到此提交…',
  graphUndoCommit: '撤销最近提交',
  graphUndoCommitTitle: '软重置到父提交，所有改动保留在暂存区',
  graphCreateTag: '新建标签…',
  cherryPickDone: '已拣选提交 {sha} 到 {branch}',
  revertDone: '已还原提交 {sha}',
  resetDone: '已将 {branch} 重置到 {sha}（{mode}）',
  undoCommitDone: '已撤销最近提交，改动已保留在暂存区',
  createTagDone: '已创建标签 {tag}',
  'updateModal.opCherryPick': '拣选',
  'updateModal.opRevert': '还原',
  'updateModal.continueCherryPickBtn': '继续拣选',
  'updateModal.continueRevertBtn': '继续还原',
  updateDoneCherryPick: '已完成拣选并更新 {branch}',
  updateDoneRevert: '已完成还原并更新 {branch}',
  'updatePrompt.commitConflictIntro': '请协助解决提交 {op} 产生的 Git 冲突：',
  'updatePrompt.commitTargetLine': '- 目标提交：当前分支 {branch} ← 提交 {target}',
  'resetModal.title': '重置当前分支',
  'resetModal.sectionMode': '重置模式',
  'resetModal.modeGroupAria': 'Git 重置模式',
  'resetModal.soft': 'Soft（软重置）',
  'resetModal.softDesc': '仅移动分支指针，所有改动保留在暂存区。',
  'resetModal.mixed': 'Mixed（混合重置）',
  'resetModal.mixedDesc': '保留工作区修改，清空暂存区（Git 默认）。',
  'resetModal.hard': 'Hard（硬重置）',
  'resetModal.hardDesc': '丢弃暂存区与工作区的所有未提交改动。',
  'resetModal.hardWarn': '执行 git reset --hard {sha} 将永久丢弃当前工作区与暂存区的未提交改动，无法通过常规方式找回。',
  'resetModal.hardAck': '确认放弃未提交改动',
  'resetModal.confirm': '重置',
  'resetModal.confirmHard': '强制重置',
  'tagModal.title': '新建标签',
  'tagModal.nameLabel': '标签名称',
  'tagModal.namePlaceholder': '例如 v1.2.0',
  'tagModal.nameBad': 'Git 不接受该标签名称',
  'tagModal.messageLabel': '标签说明（可选）',
  'tagModal.messagePlaceholder': '留空创建轻量标签，填写则创建附注标签',
  'tagModal.confirm': '创建标签',
  'tagModal.busy': '创建中…',
  menuFavorites: '收藏',
  favoriteAddAria: '收藏分支',
  favoriteRemoveAria: '取消收藏',
  ctxFavorite: '收藏分支',
  ctxUnfavorite: '取消收藏',
  ctxDeleteRemote: '删除远程分支…',
  deleteRemoteBranchAsk: '永久删除此远程分支？',
  deleteRemoteBranchBadge: '远程',
  deleteRemoteBranchWarn: '将从远程仓库永久删除 {branch}，无法在此撤销，团队成员也将无法继续拉取该分支。',
  deleteRemoteBranchConfirm: '删除远程分支',
  deleteRemoteBranchBusy: '删除中…',
  deleteRemoteBranchDone: '已删除远程分支 {branch}',
  deleteRemoteFailRefused: '远程仓库拒绝删除该分支（可能为受保护分支或服务端钩子拦截）：{detail}',
  deleteRemoteFailNotFound: '远程分支 {branch} 在远端已不存在。',
  'manager.filterAll': '全部',
  'manager.filterAttention': '需要关注',
  'manager.filterMerged': '已合并',
  'manager.filterEmpty': '当前筛选条件下没有工作树。',
  'manager.filterReset': '查看全部',
  'manager.ahead.one': '领先 {n} 提交',
  'manager.ahead.other': '领先 {n} 提交',
  'manager.conflictedBadge': '存在冲突',
  'manager.opMerge': '合并中',
  'manager.opRebase': '变基中',
  'manager.opCherryPick': '拣选中',
  'manager.opRevert': '还原中',
  'manager.opMergeConflict': '合并冲突',
  'manager.opRebaseConflict': '变基冲突',
  'manager.opCherryPickConflict': '拣选冲突',
  'manager.opRevertConflict': '还原冲突',
  graphOpenCommitInBrowser: '在浏览器打开 Commit',
}
