export type Lang = 'zh' | 'en'

export const SITE_META = {
  pluginName: 'dsh-git-worktree',
  packageName: __PLUGIN_PACKAGE__,
  version: __PLUGIN_VERSION__,
  dshRequirement: `DSH ${__PLUGIN_DSH_ENGINE__}`,
  repoUrl: 'https://github.com/LaoYueHanNi/dsh-git-worktree',
  releasesUrl: 'https://github.com/LaoYueHanNi/dsh-git-worktree/releases',
  changelogUrl: 'https://github.com/LaoYueHanNi/dsh-git-worktree/blob/main/CHANGELOG.md',
  npmUrl: 'https://www.npmjs.com/package/@laoyuehanni/dsh-git-worktree',
  dshUrl: 'https://github.com/deepseek-ai/deepseek-harness',
  installCommand: 'dsh plugin --profile web add @laoyuehanni/dsh-git-worktree',
  /**
   * B 站宣传片链接
   */
  bilibiliVideoUrl: 'https://www.bilibili.com/video/BV1usSEzkEjf/',
} as const

export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL
  const cleanBase = base.endsWith('/') ? base : `${base}/`
  return `${cleanBase}${relativePath.replace(/^\/+/, '')}`
}

export function pageUrl(path: '' | 'showcase/' | 'changelog/'): string {
  const base = import.meta.env.BASE_URL
  const cleanBase = base.endsWith('/') ? base : `${base}/`
  return `${cleanBase}${path}`
}

export type ShowcaseCategory = 'all' | 'overview' | 'branch-graph' | 'isolation-pr' | 'push-manager'

export interface ShowcaseItem {
  id: string
  index: string
  category: Exclude<ShowcaseCategory, 'all'>
  featured?: boolean
  resolution: string
  files: {
    zh: string
    en: string
  }
  title: Record<Lang, string>
  subtitle: Record<Lang, string>
  painSolved: Record<Lang, string>
  highlights: Record<Lang, string[]>
}

export const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: 'hero',
    index: '01',
    category: 'overview',
    featured: true,
    resolution: '2720 × 1530 · 2x',
    files: {
      zh: 'screenshots/hero_zh.jpeg',
      en: 'screenshots/hero.jpeg',
    },
    title: {
      zh: '全景能力一览 · 直接嵌在 DSH 输入框旁',
      en: 'Full Overview · Built Right Next to the DSH Composer',
    },
    subtitle: {
      zh: '从 IDEA 风格分支树、原位提交图谱，到 Worktree 隔离、安全推送与跨仓库管理，完整 Git 工作流无需离开对话页面。',
      en: 'IDEA-style branch picker, in-place commit graph, one-click worktree isolation, safe push preview, and cross-repo cleanup — all without leaving chat.',
    },
    painSolved: {
      zh: '一站消除三大痛点',
      en: 'Eliminates all 3 bottlenecks',
    },
    highlights: {
      zh: ['零 Agent Token 消耗', '不切 IDE / 终端', '主仓库始终保持干净'],
      en: ['Zero Agent token overhead', 'Stay inside DSH', 'Main checkout stays clean'],
    },
  },
  {
    id: 'commit-graph',
    index: '02',
    category: 'branch-graph',
    resolution: '2000 × 1472 · 2x',
    files: {
      zh: 'screenshots/commit-graph_zh.png',
      en: 'screenshots/commit-graph.png',
    },
    title: {
      zh: '原位提交图谱（IDEA Git Log 风格）',
      en: 'In-Place Commit Graph (IDEA Git Log Style)',
    },
    subtitle: {
      zh: '点击左侧图谱按钮即可原位展开，无需检出即可查看单分支或「全部分支」合并拓扑、彩色 HEAD / 分支 / Tag 胶囊徽标，支持全历史搜索与右键 Cherry-Pick / 建树 / 发送到对话。',
      en: 'Expand right inside the branch popup to inspect single-branch or All-branches merge topology with colored ref pills, server-side full-history search, and right-click Git actions.',
    },
    painSolved: {
      zh: '解决痛点 02 · 反复横跳',
      en: 'Solves Pain 02 · Context Switching',
    },
    highlights: {
      zh: ['单分支 / 全部分支拓扑切换', '服务端全历史检索与作者筛选', '右键 Cherry-Pick / 建树 / 发给对话'],
      en: ['Single & All-branches topology', 'Server-side search & author filter', 'Right-click Cherry-Pick / Send to chat'],
    },
  },
  {
    id: 'branch-menu',
    index: '03',
    category: 'branch-graph',
    resolution: '2000 × 1472 · 2x',
    files: {
      zh: 'screenshots/branch-menu_zh.png',
      en: 'screenshots/branch-menu.png',
    },
    title: {
      zh: '分支行右键全动作与原位弹层',
      en: 'Semantic Row Context Menu & In-Place Flyouts',
    },
    subtitle: {
      zh: '按语义分组的右键菜单覆盖检出、新建分支、合并/变基、创建工作树、更新、推送、收藏、重命名与安全删除；子表单在浮层原地展开，支持键盘方向键全程操控。',
      en: 'Grouped context actions for checkout, new branch, merge/rebase, worktree creation, update, push, favorites, rename, and safe delete — with in-place validated flyouts and full keyboard support.',
    },
    painSolved: {
      zh: '解决痛点 02 · 反复横跳',
      en: 'Solves Pain 02 · Context Switching',
    },
    highlights: {
      zh: ['按 / 折叠文件夹与星标置顶', '冲突自动衔接 Smart Checkout 与 Agent 交接', '删除分支附 8 秒 Undo 撤回'],
      en: ['Collapsible / folders & starred pins', 'Smart Checkout & Agent conflict handoff', '8-second Undo toast after branch delete'],
    },
  },
  {
    id: 'worktree-group',
    index: '04',
    category: 'isolation-pr',
    resolution: '1782 × 1129 · 2x',
    files: {
      zh: 'screenshots/worktree-group_zh.png',
      en: 'screenshots/worktree-group.png',
    },
    title: {
      zh: 'Worktree 快速直达分组与彩色追踪标记',
      en: 'Worktrees Quick-Hop Group & Colored Tracking Marks',
    },
    subtitle: {
      zh: '在主仓库空白会话中直接列出所有活跃 Worktree（附运行态指示绿点），一键跳转对应独立目录；行内以绿色 ↗N / 蓝色 ↙N 直观展示领先与落后状态。',
      en: 'Lists every active worktree right inside the branch menu with live running indicators and one-click hop, alongside green ↗N / blue ↙N upstream divergence marks.',
    },
    painSolved: {
      zh: '解决痛点 01 · 主干踩踏',
      en: 'Solves Pain 01 · Main Checkout Collisions',
    },
    highlights: {
      zh: ['隔离至 <repo>/.dsh/gitworktree/', '支持带入草稿与未提交改动', '实时运行态指示与一键跳转'],
      en: ['Isolated under <repo>/.dsh/gitworktree/', 'Carries composer draft & uncommitted diff', 'Running indicators & instant jump'],
    },
  },
  {
    id: 'checkout-pr',
    index: '05',
    category: 'isolation-pr',
    resolution: '1454 × 645 · 2x',
    files: {
      zh: 'screenshots/checkout-pr_zh.png',
      en: 'screenshots/checkout-pr.png',
    },
    title: {
      zh: '零 CLI 一键检出 PR / MR 到隔离工作树',
      en: 'Zero-CLI PR / MR Checkout to Isolated Worktree',
    },
    subtitle: {
      zh: '无需安装 gh/glab CLI，直接将 GitHub、GitLab、Gitea、Forgejo 与 Gitee 的 PR/MR（含外部 Fork PR）拉取至独立工作树评审，主干代码纹丝不动。',
      en: 'Fetches GitHub, GitLab, Gitea, Forgejo, and Gitee PRs/MRs (including fork PRs) directly into an isolated worktree with zero external CLI dependencies — keeping main untouched.',
    },
    painSolved: {
      zh: '解决痛点 01 · 主干踩踏',
      en: 'Solves Pain 01 · Main Checkout Collisions',
    },
    highlights: {
      zh: ['支持 5 大 Git 托管平台与外部 Fork', '不切换主分支、不打断正在跑的 Agent', '可选配合 forge-bundle 候选列表与一键同步'],
      en: ['5 Git forges & external fork PRs', 'Zero disruption to running main sessions', 'Optional forge-bundle candidates & 1-click sync'],
    },
  },
  {
    id: 'push-dialog',
    index: '06',
    category: 'push-manager',
    resolution: '1102 × 799 · 2x',
    files: {
      zh: 'screenshots/push-dialog_zh.png',
      en: 'screenshots/push-dialog.png',
    },
    title: {
      zh: '独立推送预览窗与显式安全强推',
      en: 'Compact Push Review Dialog & Explicit Force-with-Lease',
    },
    subtitle: {
      zh: '推送前预览所有即将发出的本地提交，无需切换检出即可推送任意本地分支或 Worktree；支持 Tag 策略选择、目标分支改写与显式 --force-with-lease 保护。',
      en: 'Preview outgoing commits before pushing any local or worktree branch without switching checkouts; supports tag options, target editing, and explicit --force-with-lease.',
    },
    painSolved: {
      zh: '解决痛点 03 · 收尾失控',
      en: 'Solves Pain 03 · Cleanup & Delivery Chaos',
    },
    highlights: {
      zh: ['推送前完整提交清单预览', 'Tag 选项（全部 / 跟随提交）', '后台悬浮进度卡，切会话不中断'],
      en: ['Full outgoing commit preview', 'Tag options (All / Follow commits)', 'Non-blocking floating progress card'],
    },
  },
  {
    id: 'worktree-manager',
    index: '07',
    category: 'push-manager',
    resolution: '1674 × 847 · 2x',
    files: {
      zh: 'screenshots/worktree-manager_zh.png',
      en: 'screenshots/worktree-manager.png',
    },
    title: {
      zh: '跨仓库工作树管理器与一键批量回收',
      en: 'Cross-Repo Worktree Manager & One-Click Merged Cleanup',
    },
    subtitle: {
      zh: '在「设置 → 插件」中按仓库分组鸟瞰所有工作树，自动按关注度排序（冲突 → 未提交 → 未推送 → 已合并），支持状态筛选与顶部一键批量「清理已合并」。',
      en: 'Inspect every worktree grouped by repository with attention-first sorting (conflicts → dirty → ahead → merged), status filters, and one-click batch Clean up merged.',
    },
    painSolved: {
      zh: '解决痛点 03 · 收尾失控',
      en: 'Solves Pain 03 · Cleanup & Delivery Chaos',
    },
    highlights: {
      zh: ['自动识别绿色「已合并」工作树', '支持 --ff-only / --no-ff / --squash 合并并清理', '级联删除分支支持 8 秒 Undo 恢复'],
      en: ['Auto-detects green Merged worktrees', '--ff-only / --no-ff / --squash merge & cleanup', 'Cascade branch delete with 8s Undo'],
    },
  },
]

export const VIDEO_CHAPTERS = [
  { time: '0:00', code: 'S0', zh: '片头钩子 · 让 AI 并行写代码，主仓库却总打架？', en: 'Hook · Running AI in parallel without main-repo collisions' },
  { time: '0:04', code: 'S1', zh: '为什么做 · 3 大日常痛点直击与定位收束', en: 'Why We Built This · 3 developer pain points' },
  { time: '0:13', code: '01', zh: '实录一镜 · IDEA 风格分支树与原位提交图谱', en: 'Take 1 · IDEA branch tree & in-place commit graph' },
  { time: '0:28', code: '02', zh: '实录一镜 · 一键 Worktree 隔离与零 CLI 检出 PR/MR', en: 'Take 2 · One-click worktree isolation & PR/MR checkout' },
  { time: '0:43', code: '03', zh: '实录一镜 · 安全推送预览与跨仓库一键清理闭环', en: 'Take 3 · Safe push review & one-click merged cleanup' },
  { time: '0:55', code: 'S4', zh: '终端一行命令安装 + MIT 开源收尾', en: 'One-line CLI install & MIT open-source outro' },
] as const
