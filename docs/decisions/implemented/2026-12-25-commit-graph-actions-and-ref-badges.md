# DR: 提交图谱 Ref 胶囊徽标、全分支视图与提交级历史操作闭环

Status: implemented

## Problem

原位提交图谱（Commit Graph）此前只支持按单一分支浏览只读历史（以及复制哈希/信息、新建分支/工作树与发送到对话），在日常 IDEA Git Log 工作流中仍存在两处关键缺口：

1. **缺少分支/标签锚点视觉与跨分支拓扑视角**：提交行只有提交主题而没有 HEAD、本地分支、远程分支与 Tag 胶囊徽标，用户难以直观判断每条分支尖端或发版标签落在哪次提交上；也无法一键切入「全部分支」合并拓扑图谱。
2. **缺少高频提交级写操作**：在图谱里看到另一分支的某次提交时无法直接 `Cherry-Pick`，也无法对错误提交执行 `Revert`、对当前分支执行 `Reset`（Soft / Mixed / Hard）或 `Undo Commit`（软重置撤销最近提交），也无法打轻量/附注标签来衔接推送弹窗的「推送标记」功能。

## Decision

沿着既有「协议向后兼容 + 冲突恢复单闭环」原则，升级 [src/history.ts](../../../src/history.ts)、[src/git.ts](../../../src/git.ts)、[src/routes.ts](../../../src/routes.ts)、[src/wire.ts](../../../src/wire.ts) 与 [src/client/CommitGraph.tsx](../../../src/client/CommitGraph.tsx)：

- **零破坏扩展 `%D` Ref 徽标与 `all` 全分支视图**：
  - `git log` / `git show` 增加 `--decorate=full`，并将 `%D` 通过 ASCII Unit Separator（`%x1f`）附着在第 5 个字段末尾，既保持既有 5 字段 NUL 分隔解析与测试桩 100% 兼容，又能无歧义区分 `head`、`local`、`tag`、`remote`（自动过滤 `<remote>/HEAD` 与 `refs/stash`，按 `head → local → tag → remote` 稳定排序）。
  - `HistoryBody` 与 `AuthorsBody` 新增显式布尔开关 `all?: boolean`（保留拒绝 `ref: '--all'` 的防呆校验），服务端执行 `git log --exclude=refs/stash --all` 并用独立 `all:<tip>` 键隔离作者列表缓存。
  - 前端提交行在 `subject` 左侧渲染紧凑语义色胶囊（最多显示 3 个，超出折叠为 `+N` 并在 `title` 列出全部引用）；图谱头部提供「全部分支」切换按钮，点选左侧具体分支时自动切回单分支视角。
- **扩展统一冲突状态机支持 `cherry-pick` 与 `revert`**：
  - `UpdateInProgressOp` 扩展为 `'merge' | 'rebase' | 'cherry-pick' | 'revert'`，`detectInProgressUpdateOp` 纯文件系统探测同步检查 `CHERRY_PICK_HEAD` 与 `REVERT_HEAD`，`abortUpdate` / `continueUpdate` 支持对应 `--abort` 与 `--continue`（`cherry-pick` 与 `revert` 下 Git 的 `--ours`/`--theirs` 与用户视角一致，无需翻转）。
  - 新增 4 条 POST 路由：`POST /commit-cherry-pick`、`POST /commit-revert`（merge commit 自动补 `-m 1`）、`POST /commit-reset`（`soft | mixed | hard`）、`POST /tag-create`（轻量与附注标签）。前两者遇冲突直接返回 `409` + `UpdateFailureDetails`（`source: 'commit'`），无缝复用 `UpdateSyncModal` 冲突双栏与新会话 Agent 交接。
- **前端提交右键分组菜单与紧凑弹窗**：
  - 提交右键菜单按语义分 4 组并加 `role="separator"` 分隔线：复制（哈希 / 信息）｜ 派生（新建分支… / 创建工作树 / 新建标签…）｜ 历史操作（非 HEAD 显示「拣选到当前分支」「重置当前分支到此提交…」，HEAD 且有父提交显示「撤销最近提交」，通用显示「还原此提交」）｜ AI（发送到对话）。
  - 新增 420px [src/client/CommitResetModal.tsx](../../../src/client/CommitResetModal.tsx)（`Soft` / `Mixed`（默认）/ `Hard`，`Hard` 必须勾选风险确认）与 [src/client/CreateTagModal.tsx](../../../src/client/CreateTagModal.tsx)（实时校验标签名，留空创建轻量标签、填写说明创建附注标签），复用 `UpdateSyncModal.module.css` 视觉体系。

## Alternatives considered

- **直接复用 `ref: '--all'` 触发全分支日志**：会破坏 `resolveHistoryTip`「只接受显式 `refs/heads/*` / `refs/remotes/*` / `HEAD`、拒绝 Git 标志注入」的安全边界及既有防呆测试；独立布尔参数 `all?: boolean` 语义更清晰且不放开参数注入面。放弃。
- **将 `%D` 作为第 6 个 NUL 分隔字段写入 `FORMAT`**：会改变 `parseLogCommits` 步长和 `readCommit` 的字段下标，导致既有多处 5 字段测试桩断裂；使用 `%x1f` 附着在 subject 字段尾部实现零破坏渐进解析。放弃。
- **为 `Cherry-Pick` / `Revert` 另建冲突解决 UI**：与已有合并/变基双栏冲突解决视图和 Agent 交接闭环完全同构，扩展 `UpdateInProgressOp` 即可零重复复用。放弃。

## Consequences

- **所得**：提交图谱正式具备 IDEA Git Log 的核心工作台能力——每条提交清晰呈现分支/标签胶囊、一键切入全分支拓扑、支持 Cherry-Pick / Revert / Reset / Undo Commit / New Tag，且冲突场景全链路复用统一冲突双栏与 Agent 交接。
- **代价**：全分支视图在超大仓库下会跨所有本地与远程引用遍历提交与作者；仍保持 `HISTORY_PAGE_SIZE = 100` 服务端分页、流式作者遍历、按 `AbortController` 随时取消以及排除 `refs/stash` 以控制开销。
