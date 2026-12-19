import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { hierarchy, tree } from 'd3-hierarchy'
import { ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CircleDot, CircleMinus, CirclePause, CircleX, Clock3, Columns3, GitFork, ListTree, Maximize2, PenLine, Plus, Rows3, Workflow } from 'lucide-react'
import { duration, isAction, type Branch, type NodeStatus } from '../core/types.ts'
import { branchIcon, elapsed, RELATIONS, SOURCES, STATUS, statusLabel } from './shared.tsx'
import { Canvas, useBounds, type Box } from './Canvas.tsx'
import { useBranchName } from './BranchNotes.tsx'

interface Props {
  nodes: Branch[]
  focus?: string
  select: (id: string, twice?: boolean) => void
  relation: (id: string) => void
  filter: NodeStatus[]
  minimap: boolean
  compare?: string
  wide: boolean
  expand: () => void
}
function card(n: Branch, x: number, y: number): Box {
  return { id: n.id, x, y, w: n.isRoot ? 252 : 224, h: n.isRoot ? 86 : 90,
    color: n.isRoot ? '#353753' : `var(--${STATUS[n.status].tone}-soft)` }
}
function wire(p: Box, c: Box, horizontal: boolean) {
  const x = p.x + (horizontal ? p.w / 2 : 0), y = p.y + (horizontal ? 0 : p.h / 2)
  const a = c.x - (horizontal ? c.w / 2 : 0), b = c.y - (horizontal ? 0 : c.h / 2)
  const dx = (a - x) / 2, dy = (b - y) / 2
  const d = horizontal ? `M ${x} ${y} C ${x + dx * 1.24} ${y}, ${a - dx * 1.24} ${b}, ${a} ${b}`
    : `M ${x} ${y} C ${x} ${y + dy * 1.4}, ${a} ${b - dy * 1.4}, ${a} ${b}`
  return { d, midX: x + dx, midY: y + dy }
}

const statusIcons = { passed: CircleCheck, failed: CircleX, observed: CircleDot, active: CircleDot, stopped: CirclePause, proposal: CircleMinus }
function BranchCard({ n, selected, highlight, horizontal, count, collapsed, toggle, compare, select, dim }: {
  n: Branch; selected: boolean; highlight: boolean; horizontal: boolean; count: number; collapsed: boolean
  toggle: () => void; compare: boolean; select: Props['select']; dim: boolean
}) {
  const Icon = branchIcon(n)
  const name = useBranchName()(n)
  const Status = statusIcons[n.status]
  const tone = STATUS[n.status].tone
  const time = duration(n)
  const tools = n.entries.filter(isAction).length
  return <div className={`branch ${n.isRoot ? 'root-node' : ''} ${tone} ${selected ? 'selected' : ''} ${highlight ? 'ancestor' : ''} ${compare ? 'comparing' : ''} ${dim ? 'dim' : ''} ${n.status}`}>
    <button className="branch-hit" data-movable={n.id} data-node={n.id} title={name === n.title ? name : `我的别名：${name}\n原始标题：${n.title}`}
      aria-label={`${n.label} ${name} ${n.isRoot ? '任务起点' : statusLabel(n)}`} aria-pressed={selected}
      onClick={() => select(n.id)} onDoubleClick={() => select(n.id, true)}>
      {n.isRoot ? <>
        <svg className="contours" viewBox="0 0 145 100" fill="none" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => <path key={i} d={`M ${i * 6 - 6} 106 C ${50 + i * 4} ${70 + i * 2}, ${70 + i * 3} ${48 + i * 2}, ${76 + i * 4} ${12 + i * 3} S 136 ${i * 4 - 20}, 156 ${i * 5 - 4}`} />)}
        </svg>
        <div className="root-symbol"><GitFork size={21} /></div>
        <div className="root-title"><span>任务起点{name !== n.title && ' · 我的别名'}</span><strong>{name}</strong></div>
      </> : <>
        <div className="branch-top"><span className="node-icon"><Icon size={17.5} /></span><strong>{name}</strong></div>
        <div className="branch-meta">
          <span className="node-status"><Status size={14} strokeWidth={2.25} />{statusLabel(n)}</span>
          {time != null && <span className="node-duration"><Clock3 size={12} />{elapsed(time)}</span>}
          <span className="node-label" title={`${tools} 次操作`}>{name !== n.title && <PenLine size={11} />}{n.label}</span>
        </div>
      </>}
    </button>
    {!n.isRoot && <i className="pin pin-in" />}
    {count > 0 && <><i className="pin pin-out" />
      <button className={`toggle-node ${collapsed ? 'closed' : ''}`} title={collapsed ? '展开后续节点' : '收起后续节点'} aria-label={`${collapsed ? '展开' : '收起'} ${name} 的后续节点`}
        onClick={toggle}>{collapsed ? <><Plus size={11} />{count}</> : <ChevronDown size={12} style={{ transform: horizontal ? 'rotate(-90deg)' : '' }} />}</button></>}
  </div>
}

export function Tree({ nodes, focus, select, relation, filter, minimap, compare, wide, expand }: Props) {
  const name = useBranchName()
  const { ref, size } = useBounds()
  const [horizontal, setHorizontal] = useState(false)
  const [list, setList] = useState<boolean>()
  const outline = list ?? (size.width > 0 && size.width < 600)
  const [all, setAll] = useState(false)
  const [start, setStart] = useState<number>()
  const chosen = useRef<HTMLButtonElement>(null)
  const outlineRef = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const byId = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes])
  const children = useMemo(() => {
    const groups = new Map<string, Branch[]>()
    for (const node of nodes) if (node.link) {
      const id = node.link.parent
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id)!.push(node)
    }
    return groups
  }, [nodes])
  const path = useMemo(() => {
    const selected = new Set<string>()
    let n = focus ? byId.get(focus) : undefined
    while (n) {
      selected.add(n.id)
      n = n.link && byId.get(n.link.parent)
    }
    return selected
  }, [byId, focus])
  useEffect(() => {
    setCollapsed(prev => prev.size ? new Set([...prev].filter(id => id === focus || !path.has(id))) : prev)
  }, [focus])
  const filtered = useMemo(() => {
    const keep = new Set<string>()
    if (filter.length) {
      for (const node of [...nodes].reverse()) {
        if (filter.includes(node.status)) keep.add(node.id)
        if (keep.has(node.id) && node.link) keep.add(node.link.parent)
      }
    }
    return keep
  }, [filter, nodes])
  const full = useMemo(() => hierarchy(nodes[0], n =>
    collapsed.has(n.id) ? [] : children.get(n.id)?.filter(c => !filter.length || filtered.has(c.id))
  ), [nodes, children, collapsed, filtered, filter])
  const leaves = useMemo(() => full.leaves(), [full])
  const rows = useMemo(() => {
    const result: (typeof full)[] = []
    if (outline) full.eachBefore(n => { result.push(n) })
    return result
  }, [outline, full])
  const largeList = rows.length > 180
  const stride = 72
  const startRow = largeList ? Math.min(Math.max(0, rows.length - 15), Math.max(0, Math.floor(scroll / stride) - 6)) : 0
  const endRow = largeList ? Math.min(rows.length, startRow + 15 + Math.ceil(size.height / stride)) : rows.length
  useLayoutEffect(() => {
    const list = outlineRef.current
    if (!outline || !list) return
    if (!largeList) { chosen.current?.scrollIntoView({ block: 'nearest' }); return }
    const pos = rows.findIndex(n => n.data.id === focus)
    if (pos < 0) return
    const top = pos * stride
    if (top < list.scrollTop || top + stride > list.scrollTop + list.clientHeight) {
      const next = Math.max(0, Math.min(rows.length * stride - list.clientHeight, top - list.clientHeight / 2))
      setScroll(next); list.scrollTop = next
    }
  }, [focus, outline, largeList, filtered, collapsed])
  // A bounded leaf window preserves the entire upstream path at a readable scale.
  const capacity = Math.max(3, Math.floor(horizontal ? (size.height - 68) / 135 : (size.width - 60) / 254))
  const paged = leaves.length > capacity && !outline
  const pivot = useMemo(() => Math.max(0, leaves.findIndex(n => n.ancestors().some(a => a.data.id === focus))), [focus, leaves])
  const lastStart = Math.max(0, leaves.length - capacity)
  const first = Math.min(lastStart, start ?? Math.floor(pivot / capacity) * capacity)
  useEffect(() => {
    if (focus && !byId.get(focus)?.isRoot && !leaves.slice(first, first + capacity).some(n => n.ancestors().some(a => a.data.id === focus))) {
      setStart(undefined)
    }
  }, [focus, filtered])
  const boxes = useMemo(() => {
    let root = full
    if (paged && !all) {
      const keep = new Set(leaves.slice(first, first + capacity).flatMap(leaf => leaf.ancestors().map(a => a.data.id)))
      root = hierarchy(nodes[0], n => children.get(n.id)?.filter(c => keep.has(c.id)))
    }
    const total = root.leaves().length
    const column = horizontal ? Math.min(165, Math.max(134, (size.height - 110) / Math.max(1, total))) :
      Math.min(330, Math.max(264, (size.width - 360) / Math.max(1, total - 1)))
    const row = horizontal ? Math.min(355, Math.max(300, (size.width - 340) / Math.max(1, root.height))) :
      Math.min(186, Math.max(132, (size.height - 220) / Math.max(1, root.height)))
    const layout = tree<Branch>().nodeSize([column, row]).separation((a, b) => a.parent === b.parent ? 1 : 1.04)
    return layout(root).descendants().map(n => card(n.data, horizontal ? n.y : n.x, horizontal ? n.x : n.y))
  }, [nodes, size, horizontal, full, paged, all, leaves, first, capacity, children])
  const toggle = (id: string) => {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else { next.add(id); if (path.has(id) && focus !== id && !compare) select(id) }
    setCollapsed(next)
  }
  const branchCount = children.get(nodes[0]?.id)?.length ?? 0
  const hasInference = nodes.some(n => n.link?.provenance === 'inferred')
  const step = (offset: number) => {
    const next = Math.max(0, Math.min(lastStart, first + offset))
    setStart(next)
    if (!compare) select(leaves[offset < 0 ? next : next + capacity - 1].data.id)
  }
  return <div className={`map-wrap ${horizontal ? 'horizontal' : ''} ${outline ? 'is-outline' : ''}`} ref={ref}>
    {outline ? <div className={`outline-list ${largeList ? 'large-list' : ''}`} ref={outlineRef}
      onScroll={e => { if (largeList) setScroll(e.currentTarget.scrollTop) }}>
      {startRow > 0 && <div style={{ height: startRow * stride }} />}
      {rows.slice(startRow, endRow).map(({ data: n, depth }) => {
        const Icon = branchIcon(n)
        return <div key={n.id} className={`outline-row ${n.isRoot ? 'root-item' : STATUS[n.status].tone} ${n.id === focus ? 'chosen' : ''}`}
          style={{ marginLeft: Math.min(depth, 5) * (size.width < 600 ? 14 : 24) }}>
          <button ref={n.id === focus ? chosen : null} className="outline-hit" data-node={n.id} onClick={() => select(n.id)}
            aria-pressed={focus === n.id} onDoubleClick={() => select(n.id, true)}>
            <span className="node-icon"><Icon size={16} /></span>
            <span><strong>{name(n)}</strong><small>{n.label} · {n.isRoot ? '任务起点' : statusLabel(n)} {duration(n) != null && ' · ' + elapsed(duration(n))}{name(n) !== n.title && ' · 我的别名'}</small></span>
          </button>
          {n.link && <button className="icon small" aria-label={n.label + ' 关系'} onClick={() => relation(n.id)}><GitFork /></button>}
          {!!children.get(n.id)?.length && <button className="icon small" aria-label={collapsed.has(n.id) ? '展开' : '收起'} onClick={() => toggle(n.id)}>
            {collapsed.has(n.id) ? <Plus /> : <ChevronDown />}</button>}
        </div>
      })}
      {endRow < rows.length && <div style={{ height: (rows.length - endRow) * stride }} />}
    </div> : <Canvas size={size} items={boxes} identity={`${nodes[0]?.session}${horizontal}${filter.join()}${paged && !all ? first : 'all'}`}
      focus={focus} minimap={minimap} top={paged ? 66 : 52} bottom={size.height < 600 ? 48 : 65}>
      {(items, zoom, visible) => {
        const map = new Map(items.map(b => [b.id, b]))
        const drawn = items.filter(visible)
        if (items.length >= 120 && zoom < .28) return <svg className="edges compact-map" width="1" height="1" aria-label="远距概览">
          {drawn.map(b => {
            const node = byId.get(b.id)!
            const p = node.link && map.get(node.link.parent)
            return <g key={b.id}>
              {p && <path d={wire(p,b,horizontal).d} stroke={path.has(b.id) ? 'var(--primary)' : 'var(--edge)'} strokeWidth={6} fill="none" />}
              <rect x={b.x - b.w/2} y={b.y - b.h/2} width={b.w} height={b.h} fill={focus === b.id ? 'var(--primary)' : b.color}
                rx="10" onClick={() => select(b.id)} pointerEvents="all" cursor="pointer"><title>{node.label + ' · ' + name(node)}</title></rect>
            </g>
          })}
        </svg>
        return <>
          <svg className="edges" width="1" height="1" aria-label="节点关系">
            {drawn.filter(b => byId.get(b.id)?.link).sort((a,b) => Number(path.has(a.id)) - Number(path.has(b.id))).map(b => {
              const n = byId.get(b.id)!, link = n.link!
              const parent = map.get(link.parent)!
              const { d, midX, midY } = wire(parent, b, horizontal)
              const active = path.has(b.id)
              const dashed = n.status === 'proposal'
              return <g key={b.id} className={`wire ${active ? 'lit' : ''} ${dashed ? 'dashed' : ''}`}
                data-edge={b.id} onClick={() => relation(b.id)} role="button" tabIndex={0}
                aria-label={`${n.label} 关系：${SOURCES[link.provenance]} · ${RELATIONS[link.relation]}`}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); relation(b.id) }
                }}>
                <title>{SOURCES[link.provenance]} · {link.reason}</title>
                <path className="wire-hit" d={d} /><path className="wire-line" d={d} />
                <g className="wire-grip" transform={`translate(${midX},${midY})`}>
                  <circle r="11" fill="transparent" pointerEvents="all" />
                  <circle className="wire-mark" r="8" /><path className="wire-mark" d="M -3 0 h6 M0 -3 v6" />
                </g>
              </g>
            })}
          </svg>
          {drawn.map(b => {
            const node = byId.get(b.id)!
            return <div className="map-pos" style={{ left: b.x - b.w / 2, top: b.y - b.h / 2, width: b.w, height: b.h, zIndex: focus === b.id ? 3 : 2 }} key={b.id}>
              <BranchCard n={node} selected={focus === b.id} highlight={path.has(b.id)} horizontal={horizontal}
                count={children.get(b.id)?.length ?? 0} collapsed={collapsed.has(b.id)} toggle={() => toggle(b.id)} compare={compare === b.id}
                select={select} dim={!!filter.length && !filter.includes(node.status) && !node.isRoot} />
            </div>
          })}
        </>
      }}
    </Canvas>}
    <div className="map-meta">
      <div><Workflow size={15} /><b>{boxes.length === nodes.length ? nodes.length : boxes.length + '/' + nodes.length}</b> 节点</div><i />
      <div><GitFork size={15} /><b>{branchCount}</b> {hasInference ? '分组' : '主分支'}</div>
      {hasInference && <span className="infer-hint" title="节点来自公开事件，分组和关系按时间、文件及操作类型推断。选择连线即可查看依据。">含推断</span>}
      {collapsed.size > 0 && <button className="text-button" onClick={() => setCollapsed(new Set())}>全部展开</button>}
    </div>
    {paged && <div className="map-pages floating">
      {!all && <>
        <button className="icon small" title="上一组路径" aria-label="上一组路径" disabled={!first} onClick={() => step(-capacity)}><ChevronLeft /></button>
        <span>路径 {first + 1}–{first + capacity} / {leaves.length}</span>
        <button className="icon small" title="下一组路径" aria-label="下一组路径" disabled={first >= lastStart} onClick={() => step(capacity)}><ChevronRight /></button>
      </>}
      <button className="text-button" onClick={() => setAll(v => !v)}>{all ? '分组查看' : '全部路径'}</button>
    </div>}
    <div className="map-actions floating">
      <button className="icon" aria-label={outline ? '切换到画布' : '切换到大纲'} title={outline ? '切换到画布' : '切换到大纲'} onClick={() => setList(!outline)}>
        {outline ? <Workflow /> : <ListTree />}</button>
      {!outline && <button className="icon" aria-label="切换布局" title={horizontal ? '纵向布局' : '横向布局'} onClick={() => setHorizontal(v => !v)}>
        {horizontal ? <Rows3 /> : <Columns3 />}</button>}
      <button className={`icon ${wide ? 'on' : ''}`} aria-label="专注模式" title="专注模式 (F)" onClick={expand}><Maximize2 /></button>
    </div>
  </div>
}
