# DR: 分支星标收藏置顶与远程分支右键删除

Status: implemented

## Problem

在高频使用分支菜单的日常工作流中，仍有两项源自 IDEA Git 分支面板的基础效率短板：

1. **常用基线分支查找路径长**：当仓库存在数十上百条本地、远程与工作树分支时，每次定位 `main`、`release/*` 或长期活跃特性分支都需要展开目录或搜索，缺少 IDEA 风格的星标收藏置顶区。
2. **远程分支清理需切回终端**：删除本地分支已支持安全 `-d` / 强制 `-D` 与撤回，但清理废弃的远程分支（如已合入但远端未自动删除的分支）仍无法在远程分支右键菜单中直接完成。

## Decision

在保持既有分支菜单单向交互语义与无破坏演进的前提下，补齐以下两项能力：

- **按仓库维度持久化的分支星标收藏（[src/client/favorite-branches.ts](../../../src/client/favorite-branches.ts)）**：
  - 使用 `localStorage`（键 `dsh-git-worktree:favorite-branches:v1`）按规范化 `repoRoot` 持久化有序收藏列表，并复用与 Windows 沙箱提示一致的模块级缓存 + 同步订阅模型，保证同窗口多个 `BranchMenu` 实例即时同步。
  - 统一以规范分支键存储（本地/工作树存本地分支名，远程存完整 `<remote>/<branch>`，避免单远程剥离显示前缀后在新增第二远程时失效）；本地分支重命名成功后自动迁移收藏键并保留原顺序，删除远程分支成功后自动清理对应收藏键。
  - [src/client/BranchMenu.tsx](../../../src/client/BranchMenu.tsx) 在存在匹配可见行的收藏时于列表顶部渲染可折叠 **「收藏」** 分组（平铺直达；远程项展示完整 `<remote>/<branch>` 名称以与本地项区分，同时保留原本地/远程目录树完整性）；行尾（`···` 左侧）平级渲染星标按钮（已收藏常显金色实心星标，未收藏仅悬停/选中时淡显空心星标，不侵占长分支名空间）；右键菜单工具组同步提供「收藏分支 / 取消收藏」。键盘导航收集可见行时按分支名首次出现去重，避免收藏项与树中同行触发 `indexOf` 回跳。
- **精确作用域的远程分支右键删除（[src/git.ts](../../../src/git.ts)、[src/routes.ts](../../../src/routes.ts)、[src/client/BranchChip.tsx](../../../src/client/BranchChip.tsx)）**：
  - 新增 `POST /plugin/git-worktree/remote-branch-delete`（`DeleteRemoteBranchBody` / `DeleteRemoteBranchResult`）。服务端先通过 `git remote` 列出已配置远程名，再按**最长前缀优先**拆分 `<remote>` 与 `<branch>`（兼容带 `/` 的远程名与多段分支名，拒绝空名、`-` 开头、未知远程与 `<remote>/HEAD`）。
  - 执行 `git push --delete -- <remote> refs/heads/<branch>`（`nonInteractive: true`）：显式限定 `refs/heads/` 命名空间，确保远端存在同名 tag 时绝不因引用歧义失败或误删 tag，同时由 Git 自动清理本地跟踪引用 `refs/remotes/<remote>/<branch>`。
  - 前端仅在主仓库写权限模式（`canCreate`）下的远程分支右键维护组沉底展示红字 `删除远程分支…`，点击后弹出带「远程」标签与不可撤销警示横幅的危险确认浮层；失败时复用 `classifyPushFailure` + `gitOutput` 映射认证失败、受保护分支/服务端钩子拒绝与远端已不存在等友好中文/英文提示。

## Alternatives considered

- **将收藏状态写入宿主 `settings` 或仓库 `.git/config`**：收藏属于纯浏览器端个人视图偏好，写入 `.git/config` 会污染仓库本地 Git 配置，写入 DSH profile 设置又会触发全插件重载；`localStorage` 按 `repoRoot` 维度零延迟持久化最轻量且跨会话生效。放弃。
- **直接按第一个 `/` 切分 `<remote>/<branch>` 并执行 `git push <remote> --delete <branch>`**：当用户配置了带 `/` 的远程名（如 `origin/mirror`）时首 `/` 切分会报错；且不带 `refs/heads/` 前缀会在远端存在同名 tag 时触发 `dst refspec matches more than one` 失败。改为最长远程名前缀匹配 + 显式 `refs/heads/<branch>`。放弃。
- **收藏分支从原本地/远程目录树中移出（仅在收藏组出现）**：会破坏用户对原有 `/` 目录树结构与分组计数的心智预期（与 IDEA 行为不符）；保留原树并仅在顶部置顶镜像直达，同时对键盘导航列表去重，体验更稳健。放弃。

## Consequences

- **所得**：常用分支可一键星标置顶直达，支持重命名自动跟随与多实例同步；废弃远程分支可在右键菜单中带二次确认安全删除且绝不误伤同名标签，补齐 IDEA 风格分支工作流的最后一环。
- **代价**：收藏数据存储在浏览器 `localStorage` 中，不跨设备或不同浏览器配置同步；在极少数禁用存储的隐私环境下自动退化为当前会话内存态。
