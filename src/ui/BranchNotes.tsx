import { createContext, useContext, useState } from 'react'
import { PenLine, Trash2 } from 'lucide-react'
import type { Branch } from '../core/types.ts'
import { redact } from '../core/sanitize.ts'
import { ConfirmRemoval, Dialog } from './shared.tsx'

// Keep local interpretation out of the evidence model, reports and generated prompts.
export type BranchNote = { name: string; text: string }
export type Notes = Record<string, BranchNote>
export const BranchNotes = createContext<Notes>({})
export function useBranchName() {
  const notes = useContext(BranchNotes)
  return (node: Branch) => notes[node.id]?.name || node.title
}

export function NoteEditor({ node, close, save }: {
  node: Branch; close: () => void; save: (value?: BranchNote) => void
}) {
  const stored = useContext(BranchNotes)[node.id]
  const [name, rename] = useState(stored?.name || '')
  const [text, edit] = useState(stored?.text || '')
  const [confirm, remove] = useState(false)
  const alias = name.trim() === node.title ? '' : name.trim()
  const sensitive = redact(name + '\n' + text).includes('〈已隐藏〉')
  if (confirm) return <ConfirmRemoval title="移除节点标注？" cancel={() => remove(false)} confirm={() => save()}>
    将清除「{node.title}」的本地别名和个人判断，原始记录会保留。
  </ConfirmRemoval>
  return <Dialog title="标注节点" icon={PenLine} close={close} className="annotation-dialog" footer={<>
    {stored && <button className="text-button" onClick={() => remove(true)}><Trash2 size={14} />移除标注</button>}
    <span className="grow" /><button className="btn" onClick={close}>取消</button>
    <button className="btn primary" disabled={(!alias && !text.trim()) || sensitive} onClick={() => save({ name: alias, text: text.trim() })}>保存标注</button>
  </>}>
    <div className="relation-intro"><span className="branch-tag">{node.label}</span><strong>{node.title}</strong></div>
    <label className="form-label">节点别名
      <input data-initial value={name} placeholder="例如：排除索引更新延迟" maxLength={48}
        onChange={e => rename(e.target.value)} />
    </label>
    <label className="form-label">我的判断
      <textarea rows={5} value={text} maxLength={1200} placeholder="为什么转向这条路线？哪些前提还要核对？"
        onChange={e => edit(e.target.value)} />
    </label>
    {sensitive ? <p className="notice">请移除疑似凭据的内容。</p> :
      <p className="muted-copy">别名和判断仅保存在本机，不改动事件或检查结论，也不会写进导出报告和重新评估提示词。</p>}
  </Dialog>
}
