# DR: README 截图改用确定性虚构仓库、隔离 DSH_HOME 与单脚本双语采集

Status: implemented

## Problem

README 仅有两张早期截图（分支菜单），未覆盖提交图谱、推送预览窗、工作树分组、工作树管理器、检出 PR 弹窗等已发布功能；此前截图来自开发者真实仓库或 1024px 低分辨率浏览截屏，存在真实仓库隐私风险、清晰度不足、中文 README 缺少中文界面图以及无法一键重拍的问题。

## Decision

1. **确定性虚构仓库（`scripts/demo-repo.mjs`）**：在临时目录生成固定内容的虚构仓库 `acme-shop`（虚构作者 Mira Chen / Leo Alvarez / Sana Okafor、固定提交时间、`feature/` 与 `release/` 分支层级、合并提交、`v1.4.0` 附注标签、`↗1` / `↙1` / 裸 `↗` 三类上游标记、未合并与已合并两类 linked worktree）及本地 bare `origin.git`，并兼容 Windows 空设备与路径解析。
2. **隔离 `DSH_HOME`（复用 `web` profile）**：`scripts/capture-readme-shots.mjs` 使用独立的 `DSH_HOME`（默认 `/tmp/dsh-gwt-shots-home`），直接对标准 `web` profile 执行 `link:` 安装并叠加页内目录选择器 overlay，不接触开发者真实的 `~/.dsh`；在 Windows 下通过 `.cmd` 与进程树终止确保隔离启动与清理。
3. **单脚本 DPR 2 双语采集**：通过 Kimi WebBridge（支持 `--webbridge` / `KIMI_WEBBRIDGE_URL` 选择 Edge 或 Chrome 端口）驱动真实 `dsh web`（`1560×1180`、`DPR 2` 视口），自动完成引导弹窗关闭、工作区添加、预置分支星标收藏、中英文切换、各界面要素裁切（隐藏扩展视觉边框，零侧栏），一次生成 6 组共 12 张高清图（`<shot>.png` 与 `<shot>_zh.png`），支持 `--only`、`--lang`、`--no-build` 局部重拍。
4. **文档与经验固化**：`README.md` 与 `README.zh.md` 分别引用对应语言的 6 张截图，旧 `gitworktree*.png` 删除，`screenshots.json` 更新为 hero 与核心图；整套流程固化为项目 skill `.agents/skills/readme-screenshot-refresh/SKILL.md`。

## Alternatives considered

- **沿用真实仓库或浏览器代理手工截屏** —— 输在隐私、分辨率（1024px 偏糊）与可复现性。
- **使用自定义 `shots` profile** —— 输在额外维护：直接使用标准 `web` profile 即可，依赖隔离由独立的 `DSH_HOME` 保证。

## Consequences

- 代价：依赖本机浏览器扩展 Kimi WebBridge 在线；仓库新增 `scripts/demo-repo.mjs`、`scripts/capture-readme-shots.mjs` 与项目 skill 需随大改版同步。
- 换来：一条命令约 45 秒出齐 12 张 Retina 2x 中英文高清无隐私截图，中文 README 全面使用中文界面图。
