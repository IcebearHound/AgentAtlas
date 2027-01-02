import { useEffect, useState } from 'react'
import { ArrowUpRight, MessageSquare, MessagesSquare } from 'lucide-react'
import type { Entry, Segment, Session } from '../core/types.ts'
import { request } from './bridge.ts'
import type { Overview } from './useDirections.ts'
import { RecordContent } from './Evidence.tsx'
import { Dialog, formatTime, TextSelect } from './shared.tsx'

export function SideScope({ sides, change }: { sides: Overview['sides']; change: (value:string) => void }) {
  if (!sides.sessions.length && !sides.error && !sides.missing) return null
  return <div className="banner side-scope">
    {(sides.sessions.length > 0 || sides.missing) && <label>
      <MessagesSquare size={15}/>范围
      <TextSelect aria-label="会话范围" value={sides.scope} onChange={e => change(e.target.value)}>
        <option value="all"><MessagesSquare size={16} aria-hidden/>主对话 + {sides.sessions.length} 个侧聊</option>
        <option value="main"><MessageSquare size={16} aria-hidden/>仅主对话</option>
        {sides.missing && <option value={sides.scope} disabled>所选侧聊已不在当前范围</option>}
        {sides.sessions.map((s,i) => <option key={s.id} value={s.id}>
          <span className="scope-index">侧聊 {i+1}</span> <span>{s.title}</span>
        </option>)}
      </TextSelect>
    </label>}
    {sides.pending && <span>同步中</span>}
    {sides.error && <button className="text-button" onClick={sides.retry}>{sides.error} · 重试</button>}
  </div>
}

export function SideEvidence({ session, id, close, open }: {
  session: Session; id: string; close: () => void; open: () => void
}) {
  const [entry,set] = useState<Entry | null>()
  useEffect(() => {
    let live = true
    const start = Number(id.slice(session.id.length + 1))
    if (!id.startsWith(session.id + ':') || !Number.isSafeInteger(start) || start < 0 || start >= session.size) {
      set(null)
      return
    }
    request<Segment>({method:'segment', id:session.id, start})
      .then(part => { if (live) set(part.entries.find(e => e.id === id) || null) })
      .catch(() => { if (live) set(null) })
    return () => { live = false }
  }, [session.id, id])
  return <Dialog title="侧边会话原始依据" icon={MessagesSquare} close={close}
      footer={<button className="btn" onClick={open}>打开此侧聊<ArrowUpRight size={15}/></button>}>
    <h3>{session.title}</h3>
    {entry ? <><p>{entry.time && formatTime(entry.time)} · {entry.title}</p><RecordContent e={entry}/></> :
      <p>{entry === null ? '原记录已变化，请刷新侧聊后再试。' : '正在读取侧聊原文…'}</p>}
  </Dialog>
}
