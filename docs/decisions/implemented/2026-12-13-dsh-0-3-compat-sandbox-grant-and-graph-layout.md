# DR: 适配 DSH 0.3.0-rc.1：开发依赖基线、关联工作树沙箱 Git 写授权与提交图谱窄宽修复

Status: implemented

## Problem

DSH 0.3.0-rc.1（Cordis 4.2.0、React 19.3）引入了三类影响本插件的变化或暴露出的缺陷：

1. **类型与运行时基线滞后**：本插件 `devDependencies` 仍停留在 `0.2.0-rc.1`、Cordis `4.0.4` 与 React 18，无法在编译与测试阶段发现 0.3.0-rc.1 与 React 19（如弃用的 `MutableRefObject`）的类型漂移。
2. **`workspace-write` 沙箱边界收紧导致工作树 Git 写操作受阻**：在 0.3.0-rc.1 中，`workspace-write` 的可写根目录严格跟随会话当前 `cwd`。关联工作树（linked worktree）的 `.git` 指针文件指向主仓库的 `<repo>/.git/worktrees/<name>`，公用目录 `<repo>/.git` 位于工作树目录之外；上游 `@deepseek-ai/dsh-sandbox-policy-git` 仅随官方实验性 Forge/Worktree 插件一同挂载。当用户关闭官方实验性插件、仅使用本插件（无论是独立工作区模式还是会话目录模式）时，模型在工作树内执行 `git add`、`git commit` 等写操作会因无权写入 `<repo>/.git` 而失败。
3. **右侧边栏与图谱分支列表同开时提交图谱被压扁**：`BranchMenu` 此前将图谱弹窗宽度严格钳制在 `[data-composer-card]` 宽度内，且 `CommitGraph.module.css` 使用视口媒体查询 `@media (max-width: 900px)` 控制作者/哈希列隐藏。在 `1361×960` 等桌面视口同时展开右侧边栏和图谱左侧分支列表（`236px`）时，输入框宽度缩至约 `600px`，图谱区仅剩约 `320px`，但视口仍大于 `900px` 导致辅助列不隐藏、列头换行且提交标题被严重截断。

## Decision

1. **保持运行时下限，升级开发依赖基线并放宽 DSH peer 范围**：`engines.dsh`（`>=0.2.0-rc.1`）不变，`peerDependencies` 中 `@deepseek-ai/dsh-host-webserver` 与 `@deepseek-ai/dsh-settings` 放宽为 `>=0.2.0-rc.1 || >=0.3.0-rc.1`（显式覆盖 `0.3.0-rc.*` 预发布元组，避免 `node-semver` 拒绝跨元组 prerelease）以消除 0.3.0-rc.1 下的 conflicting peer 警告；`devDependencies` 升级到 `@deepseek-ai/dsh-*@0.3.0-rc.1`、`@deepseek-ai/cordis@^4.2.0`、`@deepseek-ai/schemastery@^3.20.0`、`react@^19.3.1` 与 `@types/react@^19.3.0`，并将 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 收敛为 `'@deepseek-ai/*'`。`CommitGraph.tsx` 中已弃用的 `MutableRefObject` 替换为 `RefObject`。
2. **宿主按需挂载关联工作树 Git 公共目录写授权（[src/sandbox-git-grant.ts](../../../src/sandbox-git-grant.ts)）**：
   - 在 [src/index.ts](../../../src/index.ts) 中通过可选注入 `['fs', 'sandboxPolicy', 'workingDirectory']` 挂载 `attachLinkedWorktreeGitGrants`。
   - 严格复现上游 `sandbox-policy-git` 的双向指针安全校验（`.git` 文件指针 → `<common>/worktrees/<name>` → `commondir` 指向 `<common>` 且 `gitdir` 回指 `<root>/.git`，校验 `HEAD`/`objects`/`refs`，拒绝 `<common>` 与 `<root>` 互含及指针位于其它可写根内的伪造路径，Windows 下空操作）。
   - 在注册前检查 `additionalWritableRoots`：若官方 `sandbox-policy-git` 已授权相同 `<common>` 目录则直接去重跳过，确保与官方 Forge/Worktree 插件共存时无重复注册；在 `workspace-root/change`（`prepend: true`）、`agent/disposed` 与插件卸载时立即回收授权。
3. **提交图谱智能扩宽与容器查询自适应（[src/client/graph-layout.ts](../../../src/client/graph-layout.ts)、[src/client/BranchMenu.tsx](../../../src/client/BranchMenu.tsx)、[src/client/CommitGraph.module.css](../../../src/client/CommitGraph.module.css)）**：
   - 抽离纯函数 `computeGraphRect`：展开图谱时以 `max(boundsWidth, branchesHidden ? 620 : 860)` 为目标宽度（上限 `1060` 且不超出视口边距），并监听 `branchesHidden` 切换同步重算，避免右侧边栏挤压输入框时连带压扁浮动图谱窗。
   - `.menuCardGraph` 与 `.panel` 启用 CSS `container-type: inline-size`：卡片窄于 `780px`/`640px` 时收窄 `.menuMain`；图谱区列头统一 `white-space: nowrap`，改为基于容器宽度的两级降级（`<= 560px` 隐藏哈希列、`<= 440px` 再隐藏作者列），确保任何宽度下列头不换行、提交标题可读。
4. **修复 macOS 临时目录符号链接测试稳定性（[tests/push-real.spec.ts](../../../tests/push-real.spec.ts)）**：测试夹具对 `mkdtemp` 结果取 `realpath`，消除 `/var` 与 `/private/var` 的断言漂移。

## Alternatives considered

- **仅在 UI 提示用户手动开启官方 Forge 插件或放宽沙箱模式**：关闭官方插件正是本插件常见用法，把沙箱授权转嫁给用户或要求切到完全放行模式都会降低体验与安全性。
- **固定强制折叠图谱分支列表**：在 `1361×960` 这类桌面视口上用户明确希望同时浏览分支树与提交图谱，直接强制折叠会破坏并排对照；通过放宽浮动图谱宽度并配合容器查询降级辅助列，既保留双栏并排又防止列头换行与标题截断。
- **直接抬高 `engines.dsh` 到 `0.3.0-rc.1`**：可选注入 `sandboxPolicy` 使同一份代码仍无缝兼容 0.2.x 与 0.3.0-rc.1 宿主，无需过早阻断旧版宿主用户。

## Consequences

- **所得**：独立运行本插件或与官方 `@deepseek-ai/dsh-experimental-client-ui-forge` 共存时，关联工作树内的 Git 写操作在 macOS/Linux `workspace-write` 模式下均可正常放行；提交图谱在 `1361×960` 及更窄容器下保持列头单行与提交标题可读；开发基线与 React 19 / Cordis 4.2.0 / DSH 0.3.0-rc.1 对齐。
- **代价与约束**：Windows 进程隔离目前仍忽略 `additionalWritableRoots`（上游宿主约束），Windows 用户在 `workspace-write` 下对关联工作树执行 Git 写命令仍需按需授权或依赖宿主后续支持；客户端 CSS 容器查询依赖现代 Chromium/WebKit/Firefox（DSH Web 与 Electron 均已满足）。
