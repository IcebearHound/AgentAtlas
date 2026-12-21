import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowDownToLine, ArrowUpRight, ArrowUpToLine, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown,
  ExternalLink, GitFork, ListTree, LocateFixed, Search, X } from 'lucide-react'
import { filterRoutes, finding, flattenRoutes, inOutcome, outcomes, routeStates, verdict,
  type Citation, type Outcome, type RouteMap, type RouteNode, type RouteState } from '../core/routeMap.ts'
import { brief } from '../core/types.ts'
import type { Progress } from '../core/progress.ts'
import type { RouteProps } from './Directions.tsx'
import { Blank, shortDate } from './shared.tsx'

export interface RoutePosition { all?: boolean; auto?: boolean; selected?: string | null; folded?: Set<string>; outcome?: Outcome }
interface Props {
  map: RouteMap
  term: string
  position: RoutePosition
  move: (next: RoutePosition) => void
  inspect: RouteProps['inspect']
  single: (task: string, method?: string) => void
  reviewAvailable?: boolean
}
const empty = new Set<string>()
const legend = {
  adopted: ['✓', '采用'], redirected: ['↘', '转向'], discarded: ['×', '淘汰'], open: ['○', '未解决'],
}
function Mark({ state }: { state: RouteState }) {
  const key = verdict(state)
  return <b className={'route-mark ' + key} title={routeStates[state]} aria-label={routeStates[state]}>{legend[key][0]}</b>
}
const pad = (n: number) => String(n).padStart(2,'0')
function clock(ms: number) {
  const d = new Date(ms)
  return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}
function dateRange(start: number, end?: number) {
  const d = new Date(start)
  const offset = -d.getTimezoneOffset()
  const zone = 'UTC' + (offset < 0 ? '−' : '+') + Math.floor(Math.abs(offset) / 60) + (offset % 60 ? ':' + pad(Math.abs(offset) % 60) : '')
  const last = end && new Date(end)
  const range = last && end && (clock(start) !== clock(end) || last.getFullYear() !== d.getFullYear()) ?
    ' — ' + (last.getFullYear() === d.getFullYear() ? '' : last.getFullYear() + ' · ') + clock(end) : ''
  return d.getFullYear() + ' · ' + clock(start) + range + ' (' + zone + ')'
}

type Edge = { id: string; path: string; active: boolean; trunk: boolean }
// All endpoints are live text boxes. This works for long translated names,
// folding and inline evidence, not just a particular number of columns.
function Connections({ nodes, folded, selected }: {
  nodes: RouteNode[]; folded: Set<string>; selected?: string
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [edges, set] = useState<Edge[]>([])
  useLayoutEffect(() => {
    const area = svg.current!.parentElement!
    const anchors = new Map(Array.from(area.querySelectorAll<HTMLElement>('[data-branch]'), el => [el.dataset.branch!, el]))
    const root = area.querySelector<HTMLElement>('.route-origin')!
    const draw = () => {
      const box = area.getBoundingClientRect()
      const paths: Edge[] = []
      for (const [id, child] of anchors) {
        const parent = anchors.get(child.dataset.up || '') || root
        const a = parent.getBoundingClientRect()
        const b = child.getBoundingClientRect()
        const end = b.left - box.left - 5
        const k = b.top - box.top + b.height / 2
        const trunk = parent === root
        const stacked = trunk || b.left < a.right + 12
        const x = (trunk ? a.left + a.width / 2 : stacked ? a.left + 4 : (parent.closest('.route-knot') || parent).getBoundingClientRect().right + 5) - box.left
        const y = (stacked ? (parent.closest('.route-knot') || parent).getBoundingClientRect().bottom + 3 :
          a.top + a.height / 2) - box.top
        let path: string
        if (stacked) {
          const r = Math.max(0, Math.min(10, end - x - 1, k - y))
          path = `M${x} ${y} V${k-r} Q${x} ${k} ${x+r} ${k} H${end}`
        } else {
          const mid = (x + end) / 2
          const r = Math.max(0, Math.min(10, Math.abs(k-y)/2, (end-x)/2))
          const v = Math.sign(k-y) * r
          path = `M${x} ${y} H${mid-r} Q${mid} ${y} ${mid} ${y+v} V${k-v} Q${mid} ${k} ${mid+r} ${k} H${end}`
        }
        paths.push({ id, path, trunk, active: child.classList.contains('in-path') })
      }
      set(paths.sort((a,b) => Number(a.active) - Number(b.active)))
    }
    const observer = new ResizeObserver(draw)
    observer.observe(area)
    for (const el of anchors.values()) observer.observe(el)
    draw()
    return () => observer.disconnect()
  }, [nodes, folded, selected])
  return <svg ref={svg} className="route-links" aria-hidden="true">
    {edges.map(e => <path key={e.id} data-to={e.id} className={(e.trunk ? 'trunk ' : '') + (e.active ? 'active' : '')} d={e.path}/>)}
  </svg>
}

function Details({ node, trail, inspect, single, close, locate }: {
  node: RouteNode; trail: string[]; inspect: Props['inspect']; single: Props['single']; close: () => void; locate: () => void
}) {
  const d = node.detail!
  const [lead, ...more] = d.evidence
  const normalize = (s?:string) => s?.replace(/[\s。；.!?？！,，:：]+/g,'')
  const choiceQuoted = d.decision && normalize(d.decision) === normalize(lead?.text)
  const annotation = (label: string, value: string) => {
    const source = d.evidence.find(e => e.text.includes(value))?.source
    return <><dt>{label}</dt><dd className="route-citations">{source ?
      <button onClick={() => inspect(source)} title="在执行树中核对">{value}<ArrowUpRight size={13}/></button> : value}</dd></>
  }
  const cite = (c: Citation, primary: boolean) => <button onClick={() => inspect(c.source)} title="在执行树中查看原始事件">
    {!primary && <small>{c.source.time != null && clock(c.source.time)} · {c.label}</small>}
    {(!node.taskId || c.quote) ? '「' + c.text + '」' : c.text}<ArrowUpRight size={13}/>
  </button>
  return <aside className="route-detail" aria-label="路线详情">
    <header>
      <button className="route-trail" onClick={locate} title="定位所选路线" aria-label="定位所选路线">
        {[...trail, node.title].map((name, i) => <span key={i}>{i > 0 && <ChevronRight size={14}/>}{name}</span>)}<LocateFixed size={14}/>
      </button>
      {lead && <span>{lead.source.time != null && clock(lead.source.time) + ' · '}{lead.label}</span>}
      {d.code && <code>{d.code.version} · {d.code.commit} · {d.code.file}</code>}
      <button className="icon small" aria-label="收起路线详情" onClick={close}><X/></button>
    </header>
    <dl>
      {annotation('为什么试', d.why || '未记录尝试动机')}
      {lead && <><dt>{choiceQuoted ? '取舍依据' : !node.taskId || lead.quote ? '当时原话' : '原始依据'}</dt><dd className="route-citations">{cite(lead, true)}</dd></>}
      {d.finding && normalize(d.finding) !== normalize(d.decision) && normalize(d.finding) !== normalize(lead?.text) && annotation('实际发现', d.finding)}
      {!choiceQuoted && annotation('最终取舍', d.decision || (d.state === 'planned' ? '方案已提出，尚未记录实际尝试。' : '未记录最终取舍'))}
    </dl>
    <footer>
      <span className="route-source"><Mark state={d.state}/>{routeStates[d.state]} · {node.taskId ? '自动归纳' : '本地复盘 · 引文已匹配'}</span>
      {node.taskId && <button onClick={() => single(node.taskId!, node.id)}>在单任务中查看<ExternalLink size={13}/></button>}
    </footer>
    {!!more.length && <details className="route-citations"><summary>更多依据 · {more.length}</summary>
      {more.map((c, i) => <div key={i}>{cite(c, false)}</div>)}
    </details>}
  </aside>
}

function pathTo(roots: RouteNode[], id?: string): RouteNode[] {
  if (!id) return []
  for (const node of roots) {
    if (node.id === id) return [node]
    const path = pathTo(node.children, id)
    if (path.length) return [node, ...path]
  }
  return []
}

function synopsis(node: RouteNode, inner: boolean) {
  const d = node.detail!
  const value = finding(node)
  const status = routeStates[d.state]
  const text = d.finding || d.decision ? value : d.why && d.why !== node.title ? d.why : ''
  const showStatus = verdict(d.state) === 'open' && d.state !== 'unresolved'
  if (!text) return status
  if (inner) {
    const version = d.code?.version
    return version && text.includes(version) ? version + ' · ' + status : status
  }
  return (showStatus ? status + ' · ' : '') + brief(text, 46)
}

function Recent({ value:r, inspect, locate }: { value: Progress; inspect: Props['inspect']; locate?: () => void }) {
  const item = r.impact || r.previous || r.next
  const historical = !r.impact && !!r.previous
  const request = r.activity?.source.id === r.goal
  const caption = historical ? '改动前的结果' : r.impact && r.baseline ? '同项对比' :
    r.impact && r.check?.id === r.impact.source.id ? '最近检查' : r.impact && 'type' in r.impact.source &&
      r.impact.source.type === 'measurement' ? '实测结果' : r.impact ? 'Agent 自述' : '待确认'
  return <section className={'route-recent ' + r.tone} aria-label="最近进展">
    <div className="recent-work">
      <div className="recent-caption"><Activity size={16}/>最近进展{r.time && <time>{shortDate(r.time)}</time>}
        <span>{r.state}</span>
        {locate && <button onClick={locate} title="到对应的技术分支" aria-label="定位进展分支">看分支<ChevronRight size={13}/></button>}
      </div>
      {r.activity ? <button className="recent-brief" onClick={() => inspect(r.activity!.source)} title={'回查依据 · ' + r.activity.text}>
        <strong>{request ? '目标 · ' : r.planned ? '计划 · ' : ''}{r.activity.text}</strong><ArrowUpRight size={14}/></button> : <strong>{r.title}</strong>}
    </div>
    <div className="recent-impact">
      <div className="recent-caption">{item ? caption : '成效'}
        {historical && item?.source.time && <time>{shortDate(item.source.time)}</time>}
        {r.baseline && <button onClick={() => inspect(r.baseline!)}>基线<ArrowUpRight size={12}/></button>}
        {r.retried && <button onClick={() => inspect(r.retried!)}>上次失败<ArrowUpRight size={12}/></button>}
        {r.edit && <button title="查看最近一次改动" onClick={() => inspect(r.edit!)}>改动<ArrowUpRight size={12}/></button>}
        {r.check && r.check !== item?.source && !r.checks?.some(c => c.source === r.check) &&
          <button onClick={() => inspect(r.check!)}>检查<ArrowUpRight size={12}/></button>}
      </div>
      {item ? <button className={'recent-brief' + (r.baseline ? ' recent-comparison' : '')} onClick={() => inspect(item.source)} title={item.text}>
        <span>{item.text}</span><ArrowUpRight size={14}/></button> :
        <p>{r.state === '正在检查' ? '检查还在运行，结果将自动更新。' : r.edit ?
          (r.editedFiles ? '本任务涉及 ' + r.editedFiles + ' 个文件，' : '') + '最近改动尚无验证结果。' :
          r.state === '待开始' ? '正在等待 Agent 的第一条进展。' : '当前记录还没有明确结果。'}</p>}
      {r.checks && <div className="recent-checks">{r.checks.map(c => <button key={c.source.id} onClick={()=>inspect(c.source)}>
        <Check size={14}/>{c.text}<ArrowUpRight size={12}/></button>)}</div>}
      {r.next && r.next !== item && <button className="recent-next" onClick={() => inspect(r.next!.source)}>
        待确认 · {brief(r.next.text,58)}<ArrowUpRight size={12}/></button>}
    </div>
  </section>
}

export function RouteTree({ map, term, position, move, inspect, single, reviewAvailable }: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const [away, reading] = useState(false)
  const [seen, acknowledge] = useState('')
  const outcome = position.outcome || 'all'
  const roots = useMemo(() => filterRoutes(map.roots, term, outcome), [map.roots, term, outcome])
  const full = useMemo(() => flattenRoutes(map.roots), [map.roots])
  const items = useMemo(() => flattenRoutes(roots).filter(n => n.detail), [roots])
  const matches = items.filter(n => inOutcome(n, outcome))
  const folded = term ? empty : position.folded || empty
  const preferred = position.selected === undefined && !term && outcome === 'all' && map.reviewed ? map.focus : position.selected
  const selected = items.find(n => n.id === preferred)
  const path = pathTo(roots, selected?.id)
  const collapsed = roots.every(n => folded.has(n.id))
  const scroll = (id: string, block: ScrollLogicalPosition = 'nearest') => {
    const buttons = surface.current?.querySelectorAll<HTMLElement>('[data-branch]')
    Array.from(buttons || []).find(el => el.dataset.branch === id)?.scrollIntoView({ block })
  }
  const toggle = (id: string) => {
    const next = new Set(folded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    move({ ...position, folded: next })
  }
  const pick = (id?: string) => {
    const next = new Set(position.folded)
    if (id) pathTo(roots, id).forEach(p => next.delete(p.id))
    move({ ...position, selected: id || null, folded: next })
  }
  const filter = (value: Outcome) => move({ ...position, selected: null, folded: empty, outcome: value })
  const jump = (id: string) => {
    if (!id) return
    if (folded.has(id)) toggle(id)
    requestAnimationFrame(() => scroll(id, 'center'))
  }
  useLayoutEffect(() => {
    if (surface.current?.parentElement) surface.current.parentElement.scrollTop = 0
  }, [term, outcome, position.auto])
  useLayoutEffect(() => {
    if (!position.selected || selected?.id !== position.selected) return
    const aside = surface.current?.querySelector<HTMLElement>('.route-detail')
    const pane = surface.current?.parentElement
    scroll(position.selected)
    if (aside && pane && aside.getBoundingClientRect().bottom > pane.getBoundingClientRect().bottom) {
      aside.scrollIntoView({ block: aside.offsetHeight > pane.clientHeight ? 'start' : 'nearest' })
    }
  }, [position.selected, selected?.id, term, outcome])
  const detail = selected && !path.slice(0,-1).some(n => folded.has(n.id)) &&
    <Details key={selected.id} node={selected} trail={path.slice(0,-1).map(n => brief(n.title, 34))}
      inspect={inspect} single={single} close={() => { pick(); scroll(selected.id) }} locate={() => jump(selected.id)}/>
  function render(n: RouteNode, level: number, parent?: string) {
    const d = n.detail
    const expanded = !folded.has(n.id)
    const active = selected === n
    const group = n.children.length > 0
    const action = (expanded ? '收起' : '展开') + '分支：' + n.title
    const Chevron = expanded ? ChevronDown : ChevronRight
    const branch = group && expanded
    const attrs = { 'data-branch': n.id, 'data-up': parent, className: path.includes(n) ? 'in-path' : '' }
    return <li key={n.id} className={branch ? 'fork' : ''} data-level={level}>
      <div className={'route-knot ' + (d ? 'option' : 'cluster') + (active ? ' chosen' : d && !inOutcome(n, outcome) ? ' context' : '')}>
        {d ? <>
          <button className="branch-option" aria-pressed={active} aria-label={n.title + ' · ' + routeStates[d.state]} data-recent={n === related || undefined}
            onClick={() => pick(active ? undefined : n.id)} title={n.title + ' · ' + routeStates[d.state]}>
            <strong {...attrs}>{n.title}</strong>
            <span className="route-outcome"><Mark state={d.state}/><span>{synopsis(n, branch)}</span></span>
          </button>
          {group && !term && <button className="route-toggle" title={action} aria-label={action} aria-expanded={expanded}
            onClick={() => toggle(n.id)}><Chevron size={14}/></button>}
        </> : <button className="route-group" title={n.goal || n.title} aria-label={action} aria-expanded={expanded}
          disabled={!!term} onClick={() => toggle(n.id)}>
          <span {...attrs}><strong>{n.title}</strong>{n.caption && <small>{n.caption}</small>}</span>
          {!term && <Chevron size={14}/>}
        </button>}
      </div>
      {branch && <ul>{n.children.map(c => render(c, level + 1, n.id))}</ul>}
      {level === 1 && n === path[0] && detail}
    </li>
  }
  const pending = !term && outcome === 'all' ? map.missing.find(m => m.current) : undefined
  const omitted = map.missing.filter(m => m !== pending)
  const latest = matches.find(n => n.id === map.latest)
  const recent = !term && outcome === 'all' ? map.recent : undefined
  const stamp = [recent?.activity?.source.id,recent?.impact?.source.id,recent?.edit?.id,recent?.state,recent?.next?.source.id,recent?.check?.id].join('/')
  // A continuation can mention a different part of the same task. Only
  // promise a direct jump when the branch actually cites this update.
  const related = recent && [recent.activity, recent.impact].flatMap(point => {
    if (!point || point.source.id === recent.goal) return []
    const cited = matches.filter(n=>n.detail?.evidence.some(e=>e.source.id===point.source.id))
    return cited.filter(n=>point.text.includes(n.title)).at(-1) || (latest && cited.includes(latest) ? latest :
      cited.length === 1 ? cited[0] : [])
  })[0]
  const locate = (node: RouteNode) => { pick(node.id); if (selected === node) jump(node.id) }
  return <div className="route-explorer">
    <div className="route-pane">
      <div className="route-overview">
        <div className="route-totals">
          <label className="route-state-filter" title="按取舍筛选">
            <strong>{outcome === 'all' ? matches.length + (term ? ' 条相关路线' : ' 条路线') : outcomes[outcome] + ' · ' + matches.length}</strong>
            <ChevronDown size={14}/>
            <select aria-label="按取舍筛选" value={outcome} onChange={e => filter(e.target.value as Outcome)}>
              {(Object.keys(outcomes) as Outcome[]).map(k => <option key={k} value={k}>
                {outcomes[k]} · {full.filter(n => inOutcome(n, k)).length}
              </option>)}
            </select>
          </label>
          {!term && (reviewAvailable ? <button className="route-auto" aria-label={position.auto ? '合并本地复盘' : '仅自动归纳'}
            title={position.auto ? '合并本地复盘' : '不使用本地复盘，查看自动归纳的路线'}
            onClick={() => move({ ...position, auto: !position.auto, selected: undefined, folded: empty, outcome: 'all' })}>
            {position.auto ? '仅自动归纳 · 合并复盘' : '本地复盘 ' + map.reviewed + ' · 自动归纳 ' + (map.count - map.reviewed)}
          </button> : <span>自动归纳</span>)}
        </div>
        {recent && away && <button className={'route-fold' + (seen !== stamp ? ' fresh' : '')} title="返回最近进展" aria-label="返回最近进展"
          onClick={() => pane.current?.scrollTo({top:0})}>
          <ArrowUpToLine size={15}/><span>{seen !== stamp ? '有新进展' : '最近进展'}</span>
        </button>}
        {latest && <button className="route-fold" title={'定位最新：' + latest.title} aria-label="定位最新路线" onClick={() => locate(latest)}>
          <ArrowDownToLine size={15}/><span>最新路线</span>
        </button>}
        {roots.length > 1 && <label className="route-jump" title="定位分支"><ListTree size={16}/><span>定位分支</span>
          <select aria-label="定位分支" value="" onChange={e => jump(e.target.value)}>
            <option value="">定位分支</option>
            {roots.map((r,i) => <option value={r.id} key={r.id}>{i + 1}. {brief(r.title, 44)}</option>)}
          </select>
        </label>}
        {!term && roots.length > 0 && <button className="route-fold" aria-label={collapsed ? '展开全部' : '收起全部'}
          title={collapsed ? '展开全部' : '收起全部'} onClick={() => move({ ...position, folded: collapsed ? empty : new Set(roots.map(r => r.id)) })}>
          {collapsed ? <ChevronsUpDown size={16}/> : <ChevronsDownUp size={16}/>}<span>{collapsed ? '展开全部' : '收起全部'}</span>
        </button>}
      </div>
      <div className="branch-scroll" ref={pane} onScroll={e => {
        const moved = e.currentTarget.scrollTop > 90
        if (!away && moved) acknowledge(stamp)
        if (away !== moved) reading(moved)
      }}>
        {recent && <Recent value={recent} inspect={inspect} locate={related ? () => locate(related) : undefined}/>}
        {roots.length || pending ? <div className="route-surface" ref={surface}>
          <Connections nodes={roots} folded={folded} selected={selected?.id}/>
          <header className="route-heading">
            <span className="route-origin"><GitFork size={19}/></span>
            <div className="route-title"><strong title={map.title}>{brief(map.title, 60)}</strong>{map.subtitle && <span>{map.reviewed < map.count && '本地复盘 · '}{map.subtitle}</span>}</div>
            <div className="route-key">
              {map.start != null && <time>{dateRange(map.start, map.end)}</time>}
              <div role="group" aria-label="路线图例">{(Object.keys(legend) as (keyof typeof legend)[]).map(key =>
                <button key={key} aria-pressed={outcome === key} onClick={() => filter(outcome === key ? 'all' : key)}
                  title={(outcome === key ? '返回全部路线' : '只看' + legend[key][1])}>
                  <b className={'route-mark ' + key}>{legend[key][0]}</b>{legend[key][1]}
                </button>)}</div>
            </div>
          </header>
          <ul>{roots.map(n => render(n, 1))}
            {pending && <li className="route-wait"><button data-branch={'wait/' + pending.id} onClick={() => single(pending.id)}>
              {brief(pending.title, 42)}</button><span>还没有可识别的技术路线</span>
              {pending.statement && <button onClick={() => inspect(pending.statement!.source)}>{pending.statement.label} · {pending.statement.text}<ArrowUpRight size={13}/></button>}
            </li>}
          </ul>
        </div> : <Blank icon={term ? Search : GitFork} title={term || outcome !== 'all' ? '没有匹配的技术路线' : '还没有可识别的技术路线'}
          hint={outcome !== 'all' ? '请选择其他取舍状态，或切回全部路线。' : term ? '试试方案名、结果、取舍或源码文件名。' :
            '记录里出现具体做法或可核对的代码改动后，会在这里生成分支。'}/>}
        {!term && outcome === 'all' && !!omitted.length && <details className="route-omitted" open={!roots.length}>
          <summary>{omitted.length} 个任务尚未识别出技术路线</summary>
          {omitted.map(g => <button key={g.id} onClick={() => single(g.id)}>{brief(g.title, 76)}<ChevronRight size={14}/></button>)}
        </details>}
      </div>
    </div>
  </div>
}
