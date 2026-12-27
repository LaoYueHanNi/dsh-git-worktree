# DR: 兼容门禁脚本、CI 流水线与 Release 预构建包资产

Status: implemented

## Problem

随着本插件同时兼容多代 DSH 宿主（`0.2.x`、`0.3.x`、`0.4.0-alpha`）并持续迭代，工程与分发层面暴露出三类隐性风险：

1. **多处清单与兼容契约易静默漂移**：`package.json` 的 `engines.dsh` 与 `peerDependencies`（`@deepseek-ai/dsh-host-webserver` / `@deepseek-ai/dsh-settings`）版本范围需保持一致；`dsh.bundle.patch` 指向的 `cordis.patch.yml` 若包名失配会导致自动挂载失效；`dsh.client.inject` 漏项或残留会破坏客户端加载序；`locale/en.json` 作为宿主扫描锚点若缺失或与 `locale/zh.json` 键集不对称会导致界面文本静默失效。此前缺乏统一离线门禁自动校验这些契约。
2. **缺少主干与 PR 的持续集成质量门**：此前 `.github/workflows/` 仅有 `require-issue.yml` 与打 tag 才触发的 `publish.yml`，日常 push 到 `main` 与 PR 缺少自动化的类型检查、单测、全量构建、兼容门禁、真实 Git 冒烟与决策记录校验。
3. **仅依赖 npm registry 分发的可用性盲区**：用户在新版本发布初期可能遇到 `pnpm minimumReleaseAge` 冷却拦截、npm 镜像站同步延迟或受限网络环境，无法立即通过 `dsh plugin add @laoyuehanni/dsh-git-worktree` 安装；若从 GitHub 源码直装又需要本地编译且可能触发依赖构建授权。

## Decision

建立离线兼容门禁、标准 CI 工作流与 GitHub Release 预构建分发包三位一体的工程保障：

1. **离线兼容门禁脚本（[scripts/check-compat.mjs](../../../scripts/check-compat.mjs)）**：
   - 纯 Node 零外部网络依赖、可完全离线运行，在 [package.json](../../../package.json) 中注册为 `pnpm run check:compat`（配合 [tests/check-compat.spec.ts](../../../tests/check-compat.spec.ts) 锁定全部拦截路径）；
   - 自动校验五类契约：
     1. `engines.dsh` 与 `peerDependencies` 兼容范围一致性（两项宿主核心 peer 范围一致、最低基线与 `engines.dsh` 对齐、多段 `||` 分支合法且单调、无 `@deepseek-ai/*` 误放 `dependencies`、所有 peer 均有 `devDependencies` 镜像、关键 `exports` 与 `files` 白名单含 `!lib/**/*.map`）；
     2. `dsh.bundle.patch` 指向的 `cordis.patch.yml` 存在、在 `files` 白名单内，且 `insert` 条目 `name` 与 `package.json` `name` 一致、具备有效 `id`；
     3. `dsh.client.platform` 与 `dsh.client.inject` 非空、无重复、必需客户端宿主包齐全，均存在 `devDependencies` 镜像且在 `src/client/index.ts` 中被实际引用；
     4. `locale/en.json` 与 `locale/zh.json` 同时存在、递归扁平化后的键集完全对称且叶子值均为非空字符串，`meta.detail` 指向的文件存在且进入 `files` 白名单；
     5. 调用 [docs/decisions/check.mjs](../check.mjs) 复核全部决策记录一致性。
2. **独立持续集成工作流（[.github/workflows/ci.yml](../../../.github/workflows/ci.yml)）**：
   - 对 `main` 的 `push` 与 `pull_request` 触发，最小权限 `contents: read`；
   - 固定使用 Node 22 与 `packageManager` 声明的 pnpm 版本，依次执行 `pnpm run typecheck`、`pnpm test`、`pnpm run build:all`、`pnpm run check:compat`、`node scripts/smoke.mjs`、`node docs/decisions/check.mjs`。
3. **GitHub Release 附带预构建 `.tgz` 与 `SHA256SUMS`（[.github/workflows/publish.yml](../../../.github/workflows/publish.yml)）**：
   - 在 [tag 触发的 npm 发布流水线](./2026-10-26-tag-triggered-npm-publish.md) 的 `npm publish`（内置 `prepublishOnly`：typecheck → test → build:all，继续走 [OIDC Trusted Publishing](./2026-10-26-npm-trusted-publishing-oidc.md)）成功后，复用同一批新鲜构建产物，在独立临时目录执行 `pnpm pack --pack-destination` 生成预构建 `.tgz`，并在该目录生成相对文件名格式的 `SHA256SUMS`（`sha256sum`）；
   - 在创建或更新 GitHub Release 步骤末尾通过 `gh release upload --clobber` 一并上传 `.tgz` 与 `SHA256SUMS`（支持幂等重跑），保持现有 `scripts/release-notes.mjs` 提取 `CHANGELOG.md` 与降级 `--generate-notes` 逻辑不变。
4. **文档信任背书与安装路径同步**：
   - 在 [README.md](../../../README.md) 与 [README.zh.md](../../../README.zh.md) 中新增「Permissions & Data Boundaries / 权限与数据边界」章节并补充桌面端 GUI（设置 → 插件）与 GitHub Release 预构建 `.tgz`（含 `SHA256SUMS` 校验）安装说明，[docs/DETAIL.md](../../../docs/DETAIL.md) 与 [docs/DETAIL.zh.md](../../../docs/DETAIL.zh.md) 保持简洁同步。

## Alternatives considered

- **仅依赖 npm registry 分发，不在 GitHub Release 附带 `.tgz`** —— 无法绕过 `pnpm minimumReleaseAge` 冷却限制或国内 npm 镜像同步延迟，受限网络用户也没有官方预构建离线包可用；同时缺少独立的 `SHA256SUMS` 供离线验签。输在分发韧性。
- **上传 `.tgz` 但不附带 `SHA256SUMS`** —— 用户下载离线包后缺少一等校验依据，难以满足安全审计与可重复验证需求；`sha256sum` 在 ubuntu runner 上零成本、零依赖。输在完整性可验证性。
- **在 `scripts/check-compat.mjs` 中引入第三方 YAML / semver 解析库或在线查询 npm registry** —— 增加额外开发依赖且破坏离线可运行性；本仓库的 `cordis.patch.yml` 结构与 `peerDependencies` 范围语法高度受控，纯 Node 零依赖解析更稳定、可在任意隔离环境秒级完成。输在离线可靠性与维护成本。
- **把兼容校验塞进 `scripts/smoke.mjs` 或只靠 `publish.yml` 拦截** —— `smoke.mjs` 聚焦构建产物的真实 Git 行为，混合清单契约校验会模糊职责且依赖先跑构建；只放 `publish.yml` 则在发版打 tag 时才暴露问题，反馈太晚。输在职责清晰度与反馈速度。

## Consequences

- **所得**：清单/兼容范围/补丁/词典/决策记录五类契约由机器在本地与 CI 自动守门；每个 PR 与主干提交都有完整可复现的验证流水线；每次发版在保留 npm OIDC provenance 的同时，自动产出可校验的 GitHub Release 预构建 `.tgz` 与 `SHA256SUMS`，彻底打通离线与避开冷却期的安装路径。
- **代价**：新增一份门禁脚本、CI workflow 与门禁单测需随 `package.json` 关键字段结构演进同步维护（例如在 [废弃 DSH 0.2.x 运行时支持并升级至 DSH 0.4.0-rc.1 基线](./2026-12-27-drop-dsh-0-2-and-upgrade-0-4-rc-1.md) 抬升 `engines.dsh` 时同步收紧了 `peerDependencies` 并追加了最低版本下限校验）；`publish.yml` 增加一次 `pnpm pack` 与 Release 资产上传步骤（耗时数秒）。
