import { useEffect, useState } from 'react'
import { DemoStage, type StageStep } from './DemoStage'
import { useStepper } from './useStepper'
import { useInView } from '../../components/common'
import { usePick } from '../../i18n'

const STEPS: StageStep[] = [
  { label: { zh: '没装插件', en: 'Without plugin' }, tone: 'bad' },
  { label: { zh: '一键隔离', en: 'Isolate' }, tone: 'good' },
  { label: { zh: '检出 PR', en: 'Checkout PR' }, tone: 'good' },
]
const DURATIONS = [6200, 5200, 5200]

const TASKS = [
  { color: '#38bdf8', zh: 'Agent 正在实现 feature/coupon-engine', en: 'Agent building feature/coupon-engine' },
  { color: '#fb7185', zh: '线上热修 hotfix/pay-timeout', en: 'Hotfix hotfix/pay-timeout' },
  { color: '#a78bfa', zh: '评审 PR #42', en: 'Review PR #42' },
]

type LineKind = 'cmd' | 'err' | 'warn' | 'ok' | 'dim'
const BAD_LINES: { kind: LineKind; zh: string; en: string }[] = [
  { kind: 'cmd', zh: 'git switch hotfix/pay-timeout', en: 'git switch hotfix/pay-timeout' },
  {
    kind: 'err',
    zh: 'error: Your local changes would be overwritten by checkout:\n        src/cart/coupon.ts',
    en: 'error: Your local changes would be overwritten by checkout:\n        src/cart/coupon.ts',
  },
  { kind: 'cmd', zh: 'git stash push -m "wip agent"   # 先藏起 Agent 的半成品…', en: 'git stash push -m "wip agent"   # stash the agent’s WIP…' },
  { kind: 'dim', zh: 'Saved working directory and index state On main: wip agent', en: 'Saved working directory and index state On main: wip agent' },
  { kind: 'cmd', zh: 'git switch hotfix/pay-timeout && …修完切回… && git stash pop', en: 'git switch hotfix/pay-timeout && …fix… && git stash pop' },
  { kind: 'err', zh: 'CONFLICT (content): Merge conflict in src/cart/coupon.ts', en: 'CONFLICT (content): Merge conflict in src/cart/coupon.ts' },
  { kind: 'warn', zh: '⚠ Agent 会话现场被打断，PR #42 还没开始看…', en: '⚠ Agent session disrupted, PR #42 still untouched…' },
]

const WORKTREES = [
  {
    branch: 'feature/coupon-engine',
    path: '.dsh/gitworktree/feature/coupon-engine',
    tag: { zh: 'Agent 会话 · 运行中', en: 'Agent session · running' },
    extra: { zh: '已带入草稿 + 未提交改动', en: 'Draft + uncommitted diff carried' },
    color: '#38bdf8',
  },
  {
    branch: 'hotfix/pay-timeout',
    path: '.dsh/gitworktree/hotfix/pay-timeout',
    tag: { zh: '热修会话 · 运行中', en: 'Hotfix session · running' },
    extra: { zh: '独立目录，互不干扰', en: 'Own directory, zero interference' },
    color: '#fb7185',
  },
  {
    branch: 'github-pr-42',
    path: '.dsh/gitworktree/github-pr-42',
    tag: { zh: 'PR 评审 · 零 CLI 检出', en: 'PR review · zero-CLI checkout' },
    extra: { zh: 'fetch refs/pull/42/head', en: 'fetch refs/pull/42/head' },
    color: '#a78bfa',
  },
]

const CARD_H = 82
const CARD_GAP = 14
const SVG_W = 70

export function CollisionDemo() {
  const pick = usePick()
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35 })
  const { step, auto, cycle, goTo, replay, duration } = useStepper(DURATIONS, inView)
  const [bad, setBad] = useState(false)

  useEffect(() => {
    setBad(false)
    if (step !== 0) return
    const t = window.setTimeout(() => setBad(true), 1900)
    return () => window.clearTimeout(t)
  }, [step, cycle])

  const wtCount = step === 2 ? 3 : 2
  const totalH = 3 * CARD_H + 2 * CARD_GAP
  const mainY = totalH / 2

  return (
    <div ref={ref}>
      <DemoStage
        title="~/code/acme-shop"
        steps={STEPS}
        step={step}
        auto={auto}
        cycle={cycle}
        duration={duration}
        onStep={goTo}
        onReplay={replay}
      >
        {step === 0 ? (
          <div className="collide" key={`bad-${cycle}`}>
            <div className="task-row">
              {TASKS.map((t, i) => (
                <span key={t.en} className="task" style={{ animationDelay: `${i * 220}ms` }}>
                  <i style={{ background: t.color }} />
                  {pick(t)}
                </span>
              ))}
            </div>
            <div className={`checkout-box ${bad ? 'is-bad' : ''}`}>
              <div className="checkout-box__label">
                <span>~/code/acme-shop · main</span>
                <span style={{ color: bad ? 'var(--rose)' : 'var(--dim)' }}>
                  {bad ? pick({ zh: '✕ 3 个任务挤在同一目录', en: '✕ 3 tasks, 1 directory' }) : '● dirty'}
                </span>
              </div>
              <div className="term">
                {BAD_LINES.map((l, i) => (
                  <div
                    key={i}
                    className={`term__line term__line--${l.kind === 'cmd' ? 'plain' : l.kind}`}
                    style={{ animationDelay: `${700 + i * 520}ms` }}
                  >
                    {l.kind === 'cmd' && <span className="term__prompt">$</span>}
                    {pick(l)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div key={`good-${cycle}-${step}`} style={{ display: 'flex', alignItems: 'flex-start', height: '100%', gap: 0 }}>
            {/* main checkout */}
            <div style={{ width: 168, flexShrink: 0, marginTop: mainY - 62 }}>
              <div
                className="wt-card"
                style={{
                  padding: 14,
                  borderRadius: 14,
                  border: '1.5px solid rgba(52, 211, 153, 0.45)',
                  background: 'rgba(52, 211, 153, 0.06)',
                  boxShadow: '0 0 40px rgba(52, 211, 153, 0.1)',
                }}
              >
                <div className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>
                  ~/code/acme-shop
                </div>
                <div className="mono" style={{ fontSize: 15, fontWeight: 700, margin: '4px 0 8px' }}>
                  main
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--emerald)' }}>
                  ✓ working tree clean
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
                  {pick({ zh: '主干零污染', en: 'Main untouched' })}
                </div>
              </div>
            </div>
            {/* connectors */}
            <svg className="tree-svg" width={SVG_W} height={totalH} style={{ width: SVG_W, flexShrink: 0 }} viewBox={`0 0 ${SVG_W} ${totalH}`}>
              {WORKTREES.slice(0, wtCount).map((wt, i) => {
                const cy = i * (CARD_H + CARD_GAP) + CARD_H / 2
                return (
                  <path
                    key={wt.branch}
                    className="draw"
                    d={`M0 ${mainY} C${SVG_W / 2} ${mainY}, ${SVG_W / 2} ${cy}, ${SVG_W} ${cy}`}
                    stroke={wt.color}
                    strokeWidth="2"
                    fill="none"
                    strokeLinecap="round"
                    style={{ animationDelay: `${(step === 2 && i < 2 ? 0 : i * 240) + 100}ms`, animationDuration: step === 2 && i < 2 ? '0.01s' : undefined }}
                  />
                )
              })}
            </svg>
            {/* worktree cards */}
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: CARD_GAP }}>
              {WORKTREES.map((wt, i) => {
                const visible = i < wtCount
                const instant = step === 2 && i < 2
                return (
                  <div
                    key={wt.branch}
                    className={visible ? 'wt-card' : ''}
                    style={{
                      height: CARD_H,
                      padding: '10px 13px',
                      borderRadius: 12,
                      border: visible ? `1px solid ${wt.color}55` : '1px dashed rgba(255,255,255,0.08)',
                      background: visible ? `${wt.color}0d` : 'transparent',
                      animationDelay: instant ? '0ms' : `${i * 260 + 360}ms`,
                      animationDuration: instant ? '0.01s' : undefined,
                      opacity: visible ? undefined : 1,
                      overflow: 'hidden',
                    }}
                  >
                    {visible ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {wt.branch}
                          </span>
                          <span className="badge" style={{ color: wt.color, background: `${wt.color}1f`, marginLeft: 'auto' }}>
                            <span className="live-dot" style={{ background: wt.color, width: 5, height: 5 }} />
                            {pick(wt.tag)}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--dim)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {wt.path}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-2)', marginTop: 4 }}>✓ {pick(wt.extra)}</div>
                      </>
                    ) : (
                      <div style={{ height: '100%', display: 'grid', placeItems: 'center', fontSize: 12, color: 'var(--faint)' }}>
                        {pick({ zh: '+ 再开一棵工作树', en: '+ spin up another worktree' })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </DemoStage>
    </div>
  )
}
