# DR: 同仓独立构建 GitHub Pages 宣传站与双语实机画廊

Status: implemented

## Problem

插件已具备完整的宣传片脚本、痛点叙事与 `docs/images/` 下的 7 组中英双语 2x 实机截图，但缺少可直接对外传播的交互式宣传落地页与独立实机展示页。若把网站塞进根目录 `package.json` 依赖或另行复制截图副本，既会污染插件本体的开发依赖与发包结构，也会导致后续刷新截图时 README 与官网脱节。

## Decision

在仓库内新增完全独立的 `website/` 子工程，并通过独立 GitHub Actions 工作流 `.github/workflows/pages.yml` 自动部署至 GitHub Pages：

1. **依赖与发包隔离**：`website/` 自带独立的 `package.json`、`pnpm-workspace.yaml` 与 `pnpm-lock.yaml`，不接入根目录的依赖树，也不在根 `package.json` 的 `files` 白名单内，插件本体构建、测试与 npm 发包均不受影响。
2. **多页静态输出（MPA）**：Vite 配置 `index.html`（宣传首页）、`showcase/index.html`（独立实机展示页）与 `changelog/index.html`（更新日志页）三入口，默认以 `SITE_BASE=/dsh-git-worktree/` 构建静态产物，确保在 GitHub Pages 子路径下直接刷新或分享 `/showcase/`、`/changelog/` 链接不出现 404。
3. **元数据、变更日志、截图与图标单源事实（SSOT）**：`website/vite.config.ts` 在构建时直接读取根目录 `package.json` 注入插件包名、版本号（`version`）与宿主兼容要求（`engines.dsh`），并通过虚拟模块 `virtual:changelog` 解析根目录 `CHANGELOG.md`（首页展示最新版本动态，`/changelog/` 呈现完整历史时间轴与搜索）；同时通过自定义 Vite 插件 `repoAssetsPlugin` 在开发/预览时回源根目录 `docs/images/*` 与 `icon.svg`，生产构建时复制到 `website/dist/`，仓库不存放第二份副本。
4. **双语与媒体配置集中管理**：全站支持简体中文 / 英文即时切换并同步切换实机截图；B 站宣传片地址集中收敛在 `website/src/config/site.ts` 的 `SITE_META.bilibiliVideoUrl`，采用纯外链跳转卡片（不嵌入第三方视频 `<iframe>`），首页 Hero、宣传片区块、实机页顶部横条与页脚统一透出直达入口。
5. **随正式版本 tag 同步部署**：`.github/workflows/pages.yml` 与 `publish.yml` 保持一致，仅在推送正式版本 tag（`v*`、`[0-9]*`，排除 `*-*` 预发布 tag）时自动构建发布，日常推送 `main` 不再触发 Pages 重建；同时保留 `workflow_dispatch` 供单独修改网站内容时手动发布，并在 GitHub `github-pages` 环境中同步放行 `v*` / `[0-9]*` 标签部署策略。

## Alternatives considered

- **在根目录直接安装 Vite 与网站依赖**：会膨胀根 `pnpm-lock.yaml` 与 CI 安装耗时，且容易与宿主 `@deepseek-ai/*` 依赖及 tsdown 打包边界耦合，放弃。
- **使用 Astro 或文档站框架（VitePress / Docusaurus）**：适合以 Markdown 文档为主的站点，但宣传首页核心诉求是复刻宣传片风格的自定义状态机演示动画（主干踩踏、原位提交图谱微交互、关注度排序与 8 秒撤回），React + Vite 实现最直接、包体更可控，放弃。
- **另建独立仓库托管宣传站**：无法直接复用 `docs/images/` 单源截图，每次运行 `scripts/capture-readme-shots.mjs` 刷新截图后还需要跨仓库人工搬运，维护成本过高，放弃。
- **单页应用（SPA）加客户端路由**：在 GitHub Pages 上需要额外的 `404.html` 重定向 hack 且对直链分享不够干净，两页 MPA 结构更简单可靠，放弃。

## Consequences

- **所得**：宣传站与插件本体同仓演进但依赖完全隔离；运行截图采集脚本更新 `docs/images/` 并推送后，GitHub Pages 实机页自动同步最新双语截图；首页痛点动画与实机灯箱均零额外外部服务依赖。
- **代价**：仓库新增一份独立锁文件 `website/pnpm-lock.yaml` 需要随网站依赖变更同步提交；首次上线前需在 GitHub 仓库 `Settings → Pages` 中将构建来源设为 `GitHub Actions`。
