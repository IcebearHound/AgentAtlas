import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, FileQuestion, FolderOpen, Lightbulb, MessageSquareText, Network, ScanSearch, Search, ShieldAlert, Target, Telescope, UserRound, X } from 'lucide-react'
import type { Insight, KnowledgeMap, Topic } from '../core/knowledge.ts'
import { brief, type Concept, type Mark, type Marks, type Session } from '../core/types.ts'
import type { Reference } from '../core/directionFacts.ts'
import { Blank, MASTERY, masteryKeys, shortDate } from './shared.tsx'
import type { Overview } from './useDirections.ts'

export function KnowledgeNav({ detailed, back, change, project, session, total, sideScope }: {
  sideScope?: string
  detailed: boolean; back?: () => void; change: (detailed: boolean) => void; project?: () => void; session: Session; total?: number
}) {
  return <div className="knowledge-nav">
    <button className="knowledge-back" aria-label="返回上一步" disabled={!back} title="返回上一步 (Alt + ←)" onClick={back}>
      <ArrowLeft size={16}/><span>上一步</span>
    </button>
    <div className="knowledge-layers" role="group" aria-label="知识层次">
      <button aria-pressed={!detailed} onClick={() => change(false)}><Target size={15}/>目标知识</button>
      <button aria-pressed={detailed} aria-label="技术细节" title={total == null ? '打开所选侧聊的技术细节' : undefined}
        onClick={() => change(true)}><Network size={15}/>技术细节{total != null && <small>{total}</small>}</button>
    </div>
    <div className="knowledge-scope" title={session.title + (session.thread ? ' · ' + session.thread : '')}>
      <MessageSquareText size={14}/><span>{sideScope || (session.source === 'demo' ? '示例对话' : session.source === 'codex' ? '仅此对话' : '仅此文件')}</span>
      {session.thread && !sideScope && <code>{session.thread.slice(-8)}</code>}
    </div>
    {project && <button className="project-knowledge" aria-label="查看项目知识" title={'查看项目知识 · ' + session.project} onClick={project}>
      <FolderOpen size={15}/><span>项目知识</span><ArrowUpRight size={14}/>
    </button>}
  </div>
}

interface Props {
  data: KnowledgeMap
  book: Overview
  selected?: string
  choose: (id: string) => void
  query?: string
  search: (value?: string) => void
  gaps: boolean
  filter: (value: boolean) => void
  marks: Marks
  topicSides: Map<string,Session>
  sideRatings: Map<string,Marks>
  mark: (id: string, value: Mark, side?: Session) => void
  reveal: (source: Reference) => void
  details: (side?: Session) => void
  concepts: Concept[]
  concept: (id: string) => void
  scroll: Map<string,number>
  reset: () => void
}
const groups = {
  knowledge: { label:'已经弄清什么', tone:'green', icon:Lightbulb },
  limit: { label:'限制与反例', tone:'amber', icon:ShieldAlert },
  open: { label:'还要确认什么', tone:'amber', icon:CircleHelp },
  proposal: { label:'提出的做法', tone:'blue', icon:Telescope },
}
const topicKey = (t: Topic) => 'topic:' + (t.ratingId || t.id)
// Typeset simple inline identifiers only. Keep unfamiliar TeX intact and
// leave the original statement untouched for search and evidence navigation.
function inline(text: string) {
  if (!text.includes('$')) return text
  return text.split(/(\$[^$\n]+\$)/).map((part,i) => {
    if (!(i % 2)) return part
    const value = part.slice(1,-1).replace(/\\mathrm\{(\w+)\}/g,'$1')
      .replace(/\\gamma\b/g,'γ').replace(/\\alpha\b/g,'α').replace(/\\beta\b/g,'β')
    const match = value.match(/^([\p{L}\d.]+)(?:_(?:\{(\w+)\}|(\w+)))?(\s*[=<>]\s*[\p{L}\d.]+)?$/u)
    if (!match) return part
    return <span className="inline-symbol" key={i}>{match[1]}{(match[2] || match[3]) && <sub>{match[2] || match[3]}</sub>}{match[4]}</span>
  })
}
function Section({ topic, kind, reveal }: Pick<Props,'reveal'> & { topic: Topic; kind: Insight['kind'] }) {
  const [expanded, expand] = useState(false)
  const list = topic.insights.filter(i => i.kind === kind)
  if (!list.length) return null
  const {label,tone,icon:Icon} = groups[kind]
  const shown = kind === 'knowledge' && list[1]?.basis!=='早期复盘' ? 2 : 1
  return <section className={'insight-section ' + tone}>
    <h3><Icon size={17}/>{topic.number && kind === 'knowledge' ? '公开报告的发现' : label}</h3>
    {list.slice(0,expanded ? undefined : shown).map((i,n) =>
      <div className="insight" key={i.sources[0].source.id + '/' + n}>
        <p data-fragment>{(i.label || i.basis) && <b>{i.label || i.basis} · </b>}{inline(i.text)}</p>
        <div className="insight-origin">
          {i.sources.map(({source,label,text}, k) => <button key={k} title={text + '\n定位这条记录'} onClick={() => reveal(source)}>
            {i.basis==='早期复盘'?'早期复盘 · ':''}{label}{source.time ? ' · ' + shortDate(source.time) : ''}<ArrowUpRight size={13}/>
          </button>)}
        </div>
      </div>)}
    {list.length > shown && <button className="show-insights" onClick={() => expand(!expanded)}>
      {expanded ? '收起' : '再看 ' + (list.length-shown) + ' 条' }<ChevronDown size={13} style={{transform:expanded?'rotate(180deg)':undefined}}/>
    </button>}
  </section>
}
function TopicReader({ topic, marks, mark, topicSides, sideRatings, book, concept, concepts, reveal, details, scroll }: Props & { topic: Topic }) {
  const key = topicKey(topic)
  const side = topicSides.get(topic.id)
  const rating = (side ? sideRatings.get(side.id)?.[key] : marks[key]) || { state:'unconfirmed' }
  const evidence = new Set(topic.insights.flatMap(p => p.sources.map(s => s.source.id)))
  const related = topic.number ? [] : concepts.filter(c => c.group !== '语言' && c.group !== '项目模块' && c.group !== '项目术语' &&
    c.entries.some(e => evidence.has(e.id))).slice(0,5)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (ref.current) ref.current.scrollTop = scroll.get(key) || 0 }, [key,scroll])
  const question = topic.problem || topic.question?.text
  const target = question && question!==topic.label && question!==book.map?.goals[0]?.title
  const isFeedback = topic.insights.some(i=>i.basis==='后续反馈')
  return <article className="topic-reader" ref={ref} aria-label="知识要点" onScroll={e => scroll.set(key,e.currentTarget.scrollTop)}>
    <header><h2>{inline(topic.label)}</h2>
      {topic.side && <small>侧聊 · {topic.side}</small>}
      {topic.period && <small>本地复盘 · {topic.period}</small>}
    </header>
    {topic.number && topic.question ?
      <button className="topic-question original-question" onClick={() => reveal(topic.question!)}>
        <span><b>问题 {topic.number} · 查看原文 <ArrowUpRight size={13}/></b>
          {topic.problem && inline(topic.problem.startsWith(topic.label) ? topic.problem.slice(topic.label.length).replace(/^[：:?\s？。]+/,'') : topic.problem)}</span>
      </button> :
      target && topic.problem && <section className="topic-problem">
        {topic.problemSource ? <button title="查看问题依据" onClick={()=>reveal(topic.problemSource!)}>
          <b>要解决什么</b><ArrowUpRight size={14}/>
        </button> : <b>要解决什么</b>}
        <p data-fragment>{topic.problem}</p>
      </section>}
    {target && !topic.problem && topic.question && topic.insights.length > 0 &&
      <button className="topic-question" title={topic.question.text} onClick={() => reveal(topic.question!)}>
        <MessageSquareText size={15}/><span>当时的目标 · {brief(topic.question.text,90)}</span><ArrowUpRight size={13}/>
      </button>}
    {!topic.insights.length && <p className="no-conclusion"><FileQuestion size={15}/>还没有可对应到这个问题的公开答复。</p>}
    {(isFeedback || !topic.period ? ['knowledge','open','limit','proposal'] as const : ['knowledge','limit','open','proposal'] as const).map(kind =>
      <Section key={kind} topic={topic} kind={kind} reveal={reveal}/>)}
    <div className="topic-rating">
      <h3><UserRound size={16}/>我对这个问题的理解</h3>
      {!!book.sides.streams.length && <small>标注保存在{side ? '侧聊 · ' + brief(side.title,45) : '主对话'}</small>}
      <div className="mastery-select">{masteryKeys.map(k => {
        const { tone, label, icon: Icon } = MASTERY[k]
        return <button key={k} className={tone + (rating.state === k ? ' selected' : '')} aria-pressed={rating.state === k}
          onClick={() => mark(key,{...rating,state:k},side)}><Icon size={14}/>{label}{rating.state === k && <Check size={13}/>}</button>
      })}</div>
    </div>
    <div className="topic-links">
      {related.map(c => <button key={c.id} title="同一条记录中提到" onClick={() => concept(c.id)}>{c.label}</button>)}
      <button onClick={() => details(side)}>{side ? '打开侧聊的技术细节' : '查看技术细节'}<ChevronRight size={13}/></button>
    </div>
  </article>
}
export function KnowledgeGoals(props: Props) {
  const { data, selected, choose, book, reveal, marks, scroll, gaps, filter, query, search } = props
  const { title, goal } = data
  const term = query?.trim().toLowerCase()
  const topics = !term ? data.topics : data.topics.flatMap(t => {
    if ([t.label,t.problem,t.number ? undefined : t.question?.text].some(s=>s?.toLowerCase().includes(term))) return [t]
    const insights = t.insights.filter(i=>[i.label,i.text].some(s=>s?.toLowerCase().includes(term)))
    return insights.length ? [{...t,insights}] : []
  })
  const boundaries = topics.filter(t => !t.insights.some(i=>i.kind==='knowledge') || t.insights.some(i => i.kind === 'open' || i.kind === 'limit'))
  const list = gaps ? boundaries : topics
  const active = list.find(t => t.id === selected) || list[0]
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (ref.current && !book.pending) ref.current.scrollTop = scroll.get('index') || 0
  }, [scroll,book.pending,selected])
  if (book.pending) return <div className="blank"><progress max={100} value={book.progress}/>正在还原完整目标 · {book.progress}%</div>
  return <section className={'knowledge-goals' + (selected && active ? ' reading-topic' : '')}>
    <header className="knowledge-goal">
      <div className="goal-compass"><Target size={24}/></div>
      <div><small>{goal ? '对话总目标' : '对话主题'}<i/>{book.scope}
        {book.error && <button onClick={book.retry}>重试</button>}
        {book.scope === '截至历史片段' && <button onClick={props.reset}>回到全程</button>}
      </small>
      <h1>{title}{goal && <button title="查看目标原文" aria-label="查看目标原文" onClick={() => reveal(goal)}><ArrowUpRight size={17}/></button>}</h1></div>
    </header>
    {query != null && <div className="chat-search"><label className="search-box"><Search size={15}/>
      <input autoFocus aria-label="搜索目标与知识" placeholder="搜索目标、问题和结论…" value={query}
        onChange={e=>search(e.target.value)} onKeyDown={e=>{ if (e.key==='Escape') search() }}/>
      <button onClick={()=>search()} aria-label="关闭知识搜索"><X size={15}/></button></label></div>}
    {data.topics.length ? <div className="topic-split">
      <div className="topic-nav">
        <div className="topic-tabs">
          <button aria-pressed={!gaps} onClick={() => filter(false)}><BookOpen size={15}/>关键问题 {topics.length}</button>
          <button aria-pressed={gaps} onClick={() => filter(true)}><ScanSearch size={15}/>边界与缺口 {boundaries.length}</button>
        </div>
        <div className="topic-list" ref={ref} onScroll={e => scroll.set('index',e.currentTarget.scrollTop)}>
          {list.map(t => {
            const boundary = t.insights.find(i=>i.kind==='open') || t.insights.find(i=>i.kind==='limit')
            const lead = gaps && boundary || t.insights[0]
            const follow = boundary?.basis==='后续反馈'
            const side = props.topicSides.get(t.id)
            const state = (side ? props.sideRatings.get(side.id) : marks)?.[topicKey(t)]?.state
            return <button className="topic-link" key={t.id} data-question={t.number} aria-pressed={t === active} onClick={() => choose(t.id)}>
              <strong>{inline(t.label)}{t.side && <small className="blue">侧聊 · {brief(t.side,13)}</small>}{state && state !== 'unconfirmed' && <small className={MASTERY[state].tone}>{MASTERY[state].label}</small>}</strong>
              <span>{lead?.kind === 'proposal' ? '提议 · ' : lead?.kind === 'open' ? '待确认 · ' : lead?.kind==='limit' ? '限制 · ' : ''}{inline(lead?.text || '待回答')}</span>
              {boundary && !gaps && lead!==boundary && (follow || boundary.kind==='open' && !t.period) &&
                <em>{follow?'后续反馈':'待确认'} · {inline(boundary.text)}</em>}
              <ChevronRight size={15}/>
            </button>
          })}
          {!list.length && <p className="body-copy">{term ? '当前范围没有匹配的知识。' : '记录中暂未指出限制或待确认项。'}</p>}
        </div>
      </div>
      {active && <TopicReader {...props} key={active.id} topic={active}/>}
    </div> : <Blank icon={Telescope} title="还没有可归纳的结论" hint="只有操作记录时，不把文件或工具当成目标知识。">
      <button className="btn" onClick={() => props.details()}>查看技术细节</button>
    </Blank>}
  </section>
}
