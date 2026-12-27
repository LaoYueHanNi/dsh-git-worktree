# DR: DSH 0.4.0（alpha.2 基线）单主线运行时双兼容

Status: implemented

## Problem

上游 `deepseek-ai/deepseek-harness` 在 `dsh-v0.4.0-alpha.1` 与 `dsh-v0.4.0-alpha.2`（`22f5e5ba5f`）中引入了四类会直接导致本插件功能失效、静默退化或边界错位的变更，而 DSH `0.4.0` 尚处于 alpha 迭代期，本插件仍需在 `main` 单主线上持续发布正常功能正式版（同时服务 `0.2.x`、`0.3.x` 与尝鲜 `0.4.0-alpha.2` 的用户）：

1. **官方 Worktree 从 Forge 独立拆出**（`@deepseek-ai/dsh-client-ui-worktree` + `@deepseek-ai/dsh-experimental-worktree`）：空白会话右上角入口 slot id 从 `forge-panel.worktree` 改为 `worktree-ui.option`；取消未决请求的 Remote 从 `remote.forgePanel.cancelWorktree` 迁至 `remote.worktreeUi.cancelWorktree`（键 `remote:worktreeUi`）；侧栏投影键从 `forgeWorktree` 改为 `sessionWorktree`；官方输入 dock 项 `worktree-ui.progress` 与本插件同为 `order: 5`。
2. **Forge 服务拆分为六个子服务**（`@deepseek-ai/dsh-experimental-forge`）：`viewerSources`/`listForViewer` 迁至 `ctx.forge.viewer.{sources,list}`，`latest`/`fetchChecks` 迁至 `ctx.forge.status.{latest,fetchChecks}`，且未在 `inject` 中显式声明 `forge:viewer`/`forge:status` 时直接读取子服务属性会触发 Cordis `ReflectService` 抛错。
3. **多目录工作区（Workspace Environments）与右键菜单新增项**：Workspace 通过 `ctx.workspaces.environments` 关联多目录资源，多个 Workspace 允许共享同一主目录 `path`；同时内置菜单新增 `workspace.archiveAllSessions`（`order: 250`），与本插件 `git-worktree.workspace`（原 `order: 250`）撞序。
4. **预发布 `peerDependencies` 跨元组拒绝**：[package.json](../../../package.json) 原有的 `>=0.2.0-rc.1 || >=0.3.0-rc.1` 受 `node-semver` 规则限制无法匹配 `0.4.0-alpha.*` / `0.4.0-rc.*`。

## Decision

在不升级 `devDependencies`（保持 `0.3.0-rc.1` 编译基线）、不抬高 `engines.dsh`（保持 `>=0.2.0-rc.1`）、不开辟独立 alpha 分支的前提下，全部以**零副作用运行时双兼容**方式在单主线完成适配（与 [工作树会话模式与官方入口接管](./2026-11-26-session-worktree-mode-and-official-entry.md)、[PR/MR 一键检出工作树](./2026-09-21-checkout-pr-to-worktree.md) 和 [DSH 0.3.0-rc.1 适配与沙箱写授权](./2026-12-13-dsh-0-3-compat-sandbox-grant-and-graph-layout.md) 一脉相承）：

1. **Host 侧 Forge 6 子服务双兼容桥接（[src/pr.ts](../../../src/pr.ts)、[src/index.ts](../../../src/index.ts)）**：
   - 新增 `isForgeStatusSubserviceLike`、`isForgeViewerSubserviceLike` 与 `composeForgeService`，在 [src/index.ts](../../../src/index.ts) 中分别以 `['forge']`、`['forge', 'forge:status']`、`['forge', 'forge:viewer']` 三个独立可选 `ctx.inject` 作用域桥接基础服务与子服务，绝不在未声明子服务的作用域内读取 `.status` / `.viewer`。
   - `composeForgeService` 优先委派至 0.4.0 子服务方法，缺失时自动回退 0.3.x 平铺方法，两代宿主均保持 `/pr-context` 候选列表与 `/pr-resolve` 元数据查询完整可用。
2. **Client 侧官方 Worktree 拆分双兼容（[src/client/index.ts](../../../src/client/index.ts)、[src/client/session-directory.ts](../../../src/client/session-directory.ts)）**：
   - `hideOfficialWorktreeEntry` 开启时，在 `conversation.hero.options` 同时以 `priority: -10` 注册 `forge-panel.worktree`（0.2.x/0.3.x）与 `worktree-ui.option`（0.4.0+）两个空覆盖组件，关闭或卸载时一并释放。
   - 新增可选注入 `['remote:worktreeUi']` 桥接 `remote.worktreeUi.cancelWorktree`，同时保留 `['remote.forgePanel']`（兼容 0.3.x 且受 0.4.0 Cordis P19 兼容），`cancelOfficialWorktree` 幂等清理双通道残留请求。
   - `hasForgeManagedWorktree` 同时识别 `forgeWorktree` 与 `sessionWorktree`（兼顾 `projectionsBySession` 与 `byId.projectionValues`），防止侧栏悬停卡片重复渲染。
   - `conversation.input.dock` 的 `git-worktree-deferred` 排序由 `5` 调整为 `6`，与官方 `worktree-ui.progress`（`5`）错开。
3. **Client 侧多目录工作区适配与菜单防撞序（[src/client/session-directory.ts](../../../src/client/session-directory.ts)、[src/client/index.ts](../../../src/client/index.ts)、[src/client/context-menus.ts](../../../src/client/context-menus.ts)、[src/client/action-bus.ts](../../../src/client/action-bus.ts)、[src/client/slots.ts](../../../src/client/slots.ts)、[src/client/worktree-remove-flow.ts](../../../src/client/worktree-remove-flow.ts)、[src/client/WorktreeActionHost.tsx](../../../src/client/WorktreeActionHost.tsx)、[src/client/CheckoutPrModal.tsx](../../../src/client/CheckoutPrModal.tsx)、[src/client/WorktreeManagerModal.tsx](../../../src/client/WorktreeManagerModal.tsx)）**：
   - 新增 `collectWorkspaceDirectoryPaths` 合并 Workspace 主目录与 0.4.0 `ctx.workspaces.environments` 中的全部目录资源，同步订阅 `environments` 变更并用于 `WorkspaceGitCache` 同步、工作树总管扫描与自动清理。
   - `git-worktree.workspace` 右键菜单触发建树与 PR 检出时透传 `workspaceId`（`preferredWorkspaceId`），当多个 Workspace 共享同一主目录时优先定位用户点击的精确 Workspace；`collectWorktreeOwnership` 与 `cleanupWorktreeAfterRemoval` 支持返回并清理指向同一已删工作树路径的全部独立 `workspaceIds`，绝不触碰父仓库 Workspace。
   - `CONTEXT_MENU_ORDER.workspace` 由 `250` 调整为 `260`，排在 0.4.0 内置 `workspace.archiveAllSessions`（`250`）之后、`workspace.delete`（`300`）之前。
4. **放宽 `peerDependencies` 预发布范围（[package.json](../../../package.json)）**：
   - `@deepseek-ai/dsh-host-webserver` 与 `@deepseek-ai/dsh-settings` 放宽为 `>=0.2.0-rc.1 || >=0.3.0-rc.1 || >=0.4.0-alpha.1`；不修改 `version`、`devDependencies` 与 `engines.dsh`。
   - 后续移除 `0.2.x` 支持与升级基线已由 [废弃 DSH 0.2.x 运行时支持并升级至 DSH 0.4.0-rc.1 基线](./2026-12-27-drop-dsh-0-2-and-upgrade-0-4-rc-1.md) 落地实施，未实施的 P2 新能力继续在 [DSH 0.4.0 新能力跟进（P2）](../proposed/2026-12-26-dsh-0-4-compat-and-adaptation.md) 中跟踪。

## Alternatives considered

- **单独开辟 `0.5.0-alpha.x` 分支发布插件 alpha 版** —— 在 DSH `0.4.0` 转正时间不确定的前提下，单人仓库同时维护常规功能正式线与 alpha 适配线会带来持续的合并、测试与 `CHANGELOG.md` 同步成本；采用零副作用运行时双兼容可将成本降到零，保持单主线正常发布正式版。
- **立即升级 `devDependencies` 至 `0.4.0-alpha.2` 并把 `remote.forgePanel` 改为 `remote:forgePanel`** —— 过早切到 alpha 编译基线容易无意引入 0.4.0 独有 API 导致 `0.3.x` 正式用户回归，单边改 `:` 也会破坏 `0.3.x` 的 PR 回绑能力；因此保留 `0.3.0-rc.1` 编译基线并在 `0.4.0` 正式版发布后再统一收口。
- **立即在本阶段放弃 `0.2.x` 支持** —— DSH `0.4.0` 仍处 alpha 阶段，此时抬高 `engines.dsh` 会过早中断仍在 `0.2.x` 上的正式用户；按滑动双版本窗口策略推迟到 DSH `0.4.0` 正式版发布后再统一移除 `0.2.x` 更稳妥。

## Consequences

- **所得**：本插件在单条 `main` 主线上即可继续正常迭代并发布正式版，同一份构建产物无缝兼容 DSH `0.2.x`、`0.3.x` 与 `0.4.0-alpha.2`；[tests/dsh-0-4-compat.spec.ts](../../../tests/dsh-0-4-compat.spec.ts) 以严格代理与全链路断言锁定所有双兼容边界。
- **代价与约束**：短期内保留了对 0.3.x 与 0.4.0 两个版本的双键/双槽位过渡逻辑（如同时覆盖 `forge-panel.worktree` 与 `worktree-ui.option`、`remote.forgePanel` 沿用 `.` 键名），且 `0.4.0` 正式版发布前仍需对实验包变更做一次最终复核。
