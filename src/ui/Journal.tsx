import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Clock, Code2, History, ListFilter, Search, ShieldAlert, X } from 'lucide-react'
import { brief, type Atlas, type Entry } from '../core/types.ts'
import { ACTIONS, Blank, elapsed, formatTime } from './shared.tsx'
import { RecordContent } from './Evidence.tsx'

const filters = {
  all: '所有事件', edit: '文件变更', check: '检查', failed: '失败', message: '消息', tools: '工具与命令',
}
export function searchEntries(entries: Entry[], text: string) {
  const term = text.toLowerCase().trim()
  return !term ? entries : entries.filter(e => [e.title, e.text, e.command, e.output, e.diff, ...e.files || []].some(s => s?.toLowerCase().includes(term)))
}
export function Journal({ entries, atlas, select, review, jump, seek, concept, fromStart }: {
  fromStart: boolean
  entries: Entry[]; atlas: Atlas; select: (e: Entry) => void; review: () => void; jump: (e: Entry) => void; seek: boolean; concept: (id: string) => void
}) {
  const [query, search] = useState('')
  const [kind, filter] = useState<keyof typeof filters>('all')
  const [expanded, expand] = useState<string>()
  const [reverse, setReverse] = useState(!fromStart)
  const [page, setPage] = useState(0)
  const found = useMemo(() => {
    const sorted = searchEntries(entries, query).filter(e => {
      if (kind === 'all') return true
      if (kind === 'failed') return e.result === 'error'
      if (kind === 'edit') return e.kind === 'edit' || e.kind === 'revert'
      if (kind === 'message') return ['task', 'plan', 'note', 'summary', 'end'].includes(e.kind)
      if (kind === 'tools') return ['tool', 'run', 'search', 'read'].includes(e.kind)
      return e.kind === kind
    })
    return reverse ? sorted.reverse() : sorted
  }, [entries, kind, query, reverse])
  useEffect(() => { setPage(0) }, [kind, query, reverse])
  const pageSize = 70
  const last = Math.max(0, Math.ceil(found.length / pageSize) - 1)
  const index = Math.min(page, last)
  return <section className="journal">
    <div className="journal-inner">
      <div className="journal-head">
        <div className="journal-title row"><h2>探索日志 <small>{found.length}</small></h2>
          {entries.some(e => e.result === 'error') && <button className="text-button" onClick={() => review()}><ShieldAlert size={15} />失败复盘</button>}
        </div>
        <label className="search-box"><Search /><input placeholder="搜索命令、文件和输出" value={query} onChange={e => search(e.target.value)} />
          {query && <button className="icon small" aria-label="清空搜索" onClick={() => search('')}><X /></button>}</label>
        <label className="filter-select"><ListFilter /><select aria-label="事件类型" value={kind} onChange={e => filter(e.target.value as keyof typeof filters)}>
          {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <button className="btn" onClick={() => setReverse(!reverse)}><Clock />{reverse ? '最新在前' : '最早在前'}</button>
      </div>
      <div className="log" key={index}>
        {found.slice(index * pageSize, (index + 1) * pageSize).map(e => {
          const [label, Icon] = ACTIONS[e.kind]
          const n = atlas.byEntry.get(e.id)!
          const active = expanded === e.id
          const status = e.result === 'error' ? 'red' : e.result === 'ok' ? 'green' : e.result === 'pending' ? 'amber' : 'gray'
          return <article key={e.id} className={`log-item ${active ? 'open' : ''} ${seek && entries.at(-1)?.id === e.id ? 'now' : ''}`}>
            <button className="log-toggle" aria-expanded={active} onClick={() => expand(active ? undefined : e.id)}>
              <time>{formatTime(e.time)}</time><span className={`log-icon ${status}`}><Icon size={16} /></span>
              <span className="log-type">{label}</span><strong title={e.title}>{brief(e.title, 85)}</strong>
              {e.result === 'error' && <span className="badge red">失败</span>}
              <span className="log-duration">{elapsed(e.duration)}</span>
              <span className="branch-tag">{n.label}</span><ChevronDown size={14} />
            </button>
            {active && <div className="log-detail">
              <RecordContent e={e} />
              {!!n.concepts.length && <div className="chips">{n.concepts.map(id =>
                <button key={id} onClick={() => concept(id)}>{atlas.concepts.find(c => c.id === id)?.label}</button>)}</div>}
              <div className="row">
                <button className="btn" onClick={() => jump(e)}><History />回到此刻</button>
                <button className="btn" onClick={() => select(e)}>定位探索节点<ArrowUpRight /></button>
              </div>
            </div>}
          </article>
        })}
        {!found.length && <Blank icon={Code2} title="没有匹配的事件" hint="换个关键词或调整类型筛选。" />}
      </div>
      {last > 0 && <div className="page-control">
        <button className="icon" aria-label="上一页" disabled={index === 0} onClick={() => setPage(index - 1)}><ChevronLeft /></button>
        {index + 1} / {last + 1}
        <button className="icon" aria-label="下一页" disabled={index === last} onClick={() => setPage(index + 1)}><ChevronRight /></button>
      </div>}
    </div>
  </section>
}
