# DR: DSH 0.4.0 新能力跟进（P2）

Status: proposed

## Problem

在完成 [DSH 0.4.0（alpha.2 基线）单主线运行时双兼容](../implemented/2026-12-26-dsh-0-4-runtime-compat.md) 与 [废弃 DSH 0.2.x 运行时支持并升级至 DSH 0.4.0-rc.1 基线](../implemented/2026-12-27-drop-dsh-0-2-and-upgrade-0-4-rc-1.md) 后，本插件已收口为 `0.3.x + 0.4.x` 双版本兼容窗口并完成了开发依赖基线升级。

不过 DSH `0.4.0` 引入的多项增强型 UI 与运行时能力（Git 专属分支图标、远程执行宿主感知、Cordis Fiber 信号协同等）仍待按优先级择机跟进评估与落地。

## Proposal

在保持 `0.3.x + 0.4.x` 双兼容的前提下，将以下 DSH `0.4.0` 新能力作为可拆分的独立迭代择机跟进：

1. **Git 专属分支图标**：运行时检测 `@deepseek-ai/dsh-client-ui-primitives` 导出的 `IconGitBranchOutlineRegular`，在 `0.4.0+` 宿主中优先使用（与会话 Fork 的 `IconBranchOutlineRegular` 区分），`0.3.x` 无缝回退 `IconBranchOutlineRegular`。
2. **远程执行宿主（`workingDirectoryHost`）感知**：读取 Session 的 `workingDirectoryHost` 投影，当会话当前指向 SSH 等远程执行宿主时明确提示或禁用本地工作树创建，与官方 `WORKTREE_HOST_UNSUPPORTED` 语义一致。
3. **Cordis Fiber 异步生命周期协同**：在存在 `ctx.fiber.signal` 时与 `DeferredWorktreeCoordinator`、SSE `/deferred/events` 及 [src/sandbox-git-grant.ts](../../../src/sandbox-git-grant.ts) 的中止信号级联，改善桌面端更新重启时的快速收敛。
4. **按需评估的扩展点**：
   - `conversation.hero.workspace.mark`：评估在共享工作区模式或已武装延迟工作树时展示精简分支标识；
   - `ctx.settingsNavigation`：评估从分支菜单或工作树总管直达插件设置入口；
   - `conversation.input.reference.icon` 与 `@deepseek-ai/dsh-client-input-trigger`：作为后续替代 DOM 注入实现结构化 `@commit` / `@branch` 引用的长期方向。
5. **明确暂不采用 / 仍未开放的插槽**：
   - `sidebar.workspaces.header.action` 仅面向自定义添加工作区且最多容 1 个按钮，不强塞纯工作树总管弹窗；
   - 侧栏单个工作区行（`ProjectRow`）的 badge/hover 插槽仍维持会话行装饰策略。

## Alternatives considered

- **在 `0.4.0-rc.1` 基线升级时一次性把所有 P2 新能力强绑定落地** —— 跨度过大且涉及远程执行宿主、输入触发器与 Fiber 生命周期等多个正交功能面，会放大单次变更回归风险；拆分为独立迭代更稳健。
- **直接删除未实施的 P2 提案** —— 这些扩展点与能力调研已验证边界，继续保留在 `proposed/` 中可避免重复调研或误用不合适插槽（如 `sidebar.workspaces.header.action`）。

## Acceptance criteria

- 各项能力按需独立拆分子提案或功能提交落地，均需在 DSH `0.3.x`（无缝降级/保持可用）与 DSH `0.4.0+` 上验证通过；
- 全部实施或明确放弃后，将本记录转为 `implemented` 或 `rejected`。

## Risks

- **上游接口在 `0.4.0` 正式发布前继续微调**：引入前需先基于最终发布的 `0.4.0` 包复核 API 与类型签名；
- **`0.3.x` 降级边界**：任何 `0.4.0` 新增原语图标或投影字段在 `0.3.x` 宿主下必须具备安全降级路径，不得引起运行时报错。
