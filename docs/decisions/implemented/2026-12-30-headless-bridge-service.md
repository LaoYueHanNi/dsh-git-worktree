# DR: 暴露无头跨插件 Cordis 服务 `ctx.gitWorktreeService`（`apiVersion: 1`）

Status: implemented

## Problem

本插件已沉淀一套成熟的本地 Git 工作树生命周期实现：`<repo>/.dsh/gitworktree/<sanitizedBranch>/` 隔离目录布局、`.git/info/exclude` 局部忽略规则、`.worktreeinclude` 文件复制、清理前脏文件与领先提交预检、以及保留本地分支的安全删树逻辑。此前这套能力仅面向本插件自身的 HTTP 路由（`src/routes.ts`）与 Web UI 暴露，同宿主内的兄弟插件（如需要按需求协调多仓库工作树的 `@laoyuehanni/dsh-workspace-hub`）无法在不引入 npm 强依赖的前提下无头复用这些能力，也无法绕过独立 Workspace 注册来把多个仓库的工作树挂入同一个 DSH 0.4 多目录工作区。

## Decision

1. **新增薄封装模块 [src/bridge-service.ts](../../../src/bridge-service.ts) 实现 `GitWorktreeBridgeService`（`apiVersion: 1`）**：
   - `inspectRepo(repoPath)`：基于 `probeRepo` 探测是否为 Git 仓库并返回当前分支与本地分支名列表；非 Git 目录或不存在路径返回 `{ isGitRepo: false }`，不抛错。
   - `ensureWorktree({ repoPath, branch, baseBranch?, registerWorkspace?: false })`：复用 `<repo>/.dsh/gitworktree/<sanitizeBranchDir(branch)>/` 布局、`.git/info/exclude` 局部忽略、`dsh-worktree-base` 基线记录与 `.worktreeinclude` 文件复制；不向 DSH `workspaceRegistry` 注册独立子仓工作区。
   - **主仓分支碰撞防护**：由于底层 `addWorktree` 在目标分支已检出时会直接返回已有路径（包含主仓），`ensureWorktree` 显式调用 `listWorktrees` 检查并拦截 `main === true` 的同名分支碰撞（直接抛错），仅复用非主仓的存活 linked worktree，并对目录已消失的过期注册先执行 `git worktree prune` 再创建。
   - `inspectWorktree(worktreePath)`：基于 `inspectWorktree` 与 `probeRepo` 归一化输出 `exists`、`uncommittedCount`/`dirty`、`aheadCount`/`ahead`、`branch`、`inProgressOp` 与 `conflicted`；目录缺失或非 Git 时返回 `{ exists: false, uncommittedCount: 0, dirty: 0 }`。
   - `removeWorktree({ worktreePath, force? })`：复用 `removeWorktree` 安全移树并保留本地分支（拒绝删除主仓）；若目录已先在磁盘被移除且位于 `<repo>/.dsh/gitworktree/<slot>` 槽位内，则推演主仓执行过期注册清理。
2. **在 [src/index.ts](../../../src/index.ts) 挂载与声明**：
   - 通过模块合并在 `@deepseek-ai/cordis` 的 `Context` 接口声明可选 `gitWorktreeService?: GitWorktreeBridgeService`，并从包主入口导出相关类型与工厂函数。
   - 在 `apply(ctx, config)` 中以 `typeof ctx.provide === 'function'` 守卫调用 `ctx.provide('gitWorktreeService', createGitWorktreeBridgeService(deps))`：在真实 Cordis 宿主下随插件卸载自动注销并触发消费方重新评估，同时兼容未实现 `provide` 的最小单元测试上下文。
   - 将 [src/git.ts](../../../src/git.ts) 的 `listWorktrees` 改为导出函数供桥接层直接复用。
3. **测试覆盖（[tests/bridge-service.spec.ts](../../../tests/bridge-service.spec.ts)）**：
   - 使用真实临时 Git 仓库覆盖 `inspectRepo`、`ensureWorktree`（新建、幂等复用、已有本地分支、主仓分支冲突拦截、exclude 与 `.worktreeinclude`）、`inspectWorktree`（脏文件、ahead 提交、缺失路径）、`removeWorktree`（脏树拦截、强制删除保留分支、过期槽位清理、主仓保护）以及真实 Cordis `Context` 挂载与卸载生命周期。

## Alternatives considered

- **让外部插件通过本插件的 HTTP 路由（`/api/git-worktree/*`）调用** —— 输在 Host 插件之间绕道 loopback HTTP 需要处理鉴权、端口与请求体封装，且 `/worktree` 路由包含 `cutout`/`carryChanges`/SSE 等偏 UI 语义；通过 Cordis `ctx.provide` 暴露进程内带版本号的强类型无头服务零开销、支持热插拔且不增加任何外部依赖。
- **在 `ensureWorktree` 中直接复用 `executeCreateWorktree` 或裸调 `addWorktree`** —— 输在 `executeCreateWorktree` 绑定了 `fetchBeforeCreate`/`postCreateCommand` 等交互式配置与 `cutout` 自动改名语义，而裸调 `addWorktree` 在目标分支恰由主仓检出时会直接返回主仓路径作为复用结果；独立薄封装能精确锁定无头语义并堵住主仓路径误挂载风险。
- **把 `gitWorktreeService` 拆成独立 npm 公共包** —— 输在会打破零运行时依赖与单插件独立安装的简洁模型，且增加跨仓发版协调负担；版本化结构化接口（`apiVersion: 1`）加可选探测已足以支撑松耦合演进。

## Consequences

- 代价：本插件增加了一个需遵守 `apiVersion: 1` 向后兼容约定的公开 Cordis 服务表面；后续字段仅增量扩展，不破坏既有入参与返回值语义。
- 换来：兄弟插件在零 npm 依赖耦合下可动态探测并复用本插件的隔离工作树完整能力（缺失时优雅降级），且不影响本插件现有分支树、提交图、PR/MR 检出与独立工作树总管的任何行为。
