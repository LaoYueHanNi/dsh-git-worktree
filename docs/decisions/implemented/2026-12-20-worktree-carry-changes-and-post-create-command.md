# DR: 新建工作树支持只读带入未提交改动与全局 postCreateCommand 钩子

Status: implemented

## Problem

在日常 AI 协作开发中，用户常在主检出目录已经改了几行代码或新增了草稿文件，才决定开一个独立工作树交给新会话继续推进；此前新建工作树总是从干净提交切出，主干上的未提交改动必须手动 stash / patch 搬运。

另一方面，[DR: 新建工作树后自动复制 .worktreeinclude 声明的配置文件](2026-09-21-post-create-file-copy.md) 解决了 `.env` 等本地忽略文件复制问题，但仍无法在工作树创建后自动执行 `pnpm install --offline`、`npm ci` 等依赖安装或环境初始化步骤。

## Decision

在保持主检出零破坏和防御恶意仓库代码执行的前提下，为工作树创建流程新增两项显式能力：

1. **只读带入未提交改动（`carryChanges?: boolean`）**：
   - `POST /plugin/git-worktree/worktree` 与延迟建树载荷均支持可选 `carryChanges` 布尔项（默认关闭），在 `CreateWorktreeModal` 与 `BranchMenu` 的工作树创建弹窗中以复选框呈现。
   - 仅在实际创建新工作树（`created: true`）且源目录与目标目录规范路径不同（`resolve(sourceDir) !== resolve(targetDir)`）时执行 `carryUncommittedChanges`：
     - 对已追踪文件改动，通过 `git diff HEAD --binary` 生成补丁并在新工作树中 `git apply --whitespace=nowarn` 应用；
     - 对未追踪且未被忽略的文件，通过 `git ls-files --others --exclude-standard -z` 流式枚举，过滤路径穿越与软链逃逸后按相对路径复制到新工作树（目标已存在则跳过不覆盖）。
   - 全程对主检出严格**只读**，绝不执行 `git stash`、`git reset` 或删除主干文件；若补丁应用存在冲突或部分文件复制失败，不回滚已建工作树，而是汇总至 `carryWarning` 由前端 Toast 提示。
2. **全局受控建树后命令（`postCreateCommand?: string`）**：
   - 仅在插件全局配置（`Config` schema + `validateConfig` + `GitWorktreeCard` 设置页）提供单行字符串 `postCreateCommand`（默认空串不执行）。
   - **安全边界**：绝不读取或执行克隆仓库内任意文件（如 `.worktreeinclude` 或仓库配置文件）声明的 shell 命令，避免用户检出不可信第三方仓库或 PR 时触发任意代码执行（RCE）。
   - 在 `created: true` 且文件复制（与可选 `carryChanges`）完成后，在新工作树目录内以 `shell: true`、`60s` 超时上限执行 `runPostCreateCommand`；失败或超时均不阻断工作树进入，通过 `postCreateCommandWarning` 以非阻塞警告 Toast 展示退出码与 stderr 摘要。

## Alternatives considered

- **通过 `git stash push` + 在新工作树 `git stash pop` 搬运未提交改动** —— 会修改主检出工作区和 stash 栈，一旦新工作树切出的是不同基分支导致 apply 失败，主干现场已被破坏且用户难以恢复；只读 diff + untracked 复制保证主干零副作用。
- **在仓库内新增 `.dsh-worktree.json` / `.worktreeinit` 声明仓库级 `postCreateCommand`** —— 审阅外部 PR 或克隆第三方仓库时自动执行仓库内脚本构成直接 RCE 风险；除非未来引入显式按仓库哈希信任授权机制，否则仅允许用户自己的全局设置声明命令。
- **将 `postCreateCommand` 作为阻塞建树失败的硬条件** —— 依赖安装失败往往只是离线或锁文件小问题，工作树目录本身已完全可用；改为 60s 超时非阻塞警告避免丢弃已建工作树。

## Consequences

- 代价：`carryChanges` 在目标分支与当前 `HEAD` 差异较大时可能因上下文不匹配导致部分 hunk 应用失败（退化为 `carryWarning`）；全局 `postCreateCommand` 无法按不同项目自动切换工具链（需用户自行编写条件命令如 `[ -f pnpm-lock.yaml ] && pnpm i --offline`）。
- 换来：用户可将正在进行的草稿改动无痛复制到隔离工作树继续迭代，同时以零 RCE 风险的方式支持建树后自动初始化开发环境。
