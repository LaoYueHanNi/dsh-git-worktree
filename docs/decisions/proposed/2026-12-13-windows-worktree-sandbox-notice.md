# DR: Windows 关联工作树在 workspace-write 沙箱下的写权限提示引导

Status: proposed

## Problem

DSH `0.3.0-rc.1` 将模型默认工作区写边界收紧为当前会话目录（`cwd`），并在关联工作树（linked worktree）场景下对指向主仓库 `.git` 目录的 Git 写操作要求额外注册可写根。在 macOS 与 Linux 上，本插件已通过 [DR: 适配 DSH 0.3.0-rc.1 依赖、工作树沙箱授权与提交图谱布局](../implemented/2026-12-13-dsh-0-3-compat-sandbox-grant-and-graph-layout.md) 中的 `sandbox-git-grant.ts` 自动为关联工作树注册外部 `.git` 可写根；但在 Windows 上，上游 `sandbox-policy-git` 与本插件均遵循 AppContainer 限制采取空操作（no-op）。结果是 Windows 用户在「工作树会话 + `workspace-write` 沙箱」下触发 `git commit`、`git tag` 等写元数据操作时，可能遇到看似莫名的权限拒绝，却没有面向用户的解释或操作引导。

## Proposal

在 Windows 宿主环境下，当当前会话工作目录被识别为关联工作树且处于受限沙箱模式时，在工作树/分支 UI 合适位置（如分支弹出面板顶部或工作树状态提示条）展示一条可关闭、不打断主流程的非侵入提示，说明当前平台限制并给出可行路径（如切到允许对应 Git 操作的审批/权限模式，或在主仓库终端执行）。具体触发条件、文案（中英双语）与是否检测 `sandboxPolicy` 状态待后续单独评审后实施。

## Alternatives considered

- **在 Windows 上强行注册外部 `.git` 写根**：上游 `sandbox-policy-git` 与 AppContainer 沙箱设计明确不支持该路径，强行注册无效或产生误导性的“已授权”预期。
- **完全静默跟随上游**：短期实现成本最低（也是当前 0.3.0-rc.1 适配阶段暂采用的基线），但当用户明确使用本插件创建隔离工作树后，遭遇 `git commit` 失败时的排障体验较差。

## Acceptance criteria

- 仅在 Windows 平台 + 关联工作树 + 受限沙箱条件下展示提示，macOS / Linux 与非工作树仓库完全不受影响。
- 提示文案提供中英双语，支持用户关闭并避免在同一会话重复干扰。
- 不改变上游沙箱安全边界，也不引入任何绕过权限检查的逻辑。

## Risks

- 若无法从前端稳定读取当前会话的实际沙箱模式，可能出现误报（例如用户本就处于完全信任/无沙箱模式却仍看到警告），需先确认宿主暴露的权限状态信号。
- 主动放弃在 0.3.0-rc.1 适配首轮立即落地该 UI 提示，待确认 Windows 实际复现表现后再单独实施。
