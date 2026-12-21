import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, ChevronDown, ChevronRight, CircleAlert, ClipboardList,
  Copy, Download, ListChecks, LocateFixed, MessageSquareText, Milestone,
  Network, Route, Search, SlidersHorizontal, Target, X } from 'lucide-react'
import { changes, checkPoint, handover, leadingPath, milestones, recoveryLine, routeStatus, takeaway,
  workAreas, type Direction, type Approach, type Highlight } from '../core/directions.ts'
import type { Reference } from '../core/directionFacts.ts'
import { concise, prose } from '../core/directionText.ts'
import { brief } from '../core/types.ts'
import { solutionReport, type SolutionTree } from '../core/solutions.ts'
import { routeReport, type RouteMap } from '../core/routeMap.ts'
import type { Overview } from './useDirections.ts'
import { copy, save } from './bridge.ts'
import { Blank, Dialog } from './shared.tsx'

type Inspect = (reference: Reference) => void
const linkLabels = { start: '起初', clarify: '你澄清', pivot: '改道', retry: '重试', option: '另一路', execution: '执行' }
const relation = (p: Approach) => p.named ? '方案 ' + p.named : linkLabels[p.relation]
const ordinal = (n: number) => String(n + 1).padStart(2, '0')

function Signal({ item, inspect, conciseMode }: { item: Highlight; inspect: Inspect; conciseMode?: boolean }) {
  const repeat = item.focus && item.text.includes(item.focus) && item.text.length < item.focus.length + 12
  return <button className={'signal-line tone-' + item.tone} onClick={() => inspect(item.source)} title="在执行树中定位这条证据">
    <span className="signal-kind">{item.label}</span>
    <span className="signal-text">
      {item.focus && !repeat && <b>{item.focus}</b>}
      {conciseMode ? brief(item.text, 98) : item.text}
      {item.detail && !conciseMode && <small>{item.detail}</small>}
    </span>
    <ArrowUpRight size={14} />
  </button>
}

function PathDetail({ path, goal, inspect, searching }: { path: Approach; goal: Direction; inspect: Inspect; searching: boolean }) {
  const [all, show] = useState(false)
  const [evidence, disclose] = useState(false)
  const [limit, more] = useState(24)
  const { files, symbols, seen } = workAreas(path)
  const changed = files.length || symbols.length
  const edits = changes(path)
  const excerpt = path.steps.length < 2 && !path.plan.length ? edits.slice(0, 3) : []
  const checks = path.checks.filter(p => p.type === 'check')
  const failures = checks.filter(p => p.result === 'error')
  const passed = checks.filter(p => p.result === 'ok')
  const multiple = goal.paths.length > 1
  const open = path.plan.filter(p => !p.done)
  const lastFailure = failures.at(-1)
  const previous = goal.paths[goal.paths.indexOf(path) - 1]
  const shownBefore = path.reason?.label === '此前检查' && previous?.tone === 'issue' &&
    previous.checks.at(-1)?.id === path.reason.source.id
  const bench = path.checks.findLast(p => p.metrics)
  const heading = multiple || path.title !== goal.title
  const points = path.steps.filter(p => !(heading && path.origin?.id === p.source.id &&
    (p.text === path.title || concise(p.text,56) === path.title) && !goal.request?.example && !p.detail))
  const main = points.length > 4 ? points.filter((p, i) => i === points.length - 1 || p.focus ||
    ['你的选择','选定','排除','答复','改道','重试','待探索'].includes(p.label)) : points
  const visible = all || searching ? points : main
  return <section className={'route-option tone-' + path.tone}>
    {heading && <header className="option-head">
      {multiple ? <span>{relation(path)}</span> : <Route size={16} />}
      <h4>{path.origin ? <button onClick={() => inspect(path.origin!)} title="定位这条路线的原始依据">{path.title}<ArrowUpRight size={13}/></button> : path.title}</h4>
      <small>{path.status}</small>
    </header>}
    {path.reason && !shownBefore && <Signal item={path.reason} inspect={inspect} conciseMode/>}
    {!!path.plan.length && <div className="route-plan"><div className="row"><ListChecks size={15} />执行计划
      <small>已标记完成 {path.plan.length - open.length}/{path.plan.length}</small></div>
      {path.plan.map((s,i) => <Signal key={i} item={s} inspect={inspect} />)}
    </div>}
    {visible.map((s, i) => <Signal key={s.source.id + ':' + i} item={s} inspect={inspect} conciseMode={!all && !searching && !s.label.startsWith('待') && !goal.request?.example} />)}
    {excerpt.map((s,i) => <Signal key={'edit:' + i} item={s} inspect={inspect} />)}
    {!searching && main.length < points.length && <button className="text-button route-more" onClick={() => show(!all)} aria-expanded={all}>
      <ChevronDown size={14}/>{all ? '仅看关键节点' : '展开其余 ' + (points.length - main.length) + ' 条公开说明'}</button>}
    {path.recovery && <Signal item={{ source: path.recovery.passed, label: '复验', text: recoveryLine(path), tone: 'good' }} inspect={inspect} />}
    {bench && <Signal item={checkPoint(bench)} inspect={inspect} conciseMode />}
    {lastFailure && path.tone === 'issue' && lastFailure !== bench && <Signal item={{ ...checkPoint(lastFailure), text: lastFailure.detail || '记录未附失败原因' }} inspect={inspect} conciseMode />}
    {path.result?.label === '据操作归纳' && <Signal item={path.result} inspect={inspect} />}
    {path.unresolved && !visible.some(h => h.text.includes(path.unresolved!.text)) && <Signal item={path.unresolved} inspect={inspect} />}
    {!!(changed || seen.length || path.checks.length || edits.length) && <details className="route-proof" onToggle={e => disclose(e.currentTarget.open)}>
      <summary><ChevronRight size={14} /><span>执行证据</span>
        {changed ? <small>代码变更</small> : seen.length ? <small>查阅范围</small> : null}
        {!!passed.length && <small className="proof-ok">{passed.length} 次通过</small>}
        {!!failures.length && <small className="proof-bad">{failures.length} 次失败</small>}
      </summary>
      {evidence && <>
      {!!symbols.length && <p><b>涉及定义</b>{symbols.join(' · ')}</p>}
      {!!files.length && <p><b>涉及改动</b>{files.join(' · ')}</p>}
      {!files.length && !!seen.length && <p><b>主要查看</b>{seen.join(' · ')}</p>}
      {!!path.work.length && <button className="text-button" onClick={() => inspect(path.work.find(s => s.edits) || path.work[0])}>
        定位{changed ? '首处改动' : '相关操作'}<ArrowUpRight size={13} /></button>}
      {edits.slice(excerpt.length).map((s,i) => <Signal key={'edit:' + i} item={s} inspect={inspect} />)}
      {path.checks.slice(-limit).map(c => <Signal key={c.id} item={checkPoint(c)} inspect={inspect} />)}
      {path.checks.length > limit && <button className="text-button" onClick={() => more(n=>n+48)}>更早的检查 · 还剩 {path.checks.length - limit} 条</button>}
      </>}
    </details>}
  </section>
}

function Dossier({ goal, inspect, split, searching }: { goal: Direction; inspect: Inspect; split: boolean; searching: boolean }) {
  return <div className="route-dossier">
    {split && <header className="dossier-title"><span><BookOpen size={15} />方向详情</span><h2>{goal.title}</h2></header>}
    {goal.request && <button className="route-request" onClick={() => inspect(goal.request!)} title="定位原始请求">
      <MessageSquareText size={15} /><span><b>{goal.request.example ? '示例目标' : '你提出'}</b>{brief(prose(goal.request.text), 380)}</span><ArrowUpRight size={14} />
    </button>}
    <div className={goal.paths.length > 1 ? 'route-paths forked' : 'route-paths'}>
      {goal.paths.map(p => <PathDetail key={p.id} goal={goal} path={p} inspect={inspect} searching={searching} />)}
    </div>
    <div className="route-disclosure">按公开记录归纳。点进展或检查可定位原始证据。</div>
  </div>
}

function Forks({ goal }: { goal: Direction }) {
  if (goal.paths.length === 1) {
    const path = goal.paths[0]
    const items = milestones(path)
    if (path.recovery && path.steps.length < 2) return <span className="goal-stages">{recoveryLine(path)}</span>
    if (path.steps.length < 2 && !items.length) {
      const edits = changes(path).filter(c=>c.text!==path.result?.text)
      if (edits.length) return <span className="goal-stages">{edits.slice(0, 2).map(c => c.text).join(' · ')}</span>
    }
    if (items.length < 2) return null
    return <span className="goal-stages">{items.slice(0, 4).map((title, i) =>
      <span key={title}>{i > 0 && <ArrowRight size={12}/>}{title}</span>)}
      {items.length > 4 && <span>另 {items.length - 4} 项</span>}</span>
  }
  return <span className="route-forks">
    {goal.paths.map(p => <span key={p.id} className={'fork-row tone-' + p.tone}>
      <span className="fork-label">{relation(p)}</span>
      <span className="fork-title">{p.title}
        {p.reason && p.reason.label === '转向依据' && !p.title.includes(p.reason.text) && <small>转向原因：{brief(p.reason.text, 55)}</small>}
      </span>
      {['已排除','已回退','检查未通过','重试通过','检查通过','待验证','备选','已选定'].includes(p.status) && <span className="fork-state">{p.status}</span>}
    </span>)}
  </span>
}

function match(g: Direction, q: string) {
  if (!q) return true
  const has = (s?: string) => s?.toLowerCase().includes(q)
  return has(g.title) || has(g.request?.text) || g.paths.some(p =>
    has(p.title) || has(p.reason?.text) || has(p.result?.text) || has(p.unresolved?.text) ||
    [...p.steps, ...p.plan].some(s => has(s.text) || has(s.focus) || has(s.detail)) ||
    p.checks.some(v => has(v.detail) || has(v.label)) || p.work.some(w => w.files.some(has) || w.symbols.some(has) || w.changes.some(c => has(c.text))))
}

export interface RouteProps {
  book: Overview; inspect: Inspect; complete: boolean; reset: () => void; following?: boolean; toggle: () => void
  queryOpen: boolean; closeSearch: () => void; chosen?: string; select: (id?: string) => void
}
export function Directions({ book, inspect, complete, reset, following, toggle, queryOpen, closeSearch, chosen, select }: RouteProps) {
  const { map, error, pending, skipped, progress, retry, scope } = book
  const [query, search] = useState('')
  const [expanded, expand] = useState(false)
  const [split, wide] = useState(() => matchMedia('(min-width: 1040px)').matches)
  useEffect(() => {
    const media = matchMedia('(min-width: 1040px)')
    const changed = () => wide(media.matches)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [])
  const term = queryOpen ? query.trim().toLowerCase() : ''
  const current = map?.current
  const goals = map?.goals || []
  const list = goals.filter(g => match(g, term))
  const selected = list.find(g => g.id === chosen) || (split || !chosen && list.length === 1 ? list.at(-1) : undefined)
  const allOpen = expanded || (list.length === 1 && !!selected)
  const last = current && leadingPath(current)
  const focus = current && last && current.paths.length > 1 && (last.selected || ['pivot','clarify','retry'].includes(last.relation)) ? last.title : current?.title
  const plan = last?.plan.find(p => p.tone === 'active') ?? last?.plan.find(p => !p.done)
  const context = current?.context || (last?.reason?.label !== '你补充' ? last?.reason : undefined)
  const cue = last?.tone === 'issue' ? last.result : plan || last?.unresolved || (current?.current && current.intent) || current?.summary
  const highlights = [context, cue].filter((p): p is Highlight => !!p && !!takeaway(p) && takeaway(p) !== focus && takeaway(p) !== p.label)
  const choose = (id: string) => {
    const close = !split && (expanded || selected?.id === id)
    expand(false)
    select(close ? '-' : id)
  }
  const locate = () => {
    if (!current) return
    closeSearch()
    select(current.id)
    requestAnimationFrame(() => document.querySelector('.route-goal.latest')?.scrollIntoView({ block: 'start' }))
  }
  return <section className="route-board" aria-label="完整探索方向">
    <div className="route-scroll">
      <div className="route-wrap">
        {queryOpen && <label className="search-box route-search"><Search size={16} />
          <input autoFocus placeholder="搜索目标、方案、取舍或结果" value={query} onChange={e => search(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') closeSearch() }} />
          <button className="icon small" aria-label="关闭方向搜索" onClick={closeSearch}><X /></button>
        </label>}
        {error && <div className="route-warning"><CircleAlert size={15} />早期方向未载入：{error}<button className="text-button" onClick={retry}>重试</button></div>}
        {pending && <div className="route-progress"><progress max={100} value={progress} />正在读取较早的目标与决策 · {progress}%</div>}
        {!!skipped && <div className="route-warning"><CircleAlert size={15} />{skipped} 条无效或超长记录未纳入。</div>}
        {current && <article className="route-focus">
          <div className="focus-line">
            <span><Target size={16} />{!complete ? '当时的方向' : current.current ? '当前方向' : '最近方向'}</span>
            <span className="focus-scope">{scope}</span>
            {!complete ? <button onClick={reset}>回到全程 <ArrowRight size={13}/></button> :
              following != null && <button onClick={toggle} title={following ? '暂停读取新记录' : '继续读取新记录'}>
                <i className={following ? 'follow' : ''}/>{following ? '跟随最新' : '已暂停'}</button>}
          </div>
          <button className="focus-target" onClick={locate} title="定位当前方向">
            <strong>{focus}</strong><LocateFixed size={17} />
          </button>
          {highlights.map((h,i) => <button className="focus-note" key={i} title="查看这条依据" onClick={() => inspect(h.source)}>
            <span>{h.label}</span><span>{concise(takeaway(h), 84)}</span></button>)}
        </article>}
        <div className="route-caption">
          <h2><Network size={17} />探索脉络 <small>{term ? list.length + ' / ' : ''}{goals.length} 个目标</small></h2>
          {!split && list.length > 0 && <button className="text-button" onClick={() => { expand(!allOpen); select('-') }}>
            <SlidersHorizontal size={14} />{allOpen ? '收起全部' : '展开全部'}</button>}
          {split && <small>选择方向查看依据</small>}
        </div>
        <div className="route-rail">
          {list.map(g => {
            const path = leadingPath(g)
            const [state, component] = routeStatus(g)
            const open = expanded || selected?.id === g.id
            const text = takeaway(g.summary)
            const duplicate = g === current && highlights.some(h => takeaway(h) === text) ||
              g.paths.length > 1 && g.paths.some(p => p.title === text || p.status === text)
            return <article key={g.id} className={`route-goal tone-${component} ${open ? 'opened' : ''} ${g === current ? 'latest' : ''}`}>
              <button className="goal-top" onClick={() => choose(g.id)} aria-expanded={open}>
                <span className="goal-number">{ordinal(goals.indexOf(g))}</span>
                <span className="goal-main">
                  <span className="goal-heading"><strong>{g.side && '侧聊 · '}{g.title}</strong>
                    <span className="goal-state">{!complete && state === '当前' ? '当时' : state}</span>{split ? <ChevronRight size={16}/> : <ChevronDown size={16}/>}</span>
                  {(!open || split) && <Forks goal={g} />}
                  {!duplicate && text && text !== g.title && text !== state && <span className="goal-outcome">
                    {g.summary && g.summary.label !== text && <b>{g.summary.label}</b>}{text}</span>}
                  {!open && path.unresolved && cue !== path.unresolved && !text.includes(path.unresolved.text) &&
                    <span className="goal-outcome"><b>待核对</b>{path.unresolved.text}</span>}
                  {g.paths.length === 1 && path.plan.length > 0 && <span className="goal-plan-count">
                    <ListChecks size={14} />计划 {path.plan.filter(s => s.done).length}/{path.plan.length}
                    <span>{path.plan.find(s => !s.done)?.text}</span></span>}
                </span>
              </button>
              {open && !split && <Dossier goal={g} inspect={inspect} split={false} searching={!!term} />}
            </article>
          })}
          {!list.length && !pending && <Blank icon={term ? Search : Milestone} title={term ? '没有匹配的方向' : '暂时没有公开的探索记录'}
            hint={term ? '试试目标或方案里的关键词。' : '可以在探索日志中核对已有事件。'} />}
        </div>
      </div>
    </div>
    {split && selected && <aside className="route-side" key={selected.id}><Dossier goal={selected} inspect={inspect} split searching={!!term} /></aside>}
  </section>
}

export function RouteExport({ book, tree, routeMap, digest, close, toast }: { book: Overview; tree?: SolutionTree; routeMap?: RouteMap; digest?: { title: string; text: string; file: string }; close: () => void; toast: (s: string) => void }) {
  const [error, fail] = useState('')
  const title = digest?.title || (routeMap ? '全程路线树' : tree ? '路线复盘' : '方向摘要')
  const text = digest?.text || (routeMap ? routeReport(routeMap, book.scope) : tree ? solutionReport(tree, book.scope) : book.map ? handover(book.map, book.scope) : '')
  const copyReport = async () => {
    try { await copy(text); toast('已复制' + title); close() } catch { fail('剪贴板不可用，请选中下方文字后复制。') }
  }
  const download = async () => {
    try {
      if (await save((digest ? 'AgentAtlas-' + digest.file + '-' : routeMap ? 'AgentAtlas-routes-' : tree ? 'AgentAtlas-solutions-' : 'AgentAtlas-directions-') + new Date().toISOString().slice(0,10) + '.md', text)) {
        toast('已生成' + title); close()
      } else fail('未完成下载，可以复制下方摘要。')
    } catch { fail('未完成下载，可以复制下方摘要。') }
  }
  return <Dialog title={'导出' + title} icon={ClipboardList} close={close} footer={<>
    <button className="btn" onClick={download}><Download />保存 Markdown</button>
    <button className="btn primary" onClick={copyReport}><Copy />复制摘要</button>
  </>}>
    <p className="muted-copy">{error || book.scope + (digest ? ' · 包含对话内容，分享前请核对。' : routeMap ? ' · 包含所有分支、取舍与证据摘录，分享前请核对内容。' : tree ? ' · 仅导出所选任务的技术路线及依据。' : ' · 包含目标、取舍与结果，分享前请核对项目内容。')}</p>
    <textarea aria-label={title} className="prompt-editor" readOnly value={text} onFocus={e => e.target.select()} />
  </Dialog>
}
