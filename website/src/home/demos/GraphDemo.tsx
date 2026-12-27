import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Crosshair, Folder, GitBranch, GitFork, Network, RefreshCw, Search, Star } from 'lucide-react'
import { DemoStage, type StageStep } from './DemoStage'
import { useStepper } from './useStepper'
import { useInView } from '../../components/common'
import { usePick } from '../../i18n'

const STEPS: StageStep[] = [
  { label: { zh: '没装插件', en: 'Without' }, tone: 'bad' },
  { label: { zh: '分支树', en: 'Branch tree' }, tone: 'good' },
  { label: { zh: '原位图谱', en: 'Graph' }, tone: 'good' },
  { label: { zh: '右键直达', en: 'Actions' }, tone: 'good' },
]
const DURATIONS = [5600, 4600, 4400, 5000]

const APPS = [
  { name: 'DSH', sub: { zh: '对话中', en: 'Chatting' }, color: '#38bdf8' },
  { name: 'IDE', sub: { zh: 'Git Log', en: 'Git Log' }, color: '#fbbf24' },
  { name: 'Terminal', sub: { zh: 'git push', en: 'git push' }, color: '#a1a1aa' },
]
const HOPS = [
  { zh: '查领先 / 落后 → 切到 IDE', en: 'Ahead / behind? → switch to IDE' },
  { zh: '翻提交历史 → 切到 IDE', en: 'Browse history → switch to IDE' },
  { zh: '推送前确认 → 切到终端', en: 'Verify before push → terminal' },
  { zh: '把提交发给 Agent → 手动复制粘贴', en: 'Hand a commit to the agent → copy & paste' },
]

const COMMITS = [
  { lane: 0, msg: 'feat(cart): coupon stacking rules', refs: [['HEAD', 'head'], ['main', 'local']] },
  { lane: 1, msg: 'fix(checkout): rounding on totals', refs: [['feature/checkout-v2', 'local']] },
  { lane: 0, msg: "Merge branch 'feature/coupon-engine'", refs: [] },
  { lane: 2, msg: 'feat(coupon): engine core & tests', refs: [['origin/coupon-engine', 'remote']] },
  { lane: 0, msg: 'chore: bump deps', refs: [['v2.4.0', 'tag']] },
  { lane: 0, msg: 'init acme-shop', refs: [] },
] as const

const LANE_COLORS = ['#38bdf8', '#34d399', '#a78bfa']
const ROW = 34
const lx = (lane: number) => 16 + lane * 18
const ly = (i: number) => i * ROW + ROW / 2

const GRAPH_PATHS = [
  { d: `M${lx(0)} ${ly(0)} L${lx(0)} ${ly(5)}`, c: LANE_COLORS[0] },
  { d: `M${lx(1)} ${ly(1)} C${lx(1)} ${ly(1) + 20}, ${lx(0)} ${ly(2) - 14}, ${lx(0)} ${ly(2)}`, c: LANE_COLORS[1] },
  { d: `M${lx(0)} ${ly(2)} C${lx(0)} ${ly(2) + 14}, ${lx(2)} ${ly(3) - 20}, ${lx(2)} ${ly(3)}`, c: LANE_COLORS[2] },
  { d: `M${lx(2)} ${ly(3)} C${lx(2)} ${ly(3) + 20}, ${lx(0)} ${ly(4) - 14}, ${lx(0)} ${ly(4)}`, c: LANE_COLORS[2] },
]

type MenuEntry = { zh: string; en: string } | 'sep'
const MENU: MenuEntry[] = [
  { zh: '复制哈希', en: 'Copy hash' },
  { zh: '在浏览器打开 Commit', en: 'Open commit in browser' },
  'sep',
  { zh: '新建分支…', en: 'New branch…' },
  { zh: '创建工作树', en: 'Create worktree' },
  'sep',
  { zh: '拣选到当前分支 (Cherry-Pick)', en: 'Cherry-Pick' },
  { zh: '还原此提交 (Revert)', en: 'Revert commit' },
  'sep',
  { zh: '发送到对话', en: 'Send to chat' },
]
const HOVER_SEQ = [4, 6, 9]

const SEARCH_WORD = 'coupon'

export function GraphDemo() {
  const pick = usePick()
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35 })
  const { step, auto, cycle, goTo, replay, duration } = useStepper(DURATIONS, inView)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    setTick(0)
    const id = window.setInterval(() => setTick((t) => t + 1), step === 0 ? 650 : 130)
    return () => window.clearInterval(id)
  }, [step, cycle])

  const hopIdx = tick % APPS.length
  const hopCount = tick + 1
  const typed = step === 1 ? SEARCH_WORD.slice(0, Math.max(0, Math.min(SEARCH_WORD.length, tick - 10))) : step > 1 ? '' : ''
  const searchHit = step === 1 && typed.length === SEARCH_WORD.length
  const graphOn = step >= 2
  const hoverIdx = step === 3 ? HOVER_SEQ[Math.min(HOVER_SEQ.length - 1, Math.floor(Math.max(0, tick - 8) / 9))] : -1

  const cursorPos =
    step === 1 ? { left: 46, top: 'calc(100% - 30px)' } : step === 2 ? { left: 22, top: 20 } : { left: 330, top: 8 + 32 + 3 * ROW + 20 }

  const renderHit = (label: string) => {
    if (!searchHit) return label
    const idx = label.indexOf(SEARCH_WORD)
    if (idx < 0) return label
    return (
      <>
        {label.slice(0, idx)}
        <mark>{SEARCH_WORD}</mark>
        {label.slice(idx + SEARCH_WORD.length)}
      </>
    )
  }

  return (
    <div ref={ref}>
      <DemoStage
        title={pick({ zh: 'DSH Web · 会话页', en: 'DSH Web · Session' })}
        steps={STEPS}
        step={step}
        auto={auto}
        cycle={cycle}
        duration={duration}
        onStep={goTo}
        onReplay={replay}
      >
        {step === 0 ? (
          <div key={`bad-${cycle}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
              {APPS.map((a, i) => {
                const on = i === hopIdx
                return (
                  <div
                    key={a.name}
                    style={{
                      padding: '16px 12px',
                      borderRadius: 14,
                      textAlign: 'center',
                      border: `1.5px solid ${on ? a.color : 'rgba(255,255,255,0.1)'}`,
                      background: on ? `${a.color}14` : 'rgba(255,255,255,0.02)',
                      transform: on ? 'translateY(-4px)' : 'none',
                      transition: 'all 0.3s',
                      boxShadow: on ? `0 12px 30px ${a.color}22` : 'none',
                    }}
                  >
                    <div className="mono" style={{ fontWeight: 700, fontSize: 15, color: on ? a.color : 'var(--text-2)' }}>
                      {a.name}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--dim)' }}>{pick(a.sub)}</div>
                  </div>
                )
              })}
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {HOPS.map((h, i) => (
                <div
                  key={h.en}
                  className="term__line"
                  style={{
                    animationDelay: `${300 + i * 650}ms`,
                    fontSize: 13,
                    padding: '8px 12px',
                    borderRadius: 9,
                    background: 'rgba(251, 191, 36, 0.05)',
                    border: '1px solid rgba(251, 191, 36, 0.15)',
                    color: 'var(--text-2)',
                  }}
                >
                  <span style={{ color: 'var(--amber)', marginRight: 8 }}>⇄</span>
                  {pick(h)}
                </div>
              ))}
            </div>
            <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span className="mono" style={{ fontSize: 34, fontWeight: 800, color: 'var(--amber)' }}>
                ×{hopCount}
              </span>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>
                {pick({ zh: '次窗口切换 · 对话心流被打断', en: 'window switches · flow broken' })}
              </span>
            </div>
          </div>
        ) : (
          <div className="mock" key={`ui-${cycle}`}>
            <div className="mock__chat">
              <div className="mock__bubble" style={{ marginLeft: 'auto' }}>
                {pick({ zh: '帮我把优惠券叠加规则补上单测', en: 'Add unit tests for coupon stacking' })}
              </div>
              <div className="mock__bubble">{pick({ zh: '好的，正在 src/cart/coupon.ts 中…', en: 'Sure, working in src/cart/coupon.ts…' })}</div>

              <div className="popup" style={{ width: graphOn ? '100%' : 210 }}>
                <div className="popup__tree">
                  <div className="popup__toolbar">
                    <span className={`tb-btn ${graphOn ? 'is-on' : ''}`}>
                      <Network size={12} />
                    </span>
                    <span className="tb-btn">
                      <Crosshair size={12} />
                    </span>
                    <span className="tb-btn">
                      <GitFork size={12} />
                    </span>
                    <span className="tb-btn" style={{ marginLeft: 'auto' }}>
                      <RefreshCw size={12} />
                    </span>
                  </div>
                  <div className="popup__list">
                    <div className="b-group">{pick({ zh: '收藏', en: 'Favorites' })}</div>
                    <div className="b-row is-current">
                      <Star size={11} className="star" fill="currentColor" />
                      <span className="grow mono">main</span>
                      <span className="ahead">↗1</span>
                    </div>
                    <div className="b-group">{pick({ zh: '本地', en: 'Local' })}</div>
                    <div className="b-row">
                      <ChevronDown size={11} />
                      <Folder size={11} style={{ color: 'var(--dim)' }} />
                      <span className="grow">feature</span>
                    </div>
                    <div className={`b-row ${searchHit ? 'is-hit' : ''}`} style={{ paddingLeft: 26 }}>
                      <GitBranch size={11} style={{ color: 'var(--dim)' }} />
                      <span className="grow mono">{renderHit('coupon-engine')}</span>
                      <span className="behind">↙2</span>
                    </div>
                    <div className="b-row" style={{ paddingLeft: 26, opacity: searchHit ? 0.35 : 1 }}>
                      <GitBranch size={11} style={{ color: 'var(--dim)' }} />
                      <span className="grow mono">checkout-v2</span>
                      <span className="ahead">↗</span>
                    </div>
                    <div className="b-row" style={{ opacity: searchHit ? 0.35 : 1 }}>
                      <ChevronRight size={11} />
                      <Folder size={11} style={{ color: 'var(--dim)' }} />
                      <span className="grow">release</span>
                    </div>
                    <div className="b-group">{pick({ zh: '工作树', en: 'Worktrees' })}</div>
                    <div className="b-row" style={{ opacity: searchHit ? 0.35 : 1 }}>
                      <span className="live-dot" style={{ marginRight: 0 }} />
                      <span className="grow mono">hotfix/pay-timeout</span>
                    </div>
                  </div>
                  <div className="popup__search">
                    <Search size={12} />
                    {typed ? <span className="typed mono">{typed}</span> : <span>{pick({ zh: '搜索分支', en: 'Search branches' })}</span>}
                    {step === 1 && <span className="caret" />}
                  </div>
                </div>

                <div className={`popup__graph ${graphOn ? 'is-on' : ''}`}>
                  <div className="graph-head">
                    <span style={{ color: 'var(--text)', fontWeight: 600 }}>{pick({ zh: '全部分支', en: 'All branches' })}</span>
                    <span className="mono" style={{ color: 'var(--faint)' }}>· 6 commits</span>
                  </div>
                  {graphOn && (
                    <div className="graph-body">
                      <svg className="graph-svg" viewBox={`0 0 76 ${COMMITS.length * ROW}`} style={{ height: COMMITS.length * ROW }}>
                        {GRAPH_PATHS.map((p, i) => (
                          <path key={i} d={p.d} stroke={p.c} strokeWidth="2" fill="none" style={{ animationDelay: `${300 + i * 150}ms` }} />
                        ))}
                        {COMMITS.map((c, i) => (
                          <circle
                            key={i}
                            cx={lx(c.lane)}
                            cy={ly(i)}
                            r={i === 2 ? 3.5 : 4.5}
                            fill={i === 2 ? '#15161b' : LANE_COLORS[c.lane]}
                            stroke={LANE_COLORS[c.lane]}
                            strokeWidth="2"
                            style={{ animationDelay: `${250 + i * 90}ms` }}
                          />
                        ))}
                      </svg>
                      {COMMITS.map((c, i) => (
                        <div
                          key={c.msg}
                          className={`graph-row ${step === 3 && i === 3 ? 'is-selected' : ''}`}
                          style={{ top: i * ROW, animationDelay: `${250 + i * 90}ms` }}
                        >
                          {c.refs.map(([name, kind]) => (
                            <span key={name} className={`ref ref--${kind}`}>
                              {name}
                            </span>
                          ))}
                          <span className="msg">{c.msg}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {step === 3 && (
                <div className="ctx" style={{ left: 'min(338px, 45%)', top: 18 }}>
                  {MENU.map((m, i) =>
                    m === 'sep' ? (
                      <div key={i} className="ctx__sep" />
                    ) : (
                      <div key={i} className={`ctx__item ${i === hoverIdx ? 'is-hover' : ''}`}>
                        {pick(m)}
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>
            <div className="mock__composer">
              <span className={`chip ${step === 1 && tick < 8 ? 'is-pressed' : ''}`}>
                <GitBranch size={12} /> main <span className="ahead">↗1</span>
              </span>
              <span>{pick({ zh: '输入消息…', en: 'Message…' })}</span>
            </div>
            <svg className="cursor" viewBox="0 0 24 24" style={cursorPos}>
              <path d="M4 2l15 9.5-6.5 1.3L9 19 4 2z" fill="#fafafa" stroke="#09090b" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
          </div>
        )}
      </DemoStage>
    </div>
  )
}
