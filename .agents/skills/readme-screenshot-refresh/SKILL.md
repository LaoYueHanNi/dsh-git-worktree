---
name: readme-screenshot-refresh
description: >-
  当 dsh-git-worktree 新增界面功能或 UI 改版后，协同更新中英文 README、screenshots.json、决策记录，并通过仓库自带的单脚本批量采集工具（Kimi WebBridge + 确定性虚构仓库 demo-repo.mjs + 隔离 DSH_HOME web profile + DPR 2 CDP 裁切）快速生成并验收双语高清截图。
  触发: 更新README, 刷新截图, 重拍截图, 文档截图同步, README图片
---

# README 说明与双语脱敏截图刷新流程

面向 `dsh-git-worktree` 维护者的快速刷新流程：用 **1 条确定性脚本（全量 6 组 12 张中英文图约 45 秒，单组重拍约 15 秒）+ 1 轮并行读图验收** 取代多轮手工点击与真实仓库截屏。

核心原则：**真实 `dsh web` 渲染 + 确定性虚构仓库 `acme-shop` + 隔离 `DSH_HOME`（不碰 `~/.dsh`）+ DPR 2 CDP 要素裁切（零侧栏、零发光边）+ 逐张视觉验收**。

---

## 一、梳理增量变更（严禁凭记忆写文案）

1. 查询上次刷新截图至今的变更范围：
   ```sh
   git log <上次截图commit>..HEAD --stat
   ```
2. 核对一手来源：`CHANGELOG.md`、`docs/decisions/implemented/*.md`、`src/client/locales.ts` 与改版组件。
3. 明确本轮需要刷新的截图范围（当前全量 6 组双语共 12 张，支持 `--only` 局部重拍）：
   - `commit-graph`（分支树全展开 + 原位提交图谱 + 跟踪标记）
   - `branch-menu`（分支行右键菜单 + 后台提交图谱）
   - `push-dialog`（紧凑推送预览窗）
   - `worktree-group`（分支选择器与 Worktrees 分组）
   - `checkout-pr`（检出 PR / MR 到工作树弹窗）
   - `worktree-manager`（跨仓库管理工作树弹窗）

---

## 二、一键批量采集双语高清截图

### 前置条件
- 本机浏览器已连接 Kimi WebBridge 扩展（`http://127.0.0.1:10086`）；
- 本机已安装 `dsh`（直接复用 `web` profile，无需创建自定义 profile）；
- **Windows 保活注意**：在 Windows 下运行 `kimi-webbridge.exe start` 时，普通短命命令退出后 Job Object 会随带关闭刚启动的守护进程。自动化场景需先用常驻守护任务拉起扩展服务保持 `127.0.0.1:10086` 在线，全部采图完成后再结束守护任务。

### 执行采集脚本（1 轮出图）

```sh
# 全量刷新：构建插件 + 生成虚构仓库 + 隔离 DSH_HOME 启动 dsh web + 采集 6 组 12 张中英文高清图
node scripts/capture-readme-shots.mjs

# 跳过构建，仅重拍指定镜头与语言（约 15 秒）
node scripts/capture-readme-shots.mjs --no-build --only commit-graph,push-dialog --lang zh

# 复用已启动的 dsh web 实例（避免写入仓库任何文件）
node scripts/capture-readme-shots.mjs --url "http://127.0.0.1:3190/?token=<TOKEN>"
```

### 脚本内置保障（无需手工重复）
- **确定性虚构仓库（`scripts/demo-repo.mjs`）**：在 `/tmp/dsh-gwt-demo/acme-shop`（含本地 bare `origin.git`）生成虚构作者（Mira Chen / Leo Alvarez / Sana Okafor）、固定提交时间、`feature/` 与 `release/` 分支层级、合并提交、`↗1` / `↙1` / 裸 `↗` 三类跟踪标记以及 1 个预置 linked worktree（`feature/search-suggest`），杜绝真实仓库名、作者与路径泄露。
- **隔离 `DSH_HOME`（不碰真实 `~/.dsh`）**：默认在 `/tmp/dsh-gwt-shots-home` 初始化独立 `web` profile 并以 `link:` 安装当前仓库，每次启动清空临时 `storages/` 与 `sessions/`，并叠加页内目录选择器 overlay 使浏览器可按路径打开 `acme-shop`。
- **Retina 2x CDP 要素裁切**：锁定 `1560x1180`、`DPR 2` 视口，隐藏 `#kimi-webbridge-agent-visuals` 后按元素包围盒调用 `Page.captureScreenshot`（严禁裁入左侧边栏）。若首次展开提交图谱时浮层顶部超出视口，脚本自动重开一次完成锚定。
- **自动现场还原**：采集完毕恢复 `Emulation`、关闭临时工作页签并终止脚本拉起的 `dsh web` 子进程。

> **扩展新镜头**：新增独立视图或弹窗时，优先在 `scripts/demo-repo.mjs` 补充对应 git 状态，并在 `scripts/capture-readme-shots.mjs` 的 `SHOTS` 表注册镜头，切勿退回多轮 Agent 手工点击或图片后裁剪。

---

## 三、逐张视觉验收（1 轮并行读图）

用 `read_file` **一次性并行读取** 本轮更新的全部 PNG，逐项核对：
- **零隐私泄露**：无真实仓库名、真实作者/邮箱、真实用户路径、无左侧边栏露出。
- **清晰度与构图**：Retina 2x 文字锐利无模糊；无顶部或右缘裁切截断（尤其 `commit-graph` 顶部标题与作者筛选栏完整可见）；无扩展发光边框。
- **双语严格对称**：中文图与英文图对应同一状态、同一提交图与同一工作树行。

如某张图构图异常，修复脚本后使用 `--no-build --only <name> --lang <lang>` 单独重拍并复验即可。

---

## 四、同步双语文档、清单与决策记录

1. **双语对齐**：同步更新 `README.md`（使用 `<shot>.png`）与 `README.zh.md`（使用 `<shot>_zh.png`）。
2. **市场截图清单**：如新增或调整核心 showcase 图，同步更新根目录 `screenshots.json`。
3. **决策记录与校验**：非平凡文档或截图/工具链变更，须在 `docs/decisions/implemented/` 新增或更新决策记录并执行：
   ```sh
   node docs/decisions/check.mjs
   git diff --check
   git status -s
   ```
4. **红线约束**：
   - 除非用户主动声明，**禁止修改 `package.json` 版本号**；
   - **严禁将带 `?token=` 的 URL 或本机真实路径写入仓库文件或提交信息**；
   - 是否自动提交及提交风格遵循仓库 `AGENTS.md` 与用户个人提交规范；未获明确批准前先总结变更等待确认。
