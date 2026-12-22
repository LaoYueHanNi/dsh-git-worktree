# DR: 智能检出（Smart Checkout）与分支间合并 / 变基复用统一冲突恢复闭环

Status: implemented

## Problem

在完成分支右键菜单语义分组与同步冲突双栏弹窗后，日常切换与整合分支仍存在两处明显断层：

1. **脏工作区切分支直接碰壁**：用户带着未提交改动切换分支时，`git switch` 失败只弹出一条静态错误提示，必须切去终端手动 `git stash push -u` → `git switch` → `git stash pop`，遇恢复冲突时更缺少可视化解决和 Agent 交接入口。
2. **缺少分支间直接 Merge / Rebase**：用户只能对当前分支执行上游更新（`@{u}`），无法在分支列表中直接将另一个本地或远程分支合并到当前分支，或将当前分支变基到目标分支；若各写一套独立的冲突/脏工作区恢复弹窗，又会造成大量状态机与 UI 重复。

## Decision

对齐 IntelliJ IDEA 的 Smart Checkout 与分支集成交互，最大化复用既有 `UpdateRecoveryError`、`UpdateSyncModal` 与 `update-resolve` / `update-continue` / `update-abort` 闭环：

- **扩展 `POST /switch` 支持 `strategy: 'normal' | 'smart' | 'force'`**（[src/wire.ts](../../../src/wire.ts)、[src/git.ts](../../../src/git.ts)、[src/routes.ts](../../../src/routes.ts)）：
  - 默认 `normal` 保持零打扰免确认 `git switch`；遇脏工作区阻挡时解析受阻文件并返回 `409`（`code: 'checkout_dirty'` + `checkout: CheckoutFailureDetails`），不再退化成死胡同 Toast。
  - `smart` 先检查工作区并比对前后 `refs/stash` 引用，执行 `git stash push -u -m "dsh-smart-checkout: <from> -> <to>"` → `git switch` → `git stash pop`。若 `git switch` 失败（如目标分支被其他工作树占用），自动将刚创建的 stash pop 回原分支，绝不吞掉改动；若 `stash pop` 产生冲突，保留目标分支与冲突现场（stash 条目由 Git 原样留存），返回 `409`（`code: 'update_stash_conflict'` + `update` 携带 `source: 'checkout'`），直接转入既有冲突双栏视图。
  - `force` 执行 `git switch --force`，仅在前端折叠危险区显式勾选风险确认后触发。
- **新增 `POST /branch-integrate` 支持分支间 Merge 与 Rebase**：
  - 接受 `{ repoPath, branch, mode: 'merge' | 'rebase', autostash?: boolean }`，在会话所在工作树 `facts.toplevel` 执行非交互 `git merge --no-edit` 或 `git rebase`（前置走纯文件系统 `.git` 进行中态探测，拒绝自合并与分离 HEAD）。
  - 脏工作区、合并/变基冲突、已有进行中操作与 `autostash` 恢复冲突全部映射为带 `source: 'integrate'` 的 `UpdateFailureDetails`，100% 复用 `UpdateSyncModal` 双栏冲突表格（含 rebase 下服务端自动翻转 `ours`/`theirs` 语义）、`/update-resolve`、`/update-continue`、`/update-abort` 与新会话预填 Agent 交接。
- **前端紧凑弹窗与菜单集成**（[src/client/SmartCheckoutModal.tsx](../../../src/client/SmartCheckoutModal.tsx)、[src/client/UpdateSyncModal.tsx](../../../src/client/UpdateSyncModal.tsx)、[src/client/BranchMenu.tsx](../../../src/client/BranchMenu.tsx)、[src/client/BranchChip.tsx](../../../src/client/BranchChip.tsx)）：
  - 新建 420px `SmartCheckoutModal`，复用 `UpdateSyncModal.module.css` 与 `CompactCheckbox`，提供「智能检出（默认）」「交由 Agent 处理」与折叠「强制检出（`switch --force`）」危险区；若智能检出遇到 `stash_conflict`，自动关闭本弹窗并无缝切换至 `UpdateSyncModal` 冲突双栏。
  - 分支行右键菜单在「检出 / 新建分支…」之后新增独立集成组「合并到当前分支」「当前分支变基到此」（仅非当前本地/远程分支显示，悬停 `title` 给出完整方向如 `将 <target> 合并到 <current>`，单远程剥离前缀时仍透传真实 `<remote>/<branch>` 引用）。
  - `UpdateSyncModal` 针对 `source: 'integrate'` 隐藏上游语义的 `reset --hard` 危险区，并区分标题与脏工作区 `--autostash` 重试动作；[src/client/update-prompt.ts](../../../src/client/update-prompt.ts) 补齐智能检出与分支集成专用双语 Agent 提示词。

## Alternatives considered

- **为分支间 Merge / Rebase 单独编写一套冲突解决路由与弹窗**：与既有 `/update-resolve`、`/update-continue`、`/update-abort` 和 `UpdateSyncModal` 在 Git 状态机上完全同构（同读 `MERGE_HEAD` / `rebase-merge` / `rebase-apply` 与 `ls-files -u`），双份实现只会制造维护漂移。通过 `UpdateFailureDetails.source` 轻量区分文案与策略出口即可零重复复用。放弃。
- **在普通切分支前总是先弹窗询问是否暂存**：会破坏干净工作区下「单击/右键直接检出」的零打扰效率；仅在 `git switch` 确实被脏工作区阻挡时触发 `SmartCheckoutModal`，兼顾高频快捷与异常兜底。放弃。
- **在 `integrateBranch` 中对 `merge` 手动封装 `stash push` + `merge` + `stash pop` 替代 `git merge --autostash`**：手动封装在 `merge` 冲突时无法安全决定何时释放 stash，而 `git merge --autostash` / `git rebase --autostash` 由 Git 原生在中止与继续时托管暂存生命周期，并与 `updateBranch` 完全一致。放弃。

## Consequences

- **所得**：用户可在分支菜单中直接完成「智能检出」与任意分支间的「合并 / 变基」，遇到脏工作区或冲突均无需离开插件即可通过一键暂存、Yours/Theirs 勾选解决或交由新会话 Agent 处理闭环完成。
- **代价**：`UpdateFailureDetails` 的 `upstream` 字段在 `source === 'integrate'` / `'checkout'` 场景下语义泛化为“对端/来源分支名”；该约定已集中在 `wire.ts`、`UpdateSyncModal.tsx` 与 `update-prompt.ts` 三处明确注释并有真实 Git 集成测试兜底。
