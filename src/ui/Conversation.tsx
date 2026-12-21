import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUpRight, Bot, CheckCheck, ChevronDown, ChevronRight, CircleHelp, FlaskConical,
  GitFork, Image as ImageIcon, Lightbulb, ListTree, MessagesSquare, Navigation, ScanSearch, Search,
  ShieldAlert, Telescope, X } from 'lucide-react'
import { brief } from '../core/types.ts'
import type { Reference, Statement } from '../core/directionFacts.ts'
import { previewReplies, promptBody, promptLabel, replyNames, type Conversation, type Exchange, type Reply } from '../core/conversation.ts'
import { Blank, formatTime, shortDate } from './shared.tsx'
import type { Overview } from './useDirections.ts'

const icons = { principle:Lightbulb, observation:ScanSearch, decision:GitFork, trial:FlaskConical, check:CheckCheck,
  open:CircleHelp, plan:Telescope, constraint:ShieldAlert, progress:Navigation }
const tone = { principle:'blue',observation:'blue',decision:'green',trial:'blue',check:'gray',open:'amber',plan:'gray',constraint:'amber',progress:'blue' }
export interface ChatMemory {
  goal?: string
  top?: number
  expanded: Set<string>
  count?: number
  filter?: string
  anchor?: string
}
interface Props {
  tree: Conversation
  book: Overview
  inspect: (ref: Reference) => void
  read: (prompt: Statement) => Promise<string>
  memory: ChatMemory
  search: boolean
  closeSearch: () => void
  reset: () => void
}

function Prompt({ value, read, inspect, memory }: Pick<Props,'read'|'inspect'|'memory'> & { value: Statement }) {
  const [expanded, show] = useState(memory.expanded.has('text/' + value.id))
  const [full, set] = useState('')
  const [error, fail] = useState('')
  const original = promptBody(value)
  const toggle = () => {
    const k = 'text/' + value.id
    if (expanded) memory.expanded.delete(k)
    else memory.expanded.add(k)
    show(!expanded)
  }
  useEffect(() => {
    if (!expanded || full || !value.clipped) return
    let active = true
    void read(value).then(text => { if (active) set(text) }).catch(() => {
      if (active) fail('完整消息未能载入，可打开原始记录核对。')
    })
    return () => { active = false }
  }, [value, read, expanded, full])
  const long = value.clipped || original.length > 340 || original.split('\n').length > 7
  return <div className="chat-question">
    <div className="chat-author"><button title="查看原始请求" onClick={() => inspect(value)}>
      {value.time && <time>{formatTime(value.time).slice(0,5)}</time>}<span>{value.type === 'choice' ? '你的选择' : '你'}</span><ArrowUpRight size={13}/>
    </button></div>
    <div className="prompt-bubble">
      {value.images && <span className="chat-images" title="只显示附件标记，不读取图片内容"><ImageIcon size={16}/>{value.images} 张图片</span>}
      {(!value.images || original !== '附图') && <p data-fragment className={long && !expanded ? 'chat-clipped' : ''}>{full || original}</p>}
      {long && <button aria-expanded={expanded} className="chat-more" onClick={toggle}>
        {expanded ? '收起原文' : '展开原文'}<ChevronDown size={13}/></button>}
      {expanded && value.clipped && !full && <small>{error || '正在读取完整原文…'}</small>}
    </div>
  </div>
}

function Bubble({ reply, inspect }: { reply: Reply; inspect: Props['inspect'] }) {
  const Icon = icons[reply.kind]
  return <div className={'chat-answer ' + tone[reply.kind]}>
    <span className="answer-pin"><Icon size={15}/></span>
    <div className="summary-bubble">
      <div className="chat-kicker"><span>{replyNames[reply.kind]}</span>
        {reply.title && <strong>{reply.title}</strong>}
        <button title="回查原始记录" aria-label={'查看来源：' + brief(reply.text,40)} onClick={() => inspect(reply.source)}>
          {reply.source.time && <time>{formatTime(reply.source.time).slice(0,5)}</time>}<ArrowUpRight size={13}/>
        </button>
      </div>
      <p data-fragment>{reply.text}</p>
    </div>
  </div>
}
function Turn({ turn, inspect, read, memory, searching }: Pick<Props,'inspect'|'read'|'memory'> & { turn: Exchange; searching:boolean }) {
  const [all, set] = useState(memory.expanded.has(turn.id))
  const preview = previewReplies(turn.replies)
  return <article className="chat-turn" data-turn={turn.id}>
    {turn.prompt && <Prompt value={turn.prompt} inspect={inspect} read={read} memory={memory}/>}
    {(turn.replies.length > 0 || turn.active) && <div className="chat-responses">
      <div className="chat-agent"><span><Bot size={17}/></span>Agent<small>摘要</small></div>
      {(all || searching ? turn.replies : preview).map(r =>
        <Bubble key={r.source.id + r.kind + r.title + r.text} reply={r} inspect={inspect}/>)}
      {!searching && turn.replies.length > preview.length && <button className="chat-more" aria-expanded={all}
        onClick={() => {
          if (all) memory.expanded.delete(turn.id)
          else memory.expanded.add(turn.id)
          set(!all)
        }}>{all ? '收起摘要' : '展开其余 ' + (turn.replies.length - preview.length) + ' 条摘要'}<ChevronDown size={14}/></button>}
      {!turn.replies.length && <p className="chat-wait">等待公开进展…</p>}
    </div>}
  </article>
}

export function MessageTree({ tree, book, memory, read, inspect, search, closeSearch, reset }: Props) {
  const [selected, select] = useState(memory.goal || '')
  const [query, change] = useState(search ? memory.filter || '' : '')
  const [count, more] = useState(memory.count || 40)
  const [away, setAway] = useState(false)
  const [unread, signal] = useState(false)
  const pane = useRef<HTMLDivElement>(null)
  const follow = useRef(memory.top == null && !memory.goal)
  const previous = useRef<{key:string;last:string}>({ key:'',last:'' })
  const offset = useRef(0)
  const branch = tree.branches.find(b => b.id === selected)
  const key = branch?.id || 'all'
  const term = search ? query.trim().toLowerCase() : ''
  const source = branch?.turns || tree.turns
  const turns = useMemo(() => term ? source.filter(t => t.prompt?.text.toLowerCase().includes(term) ||
    t.replies.some(r => ((r.title || '') + r.text).toLowerCase().includes(term))) : source, [source,term])
  const rows = turns.slice(-count)
  const last = turns.at(-1)
  const latest = [last?.id,last?.replies.length,last?.replies.at(-1)?.text].join('|')
  const byId = new Map(tree.branches.map((b,i) => [b.id,{ name:b.title, index:i+1 }]))
  const choose = (id: string) => {
    memory.goal = id
    memory.top = memory.anchor = undefined
    follow.current = !id
    memory.count = 40
    more(40); select(id); signal(false)
    if (id === selected && pane.current) pane.current.scrollTop = id ? 0 : pane.current.scrollHeight
  }
  const end = () => {
    if (pane.current) pane.current.scrollTop = pane.current.scrollHeight
    follow.current = true
    signal(false)
    setAway(false)
    memory.top = undefined
  }
  const jump = (id: string) => {
    const el = pane.current
    if (!el) return
    const target = [...el.querySelectorAll<HTMLElement>('[data-turn]')].find(e => e.dataset.turn === id)
    if (target) {
      target.scrollIntoView({block:'start'})
      memory.anchor = undefined
    } else {
      const index = turns.findIndex(t => t.id === id)
      if (index < 0) return
      memory.anchor = id
      more(memory.count = turns.length-index+5)
    }
  }
  useLayoutEffect(() => {
    const el = pane.current
    if (!el || book.pending) return
    const scoped = key + ':' + term
    const lastSeen = previous.current
    if (memory.anchor) jump(memory.anchor)
    else if (offset.current) {
      el.scrollTop = Math.max(0,el.scrollHeight-offset.current)
      offset.current = 0
    } else if (lastSeen.key !== scoped) {
      el.scrollTop = !lastSeen.key && memory.top != null ? memory.top : term || branch ? 0 : el.scrollHeight
      signal(false)
    } else if (lastSeen.last !== latest) {
      if (follow.current && !document.getSelection()?.toString()) el.scrollTop = el.scrollHeight
      else signal(true)
    }
    previous.current = {key:scoped,last:latest}
    setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 62)
  }, [key,latest,book.pending,term,count])
  useEffect(() => { if (!search) { change(''); memory.filter = '' } },[search,memory])
  if (book.pending) return <Blank icon={MessagesSquare} title={'正在还原早期对话 · ' + book.progress + '%'}/>
  return <section className="conversation-tree">
    <nav className="chat-topics" aria-label="对话主题树">
      <div className="chat-topics-head"><ListTree size={17}/>对话主题<small>{tree.branches.length}</small></div>
      <button className="chat-all" aria-pressed={!branch} onClick={() => choose('')}><MessagesSquare size={16}/>全部消息<span>{tree.turns.length} 轮</span></button>
      <div className="chat-branches">
        {tree.branches.map((b,i) => <div className="chat-branch" key={b.id}>
          <button className="chat-branch-link" aria-pressed={b === branch} onClick={() => choose(b.id)} title={b.title}>
            <span>{String(i+1).padStart(2,'0')}</span><strong>{b.title}</strong>
            {b.turns.length > 1 && (b === branch ? <ChevronDown size={13}/> : <small>{b.turns.length}</small>)}
          </button>
          {b === branch && b.turns.length > 1 && <div className="chat-leaves">{turns.map(t =>
            <button key={t.id} title={promptLabel(t)} onClick={() => jump(t.id)}><ChevronRight size={12}/><span>{promptLabel(t)}</span></button>)}</div>}
        </div>)}
      </div>
    </nav>
    <div className="chat-column">
      <header className="chat-header">
        <label><GitFork size={16}/><strong>{branch?.title || '全部消息'}</strong><ChevronDown size={14}/>
          <select aria-label="对话主题" value={branch?.id || ''} onChange={e => choose(e.target.value)}>
            <option value="">全部消息</option>
            {tree.branches.map((b,i) => <option key={b.id} value={b.id}>{i+1} · {b.title}</option>)}
          </select>
        </label>
        <small>{book.scope} · {turns.length} 轮</small>
        {book.error ? <button className="text-button" onClick={book.retry}>重试</button> :
          book.scope === '截至历史片段' && <button className="text-button" onClick={reset}>回到全程</button>}
        {(away || branch) && <button className={'chat-new' + (unread ? ' unread' : '')} aria-label="定位最新消息"
          title={branch ? '回到全部消息的最新一轮' : '定位最新消息'} onClick={() => { if (branch) choose(''); else end() }}><ArrowDown size={14}/><span>{unread ? '新消息' : '最新'}</span></button>}
      </header>
      {search && <div className="chat-search"><label className="search-box"><Search size={15}/><input autoFocus value={query}
        placeholder="搜索提问和摘要…" aria-label="搜索提问和摘要" onChange={e => change(memory.filter = e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') closeSearch() }}/><button aria-label="关闭消息搜索" onClick={closeSearch}><X size={15}/></button></label></div>}
      <div className="chat-scroll" ref={pane} onScroll={e => {
        const el = e.currentTarget
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 62
        setAway(!follow.current)
        if (follow.current) signal(false)
        memory.top = follow.current && !branch ? undefined : el.scrollTop
      }}>
        <div className="chat-scenes">
          {turns.length > rows.length && <button className="chat-earlier" onClick={() => {
            const el = pane.current!
            offset.current = el.scrollHeight - el.scrollTop
            more(memory.count = count+40)
          }}>载入更早的消息 · 还有 {turns.length-rows.length} 轮</button>}
          {rows.map((turn,i) => <div className="chat-scene" key={turn.id}>
            {(!i || rows[i-1].goal !== turn.goal) && <button className="chat-marker" onClick={() => choose(branch ? '' : turn.goal)}>
              <span>{byId.get(turn.goal)?.index}</span><strong>{byId.get(turn.goal)?.name}</strong>
              {turn.prompt?.time && <time>{shortDate(turn.prompt.time)}</time>}
            </button>}
            <Turn turn={turn} memory={memory} read={read} inspect={inspect} searching={!!term}/>
          </div>)}
          {!turns.length && <Blank icon={MessagesSquare} title={term ? '没有匹配的消息' : '暂时没有可展示的对话'}
            hint={term ? '试试其他关键词或切回全部消息。' : '记录中出现用户请求或公开回复后会自动更新。'}/>}
        </div>
      </div>
    </div>
  </section>
}
