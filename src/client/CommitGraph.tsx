import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  IconBranchOutlineRegular,
  IconCloseOutlineRegular,
  IconCopyOutlineRegular,
  IconPanelLeftOutlineRegular,
  IconProjectAddOutlineRegular,
  IconRefreshOutlineRegular,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { CommitDetail, CommitHistory, HistoryCommit } from '../wire.ts'
import { authorEpoch, cachedAuthors, forgetAuthors, rememberAuthors } from './author-cache.ts'
import { fetchAuthors, fetchCommit, fetchHistory } from './api.ts'
import { filterCommits, formatCommitDate, layoutCommits, shouldAutoLoadHistory, type GraphRow } from './commit-graph.ts'
import { formatCommitChatRef, sendReferenceToChat } from './composer-insert.ts'
import { emitToast } from './toast-bus.ts'
import css from './CommitGraph.module.css'

type T = PropsLocale<'git-worktree'>['t']
const colors = ['#5c91cc', '#ac88d1', '#56a895', '#cf9b61', '#ce7d91', '#7c9daa']
const x = (lane: number): number => 12 + lane * 12
const color = (lane: number): string => colors[lane % colors.length] ?? colors[0] ?? '#5c91cc'
const SEARCH_DEBOUNCE_MS = 260
const CTX_MARGIN = 12
const CTX_MEASURE: CSSProperties = { left: '-9999px', top: '0px', visibility: 'hidden' }

function GraphNode({ row, width, filtered }: { row: GraphRow; width: number; filtered: boolean }) {
  return <svg className={css.graph} width={width} height={36} aria-hidden="true">
    {!filtered && <>
      {row.incoming && <path d={`M${x(row.lane)} 0V18`} stroke={color(row.lane)} />}
      {row.edges.map((edge, i) => <path key={i} stroke={color(edge.parent ? edge.to : edge.from)} d={edge.parent
        ? `M${x(edge.from)} 18C${x(edge.from)} 29 ${x(edge.to)} 25 ${x(edge.to)} 36`
        : `M${x(edge.from)} 0C${x(edge.from)} 18 ${x(edge.to)} 18 ${x(edge.to)} 36`} />)}
    </>}
    <circle cx={x(filtered ? 0 : row.lane)} cy={18} r={3.6} fill={color(row.lane)} />
  </svg>
}

function Detail({ detail, t }: { detail: CommitDetail; t: T }) {
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const messageRef = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const el = messageRef.current
    if (!el) return
    const measure = (): void => { if (!expanded) setOverflows(el.scrollHeight > el.clientHeight + 1) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [detail.body, expanded])
  const copyText = (text: string): void => {
    void writeClipboard(text).then(ok => {
      if (ok) emitToast(t('hover.copied'), 'success')
    })
  }
  const fullMessage = detail.body ? `${detail.subject}\n\n${detail.body}` : detail.subject
  return <section className={`${css.detail} ${expanded ? css.expanded : ''}`} aria-label={t('graphDetail')}>
    <div className={css.detailHead}>
      <div className={css.detailTitle} title={detail.subject}>{detail.subject}</div>
      <div className={css.detailActions}>
        <button
          type="button"
          className={css.detailActionButton}
          title={t('graphCopySha')}
          aria-label={t('graphCopySha')}
          onClick={() => copyText(detail.oid)}
        >
          <IconCopyOutlineRegular size={12} />
          <span>{detail.oid.slice(0, 7)}</span>
        </button>
        <button
          type="button"
          className={css.detailActionButton}
          title={t('graphCopyMessage')}
          aria-label={t('graphCopyMessage')}
          onClick={() => copyText(fullMessage)}
        >
          <IconCopyOutlineRegular size={12} />
          <span>{t('graphCopyMessage')}</span>
        </button>
      </div>
    </div>
    <div className={css.meta}>
      <span>{detail.author}</span><time dateTime={detail.date}>{new Date(detail.date).toLocaleString()}</time>
      <code title={detail.oid}>{detail.oid.slice(0, 8)}</code>
    </div>
    <div className={css.messageScroll}>
      <p ref={messageRef} className={css.message}>{detail.body || t('graphNoBody')}</p>
    </div>
    {(overflows || expanded) && <button type="button" className={css.textButton} aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>{t(expanded ? 'graphCollapseBody' : 'graphExpandBody')}</button>}
    <div className={css.files} title={detail.firstFile ?? ''}>
      <span className={css.fileName}>{detail.firstFile ?? t('graphNoFiles')}</span>
      <span>{t('graphFiles', { count: detail.files })}</span>
      <span className={css.added}>+{detail.added}</span><span className={css.removed}>−{detail.removed}</span>
      {detail.binaryFiles > 0 && <span>{t('graphBinary', { count: detail.binaryFiles })}</span>}
    </div>
  </section>
}

interface CommitContextMenuState {
  readonly commit: HistoryCommit
  readonly x: number
  readonly y: number
}

/** One branch commit graph panel. Resets its query, selection, and history internally
 * whenever `repoPath` or `branchRef` changes so switching branches keeps the panel mounted. */
export function CommitGraph({
  repoPath,
  branchRef,
  branch,
  branchEpoch = 0,
  branchesHidden = false,
  onToggleBranches,
  onCreateBranchFromCommit,
  onCreateWorktreeFromCommit,
  onClose,
  escapeRef,
  t,
}: {
  repoPath: string
  branchRef: string
  branch: string
  /** Bumped when branch facts, fetch, or update may have moved a ref. */
  branchEpoch?: number
  /** Whether the left branch sidebar is currently collapsed in graph mode. */
  branchesHidden?: boolean
  /** Toggle visibility of the left branch tree column (useful on narrow viewports). */
  onToggleBranches?: () => void
  /** Open the branch creation flyout starting from a commit OID. */
  onCreateBranchFromCommit?: (oid: string, point?: { x: number; y: number }) => void
  /** Stage creating a new worktree cut out from a commit OID. */
  onCreateWorktreeFromCommit?: (oid: string, point?: { x: number; y: number }) => void
  onClose: () => void
  escapeRef: RefObject<(() => boolean) | null>
  t: T
}) {
  const scopeKey = `${repoPath}\0${branchRef}`
  const [prevScope, setPrevScope] = useState(scopeKey)
  const [history, setHistory] = useState<CommitHistory | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [author, setAuthor] = useState('')
  const [detail, setDetail] = useState<CommitDetail | null>(null)
  const [detailError, setDetailError] = useState('')
  const [detailRevision, setDetailRevision] = useState(0)
  const [allAuthors, setAllAuthors] = useState<readonly string[] | null>(null)
  const [authorsError, setAuthorsError] = useState('')
  const [authorsRevision, setAuthorsRevision] = useState(0)
  const [commitCtx, setCommitCtx] = useState<CommitContextMenuState | null>(null)
  const [ctxPos, setCtxPos] = useState<{ left: number; top: number } | null>(null)
  const moreRequest = useRef<AbortController | null>(null)
  const freshAuthors = useRef(false)
  const seenEpoch = useRef(branchEpoch)
  const historyGen = useRef(0)
  const historyApplied = useRef(0)
  const pagingOffset = useRef<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const detailHost = useRef<HTMLDivElement>(null)
  const ctxCardRef = useRef<HTMLDivElement>(null)

  if (scopeKey !== prevScope) {
    setPrevScope(scopeKey)
    setQuery('')
    setDebouncedQuery('')
    setAuthor('')
    setCommitCtx(null)
  }

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === debouncedQuery) return
    if (trimmed === '') {
      setDebouncedQuery('')
      return
    }
    const timer = setTimeout(() => { setDebouncedQuery(trimmed) }, SEARCH_DEBOUNCE_MS)
    return () => { clearTimeout(timer) }
  }, [query, debouncedQuery])

  const commits = history?.commits ?? []
  const graph = useMemo(() => layoutCommits(commits), [commits])
  const serverSynced = query.trim() === debouncedQuery
  const { visible, selected: selectedOid } = useMemo(() => {
    if (serverSynced) {
      const rows = commits.map((item, index) => ({ item, index }))
      const keep = selected !== null && commits.some(item => item.oid === selected)
      return { visible: rows, selected: keep ? selected : (commits[0]?.oid ?? null) }
    }
    return filterCommits(commits, query, author, selected)
  }, [commits, query, author, selected, serverSynced])
  const authors = useMemo(() => {
    const names = new Set<string>(allAuthors ?? [])
    if (!allAuthors) for (const item of commits) if (item.author) names.add(item.author)
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [allAuthors, commits])
  const filtered = !!query.trim() || !!debouncedQuery || !!author
  const graphWidth = filtered ? 30 : Math.max(42, graph.lanes * 12 + 14)

  useEffect(() => {
    const controller = new AbortController()
    const gen = ++historyGen.current
    if (seenEpoch.current !== branchEpoch) {
      seenEpoch.current = branchEpoch
      freshAuthors.current = true
      forgetAuthors(repoPath)
    }
    const reloadAuthors = freshAuthors.current
    moreRequest.current?.abort()
    pagingOffset.current = null
    setHistory(null); setError(''); setLoading(true); setSelected(null); setDetail(null); setAuthorsError('')
    void fetchHistory({
      repoPath,
      ref: branchRef,
      ...(reloadAuthors ? { freshAuthors: true } : {}),
      ...(debouncedQuery ? { query: debouncedQuery } : {}),
      ...(author ? { author } : {}),
    }, controller.signal).then(result => {
      if (controller.signal.aborted || historyGen.current !== gen) return
      freshAuthors.current = false
      historyApplied.current = gen
      setLoading(false)
      if (result.ok) { setHistory(result); setSelected(result.commits[0]?.oid ?? null) }
      else setError(result.error)
    })
    return () => { controller.abort(); moreRequest.current?.abort() }
  }, [repoPath, branchRef, revision, branchEpoch, debouncedQuery, author])

  useEffect(() => {
    // Wait until the history reload that drops the author cache has landed.
    // Reading the cache in the same turn would store the pre-update list again.
    if (historyApplied.current !== historyGen.current) {
      if (!history?.tip) { setAllAuthors(null); setAuthorsError('') }
      return
    }
    const tip = history?.tip
    if (!tip) { setAllAuthors(null); setAuthorsError(''); return }
    const hit = cachedAuthors(repoPath, tip)
    if (hit) { setAllAuthors(hit); setAuthorsError(''); return }
    setAllAuthors(null)
    setAuthorsError('')
    const epoch = authorEpoch(repoPath)
    const gen = historyGen.current
    const controller = new AbortController()
    void fetchAuthors({ repoPath, ref: branchRef, tip }, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (authorEpoch(repoPath) !== epoch || historyGen.current !== gen) return
      if (!result.ok) {
        setAuthorsError(result.error)
        return
      }
      if (result.tip !== tip) return
      rememberAuthors(repoPath, tip, result.authors, epoch)
      setAllAuthors(result.authors)
      setAuthorsError('')
    })
    return () => controller.abort()
  }, [repoPath, branchRef, history, authorsRevision])

  useEffect(() => {
    const controller = new AbortController()
    setDetail(null); setDetailError('')
    if (selectedOid !== null) void fetchCommit(repoPath, selectedOid, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.ok) setDetail(result)
      else setDetailError(result.error)
    })
    return () => controller.abort()
  }, [repoPath, selectedOid, detailRevision])

  useLayoutEffect(() => {
    if (commitCtx === null) {
      setCtxPos(null)
      return
    }
    const el = ctxCardRef.current
    if (el === null) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    setCtxPos({
      left: Math.min(Math.max(commitCtx.x, CTX_MARGIN), Math.max(CTX_MARGIN, vw - CTX_MARGIN - el.offsetWidth)),
      top: Math.min(Math.max(commitCtx.y, CTX_MARGIN), Math.max(CTX_MARGIN, vh - CTX_MARGIN - el.offsetHeight)),
    })
    const dismiss = (): void => { setCommitCtx(null) }
    const onPointerDown = (event: PointerEvent): void => {
      if (ctxCardRef.current?.contains(event.target as Node) === true) return
      setCommitCtx(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [commitCtx])

  useEffect(() => {
    const handler = (): boolean => {
      if (commitCtx !== null) { setCommitCtx(null); return true }
      if (query) { setQuery(''); setDebouncedQuery(''); return true }
      if (author) { setAuthor(''); return true }
      const button = detailHost.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')
      if (button) { button.click(); return true }
      return false
    }
    escapeRef.current = handler
    return () => { if (escapeRef.current === handler) escapeRef.current = null }
  }, [escapeRef, commitCtx, query, author])

  const loadMore = async (): Promise<void> => {
    if (loading || history?.next == null || !history.tip) return
    // Scroll events repeat before the next paint. Hold this offset until the
    // page lands or the user explicitly retries, so the same page is not requested twice.
    if (pagingOffset.current === history.next) return
    const offset = history.next
    pagingOffset.current = offset
    moreRequest.current?.abort()
    const controller = new AbortController()
    moreRequest.current = controller
    setLoading(true); setError('')
    const result = await fetchHistory({
      repoPath,
      ref: branchRef,
      tip: history.tip,
      offset: String(offset),
      ...(debouncedQuery ? { query: debouncedQuery } : {}),
      ...(author ? { author } : {}),
    }, controller.signal)
    if (controller.signal.aborted) return
    setLoading(false)
    if (result.ok) setHistory({ ...result, commits: [...history.commits, ...result.commits] })
    else setError(result.error)
    // Leave pagingOffset set. Clearing it here would let the still-attached
    // scroll handler request this same offset again before the next paint.
  }

  const reloadHistory = (): void => {
    freshAuthors.current = true
    forgetAuthors(repoPath)
    setRevision(value => value + 1)
  }

  const retryHistory = (): void => {
    pagingOffset.current = null
    if (history) void loadMore()
    else reloadHistory()
  }

  const copyFromMenu = (text: string): void => {
    setCommitCtx(null)
    void writeClipboard(text).then(ok => {
      if (ok) emitToast(t('hover.copied'), 'success')
    })
  }

  const sendCommitToChat = (item: HistoryCommit): void => {
    setCommitCtx(null)
    void sendReferenceToChat(formatCommitChatRef(item.oid, item.subject)).then(outcome => {
      if (outcome === 'inserted') emitToast(t('sentToChat'), 'success')
      else if (outcome === 'copied') emitToast(t('copiedRefForChat'), 'success')
    })
  }

  const hasFilter = debouncedQuery !== '' || author !== ''

  return <div className={css.panel} data-commit-history="" role="region" aria-label={t('graphTitle')}>
    <div className={css.heading}>
      {onToggleBranches !== undefined && (
        <button
          type="button"
          className={`${css.iconButton} ${!branchesHidden ? css.iconButtonActive : ''}`}
          title={t(branchesHidden ? 'graphShowBranches' : 'graphHideBranches')}
          aria-label={t(branchesHidden ? 'graphShowBranches' : 'graphHideBranches')}
          aria-pressed={!branchesHidden}
          onClick={onToggleBranches}
        >
          <IconPanelLeftOutlineRegular size={14} />
        </button>
      )}
      <span className={css.branch} title={branch}>{branch}</span>
      <select className={css.authorFilter} aria-label={t('graphAuthorFilter')} value={author} onChange={event => setAuthor(event.target.value)}>
        <option value="">{t('graphAllAuthors')}</option>
        {authors.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
      {authorsError && (
        <span className={css.authorError} role="alert" title={authorsError}>
          <span>{t('graphAuthorsFailed')}</span>
          <button type="button" className={css.textButton} onClick={() => setAuthorsRevision(value => value + 1)}>
            {t('graphRetry')}
          </button>
        </span>
      )}
      <input className={css.search} value={query} onChange={event => setQuery(event.target.value)}
        placeholder={t('graphSearchPlaceholder')} aria-label={t('graphSearch')} spellCheck={false} />
      {history && <span className={css.loaded} title={t('graphLoaded', { count: commits.length })}>{t('graphLoaded', { count: commits.length })}</span>}
      <div className={css.headingActions}>
        <button type="button" className={css.iconButton} title={t('graphRefresh')} aria-label={t('graphRefresh')}
          disabled={loading} onClick={reloadHistory}><IconRefreshOutlineRegular size={14} /></button>
        <button type="button" className={css.iconButton} title={t('graphCloseWindow')} aria-label={t('graphCloseWindow')} onClick={onClose}><IconCloseOutlineRegular className={css.closeIcon} size={12} /></button>
      </div>
    </div>
    <div className={css.columns} aria-hidden="true"><span style={{ width: graphWidth }}>{t('graphColumn')}</span><span>{t('graphCommit')}</span><span>{t('graphAuthor')}</span><span>{t('graphDate')}</span></div>
    <div ref={listRef} className={css.list} role="listbox" aria-label={t('graphCommits')} aria-busy={loading}
      onScroll={event => {
        const el = event.currentTarget
        if (!shouldAutoLoadHistory(el, { loading, hasNext: history?.next != null, failed: error !== '' })) return
        void loadMore()
      }}
      onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !visible.length) return
        event.preventDefault(); event.stopPropagation()
        const at = visible.findIndex(({ item }) => item.oid === selectedOid)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
          : Math.max(0, Math.min(visible.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))
        const oid = visible[next]?.item.oid
        if (oid) {
          setSelected(oid)
          const row = listRef.current?.querySelector<HTMLButtonElement>(`[data-oid="${oid}"]`)
          row?.focus(); row?.scrollIntoView({ block: 'nearest' })
        }
      }}>
      {visible.map(({ item, index }) => <button key={item.oid} type="button" role="option" aria-selected={item.oid === selectedOid}
        data-oid={item.oid} tabIndex={item.oid === selectedOid ? 0 : -1}
        className={`${css.row} ${item.oid === selectedOid ? css.selected : ''}`}
        onClick={() => setSelected(item.oid)}
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setSelected(item.oid)
          setCommitCtx({ commit: item, x: event.clientX, y: event.clientY })
        }}>
        <GraphNode row={graph.rows[index] ?? { lane: 0, incoming: false, edges: [] }} width={graphWidth} filtered={filtered} />
        <span className={css.subject} title={item.subject}>{item.subject}</span>
        <span className={css.author} title={item.author}>{item.author}</span>
        <time className={css.date} title={new Date(item.date).toLocaleString()} dateTime={item.date}>{formatCommitDate(item.date)}</time>
        <code className={css.hash}>{item.oid.slice(0, 7)}</code>
      </button>)}
      {!loading && !visible.length && !error && <div className={css.state}>{t(commits.length || hasFilter ? 'graphNoMatches' : 'graphEmpty')}</div>}
      {loading && <div className={css.state} role="status">{t('graphLoading')}</div>}
    </div>
    {(error || history?.next != null) && <div className={css.footer}>
      {error && <span className={css.error} role="alert" title={error}>{error}</span>}
      {error && <button type="button" className={css.textButton} disabled={loading} onClick={retryHistory}>{t('graphRetry')}</button>}
      {history?.next != null && !error && <button type="button" className={css.textButton} disabled={loading} onClick={() => void loadMore()}>{t('graphMore')}</button>}
    </div>}
    <div ref={detailHost} className={css.detailHost}>
      {detail && detail.oid === selectedOid && <Detail key={detail.oid} detail={detail} t={t} />}
      {selectedOid && detail?.oid !== selectedOid && <div className={`${css.state} ${css.detailState}`} role={detailError ? 'alert' : 'status'}>
        <span className={detailError ? css.error : undefined}>{detailError || t('graphLoading')}</span>
        {detailError && <button type="button" className={css.textButton} onClick={() => setDetailRevision(value => value + 1)}>{t('graphRetry')}</button>}
      </div>}
    </div>
    {commitCtx !== null && typeof document !== 'undefined' && document.body !== null && createPortal(
      <div
        ref={ctxCardRef}
        className={css.ctxCard}
        style={ctxPos ?? CTX_MEASURE}
        role="menu"
        data-commit-ctx=""
        aria-label={commitCtx.commit.oid.slice(0, 7)}
      >
        <div className={css.ctxHeader} title={`${commitCtx.commit.oid} — ${commitCtx.commit.subject}`}>
          <code>{commitCtx.commit.oid.slice(0, 7)}</code>
          <span>{commitCtx.commit.subject}</span>
        </div>
        <button type="button" role="menuitem" className={css.ctxItem} onClick={() => copyFromMenu(commitCtx.commit.oid)}>
          <IconCopyOutlineRegular size={14} />
          <span>{t('graphCopySha')}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className={css.ctxItem}
          onClick={() => {
            const msg = detail && detail.oid === commitCtx.commit.oid && detail.body
              ? `${detail.subject}\n\n${detail.body}`
              : commitCtx.commit.subject
            copyFromMenu(msg)
          }}
        >
          <IconCopyOutlineRegular size={14} />
          <span>{t('graphCopyMessage')}</span>
        </button>
        {onCreateBranchFromCommit !== undefined && (
          <button
            type="button"
            role="menuitem"
            className={css.ctxItem}
            onClick={() => {
              const { commit, x: cx, y: cy } = commitCtx
              setCommitCtx(null)
              onCreateBranchFromCommit(commit.oid, { x: cx, y: cy })
            }}
          >
            <IconBranchOutlineRegular size={14} />
            <span>{t('graphCreateBranchFromCommit')}</span>
          </button>
        )}
        {onCreateWorktreeFromCommit !== undefined && (
          <button
            type="button"
            role="menuitem"
            className={css.ctxItem}
            onClick={() => {
              const { commit, x: cx, y: cy } = commitCtx
              setCommitCtx(null)
              onCreateWorktreeFromCommit(commit.oid, { x: cx, y: cy })
            }}
          >
            <IconProjectAddOutlineRegular size={14} />
            <span>{t('graphCreateWorktreeFromCommit')}</span>
          </button>
        )}
        <button type="button" role="menuitem" className={css.ctxItem} onClick={() => sendCommitToChat(commitCtx.commit)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M14 2.5 L7.2 9.3 M14 2.5 L9.8 14 L7.2 9.3 L2.5 6.7 L14 2.5 Z"
              stroke="currentColor"
              strokeWidth={1.3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{t('graphSendToChat')}</span>
        </button>
      </div>,
      document.body,
    )}
  </div>
}
