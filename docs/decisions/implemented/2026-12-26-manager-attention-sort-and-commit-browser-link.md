# DR: 跨仓库工作树总管按关注度排序筛选与提交图谱浏览器直达

Status: implemented

## Problem

在多仓库并行使用工作树与原位提交图谱的日常场景中，存在两处影响扫描效率与闭环体验的细节缺口：

1. **跨仓库工作树总管缺乏关注优先级与状态筛选**：各仓库分组内此前仅按分支名字母序平铺工作树，存在合并/变基冲突、未提交改动或未推送提交的工作树会淹没在大量干净工作树之间；且工作树扫描与巡检未探测 gitdir 进行中操作或冲突标记，用户难以一眼筛出「需要关注」或「已合并」的工作树。同时，`BranchMenu` 的工作树行已有同步会话运行中状态数据却未呈现状态指示。
2. **提交图谱无法从提交直达远端代码托管页**：用户在提交图谱右键可复制哈希或发起本地操作，但在查看线上评审、CI 或分享链接时仍需手动拼接 GitHub / GitLab / Gitea / Forgejo / Gitee 的 commit URL。

## Decision

沿着既有低开销、协议向后兼容与零重型 UI 原则，扩展跨仓库工作树总管与提交图谱契约：

- **低开销进行中/冲突态探测**：
  - 在 [src/git.ts](../../../src/git.ts) 中扩展 `detectInProgressOpInGitDir` 检查 `rebase-merge` / `rebase-apply` / `REBASE_HEAD` / `MERGE_HEAD` / `CHERRY_PICK_HEAD` / `REVERT_HEAD`，新增纯文件系统探测 `detectWorktreeInProgressOp` 与 porcelain unmerged 标记解析 `hasPorcelainConflict`（`DD`/`AU`/`UD`/`UA`/`DU`/`AA`/`UU`），均不引入任何额外 git 进程 spawn。
  - `probeWorkspaceGit` 与 `/worktrees-all` 仅在存在进行中操作时透传可选 `inProgressOp`；`inspectWorktree` 与 `/inspect` 仅在存在时透传可选 `inProgressOp` 与 `conflicted: true`，保持既有正常态返回结构 100% 兼容。
- **跨仓库工作树总管关注度排序、筛选与运行中指示**：
  - 在 [src/client/scan-groups.ts](../../../src/client/scan-groups.ts) 中为各仓库分组内工作树引入 5 档关注优先级（`worktreeAttentionRank`）：`冲突或合并/变基/拣选/还原进行中 (0)` → `有未提交改动 (1)` → `有未推送/领先提交 (2)` → `已合并可清理 (3)` → `干净/普通 (4)`，同档内仍按数字感知分支名排序；提供纯函数 `filterScanEntriesByStatus` 支持 `全部 / 需要关注 / 已合并` 轻量筛选。
  - 在 [src/client/WorktreeManagerModal.tsx](../../../src/client/WorktreeManagerModal.tsx) 顶部新增紧凑状态筛选条（带实时计数），行内补充冲突/进行中状态胶囊、领先提交胶囊以及运行中状态点 + 徽标；批量清理候选（`collectMergedCleanupCandidates`）同步排除冲突或进行中操作的工作树。
  - 在 [src/client/BranchMenu.tsx](../../../src/client/BranchMenu.tsx) 的工作树行与收藏工作树行复用同步的 `worktreeRemovalBlocked(row.path)` 呈现极简 6px 运行中状态点。
- **提交图谱右键「在浏览器打开 Commit」**：
  - 新增零 Node 依赖共享模块 [src/commit-web-url.ts](../../../src/commit-web-url.ts) 提供 `isSafeHttpUrl` 与 `buildCommitWebUrl`（GitHub / Gitea / Forgejo / Gitee 为 `<webBase>/commit/<hash>`，GitLab 为 `<webBase>/-/commit/<hash>`），严格校验 commit 哈希格式与 `http:` / `https:` 协议；[src/pr.ts](../../../src/pr.ts) 复用已有远端分类与可选 `ctx.forge` 能力提供 `resolveCommitWebTargetFromRemote` / `resolveRemoteCommitWebTarget` / `buildCommitWebUrlFromRemote`，自动剥离 HTTPS 凭证并拦截非 `http(s)` / 伪 SCP 协议注入。
  - `POST /history`（[src/routes.ts](../../../src/routes.ts)）仅在首屏分页（`offset === 0`）解析可选 `commitWebTarget` 并随 `CommitHistory` 返回（失败静默降级、翻页沿用）；[src/client/CommitGraph.tsx](../../../src/client/CommitGraph.tsx) 右键菜单在存在受支持远端且校验通过时展示「在浏览器打开 Commit」，点击以 `window.open(url, '_blank', 'noopener,noreferrer')` 打开，无受支持远端时自动隐藏。

## Alternatives considered

- **在 `inspectWorktree` 中额外 spawn `git diff --name-only --diff-filter=U` 判断冲突**：会为每棵工作树增加一次子进程开销（Windows 尤为明显），而 `inspectWorktree` 已经执行 `git status --porcelain`，直接解析前两列 XY unmerged 状态码与纯 fs 检查 gitdir 标记零额外进程即可覆盖全部冲突与进行中场景。放弃。
- **在客户端自行运行 `git remote -v` 或新增独立 `/remote-web` 路由**：多一次 HTTP 往返且浏览器端无法直接复用 `ctx.forge` 对企业自托管实例的识别；随 `/history` 首页顺带返回可选 `commitWebTarget` 实现单次往返且天然兼容自托管实例。放弃。
- **将运行中工作树提升到关注度排序第 0 档**：运行中会话可能正在干净工作树里只读分析，不应压过存在合并冲突或未提交改动的工作树；改为保留清晰的状态点与徽标提示，而关注度排序聚焦 Git 工作树状态本身。放弃。

## Consequences

- **所得**：用户打开工作树总管即可按风险与待办优先级聚焦最需处理的工作树，并一键按状态筛选；BranchMenu 菜单中的活跃工作树一目了然；提交图谱支持安全直达主流及自托管平台的 Commit 网页。
- **代价**：`POST /history` 首页在存在本地 `.git/config` 远端配置时会多一次轻量的 `git remote -v` 本地读配置调用（仅首页执行，翻页不重复，异常静默降级）。
