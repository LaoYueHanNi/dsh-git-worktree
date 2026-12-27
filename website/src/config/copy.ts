import type { Lang } from './site'

type L = Record<Lang, string>

export const PAGE_TITLES = {
  home: {
    zh: 'dsh-git-worktree · 让 AI 并行写代码，主仓库永远干净',
    en: 'dsh-git-worktree · Parallel AI coding without main-repo collisions',
  } satisfies L,
  showcase: {
    zh: '实机展示 · dsh-git-worktree',
    en: 'Showcase · dsh-git-worktree',
  } satisfies L,
  changelog: {
    zh: '更新日志 · dsh-git-worktree',
    en: 'Changelog · dsh-git-worktree',
  } satisfies L,
}

export const NAV = {
  pains: { zh: '痛点', en: 'Pain Points' },
  video: { zh: '宣传片', en: 'Video' },
  trust: { zh: '安全边界', en: 'Boundaries' },
  install: { zh: '安装', en: 'Install' },
  showcase: { zh: '实机展示', en: 'Showcase' },
  changelog: { zh: '更新日志', en: 'Changelog' },
  home: { zh: '首页', en: 'Home' },
} satisfies Record<string, L>

export const HERO = {
  eyebrow: { zh: 'DeepSeek Harness 插件 · MIT 开源', en: 'DeepSeek Harness Plugin · MIT Open Source' },
  line1: { zh: '让 AI 并行写代码，', en: 'Run AI agents in parallel,' },
  line2: { zh: '主仓库却总打架？', en: 'without wrecking your main repo.' },
  desc: {
    zh: '把 IDEA 级分支树、原位提交图谱与 Worktree 隔离闭环，直接嵌进 DSH 输入框旁。不离聊天页，主仓库永远干净。',
    en: 'An IDEA-grade branch picker, in-place commit graph and full worktree lifecycle — embedded right next to the DSH composer. Never leave chat, keep main clean.',
  },
  ctaShowcase: { zh: '看实机截图', en: 'See it in action' },
  ctaGithub: { zh: 'GitHub 源码', en: 'View on GitHub' },
  stats: [
    { value: '0', label: { zh: 'Agent Token 消耗', en: 'Agent tokens used' } },
    { value: '5', label: { zh: '大 Git 托管平台 PR/MR', en: 'Git forges for PR/MR' } },
    { value: '1', label: { zh: '行命令完成安装', en: 'command to install' } },
  ],
} satisfies Record<string, unknown>

export const PAIN_HEADER = {
  eyebrow: { zh: 'WHY WE BUILT THIS', en: 'WHY WE BUILT THIS' },
  title: { zh: '日常用 DSH 写代码，最卡手的 3 件事', en: 'The 3 things that slow you down when coding with DSH' },
  desc: {
    zh: '每个痛点右侧都是一段可交互的演示动画 —— 先看「没装插件」有多痛，再看插件如何一键化解。',
    en: 'Each pain point comes with an interactive demo — feel the friction first, then watch the plugin dissolve it.',
  },
}

export interface PainCopy {
  index: string
  tag: L
  title: L
  desc: L
  symptoms: L[]
  solutionTitle: L
  solutions: L[]
  accent: string
  solveAccent: string
}

export const PAINS: PainCopy[] = [
  {
    index: '01',
    tag: { zh: '主干踩踏', en: 'Main Collisions' },
    title: { zh: '并行改代码总打架', en: 'Parallel work keeps colliding' },
    desc: {
      zh: 'AI 正在主目录跑需求，这时要修个热修或审个 PR：切分支报错、git stash 易丢现场，手敲 git worktree 又要自己建目录、配环境、记路径。',
      en: 'An agent is busy in the main checkout when a hotfix or PR review lands: checkout fails, git stash loses context, and hand-rolled git worktree means juggling folders, setup and paths.',
    },
    symptoms: [
      { zh: 'git stash 易丢现场', en: 'git stash loses context' },
      { zh: '切分支被未提交改动拦截', en: 'Checkout blocked by dirty tree' },
      { zh: '手动建树配环境繁琐', en: 'Manual worktree setup is tedious' },
    ],
    solutionTitle: { zh: '一键 Worktree 隔离', en: 'One-click worktree isolation' },
    solutions: [
      { zh: '右键分支即建树，自动落进 <repo>/.dsh/gitworktree/', en: 'Right-click a branch → isolated under <repo>/.dsh/gitworktree/' },
      { zh: '可带入输入框草稿与未提交改动，主干不被改动', en: 'Carries composer draft & uncommitted diff, main untouched' },
      { zh: '零 CLI 依赖检出 GitHub / GitLab / Gitea / Gitee PR', en: 'Zero-CLI PR/MR checkout from GitHub / GitLab / Gitea / Gitee' },
    ],
    accent: '#fb7185',
    solveAccent: '#2dd4bf',
  },
  {
    index: '02',
    tag: { zh: '反复横跳', en: 'Context Switching' },
    title: { zh: '看分支总得切 IDE', en: 'Every branch check means leaving chat' },
    desc: {
      zh: '查上游领先落后、翻提交历史、Cherry-Pick 一个修复、安全推送……不得不在 DSH、IDE 和终端之间来回切换，对话心流被反复打断。',
      en: 'Checking ahead/behind, browsing history, cherry-picking a fix, pushing safely — you bounce between DSH, your IDE and a terminal, breaking flow every time.',
    },
    symptoms: [
      { zh: '频繁打断对话心流', en: 'Constant flow interruptions' },
      { zh: '分支 / 提交难甩给 Agent', en: 'Hard to hand commits to the agent' },
      { zh: '推送前看不清要发出什么', en: 'Unclear what a push will send' },
    ],
    solutionTitle: { zh: 'IDEA 风格分支树 + 原位提交图谱', en: 'IDEA-style branch tree + in-place graph' },
    solutions: [
      { zh: '/ 折叠目录、星标收藏置顶、↗N / ↙N 上游标记', en: '/ folders, starred favorites, ↗N / ↙N tracking marks' },
      { zh: '不检出即可看全部分支合并图谱与胶囊徽标', en: 'Browse All-branches topology with ref pills, no checkout' },
      { zh: '右键 Cherry-Pick / 建工作树 / 一键发送到对话', en: 'Right-click Cherry-Pick / worktree / Send to chat' },
    ],
    accent: '#fbbf24',
    solveAccent: '#38bdf8',
  },
  {
    index: '03',
    tag: { zh: '收尾失控', en: 'Cleanup Chaos' },
    title: { zh: 'Worktree 越积越乱', en: 'Worktrees pile up out of control' },
    desc: {
      zh: '多个工作树散落各处，分不清哪些已合进主干、哪些还有未提交改动，不敢乱删；收尾合并、删树、删分支要敲一长串命令，删错了还找不回。',
      en: 'Worktrees scatter everywhere. Which are merged? Which still have uncommitted work? Wrapping up means a long chain of commands — and a wrong delete is gone for good.',
    },
    symptoms: [
      { zh: '难辨哪些分支已合并', en: 'Can’t tell what’s merged' },
      { zh: '误删本地分支难找回', en: 'Deleted branches are lost' },
      { zh: '收尾命令一长串', en: 'Long command chains to wrap up' },
    ],
    solutionTitle: { zh: '跨仓库管理器 + 一键回收闭环', en: 'Cross-repo manager + one-click cleanup' },
    solutions: [
      { zh: '按关注度排序：冲突 → 未提交 → 未推送 → 已合并', en: 'Attention-first sort: conflicts → dirty → ahead → merged' },
      { zh: '自动标出「已合并」，顶部一键批量清理', en: 'Auto-flags Merged, batch Clean up merged in one click' },
      { zh: '级联删分支附 8 秒 Undo，按 OID 恢复', en: 'Cascade branch delete with an 8-second Undo by OID' },
    ],
    accent: '#f97316',
    solveAccent: '#34d399',
  },
]

export const DEMO = {
  before: { zh: '没装插件', en: 'Without plugin' },
  after: { zh: '装了插件', en: 'With plugin' },
  replay: { zh: '重播', en: 'Replay' },
  autoplay: { zh: '自动演示中', en: 'Auto-playing' },
  paused: { zh: '已暂停 · 点击步骤切换', en: 'Paused · click a step' },
}

export const SOLUTION_BANNER = {
  label: { zh: 'SOLUTION', en: 'SOLUTION' },
  text: {
    zh: '把 IDEA 级分支图谱与 Worktree 隔离闭环，直接嵌进 DSH 输入框旁',
    en: 'IDEA-grade branch graph & worktree isolation, embedded beside the DSH composer',
  },
  tail: { zh: '不离聊天页 · 主仓库永干净', en: 'Never leave chat · main stays clean' },
}

export const VIDEO = {
  eyebrow: { zh: 'BILIBILI SHOWCASE · 实录宣传片', en: 'BILIBILI SHOWCASE · VIDEO WALKTHROUGH' },
  title: { zh: '想看完整 2K 60fps 实机录屏？去 B 站直接看', en: 'Watch the 2K 60fps walkthrough on Bilibili' },
  desc: {
    zh: '65 秒一镜到底覆盖 3 段连续实录：分支树与原位图谱 → 一键 Worktree 隔离与 PR 检出 → 安全推送与一键清理。',
    en: '65 seconds with three continuous live takes: branch tree & graph → worktree isolation & PR checkout → safe push & cleanup.',
  },
  badge: { zh: '首发宣传片 · 2K 60fps', en: 'Launch PV · 2K 60fps' },
  cardTitle: {
    zh: '【DSH 开源】dsh-git-worktree：让 AI 并行写代码，主仓库再也不打架！',
    en: 'dsh-git-worktree: Run AI agents in parallel without main-repo collisions',
  },
  cardSummary: {
    zh: '开篇 13 秒直击并行改码、切 IDE 与工作树堆积三大痛点，随后 3 段高密连续实录演示完整闭环，末尾一行命令装好。',
    en: 'Opens with the 3 daily Git pain points, followed by 3 continuous live takes of the full workflow and a one-line install.',
  },
  watchFull: { zh: '前往 B 站观看完整视频 ↗', en: 'Watch full video on Bilibili ↗' },
  comingSoon: { zh: 'B 站投稿链接待绑定（入口已预留）', en: 'Bilibili link slot reserved' },
  watchOnBilibili: { zh: '在 B 站观看', en: 'Watch on Bilibili' },
  chapters: { zh: '65 秒时间轴章节', en: '65s Timeline Chapters' },
}

export const TRUST = {
  eyebrow: { zh: 'PERMISSIONS & DATA BOUNDARIES', en: 'PERMISSIONS & DATA BOUNDARIES' },
  title: { zh: '只做你点的事，不碰你的数据', en: 'Does only what you click. Touches none of your data.' },
  items: [
    {
      title: { zh: '零 Agent Token', en: 'Zero agent tokens' },
      desc: { zh: '不注册 Agent 工具、不注入系统提示词，对话 Token 零增加。', en: 'No agent tools, no injected prompts — zero extra tokens.' },
    },
    {
      title: { zh: '零 LLM 调用', en: 'Zero LLM calls' },
      desc: { zh: '从不调用任何模型 API，代码、分支与 diff 不会外发。', en: 'Never calls a model API; code, branches and diffs stay local.' },
    },
    {
      title: { zh: '不碰凭证', en: 'No credentials' },
      desc: { zh: '不读取、缓存或代理 Git 凭证 / SSH Key，交由本地 git 处理。', en: 'Never reads or proxies Git credentials or SSH keys.' },
    },
    {
      title: { zh: '纯 argv 执行', en: 'Pure argv exec' },
      desc: { zh: '所有 git 子进程以参数数组执行，杜绝 Shell 注入。', en: 'Every git subprocess runs with argv arrays — no shell injection.' },
    },
    {
      title: { zh: '零遥测', en: 'Zero telemetry' },
      desc: { zh: '无埋点、无统计、无崩溃上报，无第三方网络请求。', en: 'No analytics, no tracking, no third-party network calls.' },
    },
  ],
}

export const INSTALL = {
  eyebrow: { zh: 'INSTALL', en: 'INSTALL' },
  title: { zh: '一行命令，5 秒装好', en: 'One command. Five seconds.' },
  desc: { zh: '需要 web profile（dsh web）', en: 'Requires the web profile (dsh web)' },
  tabs: {
    cli: { zh: '命令行', en: 'CLI' },
    gui: { zh: 'GUI 插件市场', en: 'GUI' },
    tgz: { zh: '离线 .tgz', en: 'Offline .tgz' },
  },
  gui: {
    zh: '打开 DeepSeek Harness → 设置 → 插件，搜索 @laoyuehanni/dsh-git-worktree 点击安装，无需命令行。',
    en: 'Open DeepSeek Harness → Settings → Plugins, search @laoyuehanni/dsh-git-worktree and click Install — no terminal needed.',
  },
  tgz: {
    zh: '从 GitHub Releases 下载预构建 .tgz 与 SHA256SUMS，校验后本地安装，绕过镜像延迟与新包冷却。',
    en: 'Download the prebuilt .tgz and SHA256SUMS from GitHub Releases, verify, then install locally — bypasses mirror lag.',
  },
  openReleases: { zh: '打开 Releases', en: 'Open Releases' },
  copy: { zh: '复制', en: 'Copy' },
  copied: { zh: '已复制', en: 'Copied' },
  badges: [
    { zh: '主干零污染', en: 'Main stays clean' },
    { zh: '不静默改写历史', en: 'No silent history rewrites' },
    { zh: '支持会话目录模式', en: 'Session directory mode' },
  ],
}

export const FOOTER = {
  tagline: { zh: '多任务并行，主仓库永远干净', en: 'Parallel tasks, a forever-clean main repo' },
  license: { zh: 'MIT 开源免费', en: 'MIT licensed · free forever' },
  builtFor: { zh: '为 DeepSeek Harness 打造', en: 'Built for DeepSeek Harness' },
}

export const SHOWCASE = {
  eyebrow: { zh: 'SHOWCASE · REAL SCREENSHOTS', en: 'SHOWCASE · REAL SCREENSHOTS' },
  title: { zh: '实机展示', en: 'See it in action' },
  desc: {
    zh: '全部来自真实运行的 DSH Web 客户端 2x 高清截图（虚构演示仓库，无任何敏感数据）。点击任意截图进入灯箱，支持放大、键盘切换与中英对照。',
    en: 'Every image is a 2x HD capture from a real DSH Web client (fictional demo repo, no sensitive data). Click any shot to open the lightbox with zoom, keyboard navigation and zh/en compare.',
  },
  filters: {
    all: { zh: '全部', en: 'All' },
    overview: { zh: '全景概览', en: 'Overview' },
    'branch-graph': { zh: '分支与图谱', en: 'Branches & Graph' },
    'isolation-pr': { zh: '隔离与 PR', en: 'Isolation & PR' },
    'push-manager': { zh: '推送与管理', en: 'Push & Manager' },
  },
  viewFull: { zh: '查看大图', en: 'View full size' },
  videoBarTitle: { zh: '想看动起来的样子？', en: 'Want to see it move?' },
  videoBarDesc: { zh: '65 秒 2K 60fps 宣传片，3 段连续实录完整闭环。', en: '65s 2K 60fps promo with three continuous live takes.' },
  videoBarSoon: { zh: 'B 站宣传片即将上线', en: 'Bilibili video coming soon' },
  lightbox: {
    close: { zh: '关闭 (Esc)', en: 'Close (Esc)' },
    prev: { zh: '上一张 (←)', en: 'Previous (←)' },
    next: { zh: '下一张 (→)', en: 'Next (→)' },
    zoomIn: { zh: '原始尺寸 (Z)', en: 'Actual size (Z)' },
    zoomOut: { zh: '适应窗口 (Z)', en: 'Fit to window (Z)' },
    compare: { zh: '截图语言', en: 'Screenshot language' },
  },
  ctaTitle: { zh: '心动了？一行命令装上试试', en: 'Like what you see? Install in one line' },
}

export const LATEST_RELEASE = {
  eyebrow: { zh: 'LATEST RELEASE · 自动同步自 CHANGELOG.md', en: 'LATEST RELEASE · AUTO-SYNCED FROM CHANGELOG.md' },
  title: { zh: '最新版本动态', en: "What's new in the latest release" },
  viewAll: { zh: '查看完整更新日志', en: 'View full changelog' },
  versionsCount: { zh: '个历史版本', en: 'releases' },
}

export const CHANGELOG = {
  eyebrow: { zh: 'CHANGELOG · 自动同步自仓库根目录', en: 'CHANGELOG · SYNCED FROM REPO ROOT' },
  releasesUnit: { zh: '个版本', en: 'releases' },
  title: { zh: '更新日志', en: 'Changelog' },
  desc: {
    zh: '构建期直接解析仓库根目录 CHANGELOG.md 自动生成，每次发版升号或发布 Release 后自动同步更新。',
    en: 'Parsed directly from root CHANGELOG.md at build time and automatically refreshed on every version bump or GitHub Release.',
  },
  searchPlaceholder: { zh: '搜索版本号、功能关键词或修复项…', en: 'Filter by version, feature, or keyword…' },
  enNote: 'Note: Release notes below are synced verbatim from root CHANGELOG.md (maintained in Chinese).',
  versions: { zh: '版本索引', en: 'Versions' },
  latest: { zh: '最新', en: 'Latest' },
  empty: { zh: '没有匹配的版本或变更条目。', en: 'No matching releases or entries.' },
  clearSearch: { zh: '清空筛选', en: 'Clear filter' },
  ctaTitle: { zh: '已经安装过旧版？一行命令更新到最新', en: 'Already installed? Update in one command' },
}
