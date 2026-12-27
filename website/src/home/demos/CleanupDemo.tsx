import { useEffect, useState } from 'react'
import { DemoStage, type StageStep } from './DemoStage'
import { useStepper } from './useStepper'
import { useInView } from '../../components/common'
import { usePick } from '../../i18n'

const STEPS: StageStep[] = [
  { label: { zh: '没装插件', en: 'Without plugin' }, tone: 'bad' },
  { label: { zh: '关注度排序', en: 'Attention sort' }, tone: 'good' },
  { label: { zh: '一键回收', en: 'Clean up' }, tone: 'good' },
]
const DURATIONS = [5600, 4200, 6200]

type Status = 'conflict' | 'dirty' | 'ahead' | 'merged'
const WTS: { name: string; status: Status; label: { zh: string; en: string }; running?: boolean }[] = [
  { name: 'feature/coupon-engine', status: 'conflict', label: { zh: '冲突中 · rebase', en: 'Conflict · rebase' }, running: true },
  { name: 'hotfix/pay-timeout', status: 'dirty', label: { zh: '3 个未提交', en: '3 uncommitted' }, running: true },
  { name: 'feature/checkout-v2', status: 'ahead', label: { zh: '↗2 未推送', en: '↗2 unpushed' } },
  { name: 'feature/search-ui', status: 'merged', label: { zh: '已合并', en: 'Merged' } },
  { name: 'github-pr-42', status: 'merged', label: { zh: '已合并', en: 'Merged' } },
  { name: 'chore/deps-bump', status: 'merged', label: { zh: '已合并', en: 'Merged' } },
]
const SHUFFLED = [3, 0, 4, 2, 5, 1]
const ROW_GAP = 38

const MESSY = [
  { name: 'acme-shop-wt-coupon', path: '~/code/', x: '4%', y: 6 },
  { name: 'pay-fix', path: '/tmp/', x: '52%', y: 0 },
  { name: 'acme-pr42', path: '~/Desktop/', x: '30%', y: 52 },
  { name: 'search-ui-old', path: '~/code/wt/', x: '64%', y: 64 },
  { name: 'deps', path: '~/code/acme-shop/../', x: '2%', y: 104 },
  { name: 'checkout-v2', path: '~/wt/', x: '46%', y: 122 },
]

const BAD_LINES: { kind: 'cmd' | 'err' | 'warn' | 'dim'; zh: string; en: string }[] = [
  { kind: 'cmd', zh: 'git worktree list && git branch --merged main', en: 'git worktree list && git branch --merged main' },
  { kind: 'dim', zh: '…6 个工作树，到底哪些已经合并了？', en: '…6 worktrees — which ones are merged?' },
  { kind: 'cmd', zh: 'git worktree remove ../pay-fix && git branch -D hotfix/pay-timeout', en: 'git worktree remove ../pay-fix && git branch -D hotfix/pay-timeout' },
  { kind: 'err', zh: "fatal: '../pay-fix' contains modified or untracked files", en: "fatal: '../pay-fix' contains modified or untracked files" },
  { kind: 'warn', zh: '⚠ 加了 --force 之后…3 个文件的改动永久丢失', en: '⚠ After --force… 3 files of work are gone for good' },
]

export function CleanupDemo() {
  const pick = usePick()
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35 })
  const { step, auto, cycle, goTo, replay, duration } = useStepper(DURATIONS, inView)
  const [phase, setPhase] = useState(0)

  useEffect(() => {
    setPhase(0)
    if (step === 0) return
    const marks = step === 1 ? [900] : [500, 1500, 1900, 2200]
    const timers = marks.map((ms, i) => window.setTimeout(() => setPhase(i + 1), ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [step, cycle])

  const sorted = step === 2 || (step === 1 && phase >= 1)
  const highlightMerged = step === 2 && phase >= 1
  const pressed = step === 2 && phase === 2
  const removed = step === 2 && phase >= 3
  const toast = step === 2 && phase >= 4

  const order = sorted ? WTS.map((_, i) => i) : SHUFFLED
  const posOf = (wtIdx: number) => order.indexOf(wtIdx)

  return (
    <div ref={ref}>
      <DemoStage
        title={pick({ zh: '设置 → 插件 → 管理工作树', en: 'Settings → Plugins → Manage worktrees' })}
        steps={STEPS}
        step={step}
        auto={auto}
        cycle={cycle}
        duration={duration}
        onStep={goTo}
        onReplay={replay}
      >
        {step === 0 ? (
          <div key={`bad-${cycle}`} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ position: 'relative', height: 170 }}>
              <div className="messy">
                {MESSY.map((m, i) => (
                  <div key={m.name} className="messy__folder" style={{ left: m.x, top: m.y, animationDelay: `${i * 160}ms` }}>
                    📁 {m.name}
                    <span className="messy__q">?</span>
                    <small>{m.path}</small>
                  </div>
                ))}
              </div>
            </div>
            <div className="term" style={{ marginTop: 'auto', minHeight: 0 }}>
              {BAD_LINES.map((l, i) => (
                <div
                  key={i}
                  className={`term__line term__line--${l.kind === 'cmd' ? 'plain' : l.kind}`}
                  style={{ animationDelay: `${1100 + i * 650}ms` }}
                >
                  {l.kind === 'cmd' && <span className="term__prompt">$</span>}
                  {pick(l)}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div key={`mgr-${cycle}-${step}`} style={{ position: 'relative', height: '100%' }}>
            <div className="mgr">
              <div className="mgr__head">
                <span>{pick({ zh: '管理工作树', en: 'Manage worktrees' })}</span>
                <div className="mgr__filters">
                  <span className={!highlightMerged ? 'is-on' : ''}>{pick({ zh: '全部', en: 'All' })}</span>
                  <span>{pick({ zh: '需关注', en: 'Attention' })}</span>
                  <span className={highlightMerged ? 'is-on' : ''}>{pick({ zh: '已合并', en: 'Merged' })}</span>
                </div>
                <span className={`mgr__cleanup ${pressed ? 'is-pressed' : ''} ${removed ? 'is-off' : ''}`}>
                  {pick({ zh: '清理已合并', en: 'Clean up merged' })} {removed ? '' : '(3)'}
                </span>
              </div>
              <div className="mgr__repo">~/code/acme-shop · .dsh/gitworktree</div>
              <div className="mgr__list">
                {WTS.map((wt, i) => {
                  const isMerged = wt.status === 'merged'
                  return (
                    <div
                      key={wt.name}
                      className={`wt-row ${highlightMerged && isMerged ? 'is-merged-hl' : ''} ${removed && isMerged ? 'is-removed' : ''}`}
                      style={{ top: posOf(i) * ROW_GAP + 2, height: 34 }}
                    >
                      {wt.running ? (
                        <span className="live-dot" style={{ marginRight: 0 }} />
                      ) : (
                        <span style={{ width: 6, height: 6, borderRadius: 3, background: 'var(--faint)' }} />
                      )}
                      <span className="name">{wt.name}</span>
                      <span className={`badge badge--${wt.status}`}>{pick(wt.label)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
            {step === 1 && (
              <div
                className="term__line"
                style={{ marginTop: 12, fontSize: 12.5, color: 'var(--muted)', animationDelay: '1000ms', textAlign: 'center' }}
              >
                {pick({ zh: '冲突 → 未提交 → 未推送 → 已合并，最该处理的永远在最上面', en: 'Conflicts → dirty → ahead → merged: what needs you is always on top' })}
              </div>
            )}
            {toast && (
              <div className="toast">
                <span style={{ color: 'var(--emerald)' }}>✓</span>
                <span>{pick({ zh: '已清理 3 个工作树并删除分支', en: 'Removed 3 worktrees & branches' })}</span>
                <span className="toast__undo">{pick({ zh: '撤销 · 8s', en: 'Undo · 8s' })}</span>
                <span className="toast__bar" />
              </div>
            )}
          </div>
        )}
      </DemoStage>
    </div>
  )
}
