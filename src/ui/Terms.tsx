import { useMemo, useState } from 'react'
import { BookPlus, Check, Plus, Trash2 } from 'lucide-react'
import { prepareTerm, termError, termMatch, type ProjectTerm } from '../core/terms.ts'
import type { Atlas, Entry, Session } from '../core/types.ts'
import { ConfirmRemoval, Dialog, Disclosure } from './shared.tsx'

interface Props {
  list: ProjectTerm[]; session: Session; entries: Entry[]; atlas: Atlas; initial?: string
  close: () => void; store: (terms: ProjectTerm[], focus?: string, deleted?: string) => void
}
const hasOptions = (term?: ProjectTerm) => !!(term?.aliases.length || term?.probe)

export function Terms({ list, session, entries, atlas, initial, close, store }: Props) {
  const existing = list.find(t => t.id === initial)
  const [id, select] = useState(existing?.id || '')
  const [name, label] = useState(existing?.label || '')
  const [aliases, update] = useState(existing?.aliases.join('，') || '')
  const [probe, question] = useState(existing?.probe || '')
  const [options, expand] = useState(hasOptions(existing))
  const [deleting, remove] = useState(false)
  const term = useMemo(() => prepareTerm(id, name, aliases, probe), [id, name, aliases, probe])
  const other = list.filter(t => t.id !== id)
  const error = termError(term, other, atlas.concepts.filter(c => !c.id.startsWith('term:')).map(c => c.label))
  const hits = useMemo(() => error ? [] : entries.filter(e => termMatch(term,e)), [entries, error, term])
  const count = new Set(hits.map(e => atlas.byEntry.get(e.id)?.id)).size
  const choose = (t?: ProjectTerm) => {
    expand(hasOptions(t)); select(t?.id || ''); label(t?.label || ''); update(t?.aliases.join('，') || ''); question(t?.probe || '')
  }
  const save = () => {
    if (error) return
    const next = { ...term, id: id || 'term:' + crypto.randomUUID() }
    store(id ? list.map(t => t.id === id ? next : t) : [...list, next], hits.length ? next.id : undefined)
  }
  const where = session.source === 'codex' ? '本项目' : session.source === 'demo' ? '示例会话' : '本文件'
  if (deleting) return <ConfirmRemoval title="移除项目术语？" cancel={() => remove(false)} confirm={() => store(other, undefined, id)}>
    移除「{list.find(t => t.id === id)?.label}」后，{where}中这条术语的自评、笔记和检查关联也会清除。
  </ConfirmRemoval>
  const summary = [term.aliases.length && term.aliases.length + ' 个别名', term.probe && '已设自测'].filter(Boolean).join(' · ')
  return <Dialog title="项目术语" icon={BookPlus} close={close} className="term-editor" footer={<>
    {id && <button className="text-button" onClick={() => remove(true)}><Trash2 size={14}/>移除术语</button>}
    <span className="grow" />
    <button className="btn" onClick={close}>取消</button>
    <button className="btn primary" disabled={!!error} onClick={save}><Check />保存术语</button>
  </>}>
    <p className="body-copy">按名称或别名匹配{where}的公开说明、命令、路径和补丁，不区分大小写。</p>
    {!!list.length && <div className="chips">
      <button className={!id ? 'chosen' : ''} onClick={() => choose()}><Plus size={14} />新增</button>
      {list.map(t => <button className={id === t.id ? 'chosen' : ''} key={t.id} onClick={() => choose(t)}>{t.label}</button>)}
    </div>}
    <label>术语名称<input autoComplete="off" data-initial value={name} onChange={e => label(e.target.value)} maxLength={36} placeholder="例如：版本可见性" /></label>
    <Disclosure title="别名与自测" summary={summary || '可选'} open={options} toggle={() => expand(!options)}>
      <label>匹配别名 <small>用逗号分隔，最多 8 个</small>
        <input autoComplete="off" value={aliases} onChange={e => update(e.target.value)} maxLength={520} placeholder="snapshot_id, ReadView, txn.visible" /></label>
      <label>自测问题 <small>留空时使用默认问题</small>
        <textarea rows={2} value={probe} onChange={e => question(e.target.value)} maxLength={160} placeholder="这个概念在哪种输入下最容易出错？" /></label>
    </Disclosure>
    <div className="term-matches" role="status">
      {error ? name ? error : '输入名称即可预览当前片段的匹配结果。' : hits.length ? <>
        <strong>当前进度命中 {hits.length} 条事件 · {count} 个节点</strong>
        {hits.slice(-3).map(e => <small key={e.id}>{atlas.byEntry.get(e.id)?.label} · {e.title}</small>)}
      </> : '当前进度未命中。保存后，新记录匹配时会自动显示。'}
    </div>
  </Dialog>
}
