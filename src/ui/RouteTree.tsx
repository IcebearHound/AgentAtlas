import { Component, memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown,
  ExternalLink, GitFork, ListTree, LocateFixed, Search, X } from 'lucide-react'
import { filterRoutes, finding, flattenRoutes, inOutcome, outcomes, routeStates, verdict,
  type Citation, type Outcome, type RouteMap, type RouteNode, type RouteState } from '../core/routeMap.ts'
import { brief } from '../core/types.ts'
import type { Stage } from '../core/exploration.ts'
import type { Reference } from '../core/directionFacts.ts'
import { suiteCheck } from '../core/solutionEvidence.ts'
import { actionOnly, laterChoice, notesOnly, readingLines, readingsByTopic, relatedOutcome, streamOf, type Reading } from '../core/topicReadings.ts'
import { Findings, ReadingLines } from './TopicReading.tsx'
import type { RouteProps } from './Directions.tsx'
import { Blank, shortDate } from './shared.tsx'

export interface RoutePosition { all?: boolean; auto?: boolean; raw?: boolean; selected?: string | null; folded?: Set<string>; outcome?: Outcome }
export interface ReadingStatus {
  unread: Map<string,number>
  markRead: (id: string) => void
}
interface Props extends ReadingStatus {
  map: RouteMap
  term: string
  clearSearch: () => void
  position: RoutePosition
  move: (next: RoutePosition) => void
  inspect: RouteProps['inspect']
  single: (task: string, method?: string) => void
  conversation: () => void
  reviewAvailable?: boolean
  opening: boolean
}
const empty = new Set<string>()
const noStages: Stage[] = []
interface ViewportProps {
  pane: RefObject<HTMLDivElement | null>
  map: RouteMap
  pause: () => void
  children: ReactNode
}
// A stage can become a compact branch, or move under a different topic.
// Read the old label's position before React changes the DOM, not from a
// resize callback after the reader has already seen the new layout.
class RouteViewport extends Component<ViewportProps> {
  getSnapshotBeforeUpdate(prev: ViewportProps) {
    const box = this.props.pane.current
    if (prev.map === this.props.map || !box) return null
    const view = box.getBoundingClientRect()
    const visible = (r: DOMRect) => r.top < view.bottom && r.bottom > view.top
    const detail = box.querySelector('.route-detail')?.getBoundingClientRect()
    if (detail && visible(detail)) return { selector: '.route-detail', top:detail.top }
    if (!box.scrollTop && !box.querySelector('.branch-option[aria-pressed=true]')) return null
    const middle = view.top + view.height / 2
    let best = Infinity, anchor = null
    for (const label of box.querySelectorAll<HTMLElement>('[data-anchor]')) {
      const r = label.getBoundingClientRect()
      const distance = Math.abs(r.top + r.height / 2 - middle)
      if (!visible(r) || distance >= best) continue
      best = distance
      anchor = { selector:'[data-anchor="' + CSS.escape(label.dataset.anchor!) + '"]', top:r.top }
    }
    return anchor
  }
  componentDidUpdate(_: ViewportProps, _state: unknown, anchor: { selector:string; top:number } | null) {
    const box = this.props.pane.current
    const label = anchor && box?.querySelector(anchor.selector)
    if (box && label && anchor) {
      const delta = label.getBoundingClientRect().top - anchor.top
      if (Math.abs(delta) >= .5) box.scrollTop += delta
    }
  }
  render() {
    const { pane, pause, children } = this.props
    return <div className="branch-scroll" ref={pane} onWheel={pause} onTouchMove={pause}
      onPointerDown={pause}
      onKeyDown={e => { if (['PageUp','PageDown','Home','End','ArrowDown','ArrowUp'].includes(e.key)) pause() }}>
      {children}
    </div>
  }
}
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

type Edge = { id: string; path: string; active: boolean; trunk: boolean; age?: string }
// All endpoints are live text boxes. This works for long translated names,
// folding and inline evidence, not just a particular number of columns.
const Connections = memo(function Connections({ nodes, folded, selected }: {
  nodes: RouteNode[]; folded: Set<string>; selected?: string
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [edges, set] = useState<Edge[]>([])
  useLayoutEffect(() => {
    const area = svg.current!.parentElement!
    const anchors = new Map(Array.from(area.querySelectorAll<HTMLElement>('[data-branch]'), el => [el.dataset.branch!, el]))
    const root = area.querySelector<HTMLElement>('.route-origin')!
    const boxes = new Map<Element, DOMRect>()
    const measure = (el: Element) => {
      const previous = boxes.get(el)
      if (previous) return previous
      const rect = el.getBoundingClientRect()
      boxes.set(el, rect)
      return rect
    }
    const draw = () => {
      boxes.clear()
      const box = measure(area)
      const paths: Edge[] = []
      for (const [id, child] of anchors) {
        const parent = anchors.get(child.dataset.up || '') || root
        const a = measure(parent)
        const b = measure(child)
        const end = b.left - box.left - 5
        const k = b.top - box.top + b.height / 2
        const trunk = parent === root
        const stacked = trunk || b.left < a.right + 12
        const knot = measure(parent.closest('.route-knot') || parent)
        const x = (trunk ? a.left + a.width / 2 : stacked ? a.left + 4 : knot.right + 5) - box.left
        const y = (stacked ? knot.bottom + 3 : a.top + a.height / 2) - box.top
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
        paths.push({ id, path, trunk, active: child.classList.contains('in-path'), age:child.dataset.age })
      }
      const priority = (e:Edge) => e.active ? 4 : Number(e.age || 0)
      set(paths.sort((a,b) => priority(a) - priority(b)))
    }
    // Keep the first paint connected. ResizeObserver also reports every
    // element on subscription; don't measure and rebuild the same tree twice.
    draw()
    const observer = new ResizeObserver(entries => {
      if (entries.some(entry => {
        const { width, height } = boxes.get(entry.target)!
        const size = entry.borderBoxSize[0]
        return !size || size.inlineSize !== width || size.blockSize !== height
      })) draw()
    })
    for (const el of boxes.keys()) observer.observe(el, { box: 'border-box' })
    return () => observer.disconnect()
  }, [nodes, folded, selected])
  return <svg ref={svg} className="route-links" aria-hidden="true">
    {edges.map(e => <path key={e.id} data-to={e.id} data-age={e.age} className={(e.trunk ? 'trunk ' : '') + (e.active ? 'active' : '')} d={e.path}/>)}
  </svg>
})

function Details({ node, trail, inspect, single, close, locate, reading, summary, pick }: {
  node: RouteNode; trail: string[]; inspect: Props['inspect']; single: Props['single']; close: () => void; locate: () => void
  reading?:Reading; summary?:()=>void; pick:(id:string)=>void
}) {
  const d = node.detail!
  const [lead, ...more] = d.evidence
  const related = relatedOutcome(reading,node.id,lead?.source,d.finding)
  const later = (!d.finding || d.findingLabel==='预期') && !d.decision && laterChoice(reading,node.id,lead?.source,node.title,d.why)
  const normalize = (s?:string) => s?.replace(/[\s。；.!?？！,，:：]+/g,'')
  const choiceQuoted = d.decision && normalize(d.decision) === normalize(lead?.text)
  const annotation = (label: string, value: string, ref?:Reference) => {
    const source = ref || d.evidence.find(e => e.text.includes(value))?.source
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
      {node.side && <><dt>侧边会话</dt><dd>{node.side}</dd></>}
      {d.why && annotation(d.whyLabel || '为什么试', d.why, d.whySource)}
      {lead && <><dt>{choiceQuoted ? '取舍依据' : !node.taskId || lead.quote ? '当时原话' : '原始依据'}</dt><dd className="route-citations">{cite(lead, true)}</dd></>}
      {d.finding && normalize(d.finding) !== normalize(d.decision) && normalize(d.finding) !== normalize(lead?.text) && annotation(d.findingLabel || '实际发现', d.finding, d.findingSource)}
      {!choiceQuoted && d.decision && annotation('最终取舍', d.decision,d.decisionSource)}
      {related && annotation(related.label,related.text,related.source)}
      {later && <><dt>同主题后续</dt><dd className="route-citations">
        <button onClick={()=>pick(later.method)}>{later.label} · {later.text}<ChevronRight size={14}/></button>
      </dd></>}
      {reading?.approach?.method===node.id && reading.boundary && reading.boundary.text!==d.why &&
        annotation(reading.boundary.label==='用户反馈'?'后续反馈':reading.boundary.label,reading.boundary.text,reading.boundary.source)}
    </dl>
    <footer>
      <span className="route-source"><Mark state={d.state}/>{routeStates[d.state]} · {node.taskId ? '自动归纳' : '本地复盘 · 引文已匹配'}</span>
      {summary && <button onClick={summary}>查看主题小结<ChevronRight size={13}/></button>}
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

function synopsis(node: RouteNode, inner: boolean, reading?:Reading) {
  const d = node.detail!
  const value = finding(node)
  const status = routeStates[d.state]
  const related = relatedOutcome(reading,node.id,d.evidence[0]?.source,d.finding)
  const later = !d.decision && !d.finding && laterChoice(reading,node.id,d.evidence[0]?.source,node.title,d.why)
  if (!inner && later) return status+' · 后来'+later.label.replace(/^已/,'')+' '+brief(later.text,40)
  if (!inner && related && !d.finding) return related.label+' · '+brief(related.text,55)
  let text = d.finding || d.decision ? value : d.why && d.why !== node.title ? d.why : ''
  if (text && node.taskId && node.title.length >= 4 && text.includes(node.title)) {
    const tail = text.slice(text.indexOf(node.title)+node.title.length).replace(/^[:：，,\s」”]+/,'')
    if (tail.length >= 4 && !/放弃|淘汰|转向|回退|未采用/.test(text)) text = tail
  }
  const showStatus = verdict(d.state) === 'open' && d.state !== 'unresolved'
  if (!text) return status
  if (inner) {
    const version = d.code?.version
    return version && text.includes(version) ? version + ' · ' + status : status
  }
  const tag = d.finding === value && ['预期','作用','改动前'].includes(d.findingLabel || '') ? d.findingLabel :
    d.state==='confirmed' && !d.finding && d.decision && actionOnly(d.decision)!==d.decision ? '目的' :
    !d.finding && !d.decision && d.whyLabel === '任务目标' ? '目标' : showStatus ? status : ''
  return (tag ? tag + ' · ' : '') + brief(text, 46)
}

function StageBranch({ node, stage, latest, index, attrs, active, pick, inspect, reading, summary, fresh }: {
  node:RouteNode; stage:Stage; latest:boolean; index:number; attrs:{'data-branch':string; className:string}
  active:boolean; pick:()=>void; inspect:Props['inspect']
  reading?:Reading; summary:()=>void; fresh:boolean
}) {
  const d = node.detail!
  const r = stage.progress
  const result = stage.result
  const later = !result && d.state==='planned' && laterChoice(reading,node.id,d.evidence[0]?.source,node.title,d.why)
  const stale = r && /改后待验证|回退待验证/.test(r.state)
  const comparison = r?.baseline && result?.source?.id === r.impact?.source.id
  const checks = [...(r?.checks || [])]
  const gate = r?.check && suiteCheck(r.check)
  const next = r?.next && !/^\d+\s*项失败检查/.test(r.next.text) ? r.next : undefined
  if (r?.next && !next) checks.push(r.next)
  if (r?.impact && r.check?.id === r.impact.source.id && r.impact.source.id !== result?.source?.id)
    checks.unshift(r.impact)
  const links = r && (checks.length || r.edit || r.retried || r.previous)
  const status = d.state === 'planned' ? '仅提出' : stale && !result ? r.state : routeStates[d.state]
  const content = result && <><span>{result.text}</span>{result.source && <ArrowUpRight size={13}/>}</>
  const label = result && (['实际发现','实测结果','用户确认'].includes(result.label) ? '效果' :
    result.label === '改动前' ? '上次效果' : result.label)
  return <section className={'stage-branch' + (latest ? ' latest' : '')} aria-label={latest ? '最近进展' : '探索阶段 ' + index}
      data-stage={index} data-latest={latest || undefined}>
    <div {...attrs}>
      <b className="stage-step">{index}</b>
      {latest && <b>最新</b>}
      {stage.time && <time>{shortDate(stage.time)}</time>}
      {node.side && <span className="stage-side" title={node.side}>侧聊 · {brief(node.side,20)}</span>}
      <span className="stage-state"><Mark state={status === r?.state ? 'retest' : d.state}/>{status}</span>
      {reading && <button className="stage-topic" onClick={summary} title={'查看主题小结：'+reading.title}
        aria-label={'查看主题小结：'+reading.title}>
        <span>{brief(reading.title,15)} · </span>小结<ChevronRight size={13}/>
      </button>}
    </div>
    <div className="stage-body">
      <span className="stage-label">{d.whyLabel === '为什么试' || d.whyLabel === '采用理由' ? '动机' :
        d.whyLabel === '任务目标' ? '目标' : d.whyLabel === '对应模块' ? '模块' : d.whyLabel === '原做法' ? '原做法' :
          d.whyLabel === '取证范围' ? '依据' : '问题'}</span>
      <span className="stage-why" title={d.why}>{stage.problem}</span>
      <span className="stage-label">{d.state === 'planned' ? '方案' : '尝试'}</span>
      <button className="branch-option" aria-pressed={active} data-recent aria-label={node.title + ' · ' + routeStates[d.state]}
          onClick={pick} aria-description={fresh ? '未读' : undefined} title={(fresh ? '未读 · ' : '') + '查看方案和原始依据'}>
        <strong data-anchor={node.id}>{node.title}</strong>
      </button>
      <span className="stage-label">{label || (later?'同主题后续':'进度')}</span>
      {result ? result.source ?
        <button className={'stage-result' + (comparison ? ' recent-comparison' : '')} title={'回查依据 · ' + result.text}
          onClick={() => inspect(result.source!)}>{content}</button> : <span className="stage-result">{content}</span> :
        later ? <button className="stage-result" title="查看主题小结" onClick={summary}>{later.label} · {later.text}<ChevronRight size={14}/></button> :
        <span className="stage-gap">{stale ? '最近修改尚待复测' : d.state === 'planned' ? '等待实际尝试' :
          d.state === 'unselected' ? '未进入实施' : d.state === 'retest' ? '已修改，待复验' :
          r?.tone === 'red' ? '检查未通过' : '效果待验证'}</span>}
      {stage.followUp && <><span className="stage-label">{stage.followUp.label || '同主题'}</span>
        <button className="stage-result" title="核对这一主题的整体结果" onClick={()=>inspect(stage.followUp!.source)}>
          <span>{stage.followUp.text}</span><ArrowUpRight size={13}/>
        </button></>}
      {reading?.approach?.method===node.id && reading.boundary?.label==='用户反馈' && reading.boundary.text!==stage.problem && <>
        <span className="stage-label">反馈</span>
        <button className="stage-feedback" title="查看这个问题的做法、结果与反馈" onClick={summary}>
          {reading.boundary.text}<ChevronRight size={14}/>
        </button></>}
      {next && <button className="stage-next" onClick={() => inspect(next.source)}>待确认 · {brief(next.text,65)}<ArrowUpRight size={12}/></button>}
      {r?.baseline && comparison && <button className="stage-baseline" onClick={() => inspect(r.baseline!)}>基线<ArrowUpRight size={12}/></button>}
    </div>
    {r && !!links && <details className="stage-checks" open={!gate && r.tone === 'red' || !!r.retried || !!r.previous}>
      <summary>{gate ? '任务检查' : '验证依据'}{r.check || stale ? ' · ' + r.state : ''}</summary>
      {r.previous && <button onClick={() => inspect(r.previous!.source)}>改动前的结果 · {brief(r.previous.text,75)}<ArrowUpRight size={12}/></button>}
      {checks.map(c => <button key={c.source.id} onClick={()=>inspect(c.source)}>{brief(c.text,88)}<ArrowUpRight size={12}/></button>)}
      {r.retried && <button onClick={() => inspect(r.retried!)}>上次失败<ArrowUpRight size={12}/></button>}
      {r.edit && <button onClick={() => inspect(r.edit!)}>改动<ArrowUpRight size={12}/></button>}
    </details>}
  </section>
}

// A selection only affects its old and new topic. Keep other branches
// mounted without rebuilding their text, icons and event handlers.
type BranchActions = { pick: (id?: string) => void; toggle: (id: string) => void; inspect: Props['inspect']; markRead: Props['markRead'] }
const TopicBranch = memo(function TopicBranch({ root, folded, stages, ages, summaries, outcome, term, actions, path = [], detail, unread }: {
  root: RouteNode; folded: Set<string>; stages: Stage[]; ages: Map<string,number>
  summaries: Map<string,Reading[]>; outcome: Outcome; term: string
  actions: RefObject<BranchActions>; path?: RouteNode[]; detail?: ReactNode; unread: Map<string,number>
}) {
  const selected = path.at(-1)
  const pick = (id?: string) => actions.current.pick(id)
  const toggle = (id: string) => actions.current.toggle(id)
  function render(n: RouteNode, level: number, parent?: string) {
    const d = n.detail
    const expanded = !folded.has(n.id)
    const active = selected === n
    const group = n.children.length > 0
    const action = (expanded ? '收起' : '展开') + '分支：' + n.title
    const Chevron = expanded ? ChevronDown : ChevronRight
    const branch = group && expanded
    const age = ages.get(n.id)
    const index = stages.findIndex(s => s.id === n.id)
    const stage = stages[index]
    const ref = d?.evidence[0]?.source
    const context = ref && outcome==='all' ? summaries.get(root.id)?.find(r=>r.stream===streamOf(ref)) : undefined
    const canRead = !d && level===1 && summaries.has(n.id) && outcome==='all'
    const attrs = { 'data-branch': n.id, 'data-up': parent, 'data-age':age, className: path.includes(n) ? 'in-path' : '' }
    const members = n.members?.map(m => (m.side ? '侧聊 · ' : '') + m.title)
    const caption = members && members.length > 1 ? members.length + ' 轮归并' : n.caption
    const status = d && (n.title + ' · ' + routeStates[d.state])
    const fresh = unread.has(n.id) || !expanded && flattenRoutes(n.children).some(c => unread.has(c.id))
    const open = () => {
      if (active) actions.current.markRead(n.id)
      pick(active ? undefined : n.id)
    }
    return <li key={n.id} className={branch ? 'fork' : ''} data-level={level}>
      <div data-unread={fresh || undefined} className={'route-knot ' + (d ? 'option' : 'cluster') + (stage ? ' trace' : '') +
        (active ? ' chosen' : d && !inOutcome(n, outcome) ? ' context' : '')}>
        {d ? <>
          {stage ? <StageBranch node={n} stage={stage} latest={n.id === stages.at(-1)?.id} index={index+1} active={active}
            reading={root.detail ? undefined : context} summary={()=>pick(root.id)} fresh={fresh}
            attrs={{...attrs,className: 'stage-line ' + attrs.className}} pick={open}
            inspect={ref => { actions.current.markRead(n.id); actions.current.inspect(ref) }}/> :
            <button className="branch-option" aria-pressed={active} aria-label={status} aria-description={fresh ? '未读' : undefined}
              onClick={open} title={fresh ? '未读 · ' + status : status}>
              <strong {...attrs} data-anchor={n.id}>{n.title}</strong>
              <span className="route-outcome"><Mark state={d.state}/><span>
                {n.side && <small className="side-tag" title={n.side}>侧聊</small>}{synopsis(n,branch,context)}
                {context?.approach?.method===n.id && context.boundary?.label==='用户反馈' &&
                  <span className="route-feedback">后续反馈 · {brief(context.boundary.text,56)}</span>}
              </span></span>
            </button>}
          {group && !term && <button className="route-toggle" title={action} aria-label={action} aria-expanded={expanded}
            onClick={() => toggle(n.id)}><Chevron size={14}/></button>}
        </> : canRead ? <>
          <button className="route-group readable" aria-label={'查看主题：'+n.title} title={'查看主题小结\n'+(members?.join('\n')||n.goal||n.title)}
            aria-pressed={active} onClick={()=>pick(active ? undefined : n.id)}>
            <span {...attrs}><strong>{n.title}</strong><small>{caption ? caption+' · ' : ''}小结<ChevronRight size={12}/></small></span>
          </button>
          {!term && <button className="route-toggle" title={action} aria-label={action} aria-expanded={expanded}
            onClick={()=>toggle(n.id)}><Chevron size={14}/></button>}
        </> : <button className="route-group" title={members?.join('\n') || n.goal || n.title} aria-label={action} aria-expanded={expanded}
          disabled={!!term} onClick={() => toggle(n.id)}>
          <span {...attrs}><strong>{n.title}</strong>{caption && <small>{caption}</small>}</span>
          {!term && <Chevron size={14}/>}
        </button>}
      </div>
      {branch && <ul>{n.children.map(c => render(c, level + 1, n.id))}</ul>}
      {active && detail}
    </li>
  }
  return render(root, 1)
})

export function RouteTree({ map, term, clearSearch, position, move, inspect, single, reviewAvailable, conversation, unread, markRead, opening }: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const tracking = useRef<'opening' | 'reading' | 'following'>('opening')
  const outcome = position.outcome || 'all'
  const summaries = useMemo(()=>readingsByTopic(map.readings),[map.readings])
  const roots = useMemo(() => {
    const matches = filterRoutes(map.roots,term,outcome)
    if (!term || outcome!=='all') return matches
    const ids = new Set(matches.map(n=>n.id))
    const extra = map.roots.filter(n=>!ids.has(n.id) && summaries.get(n.id)?.some(r=>
      readingLines(r).some(p=>p.text.toLowerCase().includes(term))))
    return matches.concat(extra)
  }, [map.roots, term, outcome,summaries])
  const full = useMemo(() => flattenRoutes(map.roots), [map.roots])
  const counts = useMemo(() => (Object.keys(outcomes) as Outcome[]).map(k =>
    <option key={k} value={k}>{outcomes[k]} · {full.filter(n => inOutcome(n,k)).length}</option>
  ), [full])
  const items = useMemo(() => (roots === map.roots ? full : flattenRoutes(roots)).filter(n => n.detail), [roots, map.roots, full])
  const matches = outcome === 'all' ? items : items.filter(n => inOutcome(n, outcome))
  const folded = term ? empty : position.folded || empty
  const selected = items.find(n => n.id === position.selected) ||
    roots.find(n=>n.id===position.selected && outcome==='all' && summaries.has(n.id))
  const path = pathTo(roots, selected?.id)
  const collapsed = roots.every(n => folded.has(n.id))
  const browsing = !!term || outcome !== 'all'
  const latest = matches.find(n => n.id === map.latest)
  const stages = browsing ? noStages : map.stages
  const stamp = stages.at(-1)?.id || ''
  const ages = useMemo(() => {
    const result = new Map<string,number>()
    for (const [index,stage] of stages.entries()) {
      for (const parent of pathTo(roots,stage.id)) result.set(parent.id,3-stages.length+index+1)
    }
    return result
  }, [roots, stages])
  const scroll = (id: string, center = false) => {
    const label = surface.current?.querySelector<HTMLElement>('[data-branch="' + CSS.escape(id) + '"]')
    const knot = label?.closest<HTMLElement>('.route-knot')
    const box = pane.current
    if (!knot || !box) return
    const bounds = knot.getBoundingClientRect(), view = box.getBoundingClientRect()
    if (center || bounds.top < view.top || bounds.bottom > view.bottom) {
      const desired = box.scrollTop + bounds.top - view.top - Math.max(12,(view.height - bounds.height)*.58)
      // A short tree may overflow by just the footer. Keep the heading intact
      // if the latest stage is already visible from the very top.
      const bottom = box.scrollTop + bounds.bottom - view.top
      box.scrollTop = center && bottom <= view.height - 6 ? 0 : desired
    }
  }
  const pause = () => { tracking.current = 'reading' }
  const toggle = (id: string) => {
    pause()
    const next = new Set(folded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    move({ ...position, folded: next })
  }
  const pick = (id?: string) => {
    pause()
    const next = new Set(position.folded)
    // The selected topic can cite a solution outside the search results.
    // Reveal the full path instead of closing the only visible detail.
    if (id) {
      markRead(id)
      let trail = pathTo(roots,id)
      if (term && !trail.length) {
        trail = pathTo(map.roots,id)
        if (trail.length) clearSearch()
      }
      trail.forEach(p => next.delete(p.id))
    }
    move({ ...position, selected: id || null, folded: next.size === (position.folded?.size ?? 0) ? position.folded : next })
  }
  const actions = useRef({ pick, toggle, inspect, markRead })
  useLayoutEffect(() => { actions.current = { pick, toggle, inspect, markRead } })
  const filter = (value: Outcome) => {
    move({ ...position, selected: null, folded: empty, outcome: value })
  }
  const jump = (id:string, resume = false) => {
    if (!id) return
    markRead(id)
    const next = new Set(folded)
    pathTo(roots,id).forEach(p => next.delete(p.id))
    tracking.current = resume ? 'following' : 'reading'
    move({ ...position, folded: next, selected: null })
    requestAnimationFrame(() => scroll(id, true))
  }
  // Locate once on open. Only the last stage button opts into following
  // new branches; changes in the height of a result never recenter the tree.
  useLayoutEffect(() => {
    if (pane.current) pane.current.scrollTop = 0
    tracking.current = position.selected ? 'reading' : 'opening'
  }, [term, outcome, position.auto, position.raw])
  useLayoutEffect(() => {
    if (!stamp || position.selected || tracking.current === 'reading' || browsing) return
    if (window.getSelection()?.toString() || document.querySelector('dialog[open]')) return
    scroll(stamp, tracking.current === 'opening')
    if (!opening && tracking.current === 'opening') pause()
  }, [stamp, browsing, position.auto, position.raw, opening])
  useLayoutEffect(() => {
    if (!position.selected || selected?.id !== position.selected) return
    const aside = surface.current?.querySelector<HTMLElement>('.route-detail')
    const box = pane.current
    scroll(position.selected)
    if (aside && box && aside.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom) {
      aside.scrollIntoView({ block: aside.offsetHeight > box.clientHeight ? 'start' : 'nearest' })
    }
  }, [position.selected, selected?.id, term, outcome])
  const selectedReadings = path.length && outcome==='all' ? summaries.get(path[0].id) : undefined
  const source = selected?.detail?.evidence[0]?.source
  const reading = source && selectedReadings?.find(r=>r.stream===streamOf(source))
  const detail = selected && !path.slice(0,-1).some(n => folded.has(n.id)) && (selected.detail ?
    <Details key={selected.id} node={selected} trail={path.slice(0,-1).map(n => brief(n.title, 34))} reading={reading}
      summary={reading && path.length>1 ? ()=>pick(path[0].id) : undefined}
      inspect={inspect} single={single} pick={pick} close={() => { pick(); requestAnimationFrame(() => scroll(selected.id)) }}
      locate={() => scroll(selected.id,true)}/> :
    <aside className="route-detail reading-detail" aria-label="主题小结">
      <header><strong>{selected.title}</strong>主题小结
        <button className="icon small" aria-label="收起主题小结" onClick={()=>pick()}><X/></button>
      </header>
      {selectedReadings?.map(r=><ReadingLines key={r.stream} reading={r} inspect={inspect} method={id=>pick(id)}/>)}
    </aside>)
  const notes = outcome==='all' ? notesOnly(map.readings,map.missing.map(m=>m.id)).filter(r=>
    !term || [r.title,...readingLines(r).map(p=>p.text)].some(t=>t.toLowerCase().includes(term))) : []
  const pending = !browsing && !notes.length && !map.count && (map.missing.find(m => m.current) || map.missing.at(-1))
  const noted = new Set(notes.map(r=>r.id))
  const otherRequests = map.missing.filter(q => !q.group && !noted.has('goal/'+q.id)).length
  const unseen = matches.filter(n => unread.has(n.id))
  const fresh = !!latest && unread.has(latest.id)
  const reveal = (node: RouteNode) => {
    pick(node.id)
    if (selected === node) requestAnimationFrame(() => scroll(node.id,true))
  }
  const locate = () => { if (latest) reveal(latest) }
  return <div className="route-explorer">
    <div className="route-pane">
      <div className="route-overview">
        <div className="route-totals">
          <label className="route-state-filter" title="按取舍筛选">
            <strong>{outcome === 'all' ? matches.length + (term ? ' 条相关路线' : ' 条路线') : outcomes[outcome] + ' · ' + matches.length}</strong>
            <ChevronDown size={14}/>
            <select aria-label="按取舍筛选" value={outcome} onChange={e => filter(e.target.value as Outcome)}>
              {counts}
            </select>
          </label>
          {!term && (reviewAvailable ? <button className="route-auto" aria-label={position.auto ? '合并本地复盘' : '仅自动归纳'}
            title={position.auto ? '合并本地复盘' : '不使用本地复盘，查看自动归纳的路线'}
            onClick={() => move({ ...position, auto: !position.auto, selected: undefined, folded: empty, outcome: 'all' })}>
            {position.auto ? '仅自动归纳' : '本地复盘'}<span>{position.auto ? ' · 合并复盘' : ' ' + map.reviewed + ' · 自动归纳 ' + (map.count - map.reviewed)}</span>
          </button> : <span>{map.roots.length} 个主题</span>)}
        </div>
        {!!unseen.length && <button className="route-unread" aria-label={'查看未读路线，剩余 ' + unseen.length + ' 条'}
          title={'查看未读：' + unseen[0].title} onClick={() => reveal(unseen[0])}>未读 {unseen.length}</button>}
        {stages.length > 0 && <div className="stage-nav" role="group" aria-label="最近探索路径">
          <span>最近路径</span>
          {stages.map((s,i) => <button key={s.id} aria-label={'定位阶段 ' + (i+1) + '：' + s.method}
            title={s.topic + ' · ' + s.method} aria-current={s.id === stamp ? 'step' : undefined}
            onClick={() => jump(s.id,s.id === stamp)}>{i+1}</button>)}
        </div>}
        {latest && <button className={'route-fold locate-latest' + (fresh ? ' fresh' : '')} title={'定位最新：' + latest.title}
          aria-label="定位最新路线" onClick={locate}>
          <LocateFixed size={16}/><span>{fresh ? '有新进展' : '最新路线'}</span>
        </button>}
        {roots.length > 1 && <label className="route-jump" title="定位分支"><ListTree size={16}/><span>定位分支</span>
          <select aria-label="定位分支" value="" onChange={e => {
            const id=e.target.value
            if (outcome==='all' && summaries.has(id)) pick(id)
            else jump(id)
          }}>
            <option value="">定位分支</option>
            {roots.map((r,i) => <option value={r.id} key={r.id}>{i + 1}. {brief(r.title, 44)}</option>)}
          </select>
        </label>}
        {!term && roots.length > 0 && <button className="route-fold" aria-label={collapsed ? '展开全部' : '收起全部'}
          title={collapsed ? '展开全部' : '收起全部'} onClick={() => { pause(); move({ ...position, folded: collapsed ? empty : new Set(roots.map(r => r.id)) }) }}>
          {collapsed ? <ChevronsUpDown size={16}/> : <ChevronsDownUp size={16}/>}<span>{collapsed ? '展开全部' : '收起全部'}</span>
        </button>}
      </div>
      <RouteViewport pane={pane} map={map} pause={pause}>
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
          <ul>{roots.map(n => <TopicBranch key={n.id} root={n} folded={folded} stages={stages} ages={ages}
            summaries={summaries} outcome={outcome} term={term} actions={actions} unread={unread}
            path={path[0] === n ? path : undefined} detail={path[0] === n ? detail : undefined}/>)}
            {pending && <li className="route-wait"><button data-branch={'wait/' + pending.id} onClick={conversation}>
              {brief(pending.title, 42)}</button><span>还没有可识别的技术路线</span>
              {pending.statement && <button onClick={() => inspect(pending.statement!.source)}>{pending.statement.label} · {pending.statement.text}<ArrowUpRight size={13}/></button>}
            </li>}
          </ul>
        </div> : !notes.length && <Blank icon={term ? Search : GitFork} title={term || outcome !== 'all' ? '没有匹配的技术路线' : '还没有可识别的技术路线'}
          hint={outcome !== 'all' ? '请选择其他取舍状态，或切回全部路线。' : term ? '试试方案名、结果、取舍或源码文件名。' :
            '记录里出现具体做法或可核对的代码改动后，会在这里生成分支。'}/>}
        {!!notes.length && <Findings notes={notes} conversation={conversation} inspect={inspect}/>}
        {!browsing && (otherRequests > 0 || latest) && <div className="route-foot">
          {!!otherRequests && <button onClick={conversation}>在对话树查看其余 {otherRequests} 个请求<ChevronRight size={14}/></button>}
          {latest && <button onClick={locate} aria-label="定位进展分支">查看最新依据<ArrowUpRight size={13}/></button>}
        </div>}
      </RouteViewport>
    </div>
  </div>
}
