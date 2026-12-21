import { useMemo, useState, type CSSProperties } from 'react'
import { ArrowUpRight, Network, Search } from 'lucide-react'
import { gap, gapLabels, marksFor } from '../core/frontier.ts'
import type { Atlas, Concept, Marks, Session } from '../core/types.ts'
import { Blank, groupIcon, LEVELS, MASTERY, shortDate } from './shared.tsx'

interface Item { id: string; label: string; group: string; cells: Map<number, Concept> }
const labels = { checked: '通过', failed: '失败', applied: '操作', mentioned: '提及' }
const index = (i: number) => String(i + 1).padStart(2, '0')

/** Columns are independent observations. A passing test in another thread
 * must not be allowed to resolve a failure or a newer change here. */
export function ProjectMatrix({ rows, sessions, marks, open }: {
  rows: (Atlas | null)[]; sessions: Session[]; marks: Marks; open: (session: Session, concept?: string) => void
}) {
  const [search, query] = useState('')
  const [filter, set] = useState('all')
  const [limit, expand] = useState(50)
  const ratings = sessions.map(s => marksFor(marks, s))
  const concepts = useMemo(() => {
    const pool = new Map<string, Item>()
    rows.forEach((row, i) => {
      for (const c of row?.concepts || []) {
        if (!pool.has(c.id)) pool.set(c.id, { id: c.id, label: c.label, group: c.group, cells: new Map() })
        pool.get(c.id)!.cells.set(i, c)
      }
    })
    return [...pool.values()].sort((a,b) => b.cells.size - a.cells.size)
  }, [rows])
  const match = search.trim().toLowerCase()
  const visible = concepts.filter(c => (!match || (c.label + c.group).toLowerCase().includes(match)) && (
    filter === 'all' || filter === 'shared' && c.cells.size > 1 ||
    filter === 'gaps' && [...c.cells.values()].some(x => gap(x)) ||
    filter === 'learn' && [...c.cells.keys()].some(i => ratings[i][c.id]?.state !== 'known')))
  return <section className="project-matrix">
    <div className="matrix-head">
      <h3>会话 × 概念 <small>{visible.length} / {concepts.length}</small></h3>
      <label className="search-box"><Search /><input placeholder="搜索概念或领域" value={search} onChange={e => query(e.target.value)} /></label>
      <select aria-label="筛选项目概念" value={filter} onChange={e => set(e.target.value)}>
        <option value="all">全部概念</option><option value="shared">跨会话出现</option>
        <option value="gaps">有证据缺口</option><option value="learn">尚未确认掌握</option>
      </select>
    </div>
    <p className="hint">每列只显示该对话的证据和自评。点色块查看依据，横线表示本段未识别。</p>
    {visible.length ? <div className="matrix-scroll">
      <table aria-label="项目概念证据对照" style={{ '--sessions': sessions.length } as CSSProperties}>
        <thead><tr><th scope="col">技术细节</th>
          {sessions.map((s,i) => <th scope="col" key={s.id}>
            <button title={s.title + ' · ' + shortDate(s.updated)} onClick={() => open(s)}>
              <span>{index(i)}<ArrowUpRight size={12} /></span><b>{s.title}</b>
            </button>
          </th>)}
        </tr></thead>
        <tbody>{visible.slice(0,limit).map(row => {
          const Icon = groupIcon(row.group)
          return <tr key={row.id}>
            <th scope="row"><div title={row.group + ' · ' + row.label}><Icon size={15} /><span>{row.label}</span></div></th>
            {sessions.map((s,i) => {
              const c = row.cells.get(i)
              if (!c) return <td key={s.id} title={rows[i] ? '本段未识别到该概念' : '本段没有可读事件'}>{rows[i] ? '—' : '···'}</td>
              const level = LEVELS[c.level], reason = gap(c)
              const mastery = MASTERY[ratings[i][c.id]?.state || 'unconfirmed']
              return <td key={s.id}><button className={`cell ${level.tone}`} onClick={() => open(s, c.id)}
                aria-label={s.title + ' · ' + c.label + ' · ' + level.label}
                title={s.title + '\n' + c.label + ' · ' + (reason ? gapLabels[reason] : level.label) + ' · ' + c.entries.length + ' 条证据 · ' + mastery.label}>
                <level.icon size={14} />{labels[c.level]}<small>{mastery.label}</small>
              </button></td>
            })}
          </tr>
        })}</tbody>
      </table>
    </div> : <Blank title={concepts.length ? '没有符合条件的概念' : '当前范围未识别到概念'} icon={Network} />}
    {visible.length > limit && <button className="btn" onClick={() => expand(limit + 50)}>显示更多概念</button>}
  </section>
}
