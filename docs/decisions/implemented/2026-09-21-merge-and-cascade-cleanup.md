# DR: 支持工作树删除时级联清理分支与快进合并清理工作流

Status: implemented

## Problem

在工作树生命周期管理中，单纯删除工作树（`removeWorktree`）只销毁物理目录、Git 工作树登记、归档关联会话并注销 DSH 工作区，检出的本地分支始终残留；频繁为临时任务创建工作树后，本地仓库会堆积大量废弃分支。

此外，在独立工作树完成开发后，开发者需要切回主检出目录手动快进合并，再返回删除工作树与分支，缺少一站式闭环；当存在多个已完成任务的工作树时，跨仓库管理器中也无法识别哪些工作树已经合入主干并批量回收。

## Decision

> [!NOTE]
> 本决策中第 3 节「仅支持严格 `--ff-only` 合并并清理」的设计已于 2026-12-26 由 [DR: 合并并清理工作树支持多合并策略与统一冲突分栏闭环](../implemented/2026-12-26-merge-cleanup-strategies-and-conflict-handoff.md) 部分取代：`/merge-cleanup` 现已扩展支持 `ff-only`、`merge`（`--no-ff --no-edit`）与 `squash`（`--squash` + commit），并在后两者遇冲突时保留现场接入共享冲突分栏解决器。

落地三套互补的生命周期闭环能力，并在删分支路径引入 OID 级撤回保护：

1. **分支删除二次确认强制删除（`-D`）与 8 秒撤回恢复**：
   - `POST /plugin/git-worktree/branch-delete` 支持可选 `force?: boolean`。默认执行安全 `git branch -d`；当分支包含未合并提交时，探测领先提交数并返回结构化 `code: 'branch_not_merged'` 与 `params.ahead`，前端弹窗升级为显式二次确认强制删除。
   - 删除前通过 `git rev-parse --verify refs/heads/<branch>` 捕获 tip OID 并在成功响应中返回。新增 `POST /plugin/git-worktree/branch-restore`（调用 `git branch -- <name> <oid>`，明确不带 `-f` 防止覆盖同名新分支），前端在全局 `ToastHost`（支持带 `action` 的 8 秒操作条）提供一键「撤回」恢复。
2. **三大入口工作树删除级联清理本地分支**：
   - 分支菜单、侧边栏右键菜单与跨仓库工作树管理器的删除确认弹窗（`RemoveConfirmModal` / `ChipConfirm`）均提供默认未勾选的「同时删除本地分支」复选框。
   - 严格先完成工作树移除与 DSH 侧归档/注销，再执行分支删除（`-d` 优先，遇 `branch_not_merged` 弹二次强制确认模态框，放弃则保留分支，删除成功则附带 8 秒「撤回」Toast）。
3. **合并并清理（`POST /plugin/git-worktree/merge-cleanup`）**：
   - 主仓库分支菜单的链接工作树行提供「合并到当前分支并清理」显式动词（有运行中会话或存在未提交改动时拦截）。
   - Host 侧按顺序执行原子门控：拒绝目标即当前工作树（`same_worktree`）→ 预检工作树脏文件（`worktree_dirty`）→ 在当前检出目录按所选策略执行合并（默认严格快进 `ff-only`，或 `merge` / `squash`；遇分叉在 `ff-only` 下返回 `not_fast_forward`，在 `merge` / `squash` 遇冲突时保留现场返回统一 `409` 冲突信封而不删除工作树）→ 移除工作树登记与目录 → 删除本地分支并返回 tip OID；客户端通过 `cleanupWorktreeDsh` 仅做 DSH 侧会话归档与工作区注销（不再重复请求 `/remove`）并弹出带「撤回」的成功 Toast。
4. **跨仓库工作树管理器「已合并」识别与一键批量清理**：
   - `POST /plugin/git-worktree/inspect` 支持可选 `includeMerged?: boolean`，通过 `git merge-base --is-ancestor` 检测工作树分支是否已合入所属主仓库 `HEAD`（以正则区分真实 Git fatal/error 与非祖先 exit 1）。
   - `WorktreeManagerModal` 展示绿色「已合并」徽标，并在顶部提供「清理已合并」批量清理弹窗：仅纳入干净、无运行中会话、非孤儿且非 DSH 官方托管的已合并工作树，可选连带删除本地分支并逐条汇报清理结果。

## Alternatives considered

- **默认勾选「同时删除本地分支」** —— 极易导致用户习惯性确认时误删仍有保留价值的本地分支；安全默认保留、按需勾选更稳妥。
- **未合并分支一律严格拒绝（不提供二次确认 `-D`）** —— 当用户明确要销毁试验性分支时，仍需切去终端手动执行 `git branch -D`，违背一站式闭环初衷。
- **合并并清理支持三方合并（merge commit）或自动 stash** —— 冲突会污染主检出工作区，破坏本插件“绝不代用户 stash 或制造冲突态”的安全边界；严格 `--ff-only` 保证要么完整成功、要么现场零变更。
- **分支撤回仅靠客户端提示 `git reflog` 命令** —— 仍需离开界面去终端操作；直接捕获删除前 tip OID 并提供不带 `-f` 的 `/branch-restore` 既安全又能 1 秒无痛撤回。

## Consequences

- 代价：路由层新增 `/branch-restore` 与 `/merge-cleanup`，`/branch-delete` 与 `/inspect` 新增向后兼容可选字段；客户端三大删除入口共享 `worktree-remove-flow.ts` 二阶段流程并需要维护未合并二次确认状态。
- 换来：用户完成任务后可一键完成快进合并、移除工作树、归档会话与清理分支，或通过管理器批量回收所有已合并工作树，同时在误删分支时拥有 8 秒无损撤回安全网。
