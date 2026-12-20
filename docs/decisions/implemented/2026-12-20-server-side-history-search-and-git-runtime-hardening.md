# DR: 提交图谱服务端全历史检索与 Git 运行时并发加固

Status: implemented

## Problem

在早期 [DR: 从分支菜单原位展开提交图谱](2026-10-18-branch-commit-graph.md) 落地后，长期大仓库与多语言环境下暴露出一组相互关联的工程短板：

1. **历史检索局限于已加载前 100 条**：前端本地过滤无法命中更早的历史提交，且每次切分支销毁重建组件会导致连续按键时堆积并发 `git log` 子进程；
2. **非英文系统 locale 破坏错误分类**：宿主进程在中文/日文等 locale 下运行的 Git 会输出本地化 stderr，导致 `git-error.ts` / `update-error.ts` / `fetch-error.ts` / `push-error.ts` 基于英文短语的正则全部失效；
3. **大仓库缓冲溢出与断连僵尸进程**：`childProcessExec` 默认 `4 MiB` 输出上限在大型仓库 `git log --format=%an` 或 `git ls-tree` 上容易触发 `maxBuffer` 截断，且历史与作者路由未把 HTTP 断连 `AbortSignal` 级联到 Git 子进程；
4. **状态同步竞态**：延迟建树在 `GET` 与 `EventSource` 订阅之间存在毫秒级完成事件丢失窗口，沙箱 `.git` 写权限授予在并发切会话时存在乱序覆盖，工作树路径在 macOS `/var` → `/private/var` 软链下偶发匹配失败。

## Decision

对提交图谱检索与底层 Git/路由运行时实施系统性加固：

1. **提交图谱服务端全历史检索与无重建切换**：
   - `HistoryBody` 新增可选 `query?: string` 与 `author?: string`；`readHistory` 在存在筛选条件时向 `git log` 传入 `--extended-regexp`、精确作者 `--author=^<escaped> <`（匹配 Git 原始 `Name <email>` 头，避免 `Alice` 误命中 `Alice Smith`）以及 `--regexp-ignore-case --grep=<escaped>`；当 `offset === 0` 且 `query` 为 4~64 位十六进制哈希前缀时，额外通过 `git rev-parse --verify` 与 `git merge-base --is-ancestor` 校验是否可达并置顶返回。
   - `CommitGraph` 改为响应 `repoPath` / `branchRef` 内部重置历史而不再由 `BranchMenu` 用 `key` 强销毁；左侧分支树浏览切分支增加 120ms 防抖，搜索框增加 260ms 防抖并透传至服务端分页查询；同时补齐详情一键复制 SHA/信息与提交行右键菜单（复制、从此提交新建分支/创建工作树、发送到对话）。
2. **Git 英文诊断强制隔离与流式缓冲**：
   - `execEnv` 在所有 Git 子进程中注入 `LC_MESSAGES=C` 与 `LANGUAGE=en`（刻意保留 `LC_CTYPE` 以维持 UTF-8 文件名与中文提交信息解码正确），确保错误模式匹配跨操作系统语言稳定工作。
   - `ExecOptions` 新增 `onStdout` 流式回调与可配置 `maxBufferBytes`（默认提升至 `16 MiB`）；`readAuthors` 与 `assertNoUntrackedOrIgnoredOverwriteCollision`（`git ls-tree`）改为流式消费并支持 `AbortSignal`。
   - `ROUTE_HISTORY`、`ROUTE_AUTHORS`、`ROUTE_COMMIT` 全部改由 `cancellablePostRoute` 包装，HTTP 连接断开自动中止对应 Git 进程；`readAuthors` 通过读取 `.git` gitfile + `realpathSync` 将工作树与主仓归一化为同一作者缓存域，并对共享 in-flight walk 实行引用计数中止。
3. **跨平台路径、延迟事件与沙箱并发修复**：
   - `removeWorktree` 与 `resolveAuthorScope` 统一对路径执行 `realpathSync` 归一化，消除 macOS `/var` vs `/private/var` 软链失配；
   - `DeferredWorktreeCoordinator` 新增 60 秒 TTL `completedBuffer` 与 `getSnapshot(sessionId)` 消除 `GET`→`EventSource` 时间窗丢完成事件，已处理完成集合改为有界 64 条 LRU；
   - `sandbox-git-grant.ts` 引入 per-session 单调递增 `epochs` 防止并发授予乱序覆盖，路径比较使用 `resolve` 规范化。

## Alternatives considered

- **在客户端分批拉取全部历史再本地搜索** —— 万级提交仓库会造成严重内存占用与长时间白屏；交由 `git log` 服务端过滤仅返回当前页 100 条结果，内存与网络开销恒定。
- **向 Git 子进程设置 `LC_ALL=C`** —— `LC_ALL=C` 会同时覆写 `LC_CTYPE`，导致中文路径与提交信息被 Git 转义成八进制字节序列；仅设置 `LC_MESSAGES=C` + `LANGUAGE=en` 既稳定了英文诊断又完整保留 UTF-8 文本。
- **为历史/作者路由维持无超时/无取消的普通 POST** —— 用户快速键盘浏览分支时会留下大量并发 `git log` 进程争抢磁盘 I/O；接入 `cancellablePostRoute` 与 ref-counted `AbortController` 能在切换瞬间回收进程。

## Consequences

- 代价：服务端检索使用 `--grep` 匹配提交全文，在防抖 260ms 窗口内与前端过渡过滤略有语义差异（服务端返回后即以服务端结果为准）；`readHistory` 在哈希前缀搜索时于首页多一次轻量的 `rev-parse` + `merge-base` 探测。
- 换来：提交图谱具备大仓库全历史检索能力，Git 错误诊断摆脱系统语言依赖，大仓库作者列表与覆盖校验不再触发缓冲溢出，延迟建树与沙箱授权在高并发切换下彻底消除竞态。
