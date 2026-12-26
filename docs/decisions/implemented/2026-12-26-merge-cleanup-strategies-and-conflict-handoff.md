# DR: 合并并清理工作树支持多合并策略与统一冲突分栏闭环

Status: implemented

## Problem

在早期落地 [DR: 支持工作树删除时级联清理分支与快进合并清理工作流](../implemented/2026-09-21-merge-and-cascade-cleanup.md) 时，插件尚未建立可视化冲突分栏解决器，因此 `POST /plugin/git-worktree/merge-cleanup` 被严格限定为 `--ff-only`。在真实多人协作或并行工作树开发中，主分支经常推进导致工作树分支与当前分支分叉，用户点击「合并到当前分支并清理」只能碰壁 `not_fast_forward`，不得不退回终端手动执行 `git merge --no-ff` 或 `git merge --squash`、再返回手动删除工作树与分支。

与此同时，压缩合并（`--squash`）存在两个容易踩坑的 Git 细节：一是压缩提交不会建立第二父指针，Git 的 `git branch -d` 无法识别其已合并；二是 `git merge --squash` 发生冲突时 Git 只写入 `.git/SQUASH_MSG` 而不写入 `.git/MERGE_HEAD`，若直接沿用 `git merge --abort` / `git commit --no-edit` 会在冲突收尾阶段报错。

## Decision

在严守“纯人类在会话外掌控、零 LLM 调用、不新增侧边栏面板”边界的前提下，扩展既有 `merge-cleanup` 协议与弹窗，使其完整支持三种合并策略并与共享冲突分栏解决器（`UpdateSyncModal`）无缝衔接：

1. **后端协议与策略执行（[src/wire.ts](../../../src/wire.ts)、[src/git.ts](../../../src/git.ts)、[src/routes.ts](../../../src/routes.ts)）**：
   - `POST /plugin/git-worktree/merge-cleanup` 新增可选字段 `strategy?: 'ff-only' | 'merge' | 'squash'`（缺省保持 `'ff-only'` 向后兼容）与 `commitMessage?: string`。
   - `'ff-only'` 保持原有严格 `git merge --ff-only` 行为，分叉返回 `400` + `code: 'not_fast_forward'`。
   - `'merge'` 执行非交互 `git merge --no-ff --no-edit`，保留分支合并提交历史；合入后沿用安全 `git branch -d`。
   - `'squash'` 执行前先拒绝对目标工作区存在未提交已跟踪改动的合并（返回 `main_dirty`，防止将无关修改混入压缩提交），随后运行 `git merge --squash`；当存在暂存差异时使用给定 `commitMessage`（若缺省则通过 [src/normalize.ts](../../../src/normalize.ts) 的 `buildDefaultSquashMessage` 基于 `HEAD..refs/heads/<branch>` 提交标题拼接纯文本说明）执行 `git commit`；无差异时跳过空提交。合入并移除工作树后，因 Git 不将已压缩分支视为已合并，安全走 `deleteBranchWithOid(..., true)`（`-D`）清理该分支并照常返回删除前 tip OID，完整保留 8 秒一键「撤回」恢复能力。
2. **冲突保留现场与 `.git/SQUASH_MSG` 统一接入**：
   - 当 `'merge'` 或 `'squash'` 发生冲突，或目标工作区已有进行中的合并/变基时，`mergeBranchForCleanup` 保留 Git 冲突现场（`squash` 冲突时同时将准备好的提交说明写入 `.git/SQUASH_MSG`），抛出 `UpdateRecoveryError`（HTTP `409`，`source: 'integrate'`，`operation: 'merge'`），`handleMergeCleanup` 立即返回统一结构化 `update` 冲突信封，**绝不**静默丢弃或误删工作树与分支。
   - 增强 `detectInProgressUpdateOp`、`abortUpdate` 与 `continueUpdate` 识别“无 `MERGE_HEAD` 但存在 `.git/SQUASH_MSG`”的压缩合并冲突现场：`resolveUpdateConflicts` 复用 stage 2/3（Yours/Theirs）语义，`continueUpdate` 通过 `git commit -F .git/SQUASH_MSG` 完成提交并清理 `SQUASH_MSG`，`abortUpdate` 通过 `git reset --merge` 并删除 `SQUASH_MSG` 干净回滚现场。
3. **单次预检与前端弹窗交互（[src/client/api.ts](../../../src/client/api.ts)、[src/client/BranchChip.tsx](../../../src/client/BranchChip.tsx)、[src/client/locales.ts](../../../src/client/locales.ts)）**：
   - 复用 `POST /plugin/git-worktree/inspect`，新增向后兼容的可选参数 `includeMergePreview?: boolean` 与 `targetPath?: string`，一次请求同时返回 `dirty`、`canFastForward`、`pendingCommits` 与 `pendingCommitCount`，避免新增路由或串行往返。
   - 「合并并清理工作树」弹窗提供三种策略单选（快进 `--ff-only` / 合并提交 `--no-ff` / 压缩为单次提交 `--squash`），通过 `localStorage`（`dsh.gitWorktree.mergeCleanupStrategy`）记住用户偏好；可快进且无历史偏好时默认 `ff-only`，检测到分叉时给出清晰提示、禁用 `ff-only` 并在用户未手动选择时自动切换至 `merge`（不覆写用户偏好）。
   - 选择 `squash` 时展示预填待合入提交标题的可编辑纯文本提交说明输入框，并显式提示清理将通过 `-D` 移除已压缩分支且 8 秒内可撤回；执行返回 `update` 冲突载荷时立即关闭当前弹窗并打开 `UpdateSyncModal` 冲突分栏解决器（支持 Yours/Theirs 勾选与交由新会话 Agent 处理）。

## Alternatives considered

- **为压缩合并预检单独新增 `/merge-preview` 路由** —— 打开弹窗已固定请求 `/inspect`，拆成两条路由会增加一次往返与前端竞态；在 `/inspect` 增加向后兼容的 `includeMergePreview` 开关即可一趟取齐全部弹窗所需事实。放弃。
- **在 `UpdateInProgressOp` 中新增独立 `'squash'` 枚举值** —— 会波及路由白名单、冲突弹窗状态分支与多套文案，而压缩合并冲突在用户视角下与普通合并解决（Yours/Theirs 勾选、完成合并、中止合并）完全同构；在 `git.ts` 内部基于 `MERGE_HEAD` / `SQUASH_MSG` 差异分发 `git commit -F` 与 `git reset --merge` 即可零破坏复用整套冲突闭环。放弃。
- **压缩合并后不自动删除本地分支，改为强制弹出二次确认 `-D` 弹窗** —— 用户在勾选「压缩为单次提交」时弹窗已明确告知清理会通过 `-D` 移除该已压缩分支，且清理后提供 8 秒无损 OID 撤回安全网；再叠加二次确认会打断“合并并清理”的一站式闭环。放弃。
- **调用模型为压缩合并自动生成提交说明** —— 违背本插件“纯人类在会话外掌控、零 LLM 调用”的定位；基于待合入提交标题拼接确定性纯文本并允许用户直接编辑既零开销又可预期。放弃。

## Consequences

- **所得**：用户无需离开插件即可在分叉场景下完成 `--no-ff` 合并提交或 `--squash` 压缩提交并一键清理工作树与分支；冲突发生时保留完整 Git 现场并直接复用双栏冲突解决器与 Agent 交接，绝不误删工作树，压缩删分支同样享有 8 秒无损撤回保护。
- **代价**：`detectInProgressUpdateOp` 会把残留的 `.git/SQUASH_MSG` 视为进行中的合并态，因此 `mergeBranchForCleanup`、`continueUpdate` 与 `abortUpdate` 必须在成功路径上确保清理该文件；已通过真实临时 Git 仓库单测覆盖正常压缩、空差异压缩、冲突解决续交与冲突中止回滚全部路径。
