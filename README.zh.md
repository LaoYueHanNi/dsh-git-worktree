<div align="center">

<img src="./icon.svg" width="64" height="64" alt="dsh-git-worktree 图标" />

# dsh-git-worktree

**面向 [DeepSeek Harness (dsh)][dsh] 的 IDEA 风格分支管理、提交图谱、实时 Git 操作与 Worktree 隔离插件。**

<p>
  <a href="https://awesome-dsh-plugin.com"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="awesome · DSH plugin" height="20" /></a>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-git-worktree"><img src="https://img.shields.io/npm/v/%40laoyuehanni%2Fdsh-git-worktree?color=cb3837" alt="npm version" height="20" /></a>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-git-worktree"><img src="https://img.shields.io/npm/dm/%40laoyuehanni%2Fdsh-git-worktree?color=0ea5e9" alt="npm downloads" height="20" /></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/dsh-%3E%3D0.3.0--rc.1-6366f1" alt="dsh >= 0.3.0-rc.1" height="20" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/LaoYueHanNi/dsh-git-worktree" alt="MIT License" height="20" /></a>
</p>

**简体中文** · [English](./README.md)

[快速安装](#安装) · [核心功能](#核心功能) · [Worktree 隔离与管理](#4-worktree-隔离删除与跨仓库管理) · [权限与数据边界](#权限与数据边界) · [本地开发](#开发)

</div>

<p align="center">
  <img src="docs/images/hero_zh.jpeg" alt="dsh-git-worktree — 面向 DeepSeek Harness 的 IDEA 风格分支管理、提交图谱与 Worktree 隔离插件" width="100%" />
</p>

---

## 核心亮点

| 能力 | 一句话说明 |
| --- | --- |
| **IDEA 风格分支树** | 按 `/` 折叠目录、分支星标收藏置顶、本地/远程分组、实时搜索与定位当前分支，支持彩色 `↗N` / `↙N` / `↗` / `!` 上游状态标记。 |
| **原位提交图谱** | 在分支弹窗内直接展开浏览单分支或「全部分支」提交历史与合并图谱，行内展示 HEAD/本地/远程/Tag 胶囊徽标，支持服务端全历史检索、复制哈希/信息、在浏览器打开 Commit、从提交建分支/工作树/打标签，以及 Cherry-Pick / Revert / Reset / 撤销最近提交与发送到对话。 |
| **一键 Worktree 隔离** | 将会话（及 GitHub / GitLab / Gitea / Gitee PR/MR，含外部 Fork PR）隔离到 `<repo>/.dsh/gitworktree/<分支>/`，支持空白会话草稿带入、可选建前拉取基线、带入未提交改动、空仓库初始提交引导与自动初始化命令，保持主仓库干净。 |
| **安全推送与同步冲突闭环** | 独立推送预览窗（支持 Tag 与 `force-with-lease`）、默认快进更新（分叉/脏工作区自动弹出合并/变基/`--autostash` 恢复与冲突双栏，可一键预填交接 Agent），以及不挡页面的悬浮实时进度卡。 |
| **跨仓库工作树管理** | 在 **设置 → 插件** 中统一管理各仓库工作树，支持按关注度排序与状态筛选、运行态指示、「已合并」识别、一键批量清理已合并工作树、级联删除分支（附 8 秒撤回恢复）及多策略合并并清理（`--ff-only` / `--no-ff` / `--squash`）。 |

---

## 安装

需要 `web` profile（`dsh web`）以及 **DSH >= 0.3.0-rc.1**（兼容 `0.3.x` 与 `0.4.x` 宿主；仍在使用 DSH `0.2.x` 的用户请停留在插件 `0.4.19`）。

### 方式一：命令行安装（npm）

```sh
dsh plugin --profile web add @laoyuehanni/dsh-git-worktree
```

### 方式二：桌面端 / Web 端 GUI 安装（设置 → 插件）

打开 DeepSeek Harness，进入 **设置 → 插件**，搜索或直接输入 `@laoyuehanni/dsh-git-worktree` 点击安装即可，无需命令行；后续更新与卸载也可在同一页面完成。

### 方式三：通过 GitHub Release 预构建 `.tgz` 安装（绕过冷却与镜像延迟）

当遇到 `pnpm minimumReleaseAge` 新包冷却拦截、npm 镜像站同步延迟或受限网络环境时，可直接前往 [GitHub Releases](https://github.com/LaoYueHanNi/dsh-git-worktree/releases) 下载对应版本的预构建压缩包（`laoyuehanni-dsh-git-worktree-<version>.tgz`）与 `SHA256SUMS` 校验文件：

```sh
# 1. 校验文件完整性
sha256sum -c SHA256SUMS          # macOS: shasum -a 256 -c SHA256SUMS

# 2. 直接安装本地预构建压缩包（无需本地编译）
dsh plugin --profile web add ./laoyuehanni-dsh-git-worktree-<version>.tgz
```

> [!TIP]
> 包已声明 `dsh.bundle`，命令行 `add` 与 GUI 安装均会自动把插件挂进 profile 层栈，无需手动修改配置。GitHub Release 附带的预构建 `.tgz` 与 npm 包由同一条 CI 流水线构建打包，已内置 `lib/`、`locale/` 与 `cordis.patch.yml`。

**更新与移除**

```sh
# 更新插件
dsh plugin --profile web update @laoyuehanni/dsh-git-worktree

# 移除插件（两处位置的 worktree 目录会保留，插件设置存于 dsh 设置文档）
dsh plugin --profile web remove @laoyuehanni/dsh-git-worktree
```

<details>
<summary>使用 dsh <code>0.1.2 alpha</code> 宿主，或从旧版 <code>github:</code> 直装（≤ 0.3.2）升级？</summary>

**运行 dsh `0.1.2 alpha` 宿主**请安装专用兼容通道（当前解析到 `0.4.3-dsh-0.1.2-alpha.5`，peer 锁定 alpha 线，普通 `update` 不会混装）：

```sh
dsh plugin --profile web add @laoyuehanni/dsh-git-worktree@dsh-alpha
```

**从旧版 `github:` 直装（≤ 0.3.2，包名 `dsh-git-worktree`）升级？** GitHub 直装已终止，原地 `update` 会加载失败，请先移除旧包名再从 npm 重新安装：

```sh
dsh plugin --profile web remove dsh-git-worktree
dsh plugin --profile web add @laoyuehanni/dsh-git-worktree
```

已有 worktree 目录与插件设置会完整保留。

</details>

---

## 核心功能

### 1. IDEA 风格分支选择器 & 提交图谱

- **树形目录结构与星标收藏置顶**：把 `/` 视为可折叠文件夹并以末段为标签，打开时自动展开并居中定位当前分支。本地与远程分支分为两组（单远程自动剥离前缀）；任意分支支持点击行尾星标或右键「收藏分支 / 取消收藏」，按仓库维度持久化并在列表顶部以可折叠 **「收藏」** 分组置顶直达（重命名本地分支时自动迁移收藏）。
- **搜索与上游标记**：底部搜索保留匹配分支的祖先目录并高亮命中；左侧工具栏提供定位当前分支及全部展开/折叠。本地与工作树行用绿色 `↗N` / 蓝色 `↙N` 表示领先与落后，无上游显示绿色 `↗`（无远程时不显示），上游失效显示 `!`。
- **原位提交图谱（IDEA Git Log 风格）**：点击分支菜单左侧图谱按钮即可原位扩大浮层，左侧浏览分支、右侧查看真实提交与合并关系，全程不检出分支。顶部支持一键切换 **「全部分支」** 视图；每条提交在标题左侧以彩色胶囊呈现 HEAD、本地分支、远程分支与 Tag（超过 3 个自动折叠为 `+N`）。选中提交可查看作者、时间、完整正文（默认三行缩略，可展开内部滚动）、文件摘要及一键复制按钮；右键提交行按语义分组提供「复制哈希/信息 / 在浏览器打开 Commit（支持 GitHub / GitLab / Gitea / Forgejo / Gitee，严格校验 `http`/`https` 协议）｜ 新建分支… / 创建工作树 / 新建标签…（支持轻量与附注标签）｜ 拣选到当前分支 (Cherry-Pick) / 还原此提交 (Revert) / 重置当前分支到此提交…（Soft/Mixed/Hard） / 撤销最近提交 ｜ 发送到对话」，Cherry-Pick 与 Revert 遇冲突自动衔接冲突双栏与 Agent 交接。

<p align="center">
  <img src="docs/images/commit-graph_zh.png" alt="带原位提交图谱、上游标记与工作树分组的分支浮层" width="100%" />
</p>

<details>
<summary>展开详情：提交图谱分页、服务端检索与作者缓存</summary>

- 列表滚到底部自动加载下一页（同时保留「加载更多」按钮），搜索框（260ms 防抖）与作者下拉联合穿透至服务端执行全分支历史检索，同时支持短哈希前缀精确命中置顶。
- 作者下拉列出该分支的全部作者并按主仓库域共享内存缓存；分支更新、抓取或刷新后自动失效，拉取失败时提供内联重试按钮。

</details>

---

### 2. 分支操作 & 行级右键菜单

- **免确认切分支、智能检出（Smart Checkout）与远程检出**：点击本地分支直接原地 `git switch`，在远程组点击 `origin/feat-x` 自动建立跟踪分支并检出。当未提交改动阻挡切换时，自动弹出 **智能检出** 恢复弹窗，提供「智能检出（自动 `stash push -u` → 切换 → `stash pop`，切换失败自动回滚暂存、恢复冲突无缝衔接冲突双栏）」「交由 Agent 处理」与折叠危险区「强制检出（`switch --force`）」。在 worktree 会话内菜单精简为当前分支与其它工作树跳转入口（提取与更新仍可用）；已启动的主仓库会话自动隐藏创建工作树动词。
- **行级右键菜单（键盘支持方向键 + Enter，行尾提供星标收藏与 `···` 触控入口）**：按语义分组并用分隔线隔开，分支行提供「检出 / 新建分支…（弹窗内默认勾选「检出分支」，可切换只建不切）｜ 合并到当前分支 / 当前分支变基到此（非当前本地/远程分支，悬停展示完整方向，遇脏工作区支持一键 `--autostash` 重试，遇冲突直接复用双栏冲突解决与 Agent 交接）｜ 创建工作树…（空白会话，弹窗内可勾选「基于此分支切出新分支」并可选带入未提交改动）｜ 更新 / 推送… ｜ 收藏分支 / 复制分支名 / 发送到对话 ｜ 重命名…（本地）/ 删除分支（本地，红字沉底，默认安全 `-d`，未合并时支持二次确认强制 `-D` 并在删除后提供 8 秒撤回恢复）或 删除远程分支…（远程，红字沉底，精确删除 `refs/heads/<branch>` 不误删同名标签，执行前弹出不可撤销警示确认）」；工作树行提供「跳到此工作树 ｜ 更新 / 推送… ｜ 收藏分支 / 复制路径 / 发送到对话 ｜ 合并到当前分支并清理（主仓库）/ 删除工作树（红字沉底）」。
- **就地弹窗与连续操作**：新建、重命名、确认等二级弹窗直接在菜单位置展开，边输边校验 git ref 规则与重名；原地动作完成后菜单保持打开可连续操作，失败时保留弹窗便于改名重试。

<p align="center">
  <img src="docs/images/branch-menu_zh.png" alt="分支行右键菜单：检出、新建分支、创建工作树、推送、重命名、删除" width="100%" />
</p>

---

### 3. 远程同步、策略更新与冲突解决、分支推送 & 实时进度

- **远程同步**：工具栏末位刷新按钮一键 fetch 全部远程并清理失效跟踪分支，列表原地刷新，无需切去终端。
- **更新当前分支、策略恢复与冲突解决**：工具栏或当前行右键默认执行零打扰快进更新（`fetch` + `merge --ff-only`）。若本地与上游分叉、工作区未提交改动阻挡或已处于未完成合并/变基态，自动弹出 IDEA 风格紧凑恢复窗：提供「合并传入更改 / 变基到传入更改之上 / 交由 Agent 处理」、`--autostash` 复选框与折叠的 `reset --hard` 危险区；遇冲突时保留现场并切换至左右分栏冲突列表，支持单文件「采用本地 (Yours) / 采用远程 (Theirs)」、中止恢复、全部解决后「完成合并 / 继续变基」，或一键在当前工作区新会话预填结构化提示词交由 Agent 解决。
- **分支推送预览窗**：本地与工作树行右键「推送」打开独立预览窗，先展示本地待推送提交（独立滚动于固定底栏之上）并在后台校验远端，无需切换检出或提交工作区文件。支持推送 Git 标记（所有 / 跟随提交），下拉「强制推送」采用 `force-with-lease` 防止覆盖新提交。
- **悬浮实时进度卡片**：提取、更新、推送期间显示类似 IDEA 后台任务的悬浮卡片，展示远程、git 原始阶段/计数/速度及右上角 `×` 取消按钮。不挡页面、切换会话仍在，长传输不再被 20s / 120s 超时误杀（仅 5 分钟无输出才终止）。

<p align="center">
  <img src="docs/images/push-dialog_zh.png" alt="紧凑的推送预览窗：待推送提交与 Git 标记选项" width="100%" />
</p>

<details>
<summary>展开详情：推送弹窗交互与并发规则</summary>

- **远程与目标编辑**：仅在存在多个远程时显示远程下拉；目标分支支持按 `Enter` 或点击显式「应用」按钮生效，编辑浮层通过应用、`Esc` 或 `×` 关闭（`Esc` 优先关闭打开的子菜单或编辑框，点击别处不会误关推送窗口）。
- **失败自动回弹**：点击「推送」后窗口关闭、进度卡接管；若失败则自动带回错误原因（远端已前进、lease 过期、受保护分支、认证失败）及上次选择的远程/目标/标记，并重新读取目的地供重试。
- **同目录串行保护**：同一目录的其它 git 动作会等待当前传输完成；更新末尾的快进一步开始后不可再取消。

</details>

---

### 4. Worktree 隔离、删除与跨仓库管理

- **Worktree 隔离、草稿带入、基线拉取、空仓库引导与初始化命令**：未开始的会话中，右键任意分支或通过侧边栏「从分支新建工作树…」（支持方向键 + Enter 快捷选择）即可隔离至 `<repo>/.dsh/gitworktree/<分支>/`（通过 `.git/info/exclude` 本地忽略，源仓库 `git status` 保持干净）并注册为真实工作区。从空白会话建树跳转时自动将当前输入框草稿带入目标会话（绝不覆盖已有内容）；基于远程分支或带上游的本地分支建树时可选开启**「创建前先拉取基线最新提交」**（默认关闭，精准拉取单个基线远端分支）；遇到刚 `git init` 的空仓库（0 commit / unborn `HEAD`），分支菜单与建树弹窗会提供需显式二次确认的**「创建初始空提交」**引导（`git commit --allow-empty --only`，绝不暂存或提交已有工作区文件），完成后立即解锁建树。同时支持可选勾选**「带入当前未提交改动」**（只读复制到新工作树，绝不改动主干）、自动复制 `.worktreeinclude`（或全局后备列表）配置文件以及全局 `postCreateCommand`（60 秒超时非阻塞警告）。重复创建同一分支自动复用已有 worktree；会话启动后目录锁定，工作树创建入口自动隐藏。
- **工作树快捷入口与运行态指示**：主仓库空白会话把被 worktree 占用的分支归入**「工作树」**分组（hover 显示路径，存在运行中会话的工作树行与收藏工作树行显示极简运行态状态点），右键「跳到此工作树」直接进入对应目录开启新会话。

<p align="center">
  <img src="docs/images/worktree-group_zh.png" alt="带上游标记与工作树分组的分支选择器" width="100%" />
</p>
- **多策略合并并清理 & 安全删除（级联删分支 + 撤回）**：主仓库分支菜单的工作树行支持**「合并到当前分支并清理」**，提供**快进合并（`--ff-only`）**、**普通合并（`--no-ff`）**与**压缩提交（`--squash`，预填可编辑的纯文本提交说明）**三种策略并记住上次偏好；分支已分叉时自动提示并引导改选 `--no-ff` 或 `--squash`。合并成功后自动移除工作树、归档会话并删除分支（`--squash` 走 `-D` 清理并同样保留 8 秒「撤回」恢复原 tip OID）；若 `--no-ff` 或 `--squash` 遇冲突，绝不丢弃现场或误删工作树/分支，而是无缝转入共享冲突分栏解决器（含一键交由 Agent）。删除工作树确认弹窗会用红色标出未提交文件数与领先提交数（有运行中会话或探测未完成时禁用确认），并可选勾选**「同时删除本地分支」**（默认不勾，未合并时二次确认 `-D`，删除后 8 秒内可点击 Toast「撤回」按原 tip OID 一键恢复分支）。
- **工作树管理（按关注度排序、筛选与一键清理已合并）**：在 **设置 → 插件** 中打开管理弹窗，跨仓库列出各仓库 `.dsh/gitworktree` 与只读历史集中根（默认 `~/.dsh/gitworktree`，旧版 `settings.json` 自动迁入）下的全部工作树（含孤儿目录），按实际仓库根分组并自动为同名仓库区分父目录。各仓库分组内默认按关注度优先排序（冲突/合并或变基等进行中 → 有未提交改动 → 有领先未推送提交 → 已合并 → 干净），顶部提供**「全部 / 需要关注 / 已合并」**状态筛选，每行展示冲突/进行中/领先未推送/已合并徽标、运行中状态点与接入形态「独立工作区 / 会话目录」；顶部**「清理已合并」**可一键批量清理干净、空闲且无冲突的已合并工作树（永不触碰官方工作树），并可选连带删除本地分支。

<p align="center">
  <img src="docs/images/worktree-manager_zh.png" alt="按仓库分组列出全部工作树的管理弹窗" width="100%" />
</p>
- **留空即随机分支**：在「创建工作树…」弹窗勾选「基于此分支切出新分支」时，新分支名可留空，自动以 `<基分支>-<4位十六进制>` 命名并避开已有分支与目录。
- **接管官方入口**（设置「接管官方新建工作树入口」，默认开）：隐藏空白会话右上角 DSH 官方的新建工作树按钮，统一由左下角分支菜单创建，并撤销该会话上残留的官方工作树请求，避免嵌套创建；右侧变更与评审面板不受影响。
- **会话目录模式**（设置「在当前工作区下切换工作树目录」，默认关）：开启后工作树不再注册为独立工作区，而是在所属仓库工作区下切换会话工作目录（与 DSH 官方方式一致）。新建工作树延迟到发送首条消息时才执行，输入框上方显示待建条，可随时取消；创建过程分步显示进度，失败可「重试」或「不使用工作树继续」。打开已有工作树时，若它已有独立工作区则直接进入该工作区。
- **一键检出 PR / MR 到隔离工作树**：从分支菜单工具栏、主仓库右键菜单，或宿主可选 Forge PR 卡片 / Diff 工具栏打开。通过原生 Git 直接拉取 `refs/pull/<id>/head`（GitHub / Gitea / Forgejo / Gitee）或 `refs/merge-requests/<id>/head`（GitLab）到独立分支 `github-pr-<id>` / `gitlab-mr-<id>` / `gitea-pr-<id>` / `gitee-pr-<id>`（支持自定义端口与常见 SSH 别名），不改动主仓库当前分支；零外部 CLI 依赖可用，宿主启用 `forge-bundle` 时自动增强候选列表筛选、键盘导航、多 Remote 切换、会话 PR 面板回绑及已在 PR 工作树内的一键同步更新（远端 force-push 且本地无提交时自动同步，存在本地提交时二次确认防误丢）。

<p align="center">
  <img src="docs/images/checkout-pr_zh.png" alt="检出 PR / MR 到工作树弹窗" width="100%" />
</p>
- **纳管官方工作树**（设置「管理官方创建的工作树」，默认关）：管理弹窗一并列出 `<repo>/.agents/worktrees` 下的官方工作树（「DSH 官方」分组），可打开与手动删除，但始终不参与自动清理。

> [!NOTE]
> - **不影响原生侧边栏**：工作树即普通注册工作区，工作区树会自动把各仓库内的新建工作树归到对应仓库之下（旧的集中存放工作树保持原位）。会话目录模式下不新增工作区；两种模式下的工作树会话行均会显示工作树角标。
> - 会话目录模式的待建状态只保存在 dsh 服务进程内存中：重启 dsh 或重载插件后待建条消失，需要重新选择。
> - **`git clean -xdff`（双 `-f`）** 会删掉仓库内的工作树目录（单 `-f` 会跳过嵌套仓库）；删后可通过 `git worktree prune` 恢复注册，但其中未提交的改动会丢失。
> - 某仓库的工作区全部注销后，其工作树不再出现在管理弹窗与自动清理中；重新注册该仓库任一目录即可找回。

---

## 权限与数据边界

`dsh-git-worktree` 坚持纯本地、纯人类可控的轻入口定位，严格收束权限与数据边界：

| 边界维度 | 明确承诺 |
| --- | --- |
| **纯人类操作** | 所有切分支、建树/删树、拉取、更新、冲突处置与推送均由你在 UI 中显式触发，绝不在后台未经确认静默改写仓库状态。 |
| **零 Agent token 开销** | **不注册任何 Agent 工具（tool）**、**不注入系统提示词或隐藏上下文**，不消耗任何模型 token（仅在你主动点击「发送到对话」或「交由 Agent 处理」时预填输入框）。 |
| **零 LLM 调用与 diff 外发** | 插件自身不调用任何 LLM 接口，绝不向任何外部模型服务上传源码、提交历史、分支名或 diff。 |
| **不读写凭据** | 不读取、不缓存、不代理用户的 Git 凭据、SSH 私钥或 Forge Token。远端操作直接复用本机 `git` 已配置的凭据助手与 SSH agent；可选 Forge 增强仅通过宿主已授权的 `ctx.forge` 服务通信。 |
| **纯 `argv` 数组执行 Git 防注入** | 所有 Git 子进程均通过 Node `execFile` / `spawn` 传纯参数数组（`argv`）执行，不经过 shell 拼接，杜绝命令注入。可选的全局 `postCreateCommand` 仅从用户自己的插件设置读取（绝不自动执行克隆仓库内的脚本文件），并带有 60 秒非阻塞超时警告。 |
| **路径 `realpath` 边界校验** | 工作树扫描、状态探测、删除与目录清理均先执行路径归一化与 `realpath` 校验，严格限定在目标仓库注册工作树及受管目录边界内，防止符号链接越界。 |
| **无遥测** | 零埋点、零使用统计上报、零第三方网络请求；除本地宿主路由以及你显式发起的 Git 远端同步/推送/PR 拉取外，不产生任何出站网络流量。 |

---

## 开发

```sh
pnpm install
pnpm build:all
pnpm test                # vitest
pnpm run check:compat    # 离线校验清单、peer、patch、locale 与决策记录
node scripts/smoke.mjs   # 基于构建产物的真实 git 冒烟
dsh plugin --profile web add link:D:/Code/dsh-worktree
```

重新构建并重启 `dsh web` 即可生效，客户端开发可在插件目录运行 `pnpm watch:client` 热重载。刻意不设 `prepare` 脚本——`lib/` 不入库，`pnpm publish` 时现场构建打进 tarball。

<details>
<summary>临时只挂 host 半边（仅当次启动生效，不动 profile）</summary>

在仓库旁创建 `cordis.yml` 指向构建出的 host 入口（Windows 需要 `file:///` 形式）：

```yml
- insert:
    - id: git-worktree
      name: 'file:///D:/Code/dsh-worktree/lib/index.js'
```

然后随补丁启动：

```sh
dsh web --patch <插件目录>/cordis.yml
```

此模式仅挂载 host 半边（`/plugin/git-worktree/*` 路由照常工作）；开发 UI 请使用上面的 `link:` 安装方式。

</details>

---

[dsh]: https://github.com/deepseek-ai/deepseek-harness
