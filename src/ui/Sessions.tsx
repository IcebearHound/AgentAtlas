import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Archive, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronLeft, ChevronRight, CircleAlert, FileJson, Folder, FolderOpen, Folders, GitFork, HardDrive, Layers3, LoaderCircle, MessageSquare, Network, RefreshCw, Search, Upload, X } from 'lucide-react'
import { demo } from '../core/demo.ts'
import { PROJECT_LIMIT, projectHandle, type CheckLinks, type Marks, type Segment, type Session } from '../core/types.ts'
import { buildAtlas } from '../core/tree.ts'
import { knowledgeMap } from '../core/knowledge.ts'
import { indexDirections } from '../core/directionFacts.ts'
import { buildDirections } from '../core/directions.ts'
import { threadFamilies, lineageLabel } from '../core/families.ts'
import { Blank, Dialog, shortDate, size, STATUS } from './shared.tsx'
import { desktop, panel, request, standalone } from './bridge.ts'
import { canJump, CodexButton } from './Desktop.tsx'
import type { Source } from './useSource.ts'
import { ProjectMatrix } from './ProjectMatrix.tsx'
import type { ProjectTerm } from '../core/terms.ts'

export function SessionPicker({ source, close, open, upload, project, error }: {
  error: (message: string) => void
  source: Source; close: () => void; open: (s: Session) => void; upload: () => void; project: (key: string) => void
}) {
  const { segment, catalog, archives, scanning, refresh, imports } = source
  const [query, search] = useState('')
  const [chosen, choose] = useState<string>()
  useEffect(() => {
    // The automatic first-launch picker already has a fresh catalog.
    if (source.pickFirst) source.showPicker(false)
    else void refresh(archives)
  }, [])
  const term = query.trim().toLowerCase()
  const matches = useMemo(() => [...imports, ...catalog.sessions].filter(s => !term ||
    [s.title, s.thread, s.cwd, s.project].some(str => str?.toLowerCase().includes(term))), [term, catalog, imports])
  const projects = new Map<string, Session[]>()
  for (const s of matches) {
    const key = s.source === 'import' ? 'imports' : projectHandle(s)
    if (!projects.has(key)) projects.set(key, [])
    projects.get(key)!.push(s)
  }
  const selected = chosen != null && projects.has(chosen) ? chosen : undefined
  const list = selected == null ? matches : projects.get(selected)!
  return <Dialog title="切换项目与会话" icon={Folders} className="switch-dialog" close={close}
    footer={<>
      <button className="text-button" onClick={() => open(demo.session)}><BookOpen size={15} />打开示例会话</button>
      {desktop && <CodexButton error={error}/>}
      <span className="grow" />
      {!standalone && catalog.sessions[0]?.source !== 'trace' && <label className="checkbox"><input type="checkbox" checked={archives} onChange={e => refresh(e.target.checked)} />包含归档</label>}
      <button className="btn primary" onClick={upload}><Upload />导入记录</button>
    </>}>
    <div className="switch-search">
      <label className="search-box"><Search /><input data-initial value={query} placeholder="搜索项目、对话标题或会话 ID" onChange={e => search(e.target.value)} />
        {!!query && <button className="icon small" onClick={() => search('')} aria-label="清空搜索"><X /></button>}</label>
      {!standalone && <button className="btn" disabled={scanning} onClick={() => refresh(archives)}><RefreshCw className={scanning ? 'spin' : ''} />刷新</button>}
    </div>
    <div className="switch-main">
      <nav className="project-list">
        <button onClick={() => choose(undefined)} className={selected == null ? 'active' : ''}><Layers3 />全部会话<span>{matches.length}</span></button>
        {[...projects].map(([key, sessions]) =>
          <button key={key} className={selected === key ? 'active' : ''} onClick={() => choose(key)} title={sessions[0].cwd}>
            {key === 'imports' ? <FileJson /> : selected === key ? <FolderOpen /> : <Folder />}
            <b>{key === 'imports' ? '手动导入' : sessions[0].project}</b><span>{sessions.length}</span>
          </button>)}
      </nav>
      <div className="session-scroll" key={JSON.stringify([selected, term])}>
        {selected != null && list[0]?.source === 'codex' &&
          <button className="project-link" title={list[0].cwd} onClick={() => project(selected)}>
            <Network /><span><strong>查看项目总览</strong><small>{list[0].cwd || '未指定项目路径'}</small></span><ArrowRight /></button>}
        {!standalone && !catalog.connected && !scanning && <p className="notice"><HardDrive />未找到本机 Codex 会话。可以导入记录，或在启动前设置 CODEX_HOME。</p>}
        {catalog.unavailable > 0 && <p className="notice"><CircleAlert />有 {catalog.unavailable} 份记录暂时无法读取。</p>}
        <SessionRows list={list}>{s => <div key={s.id} className="session-item">
          <button className={`session-row ${s.id === segment.session.id ? 'current' : ''}`}
          title={`${s.title}\n${s.cwd}\n${s.thread || ''}`} onClick={() => open(s)}>
          <span className="file-icon">{s.archived ? <Archive /> : s.parentThread ? <GitFork /> : <MessageSquare />}</span>
          <span className="grow"><strong>{s.title}</strong><small>{panel && catalog.preferred === s.id && '本对话 · '}{s.project} · {size(s.size)} {s.archived ? '· 已归档' : ''} {s.parentThread ? '· ' + lineageLabel(s) : ''}</small></span>
          {s.id === segment.session.id ? <Check className="check" size={16} /> : null}
          <time>{shortDate(s.updated)}</time>
          </button>
          {canJump(s) && <CodexButton session={s} error={error}/>}
        </div>}</SessionRows>
        {!list.length && !scanning && <Blank icon={standalone ? FileJson : Search} title={term ? '没有匹配的会话' : '还没有可用会话'}
          hint={standalone ? '离线版可以手动导入 JSONL 或 JSON 快照。要自动识别项目，请使用本地启动器或 VS Code 扩展。' : '可以切换归档范围、导入文件，或先查看示例。'} />}
        {scanning && !list.length && <Blank icon={LoaderCircle} title="正在读取本机索引…" />}
      </div>
    </div>
  </Dialog>
}

// Search the whole catalog but mount rows in batches as the user scrolls.
const batch = 60
function SessionRows({ list, children }: { list: Session[]; children: (s: Session) => ReactNode }) {
  const [limit, setLimit] = useState(batch)
  const more = useRef<HTMLButtonElement>(null)
  const next = () => setLimit(n => n + batch)
  useEffect(() => {
    const target = more.current
    if (!target) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) next()
    }, { root: target.parentElement, rootMargin: '600px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [limit, list.length])
  return <>
    {list.slice(0, limit).map(children)}
    {list.length > limit && <button className="btn" ref={more} onClick={next}>显示更多会话（{limit} / {list.length}）</button>}
  </>
}

export function SegmentPicker({ segment, close, jump }: { segment: Segment; close: () => void; jump: (percent: number) => void }) {
  const { start, end, session } = segment
  const total = session.size
  const [percent, set] = useState(() => Math.floor(start / total * 1000) / 10)
  return <Dialog title="定位日志片段" icon={FileJson} close={close} className="segment-picker" footer={<>
    <button className="text-button" onClick={() => jump(0)}>从头查看</button>
    <span className="grow" /><button className="btn" onClick={() => jump(100)}>最新片段</button>
    <button className="btn primary" onClick={() => jump(percent)}>跳转<ArrowRight /></button>
  </>}>
    <div className="row between"><h4>当前片段</h4><small>{size(start)} – {size(end)} / {size(total)}</small></div>
    <div className="segment-coverage">
      <span style={{ left: start / total * 100 + '%', width: (end - start) / total * 100 + '%' }} />
    </div>
    <div className="row between"><h4>跳转到文件位置</h4>
      <output>{percent}% · {size(Math.floor(percent / 100 * total))}</output>
    </div>
    <input type="range" aria-label="文件位置百分比" min="0" max="100" step="0.1" value={percent}
      onChange={e => set(Number(e.target.value))} />
    <div className="row between"><small>开头</small><small>末尾</small></div>
    <p className="muted-copy">按文件字节定位，不代表时间进度。跳转后从附近的完整记录向后读取；选择“最新片段”返回末尾。</p>
  </Dialog>
}

function ProjectKnowledge({ segments, sessions, open }: { segments: (Segment|null)[]; sessions: Session[]; open: (s: Session) => void }) {
  const maps = useMemo(() => segments.map(segment => segment &&
    knowledgeMap(buildDirections(indexDirections(segment.entries), segment.session.title))), [segments])
  return <div className="project-findings">
    {maps.map((data, i) => {
      const s = sessions[i]
      const brief = data?.topics.flatMap(t => t.insights.slice(0,1).map(p => ({ t, p }))).slice(0,2)
      return <article key={s.id}>
        <button onClick={() => open(s)}><MessageSquare size={16}/><strong>{s.title}</strong>
          {s.thread && <code>{s.thread.slice(-8)}</code>}<ArrowUpRight size={16}/></button>
        {data && data.title !== s.title && <p>{segments[i]?.start ? '最近目标' : '对话目标'} · {data.title}</p>}
        {brief?.length ? brief.map(({ t, p }) => <div key={t.id}>
          <b>{t.label} · {p.kind === 'knowledge' ? '发现' : p.kind === 'proposal' ? '探索中' : p.kind === 'open' ? '待确认' : '限制'}</b>
          <span>{p.text}</span>
        </div>) : <p>{data ? '本段没有可归纳的公开结论。' : '这段记录暂时无法读取。'}</p>}
        <button className="text-button" onClick={() => open(s)}>查看这条对话的完整知识边界<ChevronRight size={14}/></button>
      </article>
    })}
  </div>
}

export interface ProjectPosition { tab: 'overview' | 'family' | 'matrix' | 'knowledge'; page: number }
export function Project({ sessions, marks, terms, checks, open, close, refresh, position, move }: {
  sessions: Session[]; marks: Marks; terms: ProjectTerm[]; checks: CheckLinks; open: (s: Session, concept?: string, full?: boolean, knowledge?: boolean) => void
  close: () => void; refresh: () => Promise<unknown>; position: ProjectPosition; move: (p: ProjectPosition) => void
}) {
  const [segments, setSegments] = useState<(Segment | null)[]>([])
  const [error, setError] = useState('')
  const pages = Math.ceil(sessions.length / PROJECT_LIMIT)
  const page = Math.min(position.page, Math.max(0, pages - 1))
  const setPage = (n: number) => move({ ...position, page: n })
  const switchTab = (tab: ProjectPosition['tab']) => move({ page, tab })
  const [selected, select] = useState('')
  const [attempt, retry] = useState(0)
  const lineage = position.tab === 'family', matrix = position.tab === 'matrix', knowledge = position.tab === 'knowledge'
  const groups = useMemo(() => threadFamilies(sessions), [sessions])
  const nested = sessions.length - groups.length
  const current = sessions.slice(page * PROJECT_LIMIT, (page + 1) * PROJECT_LIMIT)
  const key = current.map(s => s.id).join(':')
  useEffect(() => {
    let active = true
    setError(''); setSegments([]); select('')
    if (current.length) request<(Segment | null)[]>({ method: 'project', ids: current.map(s => s.id) })
      .then(s => { if (active) setSegments(s) }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [key, attempt])
  const rows = useMemo(() => segments.length === current.length && segments.every((s, i) => !s ||
    s.session.id === current[i]?.id && projectHandle(s.session) === projectHandle(current[i]))
    ? segments.map(s => s?.entries.length ? buildAtlas(s.entries, s.session, {}, terms, checks) : null) : [], [segments, key, terms, checks])
  const concepts = new Map<string, { label: string; sessions: number }>()
  for (const a of rows) for (const c of a?.concepts ?? []) {
    const existing = concepts.get(c.id)
    concepts.set(c.id, { label: c.label, sessions: (existing?.sessions || 0) + 1 })
  }
  const bins = [...concepts].sort((a,b) => b[1].sessions - a[1].sessions)
  const count = rows.reduce((n,a) => n + (a?.nodes.length ?? 0), 0)
  const fails = rows.reduce((n,a) => n + (a?.nodes.filter(v => v.status === 'failed').length ?? 0), 0)
  return <section className="project-overview">
    <div className="project-content">
      <button className="text-button" onClick={close}><ChevronLeft size={14} />返回对话</button>
      <header className="project-head">
        <div><h1><FolderOpen />{sessions[0]?.project || '项目总览'}</h1><p>{sessions[0]?.cwd}</p></div>
        <button className="btn" onClick={async () => { await refresh(); setPage(0); retry(attempt + 1) }}><RefreshCw />刷新分析</button>
      </header>
      <div className="switcher project-tabs floating">
        <button className={position.tab === 'overview' ? 'chosen' : ''} onClick={() => switchTab('overview')}><Layers3 />探索概览</button>
        <button className={knowledge ? 'chosen' : ''} onClick={() => switchTab('knowledge')}><BookOpen />项目知识</button>
        <button className={matrix ? 'chosen' : ''} onClick={() => switchTab('matrix')}><Network />知识对照</button>
        <button className={lineage ? 'chosen' : ''} onClick={() => switchTab('family')}><GitFork />会话关系 · {nested}</button>
      </div>
      {lineage ? <>
        <p className="hint">共 {groups.length} 个顶层会话、{nested} 条关联。只连接本项目索引中明确记录的父子或派生关系，与单次对话内的推断分支分开。</p>
        <div className="families">{groups.map(family => <section className="family" key={family[0].session.id}>
          {family.map(({ session: s, parent, depth, direct }) => {
            const Icon = depth ? GitFork : MessageSquare
            return <div className="family-row" key={s.id} style={{ paddingLeft: Math.min(depth, 5) * 20 }}>
              <button className="result-row" onClick={() => open(s)}>
                <span className="file-icon"><Icon /></span>
                <span className="grow"><b>{s.title}</b>
                  <small>{parent ? lineageLabel(s) : s.parentThread ? '本范围未找到上游' : '主会话'}
                    {s.agentRole ? ' · ' + s.agentRole : ''}{direct ? ' · ' + direct + ' 个直接分支' : ''} · {size(s.size)}</small></span>
                <time>{shortDate(s.updated)}</time><ArrowUpRight />
              </button>
            </div>
          })}
        </section>)}</div>
      </> : <>
      {!matrix && !knowledge && <div className="project-summary">
        <div><span>项目会话</span><b>{sessions.length}</b></div><div><span>本页探索节点</span><b>{count}</b></div>
        <div><span>本页失败节点</span><b>{fails}</b></div><div><span>本页涉及概念</span><b>{concepts.size}</b></div>
      </div>}
      <p className="hint">按更新时间排序。每页至多 {PROJECT_LIMIT} 个会话，每个读取最近 3 MiB 或 4,800 行；打开单个会话可向前翻阅。</p>
      {!matrix && !knowledge && !!bins.length && <section className="shared-concepts"><h3>概念分布 <small>按涉及的会话数排序</small></h3>
        <div className="chips">{bins.slice(0, 18).map(([id, c]) =>
          <button key={id} className={selected === id ? 'chosen' : ''} onClick={() => select(id === selected ? '' : id)}>{c.label} · {c.sessions}</button>)}</div>
      </section>}
      {!sessions.length ? <Blank title="当前项目暂无本地会话" hint="切换项目，或重新读取索引。" /> : error ? <Blank title="无法分析项目" hint={error} icon={CircleAlert} /> :
        !rows.length ? <Blank icon={LoaderCircle} title="正在分析本页会话…" /> :
          knowledge ? <ProjectKnowledge key={key} segments={segments} sessions={current} open={s => open(s,undefined,false,true)}/> :
          matrix ? <ProjectMatrix key={key} rows={rows} sessions={current} marks={marks} open={open} /> :
          <div className="project-rows">{rows.map((a, i) => {
            const s = current[i]
            if (selected && !a?.concepts.some(c => c.id === selected)) return null
            return <button className="project-row" key={s.id} onClick={() => open(s, undefined, true)}>
              <div className="grow"><strong>{s.title}</strong>
                <small>{shortDate(s.updated)} · {a ? `${a.nodes.length} 节点 · ${a.concepts.length} 概念` : segments[i] ? '本段没有可展示的事件' : '暂时无法读取'}
                  {segments[i]?.start ? ' · 分段' : ''}{s.parentThread ? ' · ' + lineageLabel(s) : ''}</small></div>
              <div className="spark" title="最近 38 个节点：蓝色已记录、绿色通过、红色失败、黄色提议">{a?.nodes.slice(-38).map(n => <i key={n.id} className={STATUS[n.status].tone} title={n.title} />)}</div>
              <span className="open-routes">查看路线树<ArrowUpRight size={15} /></span></button>
          })}</div>}
      {pages > 1 && <div className="page-control"><button className="icon" aria-label="上一页" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft /></button>
        {page + 1} / {pages}<button className="icon" aria-label="下一页" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}><ChevronRight /></button></div>}
      </>}
    </div>
  </section>
}
