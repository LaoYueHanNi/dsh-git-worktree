# DR: 创建 Worktree 的三项高频边角体验打磨

Status: implemented

## Problem

在高频使用「新建 Worktree」工作流时，存在三处反复出现但零新概念即可消除的边角摩擦：

1. **空白会话草稿丢失**：用户常先在空白会话输入框里写好提示词草稿，随后才想起通过分支菜单或侧边栏新建 Worktree 并跳转进入新工作区/新会话，原输入框文本未带入导致重复粘贴或丢失。
2. **基线远程陈旧与全量同步阻塞**：现有全局设置 `fetchBeforeCreate` 默认执行 `git fetch --all --prune` 且失败不阻断，对慢网/离线或多 remote 仓库开销大且难以按需控制；而在基于远程分支或带上游跟踪的本地分支临时建树时，用户往往只希望精准刷新当前基线对应的那一个远端分支，且拉取失败时立刻中止建树、不留下半成品目录。
3. **空仓库（0 commit / unborn HEAD）静默不可用**：刚 `git init` 尚无任何提交的目录中，`git rev-parse --show-toplevel --git-common-dir --abbrev-ref HEAD` 会以 128 退出，导致 `probeRepo` / `probeWorkspaceGit` 返回非仓库、分支入口直接隐身，且建树弹窗无法引导用户在不动已有文件的前提下完成首次空提交。

## Decision

在严守本插件“轻入口、纯人类在会话外掌控、零新侧边栏入口、零 LLM/Agent 调用”定位的前提下，针对上述三点落地以下契约与行为：

1. **空白会话输入框草稿带入（兼容普通工作区与会话目录双模式）**
   - `src/client/composer-insert.ts` 新增 `readComposerDraft()` 与 `setComposerDraftIfEmpty()`，仅操作非弹层的可见主视图输入框，且在目标非空时返回 `'preserved'` 绝不覆盖。
   - `src/client/composer-draft.ts` 提供带 15 秒 TTL 过期清理与单次消费语义的 `ComposerDraftCarry` 状态机及有界重试投递器 `deliverPendingDraftToComposer()`。
   - `src/client/index.ts` 的 `adoptWorktree` 与 `armDeferredWorktree` 接受可选 `initialDraft`：仅在原会话为非子代理空白会话时采集；就地复用当前空白会话时保留原地输入框；跨工作区/跨会话跳转时优先调用宿主原生 `startSession(..., { prompt, whenDraftExists: 'keep' })` 或 `conversation.input.requestDraftInitialization(binding, { prompt, whenDraftExists: 'keep' })`，并辅以 `BranchChipDock` 挂载后的 TTL 兜底投递（兼容旧宿主且绝不重复覆盖）。

2. **建树前按需精准单分支拉取基线（`fetchBase`）**
   - `CreateWorktreeBody`、`DeferredWorktreeSpec` 与 `ArmDeferredWorktreeBody` 新增可选 `fetchBase?: boolean`；分支菜单建树确认弹层与侧边栏 `CreateWorktreeModal` 仅在目标分支为远程分支或带有效上游跟踪的本地分支时展示默认关闭的「创建前先拉取基线最新提交」开关。
   - 后端 `executeCreateWorktree` 在 `mkdirSlot` 与 `git worktree add` **之前**解析目标远端分支，以纯 argv 数组加 30 秒超时与非交互环境执行精准单分支拉取：
     `git fetch --no-tags --no-recurse-submodules --no-write-fetch-head --no-auto-maintenance <remote> +refs/heads/<branch>:<ref>`。
   - 若拉取失败或超时（HTTP 504），直接中止建树并返回带 remote/URL 诊断头的可读错误（复用 [fetch 失败通俗化](../implemented/2026-10-20-fetch-failure-plain-language.md)），磁盘不残留任何目录或分支。
   - 对带上游的本地分支：切出新分支（`cutout: true`）时若本地已包含上游最新则保留本地提交、否则以刚拉取的 `refs/remotes/...` 为起点且绝不改动主仓库当前检出；非 cutout 且本地未检出、可无损快进时以 CAS `git update-ref` 快进后再建树。

3. **空仓库（unborn HEAD）探测与显式确认空提交兜底**
   - `probeRepo` 与 `probeWorkspaceGit` 直接解析单次 `git rev-parse --show-toplevel --git-common-dir --abbrev-ref HEAD` 的输出：在刚 `git init` 的空仓库中，Git 会在 `--abbrev-ref HEAD` 报 `ambiguous argument 'HEAD'` / `unknown revision` 之前已向 `stdout` 输出 `toplevel` 与 `git-common-dir`；借此零额外进程区分空仓库与非 Git 目录（`probeRepo` 仅在确认为 unborn 时补读 `symbolic-ref --short HEAD` 并输出可选 `unborn: true`）。
   - 新增 `POST /plugin/git-worktree/initial-commit`（`ROUTE_INITIAL_COMMIT`），后端校验仓库确为 unborn HEAD 后执行 `git commit --allow-empty --only -m "Initial commit" --`，确保既不暂存也不提交用户已有工作区或暂存区文件；若仓库已有提交则拒绝（400）。
   - `BranchMenu` 与 `CreateWorktreeModal` 在空仓库状态展示明确引导，并要求用户显式两步点击确认后再触发初始空提交，完成后自动刷新状态即解锁建树与建分支。

## Alternatives considered

- **直接默认开启全局 `fetchBeforeCreate` 或改为全量 `fetch --all`**：否决。全量拉取在多 remote/慢网/离线场景阻塞明显，且现有全局配置以“失败不阻断”的容错模式服务存量用户；保留原有设置不变、在建树弹窗提供默认关闭的单次精准单分支 `fetchBase` 开关，兼顾离线速度与按需最新。
- **使用临时空 `GIT_INDEX_FILE` 或 `git commit-tree` 手工写 refs 创建空提交**：否决。`git commit --allow-empty --only -m "Initial commit" --` 是 Git 原生标准命令，实测在同时存在未跟踪文件与已 `git add` 暂存文件时仍生成 0 文件变更的根提交，并完整保留原暂存区，无需维护临时文件或手动更新 `HEAD`。
- **把草稿写入 `localStorage` 跨页面长期持久化**：否决。草稿带入属于一次性跨会话跳转动作，内存态单槽 + 短 TTL（15s）既满足跳转窗口又避免跨标签串扰或陈旧草稿幽灵注入。
- **从非空白会话也强行搬运输入框文本**：否决。已开始会话的输入框草稿属于原对话上下文的延续回复，搬运到隔离新工作树会造成语义错乱，因此严格限定仅在空白会话触发带入。

## Consequences

- **所得**：
  - 空白会话写完提示词再建 Worktree 不再丢失草稿，且在独立工作区模式、会话目录模式以及新旧 DSH 宿主间保持一致且绝不覆盖已有内容。
  - 建树前可按需精准刷新单个基线远程分支，超时可控、失败干净中止且不留半成品目录。
  - 刚 `git init` 的空仓库立即可见且有安全引导，用户显式确认即可一键解锁建树/建分支而绝不误提交工作区文件。
- **代价**：
  - 仅在确认命中 unborn HEAD 空仓库时 `probeRepo` 会多执行一次 `git symbolic-ref --short HEAD`；正常有提交仓库与非 Git 目录均保持单次进程零额外开销。
  - 建树确认弹层与建树弹窗在有远端基线的分支上多出一项可选复选框，需由前端测试与文案字典持续维护双语同步。

## Testing

- `tests/create-polish-real.spec.ts`：真实临时 Git 仓库覆盖精准单分支 fetch 参数与 `--no-write-fetch-head`、本地跟踪分支 cutout/快进/领先保护、拉取失败及超时不留残余目录、unborn HEAD 探测与保留暂存/未跟踪文件的空提交兜底。
- `tests/create-polish-ui.spec.ts`：覆盖 `ComposerDraftCarry` 匹配/单次消费/TTL 清理、`deliverPendingDraftToComposer` 重试与不覆盖保护、双模式 `adoptWorktree` 草稿传递、`fetchBase` 开关行为与空仓库二次确认流。

## Related

- [DR: 合并本地 git 探测以减少进程启动](../implemented/2026-10-19-fewer-local-git-spawns.md)
- [DR: 将远端同步失败翻译为通俗提示](../implemented/2026-10-20-fetch-failure-plain-language.md)
- [DR: 会话目录工作树模式与官方入口接管](../implemented/2026-11-26-session-worktree-mode-and-official-entry.md)
