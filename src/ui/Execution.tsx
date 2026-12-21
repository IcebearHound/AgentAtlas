import { useMemo, useState } from 'react'
import { AlertCircle, ArrowRight, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, CircleDot, FilePenLine,
  Focus, GitFork, ListTree, Maximize2, Network, RotateCcw, ScanSearch, Target, TestTubeDiagonal, Workflow, X } from 'lucide-react'
import { base, brief } from '../core/types.ts'
import { executionFor, type Execution, type Landmark, type Stage } from '../core/execution.ts'
import { goalName } from '../core/routeMap.ts'
import { Canvas, useBounds, type Box } from './Canvas.tsx'
import { Blank, formatTime, STATUS } from './shared.tsx'
import type { Overview } from './useDirections.ts'
import type { RouteProps } from './Directions.tsx'

export interface ExecutionPosition {
  task?: string
  stage?: string
}
interface Props {
  book: Overview
  position: ExecutionPosition
  move: (next: ExecutionPosition) => void
  reveal: RouteProps['inspect']
  open: boolean
  inspect: (value: boolean) => void
  wide: boolean
  expand: () => void
  mini: boolean
  reset: () => void
}
const badge = (stage: Stage) => {
  const { icon: Icon, tone } = stage.label === '仍有未通过项' ? { icon:AlertCircle,tone:'amber' } :
    stage.status === 'observed' && stage.label !== '已采用' ? { icon:CircleDot,tone:'blue' } : STATUS[stage.status]
  return <span className={'execution-status ' + tone}><Icon size={14}/>{stage.label}</span>
}
function executionBoxes(rows: Stage[], stage: Stage | undefined, narrow: boolean, width: number) {
  const boxes: Box[] = []
  const hints = stage?.highlights || []
  const put = (id: string, x: number, y: number, w: number, h: number, color: string) => boxes.push({id,x,y,w,h,color})
  const ink = 'var(--primary)'
  const color = (s: Stage) => 'var(--' + STATUS[s.status].tone + '-soft)'
  const hintColor = (p: Landmark) => p.status ? 'var(--' + STATUS[p.status].tone + '-soft)' : 'var(--blue-soft)'
  const card = Math.min(330, Math.max(242, width - 75))
  const node = rows.indexOf(stage!)
  if (narrow) {
    put('goal', 0, 0, card + 14, 91, ink)
    let y = 129
    for (const row of rows) {
      put(row.id, 16, y, card, 104, color(row))
      if (row === stage) {
        for (const [i, p] of hints.entries()) {
          put('result/' + i, 32, y + 106 + 85*i, card-12, 71, hintColor(p))
        }
        y += hints.length * 85
      }
      y += 129
    }
  } else {
    const middle = (rows.length - 1) / 2
    put('goal', 0, 0, 232, 114, ink)
    const distances = Math.min(337, Math.max(286, (width - 284) / 2))
    rows.forEach((s, i) => put(s.id, distances, (i - middle)*151, 250, 124, color(s)))
    const offset = Math.sign(node-middle) * Math.max(0, Math.abs(node-middle)*151 - (hints.length - 1)*50)
    hints.forEach((p,i) => put('result/' + i, distances * 2, offset + (i-(hints.length-1)/2)*100, 224, 82, hintColor(p)))
  }
  return boxes
}

function edge(a: Box, b: Box, narrow: boolean) {
  if (narrow) {
    const x = a.x - a.w/2 + 8
    const k = b.x - b.w/2
    return `M${x} ${a.y+a.h/2} V${b.y-7} Q${x} ${b.y} ${x+7} ${b.y} H${k}`
  }
  const x = a.x + a.w/2, end = b.x - b.w/2
  const mid = (x + end) / 2
  return `M${x} ${a.y} C${mid} ${a.y},${mid} ${b.y},${end} ${b.y}`
}

function Result({ point, reveal }: { point: Landmark; reveal: Props['reveal'] }) {
  const Icon = point.kind === '改动' ? FilePenLine : point.kind === '核验' ? TestTubeDiagonal :
    point.kind === '回退' ? RotateCcw : ScanSearch
  const tone = point.status ? STATUS[point.status].tone : point.kind === '结论' ? 'green' : 'blue'
  return <button className={'exec-result ' + tone} title={'核对原始记录：' + point.text} onClick={() => reveal(point.source)}>
    <span><Icon size={14}/>{point.kind}<ArrowUpRight size={13}/></span>
    <strong>{point.text}</strong>
  </button>
}
function StageButton({ stage: s, index, active, select }: { stage: Stage; index: number; active: boolean; select: () => void }) {
  return <button className={'exec-stage ' + STATUS[s.status].tone} aria-pressed={active} onClick={select} title={s.title + '\n' + s.summary}>
    <span className="exec-index"><b>{String(index+1).padStart(2,'0')}</b>{badge(s)}</span>
    <strong>{s.title}</strong>
    <p>{s.purpose && !s.title.includes(s.purpose) && !s.purpose.startsWith(s.title) ? s.purpose : s.summary}</p>
  </button>
}

function StageInfo({ flow, stage, reveal, close }: { flow: Execution; stage?: Stage; reveal: Props['reveal']; close: () => void }) {
  const [all, show] = useState(false)
  const goal = flow.goal
  const original = stage?.evidence.find(p => p.kind === '进展' && 'text' in p.source)
  const result = stage?.summary || flow.summary
  return <aside className="inspector execution-info" aria-label="目标与结果">
    <div className="inspect-top"><h3><Network size={16}/>{stage ? '阶段概览' : '目标概览'}</h3>
      <button className="icon small" aria-label="关闭详情" onClick={close}><X/></button></div>
    <div className="inspect-scroll">
      {stage && badge(stage)}
      <h2>{stage?.title || goal.title}</h2>
      <div className="exec-purpose"><h4>任务目标</h4>
        {goal.request ? <button title="查看完整请求" onClick={() => reveal(goal.request!)}>{goal.title}<ArrowUpRight size={13}/></button> : <p>{goal.title}</p>}
      </div>
      {stage?.purpose && <div className="exec-purpose"><h4>背景与动机</h4><p>{stage.purpose}</p></div>}
      {original && original.text !== result && <div className="exec-purpose"><h4>公开进展</h4>
        <button onClick={() => reveal(original.source)}>{original.text}<ArrowUpRight size={13}/></button></div>}
      {result && <div className="exec-purpose"><h4>{stage ? '阶段结果' : '最近进展'}</h4><p>{result}</p></div>}
      {!stage && <div className="exec-purpose"><h4>执行范围</h4><p>{flow.stages.length} 个阶段 · {flow.files} 个文件 · {flow.checks} 次检查</p></div>}
      {!!stage?.files.length && <div className="exec-purpose"><h4>涉及文件 · {stage.files.length}</h4>
        <div className="execution-files">{stage.files.slice(0, all ? undefined : 6).map(f => <code key={f} title={f}>{base(f)}</code>)}</div>
      </div>}
      {!!stage?.evidence.length && <div className="exec-purpose exec-evidence">
        <h4>依据 · {stage.evidence.length}</h4>
        {(all ? stage.evidence : stage.evidence.slice(-5)).map((p, i) =>
          <button key={i} onClick={() => reveal(p.source)} title="在操作明细中查看">
            <span>{p.kind}<time>{formatTime(p.source.time)}</time><ArrowUpRight size={13}/></span>
            <p>{p.text}</p>
          </button>)}
        {(stage.evidence.length > 5 || stage.files.length > 6) &&
          <button className="text-button" onClick={() => show(!all)}>{all ? '收起依据' : '显示全部依据'}<ChevronsUpDown size={14}/></button>}
      </div>}
    </div>
  </aside>
}

export function ExecutionView(props: Props) {
  const { book } = props
  if (book.pending) return <div className="blank"><progress max={100} value={book.progress}/>正在还原任务和执行结果 · {book.progress}%</div>
  if (!book.map?.goals.length) return <Blank icon={Target} title="等待任务目标"/>
  return <GoalCanvas {...props}/>
}

function GoalCanvas({ book, position, move, reveal, open, inspect, wide, expand, mini, reset }: Props) {
  const { ref, size } = useBounds()
  const [list, outline] = useState(false)
  const [all, spread] = useState(false)
  const tasks = book.map?.goals || []
  const task = tasks.find(g => g.id === position.task) || book.map?.current || tasks.at(-1)
  const flow = useMemo(() => task && executionFor(task), [task])
  const stages = flow?.stages || []
  const stage = position.stage === 'goal' ? undefined : stages.find(s => s.id === position.stage) || stages.at(-1)
  const index = Math.max(0, stage ? stages.indexOf(stage) : 0)
  const narrow = size.width < 690
  const capacity = narrow ? Math.max(1, Math.floor((size.height - 288) / 132)) :
    Math.max(2, Math.min(5, Math.floor((size.height - 60) / 135)))
  const first = all ? 0 : Math.min(Math.max(0, stages.length - capacity), Math.floor(index / capacity)*capacity)
  const rows = stages.slice(first, all ? undefined : first + capacity)
  const choose = (id: string, show = true) => {
    move({ task: task?.id, stage: id })
    if (show) inspect(true)
  }
  if (!flow || !task) return <Blank icon={Target} title="等待任务目标"/>
  const boxes = executionBoxes(rows, stage, narrow, size.width)
  const focus = stage?.id || 'goal'
  const paged = stages.length > capacity
  return <>
    <div className="map-wrap execution-map">
      <div className="execution-head">
        <label className="exec-target" title={task.title}><Target size={15}/>目标 {tasks.indexOf(task)+1} / {tasks.length}<ChevronDown size={13}/>
          <select aria-label="执行目标" value={task.id} onChange={e => {
            move({task: e.target.value === book.map?.current?.id ? undefined : e.target.value})
            spread(false)
          }}>{tasks.map((g,i) => <option value={g.id} key={g.id}>{i+1}. {g.side && '侧聊 · '}{brief(g.title,60)}</option>)}</select>
        </label>
        <div className="exec-nav">
          <button className="icon small" aria-label="上一阶段" disabled={index === 0} onClick={() => choose(stages[index-1].id,false)}><ChevronLeft/></button>
          <label className="exec-target">{stage ? '阶段 ' + (index+1) + ' / ' + stages.length : '共 ' + stages.length + ' 阶段'}
            <select aria-label="定位执行阶段" value={focus} onChange={e => choose(e.target.value,false)}>
              <option value="goal">任务总览</option>
              {stages.map((s,i) => <option value={s.id} key={s.id}>{i+1}. {s.title} · {s.label}</option>)}
            </select>
          </label>
          <button className="icon small" aria-label="下一阶段" disabled={index >= stages.length-1} onClick={() => choose(stages[index+1].id,false)}><ChevronRight/></button>
        </div>
        <div className="exec-switch">
          {position.task && <button className="icon small" title="跟随最新阶段" aria-label="跟随最新阶段" onClick={() => move({})}><Focus/></button>}
          {!list && paged && <button className={'icon small' + (all ? ' on' : '')} title={all ? '聚焦阶段' : '全部阶段'} aria-label={all ? '聚焦阶段' : '全部阶段'} onClick={() => spread(!all)}><GitFork/></button>}
          <button className="icon small" title={list ? '切换到画布' : '切换到大纲'} aria-label={list ? '切换到画布' : '切换到大纲'} onClick={() => outline(!list)}>
            {list ? <Workflow/> : <ListTree/>}</button>
          <button className={'icon small' + (wide ? ' on' : '')} aria-label="专注模式" title="专注模式 (F)" onClick={expand}><Maximize2/></button>
        </div>
      </div>
      {(book.error || book.skipped > 0 || book.scope === '截至历史片段') && <div className="exec-warning">
        {book.error ? '早期记录载入失败' : book.scope}
        {book.error ? <button onClick={book.retry}>重试</button> :
          book.scope === '截至历史片段' && <button onClick={reset}>回到全程<ArrowRight size={12}/></button>}
      </div>}
      <div ref={ref} className="execution-field">
        {list ? <div className="exec-outline"><h3>{task.title}</h3>
          {stages.map((s,i) => <StageButton key={s.id} stage={s} index={i} active={s === stage} select={() => choose(s.id)}/>)}
        </div> : <Canvas size={size} items={boxes} focus={focus} minimap={mini && all && !narrow} top={18} bottom={56}
          identity={task.id + '/' + first + '/' + narrow + '/' + all} gutter={narrow ? 20 : 36}>
          {(items, _, visible) => {
            const byId = new Map(items.map(b => [b.id, b]))
            return <>
              <svg className="edges exec-edges" width="1" height="1" aria-label="目标、阶段和结果">
                {items.slice(1).filter(visible).map(b => {
                  const leaf = b.id.startsWith('result/')
                  const a = byId.get(leaf ? focus : 'goal')!
                  return <path key={b.id} d={edge(a,b,narrow)} className={leaf || focus === b.id ? 'lit' : ''}/>
                })}
              </svg>
              {items.filter(visible).map(b => {
                const row = rows.find(s => s.id === b.id)
                return <div key={b.id} className="map-pos" data-movable={b.id}
                  style={{left:b.x-b.w/2,top:b.y-b.h/2,width:b.w,height:b.h}}>
                  {b.id === 'goal' ? <button className="exec-root" aria-label={'任务目标：' + task.title} title={task.title} onClick={() => choose('goal')}>
                    <span><Target size={15}/>任务目标</span><strong>{goalName(task.title,task.request?.text)}</strong>
                    <small>{stages.length ? stages.length + ' 个阶段 · ' + flow.files + ' 个文件 · ' + flow.checks + ' 次检查' : '等待 Agent 开始执行'}</small>
                  </button> : row ? <StageButton stage={row} index={stages.indexOf(row)} active={row === stage} select={() => choose(row.id)}/> :
                    <Result point={stage!.highlights[Number(b.id.split('/')[1])]} reveal={reveal}/>}
                </div>
              })}
            </>
          }}
        </Canvas>}
      </div>
    </div>
    {open && <StageInfo key={task.id+focus} flow={flow} stage={stage} reveal={reveal} close={() => inspect(false)}/>}
  </>
}
