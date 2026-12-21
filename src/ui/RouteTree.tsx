import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BookOpenCheck, ChevronsDownUp, ChevronsUpDown, ChevronDown, ChevronRight, CircleCheck,
  CircleDashed, CircleMinus, CircleX, ExternalLink, FileCode2, FlaskConical, GitFork, Lightbulb, ListTree,
  LocateFixed, Search, Waypoints, X } from 'lucide-react'
import { filterRoutes, finding, flattenRoutes, inOutcome, outcomes, routeStates,
  type Outcome, type RouteMap, type RouteNode, type RouteState } from '../core/routeMap.ts'
import { brief } from '../core/types.ts'
import type { RouteProps } from './Directions.tsx'
import { Blank } from './shared.tsx'
import { useBounds } from './Canvas.tsx'

export interface RoutePosition { all?: boolean; selected?: string; folded?: Set<string>; outcome?: Outcome }
interface Props {
  map: RouteMap
  term: string
  position: RoutePosition
  move: (next: RoutePosition) => void
  inspect: RouteProps['inspect']
  single: (task: string, method?: string) => void
}
const empty = new Set<string>()
function tone(state: RouteState) {
  if (state === 'adopted' || state === 'confirmed') return 'green'
  if (['discarded','failed','reverted'].includes(state)) return 'red'
  if (['replaced','limited','retest','unresolved'].includes(state)) return 'amber'
  return state === 'planned' || state === 'unselected' ? 'gray' : 'blue'
}
function Tag({ state }: { state: RouteState }) {
  const color = tone(state)
  const Icon = color === 'green' ? CircleCheck : color === 'red' ? CircleX : state === 'replaced' ? Waypoints :
    state === 'limited' || state === 'unselected' ? CircleMinus : CircleDashed
  return <span className={'route-tag ' + color}><Icon size={14}/>{routeStates[state]}</span>
}

type Edge = { id: string; path: string; active: boolean }
// Measure the actual, wrapped labels instead of assuming a fixed card height.
// Desktop branches grow right; the same data folds down in a narrow sidebar.
function Connections({ nodes, folded, selected }: {
  nodes: RouteNode[]; folded: Set<string>; selected?: string
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [edges, set] = useState<Edge[]>([])
  useLayoutEffect(() => {
    const area = svg.current!.parentElement!
    const draw = () => {
      const box = area.getBoundingClientRect()
      const paths: Edge[] = []
      const root = area.querySelector('.route-origin')!
      for (const child of area.querySelectorAll<HTMLElement>('[data-branch]')) {
        const parent = child.parentElement!.parentElement!.closest('li')?.querySelector(':scope > [data-branch]') || root
        const a = parent.getBoundingClientRect()
        const b = child.getBoundingClientRect()
        const horizontal = b.left > a.right
        const x = (horizontal ? a.right : a.left + Math.min(14, (b.left - a.left) / 2)) - box.left
        const y = (horizontal ? a.top + a.height / 2 : a.bottom) - box.top
        const h = b.left - box.left
        const k = b.top + b.height / 2 - box.top
        const mid = (x + h) / 2
        const r = Math.min(9, (h - x) / 2)
        const path = horizontal ? `M${x} ${y} C${mid} ${y} ${mid} ${k} ${h} ${k}` :
          `M${x} ${y} V${k - r} Q${x} ${k} ${x+r} ${k} H${h}`
        paths.push({ id: child.dataset.branch!, path, active: child.classList.contains('in-path') })
      }
      set(paths.sort((a,b) => Number(a.active) - Number(b.active)))
    }
    const observer = new ResizeObserver(draw)
    observer.observe(area)
    draw()
    return () => observer.disconnect()
  }, [nodes, folded, selected])
  return <svg ref={svg} className="route-links" aria-hidden="true">
    {edges.map(e => <path key={e.id} data-to={e.id} className={e.active ? 'active' : ''} d={e.path}/>)}
  </svg>
}

function Details({ node, trail, inspect, single, close, locate }: {
  node: RouteNode; trail: string[]; inspect: Props['inspect']; single: Props['single']; close?: () => void; locate: () => void
}) {
  const d = node.detail!
  return <aside className={'route-detail ' + tone(d.state)} aria-label="路线详情">
    <div className="route-source">
      <span>{node.taskId ? '自动归纳' : '本地复盘 · 引文已匹配'}</span>
      {close ? <button className="icon small" aria-label="收起路线详情" onClick={close}><X/></button> :
        <button className="icon small" title="在树中定位" aria-label="定位所选路线" onClick={locate}><LocateFixed/></button>}
    </div>
    {!!trail.length && <div className="route-trail">{trail.map((name, i) =>
      <span key={i}>{name}<ChevronRight size={13}/></span>)}</div>}
    <header><h2>{node.title}</h2><Tag state={d.state}/></header>
    <dl>
      <dt><Lightbulb/>为什么试</dt><dd>{d.why || '未记录尝试动机'}</dd>
      <dt><FlaskConical/>实际发现</dt><dd>{d.finding || (d.state === 'planned' ? '未记录实际尝试' : '未记录结果')}</dd>
      <dt><BookOpenCheck/>最终取舍</dt><dd>{d.decision || '未记录最终取舍'}</dd>
    </dl>
    {d.code && <div className="route-code"><FileCode2 size={16}/><span>{d.code.file}</span>
      <code>{d.code.version} · {d.code.commit}</code></div>}
    <section className="route-citations">
      <h3>原始依据 <small>{d.evidence.length}</small></h3>
      {d.evidence.map(({ text, label, source }, i) =>
        <button key={i} onClick={() => inspect(source)} title="在执行树中查看原始事件">
          <span>{label}{source.time != null && <time>{new Date(source.time).toLocaleString('zh-CN',
            { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</time>}<ArrowUpRight size={15}/></span>
          {text}
        </button>)}
    </section>
    {node.taskId && <button className="text-button" onClick={() => single(node.taskId!, node.id)}>在单任务中查看<ExternalLink size={14}/></button>}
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

export function RouteTree({ map, term, position, move, inspect, single }: Props) {
  const { ref, size } = useBounds()
  const split = size.width >= 990
  const surface = useRef<HTMLDivElement>(null)
  const outcome = position.outcome || 'all'
  const roots = useMemo(() => filterRoutes(map.roots, term, outcome), [map.roots, term, outcome])
  const full = useMemo(() => flattenRoutes(map.roots), [map.roots])
  const items = useMemo(() => flattenRoutes(roots).filter(n => n.detail), [roots])
  const matches = items.filter(n => inOutcome(n, outcome))
  const folded = term ? empty : position.folded || empty
  const selected = items.find(n => n.id === position.selected) ||
    (split ? matches.find(n => n.id === map.focus) || matches[0] : undefined)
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
  const pick = (n?: RouteNode) => {
    const next = new Set(position.folded)
    if (term && n) pathTo(roots, n.id).forEach(p => next.delete(p.id))
    move({ ...position, selected: n?.id, folded: next })
  }
  const locate = () => {
    if (!selected) return
    const next = new Set(folded)
    path.forEach(p => next.delete(p.id))
    move({ ...position, folded: next })
    requestAnimationFrame(() => scroll(selected.id, 'center'))
  }
  useLayoutEffect(() => {
    if (surface.current?.parentElement) surface.current.parentElement.scrollTop = 0
  }, [term, outcome])
  useLayoutEffect(() => {
    if (position.selected && selected?.id === position.selected) scroll(position.selected, split ? 'nearest' : 'start')
  }, [position.selected, split, selected?.id, term, outcome])
  const detail = selected && <Details key={selected.id} node={selected} trail={path.slice(0,-1).map(n => brief(n.title, 42))}
    inspect={inspect} single={single} close={split ? undefined : () => pick()} locate={locate}/>
  function render(n: RouteNode, level: number) {
    const d = n.detail
    const expanded = !folded.has(n.id)
    const active = selected === n
    const summary = finding(n)
    const group = n.children.length > 0
    const count = group ? flattenRoutes(n.children).filter(k => inOutcome(k, outcome)).length : 0
    const action = (expanded ? '收起' : '展开') + '分支：' + n.title
    const Chevron = expanded ? ChevronDown : ChevronRight
    const branch = group && expanded
    return <li key={n.id} className={branch ? 'fork' : ''} data-level={level}>
      <div data-branch={n.id} className={'route-knot ' + (d ? 'option' : 'cluster') + (path.includes(n) ? ' in-path' : '') +
        (active ? ' chosen' : d && !inOutcome(n, outcome) ? ' context' : '')}>
        {d ? <>
          <button className="branch-option" aria-pressed={active} aria-label={n.title + ' · ' + routeStates[d.state]}
            onClick={() => pick(active && !split ? undefined : n)}>
            <span><strong>{n.title}</strong><Tag state={d.state}/></span>
            {summary && <span className="route-outcome">{summary}</span>}
          </button>
          {group && !term && <button className="route-toggle" title={action} aria-label={action} aria-expanded={expanded}
            onClick={() => toggle(n.id)}><Chevron size={15}/>{count}</button>}
        </> : <button className="route-group" title={n.title} aria-label={action} aria-expanded={expanded}
          disabled={!!term} onClick={() => toggle(n.id)}>
          {!term && <Chevron size={16}/>}<span><strong>{brief(n.title, 52)}</strong>{n.caption && <small>{n.caption}</small>}</span>
          <b>{count}</b>
        </button>}
      </div>
      {active && !split && detail}
      {branch && <ul>{n.children.map(c => render(c, level + 1))}</ul>}
    </li>
  }
  return <div className="route-explorer" ref={ref}>
    <div className="route-pane">
      <div className="route-overview">
        <div className="route-totals">
          <label className="route-state-filter" title="按取舍筛选">
            <strong>{outcome === 'all' ? matches.length + (term ? ' 条相关路线' : ' 条路线') : outcomes[outcome] + ' · ' + matches.length}</strong>
            <ChevronDown size={14}/>
            <select aria-label="按取舍筛选" value={outcome} onChange={e => move({ ...position,
              selected: undefined, folded: empty, outcome: e.target.value as Outcome })}>
              {(Object.keys(outcomes) as Outcome[]).map(k => <option key={k} value={k}>
                {outcomes[k]} · {full.filter(n => inOutcome(n, k)).length}
              </option>)}
            </select>
          </label>
          {!term && <span>{map.reviewed ? (map.count === map.reviewed ? roots.length + ' 个方向 · 本地复盘' :
            '本地复盘 ' + map.reviewed + ' · 自动归纳 ' + (map.count - map.reviewed)) : '自动归纳'}</span>}
        </div>
        {roots.length > 1 && <label className="route-jump" title="定位分支"><ListTree size={16}/><span>定位分支</span>
          <select aria-label="定位分支" value="" onChange={e => {
            const id = e.target.value
            if (!id) return
            if (folded.has(id)) toggle(id)
            requestAnimationFrame(() => scroll(id, 'start'))
          }}>
            <option value="">定位分支</option>
            {roots.map((r,i) => <option value={r.id} key={r.id}>{i + 1}. {brief(r.title, 44)}</option>)}
          </select>
        </label>}
        {!term && roots.length > 0 && <button className="route-fold" aria-label={collapsed ? '展开全部' : '收起全部'}
          onClick={() => move({ ...position, folded: collapsed ? empty : new Set(roots.map(r => r.id)) })}>
          {collapsed ? <ChevronsUpDown size={16}/> : <ChevronsDownUp size={16}/>}{collapsed ? '展开全部' : '收起全部'}
        </button>}
      </div>
      <div className="branch-scroll">
        {roots.length ? <div className="route-surface" ref={surface}>
          <Connections nodes={roots} folded={folded} selected={selected?.id}/>
          <div className="route-origin"><GitFork size={18}/><strong>{brief(map.title, 55)}</strong>{map.subtitle && <code>{map.subtitle}</code>}</div>
          <ul>{roots.map(n => render(n, 1))}</ul>
        </div> : <Blank icon={term ? Search : GitFork} title={term || outcome !== 'all' ? '没有匹配的技术路线' : '还没有可识别的技术路线'}
          hint={outcome !== 'all' ? '请选择其他取舍状态，或切回全部路线。' : term ? '试试方案名、结果、取舍或源码文件名。' :
            '只有提问或操作记录时不会生成方案。可打开下方任务查看已有记录。'}/>}
        {!term && outcome === 'all' && !!map.missing.length && <details className="route-omitted" open={!roots.length}>
          <summary>{map.missing.length} 个任务尚未识别出技术路线</summary>
          {map.missing.map(g => <button key={g.id} onClick={() => single(g.id)}>{brief(g.title, 76)}<ChevronRight size={14}/></button>)}
        </details>}
      </div>
    </div>
    {split && detail}
  </div>
}
