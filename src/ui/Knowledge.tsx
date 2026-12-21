import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookPlus, BrainCircuit, Check, ChevronDown, ChevronRight, Cpu, GraduationCap, Link2, ListFilter, Network, NotebookPen, ScanSearch, Search, UserRound, X } from 'lucide-react'
import { priorities } from '../core/concepts.ts'
import { gap, gapLabels, gaps, milestones } from '../core/frontier.ts'
import { brief, type Atlas, type Concept, type Entry, type Mark, type Marks } from '../core/types.ts'
import { ACTIONS, Blank, Dialog, formatTime, groupIcon, LEVELS, levels, MASTERY, masteryKeys } from './shared.tsx'
import { Canvas, useBounds, type Box, type ViewMemory } from './Canvas.tsx'

interface Props {
  atlas: Atlas; current?: Concept; select: (id: string) => void; marks: Marks
  update: (id: string, data: Mark) => void; evidence: (e: Entry) => void; close: () => void
  open: boolean; people: boolean; setPeople: (v: boolean) => void; terms: () => void
  linkChecks?: () => void
  back?: () => void
  memory: ViewMemory
}
type Basic = Pick<Props, 'marks' | 'people'>
type Listing = 'all' | 'learn' | 'gaps'
function state(c: Concept, props: Basic) {
  return props.people ? MASTERY[props.marks[c.id]?.state || 'unconfirmed'] : LEVELS[c.level]
}

function ConceptMap({ list, current, marks, people, select, showList, setPeople, memory }: Basic & Pick<Props, 'memory'> & {
  list: Concept[]; current: Concept; select: Props['select']; showList: (mode: Listing) => void; setPeople: Props['setPeople']
}) {
  const { ref, size } = useBounds()
  const narrow = size.width < 610
  const neighbors = narrow ? 4 : size.width < 845 || size.height < 580 ? 8 : 10
  const mostRelevant = useMemo(() => [current, ...list.filter(x => x !== current).sort((a, b) =>
    (current.links[b.id] || 0) - (current.links[a.id] || 0)).slice(0, neighbors)], [current, list, neighbors])
  // Always draw the center's links. In a dense map each outer concept contributes
  // its strongest secondary connection instead of a complete mesh of dashed lines.
  const nearest = useMemo(() => mostRelevant.map((c, i) => mostRelevant.slice(1)
    .filter(other => c.links[other.id] && c !== other)
    .sort((a,b) => c.links[b.id] - c.links[a.id] ||
      Math.abs(mostRelevant.indexOf(a)-i) - Math.abs(mostRelevant.indexOf(b)-i))[0]?.id), [mostRelevant])
  const width = Math.max(narrow ? 346 : 720, Math.min(1120, size.width - 55)), height = Math.max(narrow ? 495 : 500, Math.min(840, size.height - 62))
  const boxes = useMemo<Box[]>(() => mostRelevant.map((c, i) => {
    const angle = (i - 1) * Math.PI * 2 / (mostRelevant.length - 1) - Math.PI / 2 + (narrow ? Math.PI / 4 : .15)
    const distance = i === 0 ? 0 : narrow ? 1 : i % 2 === 0 ? 1.03 : .9
    return { id: c.id, x: i ? Math.cos(angle) * (width / 2 - (narrow ? 38 : 78)) * distance : 0,
      y: i ? Math.sin(angle) * (height / 2 - 48) * distance : 0,
      w: 146, h: i ? 106 : 144, color: `var(--${state(c, { marks, people }).tone}-soft)` }
  }), [mostRelevant, width, height, marks, people, narrow])
  const debt = priorities(list, marks).length
  const untested = list.filter(c => c.level !== 'checked').length
  return <div className="map-wrap knowledge-map">
    <div className="knowledge-head">
      <div className="switcher">
        <button aria-pressed={!people} className={!people ? 'chosen' : ''} onClick={() => setPeople(false)}><Cpu />Agent 证据</button>
        <button aria-pressed={people} className={people ? 'chosen' : ''} onClick={() => setPeople(true)}><UserRound />我的掌握</button>
      </div>
      <div className="knowledge-stats">
        <button className="map-index" onClick={() => showList('all')}>
          <Network size={15}/><span>全部概念</span><b>{boxes.length} / {list.length}</b></button>
        <button className="map-index gap-link" title="哪些概念还没有关联的通过记录？" onClick={() => showList('gaps')}>
          <ScanSearch size={15}/>证据缺口<b>{untested}</b></button>
        <button className="queue" title="查看尚未确认掌握的概念" onClick={() => showList('learn')}>
          <GraduationCap size={16}/>学习清单<b>{debt}/{list.length}</b></button>
      </div>
    </div>
    <div className="knowledge-field" ref={ref}>
    <Canvas size={size} items={boxes} focus={current.id} identity={'knowledge-' + current.id} memory={memory}
      minimap={false} fitAll top={14} bottom={14} gutter={22}>
      {items => <>
        <svg className="edges" width="1" height="1" aria-label="知识共现关系">
          {items.flatMap((a, i) => items.slice(i + 1).map((b, k) => {
            const count = mostRelevant[i].links[b.id]
            if (i && items.length > 6 && nearest[i] !== b.id && nearest[i+k+1] !== a.id) return null
            if (!count || (i !== 0 && count === 1 && items.length > 8 && current.links[a.id] && current.links[b.id])) return null
            return <g key={a.id + b.id}>
              <title>{mostRelevant[i].label} · {mostRelevant[i + k + 1].label}：在 {count} 个节点共同出现</title>
              <path d={`M ${a.x} ${a.y - 12} Q ${(a.x + b.x) / 2 + (b.y - a.y) * .11} ${(a.y + b.y) / 2 - 8} ${b.x} ${b.y - 12}`}
                stroke={i ? 'var(--edge)' : 'var(--primary)'} opacity={i ? .5 : .48} fill="none"
                strokeWidth={Math.min(1.2 + count * .55, i ? 2.4 : 4)} strokeDasharray={i ? '4 5' : undefined} />
            </g>
          }))}
        </svg>
        {items.map((b, i) => {
          const c = mostRelevant[i], Icon = groupIcon(c.group)
          const { tone, label, icon: Status } = state(c, { marks, people })
          return <button key={b.id} data-movable={b.id} className={`concept-node ${tone} ${i === 0 ? 'center' : ''}`}
            title={`${c.label} · ${label} · ${c.branches.length} 个节点${i > 0 ? ' · 与中心共现 ' + (current.links[b.id] || 0) + ' 次' : ''}`}
            aria-label={`${c.label} · ${label}`} aria-pressed={i === 0} onClick={() => select(b.id)}
            style={{ left: b.x - b.w / 2, top: b.y - b.h / 2, width: b.w, height: b.h,
              '--orb': (i ? Math.min(70, 46 + Math.sqrt(c.entries.length) * 6) : 88) + 'px' } as CSSProperties}>
            <span className="orb"><Icon size={i ? 22 : 32} /><i><Status size={i ? 14 : 17} /></i></span>
            <strong>{c.label.length > 16 && /^@[^/]+\//.test(c.label) ? c.label.split('/').at(-1) : c.label}</strong><small>{label}</small>
          </button>
        })}
      </>}
    </Canvas>
    </div>
    <div className="knowledge-key" aria-label={people ? '掌握程度图例' : '证据状态图例'}>
      {(people ? masteryKeys.map(k => MASTERY[k]) : levels.map(k => LEVELS[k])).map(s =>
        <span key={s.label} className={s.tone}><s.icon size={14}/>{s.label}</span>)}
    </div>
  </div>
}

function ConceptList({ list, marks, people, mode, select, close, terms }: Basic & {
  list: Concept[]; mode: Listing; select: Props['select']; close: () => void; terms: () => void
}) {
  const [query, search] = useState('')
  const [filter, setFilter] = useState('')
  const debt = mode === 'learn', coverage = mode === 'gaps'
  const ranked = debt ? priorities(list, marks) : coverage ? gaps(list) : list
  const found = ranked.filter(c => (c.label + c.group).toLowerCase().includes(query.trim().toLowerCase()) &&
    (!filter || filter === (marks[c.id]?.state ?? 'unconfirmed')))
  return <Dialog title={debt ? '学习清单' : coverage ? '证据缺口' : '全部概念'} icon={debt ? GraduationCap : coverage ? ScanSearch : Network} close={close} className="concept-list"
    footer={<button className="btn" onClick={() => { close(); terms() }}><BookPlus />管理项目术语</button>}>
    {debt && <p className="body-copy">已确认掌握 {list.length - ranked.length} / {list.length}。优先展示你标为待学习、部分理解，以及与修改或失败有关的概念。未确认不代表不懂。</p>}
    {coverage && <p className="body-copy">本段有 {ranked.length} / {list.length} 项缺少最近的通过记录。按同一概念关联命令，未匹配到的测试仍可能覆盖它。选择一项核对原始证据。</p>}
    <div className="queue-filter">
      <label className="search-box"><Search /><input data-initial placeholder="搜索概念或领域" value={query} onChange={e => search(e.target.value)} /></label>
      <select aria-label="按掌握程度筛选" value={filter} onChange={e => setFilter(e.target.value)}><option value="">所有状态</option>
        {masteryKeys.filter(k => !debt || k !== 'known').map(k => <option key={k} value={k}>{MASTERY[k].label}</option>)}</select>
    </div>
    {found.map(c => {
      const Icon = groupIcon(c.group), s = state(c, { people: debt || people || coverage, marks })
      return <button key={c.id} className="result-row" onClick={() => { select(c.id); close() }}>
        <Icon /><span className="grow"><b>{c.label}</b><small>{coverage ? gapLabels[gap(c)!] : c.group + ' · ' + c.branches.length + ' 个节点'} · {c.entries.length} 条证据</small></span>
        <span className={`badge ${s.tone}`}>{s.label}</span><ChevronRight /></button>
    })}
    {!found.length && <Blank title={ranked.length ? '没有符合条件的概念' : coverage ? '本段各概念均有关联的通过记录' : '当前概念均已确认掌握'} icon={Check} />}
  </Dialog>
}

function Lesson({ concept: c, mark, store }: { concept: Concept; mark: Mark; store: (value: Mark) => void }) {
  const [answer, choose] = useState<number>()
  const [reveal, show] = useState(false)
  const [note, write] = useState(mark.note || '')
  const [edit, editNote] = useState(false)
  const q = c.quiz
  return <>
    <section className="info-section">
      <h4><span><UserRound size={15} />我的掌握程度</span></h4>
      <div className="mastery-select">{masteryKeys.map(k => {
        const { tone, label, icon: Icon } = MASTERY[k]
        return <button key={k} className={`${tone} ${mark.state === k ? 'selected' : ''}`}
          aria-pressed={mark.state === k} onClick={() => store({ ...mark, state: k })}>
          <Icon size={15} />{label}{mark.state === k && <Check size={13} />}</button>
      })}</div>
      <small className="hint">仅保存在这条对话中，独立于 Agent 的检查结果。</small>
    </section>
    <section className="lesson">
      <h4><span><GraduationCap size={16} />随手自测</span>{mark.checked && <small>答对过</small>}</h4>
      <p>{c.probe}</p>
      {!reveal && <div className="row between">
        <button className="text-button" onClick={() => show(true)}>{q ? '开始自测' : '查看提示'}<ArrowRight size={14} /></button>
        <button className="text-button" onClick={() => editNote(v => !v)}><NotebookPen size={14} />{mark.note ? '编辑理解笔记' : '记下我的解释'}</button>
      </div>}
      {reveal && q && <div className="options">{q.choices.map((choice, i) =>
        <button key={i} className={answer === i ? i === q.correct ? 'correct' : 'incorrect' : ''} onClick={() => {
          choose(i)
          if (i === q.correct) store({ ...mark, checked: true })
        }}><span>{String.fromCharCode(65 + i)}</span>{choice}</button>)}</div>}
      {reveal && q && answer != null && <p className={answer === q.correct ? 'correct' : 'incorrect'}>
        {answer === q.correct ? '回答正确。' + q.because : '再想一想：' + c.explanation}</p>}
      {reveal && !q && <p className="hint-answer">{c.explanation}</p>}
      {reveal && <button className="text-button" onClick={() => editNote(v => !v)}>
        <NotebookPen size={14} />{mark.note ? '编辑理解笔记' : '记下我的解释'}</button>}
      {edit && <div className="note-input"><textarea value={note} onChange={e => write(e.target.value)} maxLength={2000} placeholder="用自己的话写一遍…" />
        <button className="btn primary" onClick={() => { store({ ...mark, note: note.trim() }); editNote(false) }}>保存笔记</button></div>}
      {!edit && mark.note && <p className="original">{mark.note}</p>}
    </section>
  </>
}
export function Knowledge(props: Props) {
  const { atlas, current: c, select, marks, update, close, people, setPeople, open, evidence } = props
  const [list, show] = useState<Listing | null>(null)
  const [limit, setLimit] = useState(5)
  useEffect(() => setLimit(5), [c?.id])
  if (!c) return <Blank icon={BrainCircuit} title="暂未识别到概念" hint="需要公开说明、相关命令或文件变更。回放时可前往后续事件。">
    <button className="btn" onClick={props.terms}><BookPlus />管理项目术语</button>
  </Blank>
  const mark: Mark = marks[c.id] || { state: 'unconfirmed' }
  const Icon = groupIcon(c.group)
  const level = LEVELS[c.level]
  const path = milestones(c)
  const reason = gap(c)
  return <>
    <ConceptMap list={atlas.concepts} current={c} marks={marks} people={people} setPeople={setPeople} select={select}
      showList={show} memory={props.memory}/>
    {list != null && <ConceptList list={atlas.concepts} marks={marks} people={people} mode={list} select={select} close={() => show(null)} terms={props.terms} />}
    {open && <aside className="inspector concept-inspector" aria-label="概念详情">
      <div className="inspect-top"><h3><Network size={16} />概念详情</h3>
        <div className="row">{props.back && <button className="icon small back-concept" title="返回上一步" aria-label="返回上一概念" onClick={props.back}><ArrowLeft/></button>}
          <button className="icon small" title="项目术语" aria-label="项目术语" onClick={props.terms}><BookPlus /></button>
          <button className="icon small" title="全部概念" aria-label="全部概念" onClick={() => show('all')}><ListFilter /></button>
          <button className="icon small" title="关闭详情" aria-label="关闭详情" onClick={close}><X /></button></div></div>
      <div className="inspect-scroll" key={c.id}>
        <section className="concept-heading">
          <span className="node-icon"><Icon size={21} /></span><div><small>{c.group}</small><h2>{c.label}</h2></div>
        </section>
        <div className="agent-state"><span className={`badge ${level.tone}`}><Cpu size={14} />{level.label}</span>
          <small>{c.branches.length} 个节点 · {c.entries.length} 条证据</small></div>
        {path.length > 1 && <div className="evidence-path" role="group" aria-label="关键证据轨迹">
          {path.map(({ entry, label, tone }) => <button key={entry.id} className={tone} onClick={() => evidence(entry)}
            title={label + ' · ' + entry.title}><i />{label}<small>{atlas.byEntry.get(entry.id)?.label}</small></button>)}
        </div>}
        {reason && <button className="evidence-gap" onClick={() => show('gaps')}><ScanSearch size={14} />{gapLabels[reason]}<ChevronRight size={13} /></button>}
        <p className="body-copy">{c.explanation}</p>
        <Lesson concept={c} mark={mark} store={m => update(c.id, m)} />
        <section className="info-section"><h4>关联证据{props.linkChecks && <button className="text-button" onClick={props.linkChecks}><Link2 size={14} />关联检查</button>}</h4>
          {c.manualChecks?.length && <p className="hint">含 {c.manualChecks.length} 条由你手动关联的检查。</p>}
          {c.entries.slice(-limit).reverse().map(e => {
            const [label, Item] = ACTIONS[e.kind]
            return <button className="concept-entry" key={e.id} onClick={() => evidence(e)} title={e.title}>
              <Item size={15} /><span><strong>{brief(e.title, 35)}</strong><small>{label} · 节点 {atlas.byEntry.get(e.id)?.label}{c.manualChecks?.includes(e.id) ? ' · 手动关联' : ''}</small></span><ArrowUpRight size={14} /></button>
          })}
          {c.entries.length > limit && <button className="text-button" onClick={() => setLimit(i => i + 20)}>显示更多<ChevronDown size={13} /></button>}
        </section>
        {!!Object.keys(c.links).length && <section className="info-section"><h4>在同一节点出现</h4><div className="chips">
          {Object.entries(c.links).sort((a,b) => b[1] - a[1]).map(([id, count]) =>
            <button key={id} onClick={() => select(id)}>{atlas.concepts.find(c => c.id === id)?.label} · {count}</button>)}</div></section>}
      </div>
    </aside>}
  </>
}

export function CheckDialog({ atlas, candidates, concept, close, store }: {
  atlas: Atlas; candidates: Entry[]; concept: Concept; close: () => void; store: (ids: Set<string>) => void
}) {
  const [selected, set] = useState(new Set(concept.manualChecks))
  const [query, search] = useState('')
  const [limit, more] = useState(30)
  const visible = candidates.filter(e => !query.trim() || [e.title,e.command,e.output].some(s => s?.toLowerCase().includes(query.trim().toLowerCase())))
  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    set(next)
  }
  return <Dialog title="关联检查" icon={Link2} className="proof-dialog" close={close} footer={<>
    <small>已选 {selected.size} 条</small><span className="grow" />
    <button className="btn" onClick={close}>取消</button>
    <button className="btn primary" onClick={() => store(selected)}>保存关联</button>
  </>}>
    <p className="body-copy">选择实际涉及「{concept.label}」的检查。只列出首次出现之后、没有自动匹配的检查。结果沿用原始记录，不改变你的自评。</p>
    <label className="search-box"><Search /><input data-initial placeholder="筛选检查命令或输出" value={query} onChange={e => { search(e.target.value); more(30) }} /></label>
    {visible.slice(0,limit).map(e => <label key={e.id} className="proof-row">
      <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggle(e.id)} aria-label={e.title} />
      <span className="grow"><b>{e.title}</b>
        <small>{atlas.byEntry.get(e.id)?.label} · {formatTime(e.time)}{e.exit != null && ' · 退出码 ' + e.exit}</small>
        {e.command && <code>{brief(e.checkTarget ?? e.command, 240)}</code>}
        {e.output && <small>{brief(e.output, 240)}</small>}
      </span><span className={e.result === 'ok' ? 'badge green' : 'badge red'}>{e.result === 'ok' ? '通过' : '失败'}</span>
    </label>)}
    {visible.length > limit && <button className="text-button" onClick={() => more(limit+40)}>显示更多</button>}
    {!visible.length && <Blank title="没有符合条件的检查" />}
  </Dialog>
}
