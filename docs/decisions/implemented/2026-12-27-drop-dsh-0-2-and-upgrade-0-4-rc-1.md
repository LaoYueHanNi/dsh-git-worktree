# DR: 废弃 DSH 0.2.x 运行时支持并升级至 DSH 0.4.0-rc.1 基线（0.3.x + 0.4.x 双版本窗口）

Status: implemented

## Problem

在完成 [DSH 0.4.0（alpha.2 基线）单主线运行时双兼容](./2026-12-26-dsh-0-4-runtime-compat.md) 后，插件在单主线上同时背负着 `0.2.x`、`0.3.x` 与 `0.4.x` 三代宿主兼容包袱。其中专为 DSH `0.2.0 ~ 0.2.2` 保留的多套降级层（旧会话菜单、`meta().stylesheets` 缺失时的 `<style data-plugin-css>` 兜底、`SyncedConfig` 缺失时的 `configForms` 双路径读取、`shell.overlay` 缺失时的局部 Toast 队列）持续增加维护复杂度与测试组合。

随着上游发布 DSH `0.4.0-rc.1`（配套 Cordis `4.3.0` 与 Schemastery `3.21.0`），需要按滑动双版本窗口策略正式淘汰 `0.2.x` 宿主 API 兼容层，将开发基线升级至 `0.4.0-rc.1` 并收口为 `0.3.x + 0.4.x` 双版本窗口，同时严守用户本地磁盘历史目录 `legacyRoot`（`~/.dsh/gitworktree`）的只读扫描与清理兼容。

## Decision

1. **收紧宿主声明并升级开发依赖基线（[package.json](../../../package.json)）**：
   - `engines.dsh` 从 `>=0.2.0-rc.1` 抬升至 `>=0.3.0-rc.1`；
   - `peerDependencies` 中 `@deepseek-ai/dsh-host-webserver` 与 `@deepseek-ai/dsh-settings` 移除 `>=0.2.0-rc.1`，收敛为 `>=0.3.0-rc.1 || >=0.4.0-alpha.1`；
   - `devDependencies` 中的全量 `@deepseek-ai/dsh-*` 依赖升级至 `0.4.0-rc.1`，`@deepseek-ai/cordis` 升级至 `^4.3.0`，`@deepseek-ai/schemastery` 升级至 `^3.21.0`，同步更新 `pnpm-lock.yaml`；
   - 继续保留 `0.3.x` 运行时兼容（例如 `remote.forgePanel` 点号键、`forge-panel.worktree` 与 `worktree-ui.option` 双插槽覆盖、`forgeWorktree` 与 `sessionWorktree` 双投影识别）。
2. **清理 5 块专为 DSH `0.2.0 ~ 0.2.2` 保留的历史宿主 API 兼容代码**：
   - 删除 `LegacySessionMenuItem.tsx` 与 `LegacySessionMenuItem.module.css`，移除 [src/client/index.ts](../../../src/client/index.ts) 中缺失 `ctx.contextMenus` 时的 `sidebar.workspaces.session.menu.item` 动态挂载/卸载切换逻辑；
   - 简化 [tsdown.config.ts](../../../tsdown.config.ts) 与 [tests/client-bundle-meta.spec.ts](../../../tests/client-bundle-meta.spec.ts)，仅保留 `meta().stylesheets` 标准协议，移除 `__dsh_meta_used` 与 `ctx.effect` 手动挂载 `<style data-plugin-css>` 兜底；
   - 精简 [src/client/index.ts](../../../src/client/index.ts) 中 `openGraphByDefault`、`autoPruneWorktrees`、`keepWorktrees`、`hideOfficialWorktreeEntry`、`switchSessionDirectory` 五项只读开关的读取与订阅，仅通过 `SyncedConfig` 读取与订阅，移除 `configForms` 双路径回退（`configForms` 保留用于设置卡表单读写与 `describe()` 挂载判断）；
   - 移除 [src/client/BranchChip.tsx](../../../src/client/BranchChip.tsx) 中因旧宿主缺少 `shell.overlay` 而保留的局部 Toast 回退队列，统一通过 `emitToast` 走全局 `WorktreeToastHost`；
   - 清理过时 `0.2.x` 兼容测试断言，并在 [scripts/check-compat.mjs](../../../scripts/check-compat.mjs) 中增加 `engines.dsh` 不得低于 `0.3.0-rc.1` 的门禁校验。
3. **保留历史磁盘数据兼容（`legacyRoot`）**：
   - 历史中央工作树目录 `~/.dsh/gitworktree` 属于用户本地磁盘数据兼容，完整保留只读扫描、设置页展示与清理能力。
4. **文档与下游记录同步**：
   - 更新 [README.md](../../../README.md) 与 [README.zh.md](../../../README.zh.md) 的版本徽章与安装门槛说明，指明最低宿主为 `DSH >= 0.3.0-rc.1`（`0.2.x` 用户请停留在插件 `0.4.x`）；
   - 部分取代 [对齐 DSH 0.2.2 SyncedConfig 与客户端样式表元数据协议](./2026-11-25-dsh-0-2-2-synced-config-and-stylesheets.md) 与 [对齐 DSH 0.2.2-rc.5 视觉规范、原语组件与跨会话全局 Toast](./2026-11-25-align-dsh-ui-primitives-and-global-toast.md) 中的旧宿主回退条款，并将未实施的 0.4.0 P2 新能力留存于 [DSH 0.4.0 新能力跟进提案](../proposed/2026-12-26-dsh-0-4-compat-and-adaptation.md)。

## Alternatives considered

- **继续同时维护 `0.2.x + 0.3.x + 0.4.x` 三代宿主兼容** —— 旧菜单、样式表 DOM 兜底、双源配置读取与局部 Toast 队列会让每个前端改动都承担多路径分支和测试组合成本，不利于长期演进。
- **一并清理 `0.3.x` 兼容（例如将 `remote.forgePanel` 改为 `remote:forgePanel`）** —— 会立即破坏当前仍在使用的 `0.3.x` 宿主用户；维持 `N-1 / N` 双版本窗口更稳妥。
- **随 `0.2.x` 宿主支持一并移除 `legacyRoot`（`~/.dsh/gitworktree`）** —— 升级到 `0.3.x` / `0.4.x` 的用户磁盘上仍可能留存早期工作树目录，清理宿主 API 不应导致历史工作树失去管理与回收能力。

## Consequences

- **所得**：客户端入口、打包器配置与测试用例显著精简，单主线集中支持 `0.3.x + 0.4.x` 双版本窗口；`0.4.0-rc.1` 编译基线与离线门禁锁定了最低宿主声明，防止意外回归到 `0.2.x`；历史磁盘数据 `legacyRoot` 保持无缝可用。
- **代价**：DSH `0.2.x` 宿主将不再受后续插件版本支持（须停留在 `0.4.x`），`0.3.x` 过渡双写/双槽位逻辑将继续保留至未来放弃 `0.3.x` 支持时再清理。
