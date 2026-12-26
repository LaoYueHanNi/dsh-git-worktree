# DR: DSH 0.4.0 正式版发布后移除 0.2.x 支持（滑动双版本窗口）与新能力跟进

Status: proposed

## Problem

在完成 [DSH 0.4.0（alpha.2 基线）单主线运行时双兼容](../implemented/2026-12-26-dsh-0-4-runtime-compat.md) 后，本插件在 `0.4.x` 正式线上已可单主线同时兼容 DSH `0.2.x`、`0.3.x` 与 `0.4.0-alpha.2`。

然而长期同时背负三个次版本（`0.2.x + 0.3.x + 0.4.x`）会造成显著维护成本：这三代横跨了 React 18 → 19、Cordis 4.0 → 4.2、原生 `contextMenus`、`meta().stylesheets`、`SyncedConfig`、Worktree/Forge 拆分与多目录工作区。当前代码库中仍保留着多处专为 DSH `0.2.0 ~ 0.2.2` 宿主存在的降级层与双路径逻辑；此外，DSH `0.4.0` 新增的多项 UI 与运行时能力也尚待稳定后择机跟进。

## Proposal

确立 **“滑动双版本兼容窗口（`N-1 / N`）”** 与 **“单主线先行双兼容、上游转正后做一次小版本切割”** 的长期版本演进策略：

### 1. 触发时机与发版节奏

- **DSH `0.4.0` 处于 alpha 阶段期间**：继续在 `main` 单主线正常发布本插件 `0.4.x` 正式版，不另开插件 alpha 分支，不提前抬高 `engines.dsh` 或切换 `devDependencies`。
- **DSH `0.4.0` 发布正式版之后**：触发本提案，在下一个 minor 版本（例如 `0.5.0`，如需短周期灰度可先打 `v0.5.0-rc.1` 走 npm `next` dist-tag，验证无误后直接转 `v0.5.0`）一次性完成对 `0.2.x` 的退场与 `0.4.0` 基线升级，将支持范围收口为 **`0.3.x + 0.4.x`**（仍在使用 DSH `0.2.x` 的用户可停留在插件 `0.4.x` 最终版）。

### 2. 移除 DSH `0.2.x` 宿主 API 兼容层（升级 `0.5.0` 时执行）

1. **收紧宿主声明并升级开发依赖基线（[package.json](../../../package.json)）**：
   - `engines.dsh` 从 `>=0.2.0-rc.1` 抬升至 `>=0.3.0-rc.1`；
   - `peerDependencies` 中 `@deepseek-ai/dsh-host-webserver` 与 `@deepseek-ai/dsh-settings` 移除 `>=0.2.0-rc.1`，收敛为 `>=0.3.0-rc.1 || >=0.4.0`（或覆盖 RC 的等价范围）；
   - `devDependencies` 升级至 DSH `0.4.0` 正式版，并补齐测试夹具中的 `WorkspaceView.defaultEnvironmentId`、`IWorkspaces.environments` 等字段；
   - 复核 `0.4.0` 正式版最终的 `worktree-ui` / `forge` / `cordis` 契约，确保与 alpha.2 期间的假定无漂移。
2. **清理 5 块专为 `0.2.0 ~ 0.2.2` 保留的历史宿主 API 兼容代码**：
   - 删除 [src/client/LegacySessionMenuItem.tsx](../../../src/client/LegacySessionMenuItem.tsx) / [src/client/LegacySessionMenuItem.module.css](../../../src/client/LegacySessionMenuItem.module.css) 以及 [src/client/index.ts](../../../src/client/index.ts) 中缺失 `ctx.contextMenus` 时的动态挂载/卸载切换逻辑；
   - 简化 [tsdown.config.ts](../../../tsdown.config.ts) 与 `tests/client-bundle-meta.spec.ts`，移除无 `meta().stylesheets` 旧宿主下的 `__dsh_meta_used` / `ctx.effect` 手动挂载 `<style data-plugin-css>` 兜底；
   - 精简 [src/client/index.ts](../../../src/client/index.ts) 中各开关（`openGraphByDefault`、`autoPruneWorktrees`、`keepWorktrees`、`hideOfficialWorktreeEntry`、`switchSessionDirectory`）的读取与订阅，移除 `SyncedConfig` 缺失时的 `configForms` 双路径回退；
   - 移除 [src/client/BranchChip.tsx](../../../src/client/BranchChip.tsx) 中因旧宿主缺少 `shell.overlay` 而保留的局部 Toast 回退队列，统一走全局 `WorktreeToastHost`；
   - 清理对应只为 `0.2.x` 兼容服务的过时测试断言，并同步审计更新 [对齐 DSH 0.2.2 SyncedConfig 与客户端样式表元数据协议](../implemented/2026-11-25-dsh-0-2-2-synced-config-and-stylesheets.md) 与 [对齐 DSH 0.2.2-rc.5 视觉规范、原语组件与跨会话全局 Toast](../implemented/2026-11-25-align-dsh-ui-primitives-and-global-toast.md)。
3. **明确保留的数据兼容边界**：
   - 历史中央工作树目录 `~/.dsh/gitworktree`（`legacyRoot`）属于**用户本地磁盘数据兼容**而非 DSH `0.2.x` 宿主 API 兼容，移除 `0.2.x` 宿主支持时**必须继续保留**只读扫描与清理能力，不得误删。

### 3. 择机跟进的 DSH `0.4.0` 新能力（P2，可拆分独立小迭代）

- **Git 专属分支图标**：运行时检测 `@deepseek-ai/dsh-client-ui-primitives` 导出的 `IconGitBranchOutlineRegular`，在 `0.4.0+` 宿主中优先使用（与会话 Fork 的 `IconBranchOutlineRegular` 区分），`0.3.x` 无缝回退 `IconBranchOutlineRegular`。
- **远程执行宿主（`workingDirectoryHost`）感知**：读取 Session 的 `workingDirectoryHost` 投影，当会话当前指向 SSH 等远程执行宿主时明确提示或禁用本地工作树创建，与官方 `WORKTREE_HOST_UNSUPPORTED` 语义一致。
- **Cordis Fiber 异步生命周期协同**：在存在 `ctx.fiber.signal` 时与 `DeferredWorktreeCoordinator`、SSE `/deferred/events` 及 [src/sandbox-git-grant.ts](../../../src/sandbox-git-grant.ts) 的中止信号级联，改善桌面端更新重启时的快速收敛。
- **按需评估的扩展点**：
  - `conversation.hero.workspace.mark`：评估在共享工作区模式或已武装延迟工作树时展示精简分支标识；
  - `ctx.settingsNavigation`：评估从分支菜单或工作树总管直达插件设置入口；
  - `conversation.input.reference.icon` 与 `@deepseek-ai/dsh-client-input-trigger`：作为后续替代 DOM 注入实现结构化 `@commit` / `@branch` 引用的长期方向。
- **明确暂不采用 / 仍未开放的插槽**：
  - `sidebar.workspaces.header.action` 仅面向自定义添加工作区且最多容 1 个按钮，不强塞纯工作树总管弹窗；
  - 侧栏单个工作区行（`ProjectRow`）的 badge/hover 插槽在 `0.4.0-alpha.2` 仍未开放，继续维持会话行装饰策略。

## Alternatives considered

- **继续无限期兼容 `0.2.x`（三代及以上并存）** —— 持续为 `0.2.0 ~ 0.2.2` 维护旧菜单、样式表 fallback、`SyncedConfig` 双源读取与局部 Toast 队列，会让每次新功能开发都背负多套条件分支与测试组合；采用滑动双版本窗口（`N-1 / N`）能在保障绝大多数活跃用户平滑升级的同时保持代码精简。
- **在 DSH `0.4.0` 仍处 alpha 阶段就提前移除 `0.2.x` 并拉插件 alpha 分支** —— 上游正式发布时间未定，过早放弃 `0.2.x` 会阻断仍停留在 `0.2.x` 的线上用户升级常规功能，且双分支并行维护成本高；先由已落地的单主线双兼容顶住，待上游正式版落地后再一次性切割更稳妥。
- **连同 `0.2.x` 宿主兼容一起移除 `legacyRoot`（`~/.dsh/gitworktree`）支持** —— 即便用户已升级到 DSH `0.3.x` / `0.4.x`，磁盘上仍可能留存早期创建的中央工作树目录；清理宿主 API 兼容不应以丢失用户历史工作树管理能力为代价。
- **在 `0.5.0` 顺手把 `remote.forgePanel` 一刀切改为 `remote:forgePanel`** —— `0.5.0` 仍需兼容 DSH `0.3.x`（其 Cordis 仅认 `.`），因此 `remote.forgePanel` 的 `.` 键名应保留至未来放弃 `0.3.x` 时再迁移为 `:`。

## Acceptance criteria

- 本提案在 DSH `0.4.0` 正式版发布后实施；
- `engines.dsh` 更新为 `>=0.3.0-rc.1`，`devDependencies` 升级至 DSH `0.4.0` 正式版，上述 5 块 `0.2.x` 历史宿主 API 兼容代码全部清理且无死代码残留；
- `legacyRoot`（`~/.dsh/gitworktree`）扫描、展示与清理功能保持完整可用；
- 在 DSH `0.3.0-rc.x` 与 DSH `0.4.0` 正式版宿主上全量核心功能（工作树创建/延迟创建/切换/删除、PR 检出与回绑、多目录工作区扫描、官方入口隐藏与悬停避让）均验证通过；
- `pnpm run typecheck && pnpm test && pnpm run build:all` 与 `node docs/decisions/check.mjs` 全绿。

## Risks

- **上游 `0.4.0` 正式版前的二次接口漂移**：从 `0.4.0-alpha.2` 到 `0.4.0` 正式版期间，实验包（`client-ui-worktree`、`forge` 子服务、`ui-workspace` 多目录）仍可能调整；触发本提案前需先同步上游最终 tag 并二次核对。
- **官方工作树归档自动回收与本插件删除竞态**：`0.4.0` 官方 `worktree` 插件在 `archiveSession` 时会自动回收 `.agents/worktrees` 下由官方创建的干净工作树；开启 `manageOfficialWorktrees` 时的并发提示与顺序仍需在实机 `0.4.0` 环境中做端到端验证。
- **旧版 `0.2.x` 用户的升级提示**：发布 `0.5.0` 时须在 `CHANGELOG.md` 醒目标明最低宿主版本提升至 DSH `0.3.0`（`0.2.x` 用户请停留在 `0.4.x`），避免静默升级导致不兼容。
