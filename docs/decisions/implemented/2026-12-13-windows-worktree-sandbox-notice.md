# DR: Windows 关联工作树在 workspace-write 沙箱下的写权限提示引导

Status: implemented

## Problem

DSH `0.3.0-rc.1` 将模型默认工作区写边界收紧为当前会话目录（`cwd`），并在关联工作树（linked worktree）场景下对指向主仓库 `.git` 目录的 Git 写操作要求额外注册可写根。在 macOS 与 Linux 上，本插件已通过 [DR: 适配 DSH 0.3.0-rc.1 依赖、工作树沙箱授权与提交图谱布局](2026-12-13-dsh-0-3-compat-sandbox-grant-and-graph-layout.md) 中的 `sandbox-git-grant.ts` 自动为关联工作树注册外部 `.git` 可写根；但在 Windows 上，上游 `sandbox-policy-git` 与本插件均遵循 AppContainer 限制采取空操作（no-op）。结果是 Windows 用户在「关联工作树会话 + 受限沙箱（如 `workspace-write`）」下触发 `git commit`、`git tag` 等写元数据操作时，可能遇到权限拒绝却缺少面向用户的解释与可行路径引导。

## Decision

采用「Host 精确探测 + 客户端可持久化关闭的轻量提示条」方案：

1. **Host 侧精确探测（[src/sandbox-git-grant.ts](../../../src/sandbox-git-grant.ts)、[src/index.ts](../../../src/index.ts)、[src/routes.ts](../../../src/routes.ts)）**：
   - 新增纯函数 `isRestrictedSandboxPolicy` 与 `isWindowsWorktreeSandboxWriteRestricted`：仅在 `process.platform === 'win32'` 且通过可选注入同时拿到活跃 `agents` 与 `sandboxPolicy` 时，解析 `sandboxPolicy.resolve({ session })`；仅当明确识别出受限模式（`workspace-write` / `read-only`）且未显式关闭/放行（`enabled: false`、`fullAccess: true`、`unrestricted: true`）时返回 `true`，未知或无法确认的结构一律保守返回 `false` 以避免误报。
   - `GET /plugin/git-worktree/status` 接受可选查询参数 `sessionId`；仅当目标目录为关联工作树（`main === false`）且 Host 探测结果为受限时，在 `RepoStatus` 响应中附带可选字段 `sandboxGitWriteRestricted: true`（[src/wire.ts](../../../src/wire.ts)）。
2. **客户端轻量提示与持久化关闭（[src/client/api.ts](../../../src/client/api.ts)、[src/client/BranchChip.tsx](../../../src/client/BranchChip.tsx)、[src/client/BranchMenu.tsx](../../../src/client/BranchMenu.tsx)、[src/client/locales.ts](../../../src/client/locales.ts)）**：
   - `BranchChipDock` 在请求 `/status` 时携带当前 `sessionId`，将 `sandboxGitWriteRestricted` 透传给 `BranchMenu`。
   - 当 `sandboxGitWriteRestricted === true` 且未关闭时，在 `BranchMenu` 标题下方展示一条紧凑、非侵入的中英双语提示条，说明 Windows 沙箱限制并给出切换更高权限/审批模式或在主仓库终端执行的替代路径。
   - 点击提示条关闭按钮后将状态持久化到 `localStorage`（`dsh-git-worktree:win-sandbox-notice-dismissed`），存储不可用时优雅降级为会话内内存态，避免重复打扰。

## Alternatives considered

- **在 Windows 上强行注册外部 `.git` 写根**：上游 `sandbox-policy-git` 与 AppContainer 沙箱设计明确不支持该路径，强行注册无效或产生误导性的“已授权”预期。
- **前端单凭平台与关联工作树状态直接展示提示**：客户端未暴露 `sandboxPolicy` 状态，无法区分 `workspace-write` 与完全放行/无沙箱模式，容易产生误报噪音。
- **完全静默跟随上游**：短期实现成本最低，但 Windows 用户使用本插件创建隔离工作树后遭遇 `git commit` 权限失败时排障成本高。

## Consequences

- **所得**：Windows + 关联工作树 + 受限沙箱用户打开分支面板时能获得清晰解释与可行路径；macOS / Linux、主仓库、非受限沙箱模式与旧版宿主零影响、零误报；用户点击关闭后跨会话永久不再打扰；不引入额外轮询请求，也不绕过上游安全边界。
- **代价与约束**：依赖宿主 `sandboxPolicy.resolve({ session })` 暴露受限模式字段；若某宿主版本返回完全非标准结构，保守策略会选择不展示提示（宁可漏报不误报）。待上游未来在 Windows 原生支持外部 `.git` 写根后，本提示与探测逻辑可随 Windows 授权启用一并收敛移除。
