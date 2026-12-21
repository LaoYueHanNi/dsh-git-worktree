# DR: 更新分叉、脏工作区与冲突恢复闭环（策略选择 + 冲突中止 + 新会话预填交接 Agent）

Status: implemented

## Problem

原有 [DR: 更新当前分支（fetch + --ff-only 快进）](2026-08-30-update-current-branch.md) 在遇到本地与上游分叉或工作区未提交改动阻挡时，只返回 400 并弹一条不可操作的 Toast，用户仍需切出 DSH 到终端或 IDE 手工执行 merge、rebase、autostash 或解冲突，无法在插件内闭环。

## Decision

保留默认「更新」按钮的零打扰快进路径（`fetchAll` + `git merge --ff-only @{u}`），仅在无法直接快进或工作区已处于未完成合并/变基态时，返回结构化失败信息并弹出交互式恢复对话框 `UpdateSyncModal`：

- **扩展 `POST /plugin/git-worktree/update` 并新增 `update-abort` / `update-resolve` / `update-continue`**：
  - `UpdateBody` 新增可选字段 `strategy?: 'ff-only' | 'merge' | 'rebase' | 'reset-hard'`、`skipFetch?: boolean` 与 `autostash?: boolean`；默认省略时与旧契约完全一致（`ff-only` 且执行 `fetchAll`）。
  - 入口先通过纯文件系统向上探测 `.git` 目录或 linked-worktree `gitdir:` 指针中的 `rebase-merge` / `rebase-apply` / `MERGE_HEAD`（零额外 git 子进程开销），若已存在未完成的合并或变基现场，直接返回 `409` + `code: 'update_in_progress'`。
  - `--ff-only` / `merge` / `rebase` 失败后，按需采集 `branch`、`upstream`、`ahead`、`behind`、`dirty`、`operation` 与 `conflictedFiles`（`git diff --name-only --diff-filter=U`），通过 `RouteError.update`（`UpdateFailureDetails`）返回结构化上下文；遇到合并、变基或 `--autostash` 恢复冲突时**保留冲突现场**返回 `409`（`update_conflict` / `update_stash_conflict`），绝不自动回滚破坏现场。
  - `POST /plugin/git-worktree/update-abort` 探测当前进行中的 `merge` 或 `rebase` 并执行 `--abort`，恢复同步前现场。
  - `POST /plugin/git-worktree/update-resolve` 对选中冲突文件执行单侧采纳（`ours` = 本地 Yours，`theirs` = 远程 Theirs）并自动暂存；在 `rebase` 场景下服务端自动校正 Git 内部 `--ours`/`--theirs` 反转，并兼容删除/修改冲突（目标侧无 stage 时改用 `git rm -f`）。
  - `POST /plugin/git-worktree/update-continue` 在全部冲突文件解决后执行 `git commit --no-edit` 或 `git rebase --continue`（若多提交变基在后续提交再次冲突，继续返回 `409` 与新冲突文件列表）。
- **IntelliJ IDEA 风格紧凑恢复与冲突 UI（`UpdateSyncModal`）**：
  - 外壳与视觉体系对齐本插件 `PushDialog`（`headless` `Modal`、紧凑页头/页脚、遮罩点击拦截防止误关）：
  - **策略视图（420px，对齐 IDEA Update Project）**：顶部单行 `本地 ← 上游` 与紧凑统计；分叉态提供紧凑单选行（合并传入更改 / 变基到传入更改之上 / 交由 Agent 处理），下方细分割线放 `--autostash` 复选框与极简折叠的 `reset --hard` 危险区（展开且勾选确认后方可执行）；仅脏工作区阻挡态聚焦「自动暂存后快进」与「交由 Agent 处理」。二次提交传 `skipFetch: true` 复用已拉取的远端引用。
  - **冲突视图（560px，对齐 IDEA Conflicts 左右分栏）**：左侧为表格式冲突文件列表（勾选框 / 名称 / 目录 / 状态，支持多选、全选，已解决文件保留在列并标示「已用本地 / 已用远程」），右侧为经典动作列（`采用本地 (Yours)`、`采用远程 (Theirs)`、`交给 Agent 合并…`）；底部提供可折叠提示词预览（实时排除已解决文件）、`中止合并/变基`，并在全部文件解决后自动浮现 `完成合并` / `继续变基` 主按钮。
- **本工作区新会话预填提示词（方案 1A）**：
  - 客户端通过 `openSessionWithPrompt` 按当前模式将结构化提示词预填到本工作区新会话输入框而不自动发送，由用户复核或补充偏好后回车提交：独立工作区直接调用 `ctx.uiWorkspace.startSession(workspaceId, { prompt, whenDraftExists: 'append' })`；共享工作区模式（`switchSessionDirectory: true`）下的 linked worktree 则先在父仓库 Workspace 下复用或新建会话并通过 `/session-cwd` 切至当前 worktree 目录，打开后调用 `ctx.conversation.input.requestDraftInitialization` 写入草稿（老宿主降级至 `sendReferenceToChat`）。

## Alternatives considered

- **点击交给 Agent 后立即自动发送消息**：虽少按一次回车，但同步与冲突解决常涉及业务取舍（如保留哪侧实现或是否改写提交历史），预填到输入框再由用户确认补充更可控，且与 DSH 官方 `ui-schedule` / `ui-entry-customization` 保持一致。放弃默认自动发送。
- **冲突时自动 `--abort` 再把 diff 交给 Agent**：虽然表面“干净”，但丢失了 Git 原生三方冲突标记与 `rebase`/`merge` 状态，Agent 必须重放一遍才能看到冲突位置。放弃，改为保留冲突现场并提供显式「中止并恢复」按钮。
- **每次调用 `updateBranch` 先 spawn `git rev-parse --git-dir` 检测冲突态**：在 Windows 上每次正常更新都会多一次子进程开销，并打乱既有脚本化测试的调用序列。放弃，改为复刻 `head.ts` 的纯文件系统 `.git` 发现路径，零子进程开销且天然支持 linked worktree。
- **前端仅靠正则解析 git stderr 驱动弹窗**：不同策略与冲突态无法靠正则拿到精确的 `ahead/behind/dirty/conflictedFiles` 列表。放弃，后端返回结构化 `RouteError.update`，前端仅在面对旧版宿主时保留正则兜底。

## Consequences

- 代价：后端新增 `update-abort` 路由与失败诊断查询，客户端新增恢复弹窗与双语提示词模板；`BranchChipDock` 在分叉/脏工作区失败时改为弹出恢复框而非纯 Toast。
- 所得：从「拉取失败 → 选择合并/变基/自动暂存/强制重置 → 遇冲突保留现场 → 中止回退或一键带完整提示词跳到本工作区新会话由 Agent 解决」全程在 DSH Web UI 内闭环，且兼顾独立工作区与共享工作区 linked worktree。
