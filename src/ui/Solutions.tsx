import { useMemo, useState, type CSSProperties } from 'react'
import { ArrowRight, ArrowUpRight, BookOpenCheck, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight,
  ChevronUp, CircleAlert, CircleCheck, CircleDashed, CircleMinus, CircleX, Crosshair, FileSearch,
  FlaskConical, GitFork, Lightbulb, ListFilter, Minus, Plus, RotateCcw, Search, Target, Waypoints, X } from 'lucide-react'
import { adoptedPath, basisLabel, decisionLabel, stateLabel,
  type Proof, type Solution, type SolutionTree, type State } from '../core/solutions.ts'
import { brief } from '../core/types.ts'
import { resultLine, whyLine } from '../core/solutionEvidence.ts'
import { Canvas, useBounds } from './Canvas.tsx'
import { curve, layout, solutionColor, type Vertex } from './solutionLayout.ts'
import type { RouteProps } from './Directions.tsx'
import { laterChoice, notesOnly, relatedOutcome, streamOf, topicReadings, type Reading } from '../core/topicReadings.ts'
import { Findings, ReadingLines } from './TopicReading.tsx'
import { Blank } from './shared.tsx'
import type { RouteMap } from '../core/routeMap.ts'
import { RouteTree, type ReadingStatus, type RoutePosition } from './RouteTree.tsx'

interface Props extends RouteProps, ReadingStatus {
  tree?: SolutionTree
  tasks: SolutionTree[]
  latestTask?: SolutionTree
  canMerge: boolean
  conversation: () => void
  routeMap?: RouteMap
  position: RoutePosition
  move: (next: RoutePosition) => void
  reviewError?: string
  reviewAvailable?: boolean
  method?: string
  selectMethod: (id?: string) => void
}
type Inspect = RouteProps['inspect']

const icons: Record<State, typeof Check> = {
  adopted: CircleCheck, confirmed: CircleCheck, discarded: CircleX, limited: CircleMinus, replaced: Waypoints,
  planned: CircleDashed, reverted: RotateCcw, passed: CheckCheck, tried: FlaskConical, failed: CircleX,
  retest: CircleAlert, selected: Check, unselected: CircleMinus, patch: FileSearch,
}
function Status({ node }: { node: Solution }) {
  const Icon = icons[node.state]
  return <span className="solution-badge"><Icon size={14} />{stateLabel[node.state]}</span>
}

function Connector({ vertex, line }: { vertex: Vertex; line: ReturnType<typeof curve> }) {
  const { d, endX, endY } = line
  const active = vertex.chosen
  const color = active ? 'var(--green)' : 'var(--' + solutionColor(vertex.route!) + '-soft)'
  return <g className={active ? 'winner' : undefined} data-target={vertex.id}>
    <path d={d} stroke={color} strokeWidth={active ? 3 : 2.2}
      strokeDasharray={vertex.route?.state === 'planned' ? '5 5' : ''} fill="none" />
    <circle cx={endX} cy={endY} r="3.4" stroke="var(--canvas)" strokeWidth="1.5" fill={color} />
  </g>
}

function Finding({ node }: { node: Solution }) {
  const result = resultLine(node)
  const value = result?.proof || node.decision!
  return <>
    <span><FileSearch size={14} />{result?.label || decisionLabel(node)}</span>
    <p>{value.text}</p>
  </>
}

function MapView({ tree, selected, select, folded, fold, inspect, matches, unread }: {
  tree: SolutionTree; selected: Solution; select: (id: string) => void
  folded: Set<string>; fold: (id: string) => void; inspect: Inspect; matches?: Set<string>
  unread: ReadingStatus['unread']
}) {
  const { ref, size:outer } = useBounds()
  const size = useMemo(()=>({width:outer.width,height:Math.max(1,outer.height-48)}),[outer])
  const drawing = useMemo(() => layout(tree, folded, size), [tree, folded, size])
  const { info, items, sideways, balanced, thin, compact } = drawing
  const request = tree.task.request
  return <div className={'map-wrap solution-map' + (sideways ? ' sideways' : '') + (thin ? ' thin' : '')} ref={ref} aria-label="技术路线图">
    <Canvas size={size} items={items} focus={selected.id} identity={tree.task.id + '/' + sideways + '/' + balanced + '/' + [...folded].join('|')}
      top={size.height < 405 ? 10 : 17} bottom={12} gutter={size.width < 530 ? 20 : 42} minimap={false} initialMin={.92}>
      {(boxes, _, visible) => {
        const positions = new Map(boxes.map(b => [b.id, b]))
        return <>
          <svg className="edges solution-edges" width="1" height="1" aria-hidden="true">
            {boxes.map(b => {
              const v = info.get(b.id)!
              if (!v.parent) return
              const parent = positions.get(v.parent)!
              if (!visible(b) && !visible(parent)) return
              return <Connector key={b.id} vertex={v} line={curve(parent, b, sideways)} />
            })}
          </svg>
          {boxes.filter(visible).map(b => {
            const v = info.get(b.id)!
            const s = v.route
            const style: CSSProperties = { left: b.x - b.w / 2, top: b.y - b.h / 2, width: b.w, height: b.h }
            if (!s) return <div className="map-pos" style={style} key={b.id}>
              <button className="solution-root" data-movable={b.id} onClick={() => request && inspect(request)}
                title={request ? '查看原始任务：' + request.text : tree.task.title}>
                <span><Target size={15}/>任务目标</span><strong>{tree.task.title}</strong>
              </button>
            </div>
            const finding = v.kind === 'finding'
            const active = selected.id === s.id
            const label = (finding ? '发现：' : '路线：') + s.title
            const showFindings = v.children?.[0]?.kind === 'finding'
            const keyResult = !showFindings ? resultLine(s)?.proof : undefined
            const related = relatedOutcome(tree.readings?.find(r=>r.approach?.method===s.id),s.id,s.origin.source,keyResult?.text)
            const reason = whyLine(s)
            const context = reason?.proof.text === tree.task.title ? undefined : reason
            const note = keyResult && (s.state === 'failed' || s.state === 'reverted' || s.state === 'discarded' || s.state === 'adopted')
              ? keyResult : s.why || keyResult || context?.proof || (!showFindings ? s.decision : undefined) ||
                (s.origin.text !== s.title && s.origin.text !== s.decision?.text ? s.origin : undefined)
            const faded = matches && !matches.has(s.id)
            const fresh = !finding && unread.has(s.id)
            return <div key={b.id} data-unread={fresh || undefined} className={`map-pos solution-node ${solutionColor(s)}${active ? ' inspected' : ''}${faded ? ' faded' : ''}`} style={style}>
              <button data-movable={b.id} className={finding ? 'finding-node' : 'method-node'}
                aria-label={label} aria-description={fresh ? '未读' : undefined} aria-pressed={active} title={[s.title, reason?.proof.text, resultLine(s)?.proof.text, s.decision?.text].filter(Boolean).join('\n')}
                onClick={() => select(s.id)}>
                {finding ? <Finding node={s} /> : <>
                  <span className="method-state"><span className="method-code">{v.code}</span><Status node={s}/></span>
                  <strong>{s.title}</strong>
                  {!compact && related ? <p>{related.label} · {related.text}</p> :
                  !compact && note && <p>{note.basis === 'inferred' ? '推断 · ' : note === context?.proof && !s.why ? context.label + ' · ' :
                    note === keyResult && !s.finding ? resultLine(s)?.label + ' · ' : ''}{note.text}
                    {!!v.count && note === s.why && s.finding && <span className="method-limit">{s.finding.text}</span>}
                  </p>}
                </>}
              </button>
              {!!v.count && <button className="solution-fold" aria-label={(folded.has(s.id) ? '展开改进：' : '收起改进：') + s.title}
                aria-expanded={!folded.has(s.id)} onClick={() => fold(s.id)}>
                {folded.has(s.id) ? <><Plus size={13} />{v.count}</> : <Minus size={14} />}
              </button>}
            </div>
          })}
        </>
      }}
    </Canvas>
  </div>
}

function Fact({ title, p, inspect, icon: Icon }: {
  title: string; p: Proof; inspect: Inspect; icon: typeof Check
}) {
  return <div className="solution-fact">
    <span><Icon size={15}/>{title}</span>
    <button onClick={() => inspect(p.source)} title={basisLabel[p.basis] + ' · 定位原始记录'}>
      <span>{p.text}</span><ArrowUpRight size={14}/>
    </button>
  </div>
}

function Inspector({ tree, node, inspect, select, minimized, minimize, reading }: {
  tree: SolutionTree; node: Solution; inspect: Inspect; select: (id: string) => void
  reading?:Reading
  minimized: boolean; minimize: () => void
}) {
  const index = tree.routes.indexOf(node)
  const relative = (i: number) => select(tree.routes[(index + i + tree.routes.length) % tree.routes.length].id)
  const parent = tree.routes.find(r => r.id === node.parent)
  const reason = whyLine(node), result = resultLine(node)
  const related = relatedOutcome(reading,node.id,node.origin.source,result?.proof.text)
  const later = (!result || result.label==='预期') && !node.decision && laterChoice(reading,node.id,node.origin.source,node.title,reason?.proof.text)
  const boundary = reading?.approach?.method===node.id ? reading.boundary : undefined
  const taken = new Set([reason?.proof, result?.proof, node.decision].flatMap(p => p ? [p.text] : []))
  const extra = node.evidence.filter(p => !taken.has(p.text) && p.text !== node.origin.text)
  return <aside className={`solution-inspector ${solutionColor(node)}${minimized ? ' collapsed' : ''}`} aria-label="路线详情">
    <header>
      <div className="row"><Status node={node} /><h2 title={node.title}>{node.title}</h2></div>
      <div className="row">
        {tree.routes.length > 1 && <>
          <button className="icon small" aria-label="上一条路线" onClick={() => relative(-1)}><ChevronLeft /></button>
          <span>{index + 1} / {tree.routes.length}</span>
          <button className="icon small" aria-label="下一条路线" onClick={() => relative(1)}><ChevronRight /></button>
        </>}
        <button className="icon small inspector-collapse" aria-label={minimized ? '展开路线详情' : '收起路线详情'} aria-expanded={!minimized}
          onClick={minimize}>{minimized ? <ChevronUp /> : <ChevronDown />}</button>
      </div>
    </header>
    <div className="solution-inspect-body" key={node.id}>
      {parent && <button className="method-parent" title="定位上级路线" onClick={() => select(parent.id)}><GitFork size={14}/>基于 {parent.title}</button>}
      {node.origin.source.side && <small>侧聊 · {node.origin.source.side}</small>}
      {reason && <Fact title={reason.label==='用户反馈' && boundary?'原问题':reason.label} icon={Lightbulb} p={reason.proof} inspect={inspect}/>}
      {result && <Fact title={result.label} icon={FlaskConical} p={result.proof} inspect={inspect}/>}
      {related && <Fact title={related.label} icon={FlaskConical} p={{...related,basis:'agent'}} inspect={inspect}/>}
      {boundary && boundary.text!==reason?.proof.text && <Fact title={boundary.label==='用户反馈'?'后续反馈':boundary.label}
        icon={CircleAlert} p={{...boundary,basis:boundary.label==='用户反馈'?'user':'agent'}} inspect={inspect}/>}
      {node.decision && node.decision.text !== result?.proof.text && (!related || node.origin.text!==node.decision.text) &&
        <Fact title={node.state==='confirmed'?'当时说明':decisionLabel(node)} icon={BookOpenCheck} p={node.decision} inspect={inspect}/>}
      {!result && !node.decision && <Fact title={node.state === 'planned' ? '方案说明' : '尝试依据'} icon={FlaskConical} p={node.origin} inspect={inspect}/>}
      {later && <div className="solution-fact"><span><GitFork size={15}/>同主题后续</span>
        <button onClick={()=>select(later.method)}><span>{later.label} · {later.text}</span><ChevronRight size={14}/></button>
      </div>}
      <details>
        <summary>原始依据{extra.length ? ' · ' + (extra.length + 1) : ''}</summary>
        {[node.origin, ...extra].map((p,i) => <button className="solution-proof" key={i} onClick={() => inspect(p.source)}>
          <span>{basisLabel[p.basis]}</span>{p.text}<ArrowUpRight size={14}/>
        </button>)}
      </details>
    </div>
  </aside>
}

function ActiveTree({ tree, method, selectMethod, inspect, term, clearSearch, unread, markRead }: ReadingStatus & {
  tree: SolutionTree; method?: string; selectMethod: Props['selectMethod']; inspect: Inspect; term: string
  clearSearch: () => void
}) {
  const [folded, fold] = useState(new Set<string>())
  const [minimized, minimize] = useState(false)
  const [expanded, expand] = useState(false)
  const matches = term ? new Set(tree.routes.filter(s => [s.title, whyLine(s)?.proof.text, resultLine(s)?.proof.text, s.decision?.text, stateLabel[s.state]]
    .some(value => value?.toLowerCase().includes(term))).map(s => s.id)) : undefined
  const selected = tree.routes.find(s => s.id === method && (!matches || matches.has(s.id))) ||
    tree.routes.find(s => matches?.has(s.id)) || tree.focus!
  const select = (id: string) => {
    markRead(id)
    if (matches && !matches.has(id)) clearSearch()
    let parent = tree.routes.find(s => s.id === id)?.parent
    const set = new Set(folded)
    while (parent) { set.delete(parent); parent = tree.routes.find(s => s.id === parent)?.parent }
    if (set.size !== folded.size) fold(set)
    selectMethod(id)
    minimize(false)
  }
  const toggle = (id: string) => {
    const next = new Set(folded)
    if (next.has(id)) next.delete(id)
    else { next.add(id); selectMethod(id) }
    fold(next)
  }
  const reading = tree.readings?.find(r=>r.stream===streamOf(selected.origin.source))
  const sameStream = tree.adopted.filter(s=>!reading || streamOf(s.origin.source)===reading.stream)
  const final = sameStream.find(s=>s.id===reading?.approach?.method) || sameStream.at(-1)
  const label = final?.state==='confirmed' ? '已落地' : '最终采用'
  const names = sameStream.map(s => adoptedPath(tree,s)).join('、')
  const preview = reading?.boundary || reading?.result || reading?.expected
  return <>
    <div className="solution-conclusion">
      {final ? <button className="solution-winner" title={'定位采用方案：' + names} onClick={() => select(final.id)}>
        <CircleCheck size={17}/><span>{label}</span><strong>{adoptedPath(tree,final)}</strong>
        {sameStream.length>1 && <small>等 {sameStream.length} 项</small>}<Crosshair size={15}/>
      </button> : <span className="solution-open"><CircleDashed size={16}/>尚无最终采用记录</span>}
      {matches ? <small className="search-count">{matches.size} 条匹配</small> :
        <small>{tree.routes.length} 条技术路线</small>}
    </div>
    {reading && (preview || reading.approach) && <div className="task-reading">
      <button aria-label="任务小结" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
        <span>{expanded || !preview ? '任务小结' : preview.label==='用户反馈' && reading.result ? '后续反馈' : preview.label}</span>
        <strong>{expanded || !preview ? reading.title : preview.text}</strong>{expanded ? <ChevronUp size={15}/> : <ChevronDown size={15}/>}
      </button>
      {expanded && <ReadingLines reading={reading} method={select} inspect={inspect}/>}
    </div>}
    <div className="solution-main">
      <MapView tree={tree} folded={term ? new Set() : folded} fold={toggle} selected={selected} select={select} inspect={inspect} matches={matches} unread={unread}/>
      <Inspector tree={tree} node={selected} reading={reading} select={select} inspect={inspect} minimized={minimized} minimize={() => minimize(!minimized)} />
    </div>
  </>
}

export function Solutions({ tree, tasks, latestTask, canMerge, conversation, routeMap, position, move, reviewError, reviewAvailable, method, selectMethod, book, inspect, select, complete, reset, following, toggle, queryOpen, closeSearch, unread, markRead }: Props) {
  const { map, error, pending, skipped, progress, retry, scope } = book
  const notes = useMemo(()=>map && !routeMap && !tree ? notesOnly(topicReadings(map,[]),map.goals.map(g=>g.id)) : [],[map,routeMap,tree])
  const [query, search] = useState('')
  const term = queryOpen ? query.trim().toLowerCase() : ''
  const clearSearch = () => { closeSearch(); search('') }
  const index = tree ? tasks.indexOf(tree) : -1
  const switchMode = (all: boolean, taskId?: string, methodId?: string) => {
    move({ ...position, all })
    if (taskId) { select(taskId); selectMethod(methodId) }
    clearSearch()
  }
  return <section className="solution-board" aria-label={routeMap ? '全程技术路线树' : '任务技术路线树'}>
    <div className={'solution-toolbar' + (routeMap ? ' whole' : '')}>
      <div className="route-mode" role="group" aria-label="查看范围">
        <button aria-label="查看全程路线树" aria-pressed={!!routeMap} onClick={() => switchMode(true)}>
          <GitFork size={15}/><span>全程<span>路线树</span></span>
        </button>
        <button aria-label="单任务" aria-pressed={!routeMap} onClick={() => switchMode(false)}>单任务</button>
      </div>
      {tree && <label className="task-menu" title={'切换任务：' + tree.task.title}>
        <ListFilter size={16}/><span>任务 {index + 1} / {tasks.length}</span><strong>{tree.task.title}</strong><ChevronDown size={14}/>
        <select aria-label="切换任务" value={tree.task.id} onChange={e => {
          select(e.target.value === latestTask?.task.id ? undefined : e.target.value)
          clearSearch()
        }}>
          {tasks.map(({task:g,routes},i) => <option key={g.id} value={g.id}>{i + 1}. {routes.some(r => unread.has(r.id)) && '未读 · '}{g.side && '侧聊 · '}{brief(g.title, 54)}</option>)}
        </select>
      </label>}
      {canMerge && <button className="route-ai" aria-label="AI 合并同类路线" aria-pressed={!position.raw}
          onClick={() => { move({ ...position, raw:!position.raw, selected:undefined, folded:undefined }); select() }}
          title={position.raw ? '按本地语义模型合并同类路线' : '本机语义归类 · 点击按原任务查看'}>
        <Waypoints size={14}/>{position.raw ? '按任务' : 'AI 合并'}
      </button>}
      <span className="scope-label">{scope}</span>
      {!complete ? <button className="text-button" onClick={reset}>回到全程<ArrowRight size={14}/></button> :
        tree && tree !== latestTask ? <button className="text-button" onClick={() => select()}>最新任务<ArrowRight size={14}/></button> :
        following != null && <button className="live-tree" onClick={toggle} title={following ? '暂停读取新记录' : '继续读取新记录'}>
          <i className={following ? 'follow' : ''}/>{following ? '跟随最新' : '已暂停'}</button>}
    </div>
    {queryOpen && <label className="search-box solution-search"><Search size={16}/>
      <input autoFocus aria-label="搜索技术路线" placeholder={routeMap ? '搜索整棵树的方案、取舍和证据' : '搜索当前任务中的方案、发现与取舍'} value={query}
        onChange={e => search(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') closeSearch() }}/>
      <button className="icon small" aria-label="关闭路线搜索" onClick={closeSearch}><X/></button>
    </label>}
    {error && <div className="route-warning"><CircleAlert size={15}/>早期路线未载入：{error}<button className="text-button" onClick={retry}>重试</button></div>}
    {pending && <div className="route-progress"><progress max={100} value={progress} />
      {routeMap?.count || tree ? '先看最近片段 · 补全历史' : '正在还原早期技术路线'} {progress}%</div>}
    {!!skipped && <div className="route-warning"><CircleAlert size={15}/>{skipped} 条无效或超长记录未纳入。</div>}
    {routeMap && reviewError && <div className="route-warning"><CircleAlert size={15}/>{reviewError}</div>}
    {routeMap ? ((!pending || routeMap.count > 0) && <RouteTree map={routeMap} position={position} move={move} term={term} inspect={inspect} reviewAvailable={reviewAvailable}
      opening={pending || !book.sides.ready || !!book.sides.pending}
      clearSearch={clearSearch} single={(id, methodId) => switchMode(false, id, methodId)} conversation={conversation} unread={unread} markRead={markRead} />) :
      tree?.routes.length ? <ActiveTree key={tree.task.id} tree={tree} method={method} selectMethod={selectMethod} inspect={inspect} term={term} clearSearch={clearSearch} unread={unread} markRead={markRead}/> :
      !pending && (notes.length ? <Findings notes={notes} conversation={conversation} inspect={inspect}/> :
        <Blank icon={GitFork} title={map?.current ? '还没有可识别的技术路线' : '暂无任务记录'}
        hint="这段记录还没有说明具体做法。可以先查看对话原文或执行树。">
        {map?.current && <button className="text-button" onClick={conversation}>在对话树里查看原文<ArrowRight size={14}/></button>}
      </Blank>)}
  </section>
}
