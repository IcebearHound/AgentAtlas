import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, FileDiff, MoveRight, ShieldAlert } from 'lucide-react'
import { failureExcerpt, nextAttempt } from '../core/insights.ts'
import { brief, type Atlas, type Entry } from '../core/types.ts'
import { Dialog, formatTime, TextSelect } from './shared.tsx'

const results = { error: '失败', ok: '成功', stopped: '已中断', observed: '已记录', pending: '等待结果' }

export function FailureReview({ atlas, entries, initial, go, close }: {
  atlas: Atlas; entries: Entry[]; initial?: string; go: (e: Entry) => void; close: () => void
}) {
  const failures = useMemo(() => entries.filter(e => e.result === 'error'), [entries])
  const [selected, select] = useState(initial)
  const current = failures.find(e => e.id === selected) || failures.at(-1)
  if (!current) return <Dialog title="失败复盘" close={close}>这个时间点还没有失败记录。</Dialog>
  const index = failures.indexOf(current)
  const trail = nextAttempt(entries, current)
  function card(e: Entry, label: string) {
    const node = atlas.byEntry.get(e.id)!
    const tone = e.result === 'ok' ? 'green' : e.result === 'error' ? 'red' : 'gray'
    const excerpt = e.result === 'error' ? failureExcerpt(e) : e.output || e.text
    return <article className={`review-card ${tone}`}>
      <header className="row between"><h4>{label}</h4><span className={`badge ${tone}`}>{results[e.result]}</span></header>
      <div className="meta row"><span className="branch-tag">{node.label}</span><time>{formatTime(e.time)}</time>
        {e.exit != null && <span>退出码 {e.exit}</span>}</div>
      <code>{brief(e.command || e.title, 180)}</code>
      <pre>{excerpt ? excerpt.slice(0, 400) : '没有记录可显示的输出。'}</pre>
      <button className="text-button" onClick={() => go(e)}>查看{label}证据<ArrowUpRight size={14} /></button>
    </article>
  }

  return <Dialog className="review-dialog" title="失败复盘" icon={ShieldAlert} close={close}>
    <div className="row review-nav">
      <TextSelect aria-label="选择失败事件" className="grow" value={current.id} onChange={e => select(e.target.value)}>
        {failures.map((f, i) => <option key={f.id} value={f.id}>{i + 1} · {atlas.byEntry.get(f.id)?.label} · {brief(f.title, 68)}</option>)}
      </TextSelect>
      <button className="icon" disabled={!index} aria-label="上一次失败" onClick={() => select(failures[index - 1].id)}><ChevronLeft /></button>
      <small>{index + 1} / {failures.length}</small>
      <button className="icon" disabled={index === failures.length - 1} aria-label="下一次失败" onClick={() => select(failures[index + 1].id)}><ChevronRight /></button>
    </div>
    <div className="review-grid" key={current.id}>
      {card(current, '原始失败')}
      <MoveRight size={19} />
      {trail ? card(trail.next, trail.match === 'command' ? '同命令重试' : '同文件检查') :
        <article className="review-empty"><ShieldAlert size={23} /><strong>本段未见对应重试</strong>
          <p>在当前进度内，未找到相同命令或指向同一文件的后续检查。可以在执行树中手动对比其他尝试。</p></article>}
    </div>
    {trail && <>
      <p className="muted-copy">{trail.match === 'command'
        ? '右侧是之后第一次出现的相同命令文本。环境或输入可能不同，请核对输出。'
        : '后续检查涉及同一文件，但命令不同。请核对用例及断言是否覆盖原始失败。'}</p>
      <div className="row between wrap review-interim">
        <h4>{trail.changes.length ? `两次记录之间的变更 · ${trail.changes.length}` : '两次记录之间未见变更'}</h4>
        {trail.next.result === 'error' && <button className="text-button" onClick={() => select(trail.next.id)}>继续追踪这次失败<MoveRight size={14} /></button>}
      </div>
      {!!trail.changes.length && <div className="review-changes from-list">
        {trail.changes.map(e => <button className="from-link" key={e.id} onClick={() => go(e)}>
          <span className="branch-tag">{atlas.byEntry.get(e.id)?.label}</span><span>{e.title}</span>
          {e.diff && <FileDiff size={14} />}<ArrowUpRight size={14} />
        </button>)}
      </div>}
    </>}
  </Dialog>
}
