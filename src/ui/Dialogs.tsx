import { useContext, useMemo, useState } from 'react'
import { BranchNotes, useBranchName } from './BranchNotes.tsx'
import { Check, CircleAlert, Copy, Download, FileJson, FileText, GitCompareArrows, GitFork, Network, RotateCcw, Search, Settings2, ShieldCheck, Trash2, X } from 'lucide-react'
import { duration, brief, type Atlas, type Branch, type Entry, type LinkEdit, type Marks, type NodeStatus, type Relation, type Segment } from '../core/types.ts'
import { facts } from '../core/tree.ts'
import { promptFor, report } from '../core/report.ts'
import { compareMetrics, failureExcerpt, numberLabel } from '../core/insights.ts'
import { copy, save, clearMemory, extension, panel, standalone } from './bridge.ts'
import { ACTIONS, Badge, Blank, Dialog, elapsed, formatTime, RELATIONS, SOURCES, STATUS, statusKeys } from './shared.tsx'
import { Diff } from './Evidence.tsx'
import { searchEntries } from './Journal.tsx'

declare const ATLAS_VERSION: string
type Close = { close: () => void }
export function FindDialog({ atlas, entries, select, concept, evidence, close }: Close & {
  atlas: Atlas; entries: Entry[]; select: (id: string) => void; concept: (id: string) => void; evidence: (e: Entry) => void
}) {
  const [query, search] = useState('')
  const term = query.toLowerCase().trim()
  const name = useBranchName()
  const notes = useContext(BranchNotes)
  const nodes = atlas.nodes.filter(n => [n.title, n.label, n.hypothesis, name(n), notes[n.id]?.text].some(s => s?.toLowerCase().includes(term)))
  const concepts = atlas.concepts.filter(c => (c.label + c.group).toLowerCase().includes(term))
  const found = useMemo(() => searchEntries(entries, query), [entries, query])
  const [limit, more] = useState(10)
  const choose = () => {
    if (nodes[0]) select(nodes[0].id)
    else if (concepts[0]) concept(concepts[0].id)
    else if (found[0]) evidence(found[0])
    else return
    close()
  }
  return <Dialog title="搜索当前会话" icon={Search} close={close} className="find-dialog">
    <label className="search-box"><Search /><input data-initial value={query} onChange={e => { search(e.target.value); more(10) }}
      onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) choose() }} placeholder="节点、概念、命令或文件…" />
      {query && <button aria-label="清空搜索" className="icon small" onClick={() => search('')}><X /></button>}</label>
    <div className="results">
      {!!nodes.length && <h4>探索节点 · {nodes.length}</h4>}
      {nodes.slice(0, limit).map(n => <button className="result-row" key={n.id} onClick={() => { select(n.id); close() }}>
        <GitFork /><span className="branch-tag">{n.label}</span><b className="grow">{name(n)}</b><Badge node={n} /></button>)}
      {!!concepts.length && <h4>知识概念 · {concepts.length}</h4>}
      {concepts.slice(0, limit).map(c => <button className="result-row" key={c.id} onClick={() => { concept(c.id); close() }}><Network /><b className="grow">{c.label}</b><small>{c.group}</small></button>)}
      {!!found.length && <h4>事件与证据 · {found.length}</h4>}
      {found.slice(0, limit).map(e => {
        const Icon = ACTIONS[e.kind][1]
        return <button className="result-row" key={e.id} onClick={() => { evidence(e); close() }}><Icon /><b className="grow">{e.title}</b><small>{formatTime(e.time)}</small></button>
      })}
      {!nodes.length && !found.length && !concepts.length && <Blank icon={Search} title="没有找到结果" hint="仅搜索当前已载入且回放进度内的记录。" />}
      {Math.max(nodes.length, concepts.length, found.length) > limit && <button className="text-button" onClick={() => more(limit + 40)}>显示更多</button>}
    </div>
  </Dialog>
}

export function FilterMenu({ value, set, nodes }: { value: NodeStatus[]; set: (v: NodeStatus[]) => void; nodes: Branch[] }) {
  return <div className="popover filter-pop">
    <div className="row between"><b>按状态筛选</b><button className="text-button" onClick={() => set([])}>重置</button></div>
    {statusKeys.map(key => {
      const status = STATUS[key]
      const count = nodes.filter(n => !n.isRoot && n.status === key).length
      return <button key={key} disabled={!count && !value.includes(key)} className={status.tone} onClick={() => set(value.includes(key) ? value.filter(v => v !== key) : [...value, key])}>
        <span className={value.includes(key) ? 'box checked' : 'box'}>{value.includes(key) && <Check size={12} />}</span>
        {key === 'observed' ? '已记录 / 已执行' : key === 'failed' ? '失败' : status.label}
        <small>{count}</small></button>
    })}
    <p>保留上游节点，方便追溯路径。</p>
  </div>
}

export function RelationDialog({ node, nodes, close, store, manual }: Close & {
  node: Branch; nodes: Branch[]; store: (value?: LinkEdit) => void; manual: boolean
}) {
  const link = node.link!
  const name = useBranchName()
  const [parent, changeParent] = useState(link.parent)
  const [kind, change] = useState(link.relation)
  const options = nodes.slice(0, nodes.indexOf(node))
  const source = nodes.find(n => n.id === link.from)
  return <Dialog title="分支关系" icon={GitFork} close={close} footer={<>
    {manual && <button className="text-button" onClick={() => { store(); close() }}><RotateCcw size={14} />恢复原关系</button>}
    <span className="grow" /><button className="btn" onClick={close}>取消</button>
    <button className="btn primary" onClick={() => { store({ parent, relation: kind }); close() }}>确认关系</button>
  </>}>
    <div className="relation-intro"><span className="branch-tag">{node.label}</span><strong>{name(node)}</strong></div>
    <p className="body-copy"><b>{SOURCES[link.provenance]} · </b>{link.reason}</p>
    {source && <p className="muted-copy">前一尝试：{source.label} · {name(source)}</p>}
    <label className="form-label">上游节点<select value={parent} onChange={e => changeParent(e.target.value)}>
      {options.map(n => <option key={n.id} value={n.id}>{n.label} · {name(n)}</option>)}</select></label>
    <label className="form-label">关系类型<select value={kind} onChange={e => change(e.target.value as Relation)}>
      {Object.entries(RELATIONS).map(([id, label]) => <option key={id} value={id}>{label} · {id}</option>)}</select></label>
    <p className="hint">只可关联较早的节点。确认结果保存在本机，不会修改 Codex 历史。</p>
  </Dialog>
}

export function Revisit({ node, title, close }: Close & { node: Branch; title: string }) {
  const [alternative, set] = useState(node.status === 'proposal')
  const [text, edit] = useState(promptFor(node, title, alternative))
  const [status, update] = useState('')
  return <Dialog title="准备下一轮探索" icon={RotateCcw} close={close} footer={<>
    <small>{status}</small><span className="grow" /><button className="btn" onClick={close}>关闭</button>
    <button className="btn primary" disabled={!text.trim()} onClick={async () => {
      try { await copy(text); update('已复制，请粘贴到 Codex 对话。') } catch { update('请选中文本手动复制。') }
    }}><Copy />复制提示词</button></>}>
    <div className="switcher">{['重新评估', '探索替代方案'].map((label, i) =>
      <button key={i} className={alternative === !!i ? 'chosen' : ''} onClick={() => { set(!!i); edit(promptFor(node, title, !!i)); update('') }}>{label}</button>)}</div>
    <p className="muted-copy">请先核对摘录，删去敏感信息或无关指令。这里只准备提示词，不会执行实验。</p>
    <textarea className="prompt-editor" value={text} onChange={e => { edit(e.target.value); update('') }} aria-label="重新评估提示词" />
  </Dialog>
}

export function Compare({ a, b, atlas, close, change }: Close & {
  a: Branch; b: Branch; atlas: Atlas; change: (a: Branch, b: Branch) => void
}) {
  const metrics = compareMetrics(a, b)
  const name = useBranchName()
  return <Dialog title="对比探索节点" icon={GitCompareArrows} close={close} className="large-dialog compare-dialog">
    {!!metrics.length && <div className="metric-table">
      <table><thead><tr><th>同名指标</th><th>{a.label}</th><th>{b.label}</th><th>右侧 − 左侧</th></tr></thead>
        <tbody>{metrics.map(({ label, left, right, change }) => <tr key={label + left.unit}>
          <td>{label}</td><td title={left.event.command}>{numberLabel(left.value,left.unit)}</td>
          <td title={right.event.command}>{numberLabel(right.value,right.unit)}</td>
          <td>{numberLabel(change,right.unit,true)}</td>
        </tr>)}</tbody>
      </table>
      <small>取各节点最后一条包含该指标的命令输出。请核对两侧命令和实验条件。</small>
    </div>}
    <div className="comparison">{[a, b].map((n, index) => {
      const { files, actions, added, removed, failure, check, changes } = facts(n)
      const result = failure || check
      const other = index ? a : b
      const additional = n.concepts.filter(id => !other.concepts.includes(id))
      return <div className="compare-col" key={n.id}>
        <select aria-label={index ? '右侧节点' : '左侧节点'} value={n.id} onChange={e => {
          const next = atlas.nodes.find(v => v.id === e.target.value)!
          if (index) change(a, next); else change(next, b)
        }}>{atlas.nodes.map(v => <option key={v.id} value={v.id} disabled={v.id === other.id}>{v.label} · {name(v)}</option>)}</select>
        <div className="row"><Badge node={n} /><small>{elapsed(duration(n))} · {actions.length} 次操作 · {files.length} 个文件</small></div>
        <section><h4>假设与说明</h4><p>{brief(n.hypothesis || '记录中没有公开的方案说明。', 450)}</p></section>
        <section><h4>执行证据</h4><p>{brief(failure ? failureExcerpt(failure) : result?.output || result?.title || actions.findLast(e => e.output)?.output || '没有对应的执行结果。', 260)}</p>
        {[...new Set(metrics.map(pair => (index ? pair.right : pair.left).event.command))].map(cmd => cmd && <code key={cmd} className="repeat-cmd">{brief(cmd,250)}</code>)}
        </section>
        <section><h4>特有概念</h4><p>{additional.map(id => atlas.concepts.find(c => c.id === id)?.label).join('、') || '无'}</p></section>
        <section><h4>本节点补丁 · +{added} −{removed}</h4>
          {changes.length ? <Diff entries={changes} compact /> : <p>没有记录逐行变更。</p>}</section>
      </div>
    })}</div>
  </Dialog>
}

export function Export({ segment, atlas, marks, cursor, close, toast }: Close & {
  segment: Segment; atlas: Atlas; marks: Marks; cursor: number; toast: (msg: string) => void
}) {
  const [full, set] = useState(false)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const [preview, show] = useState('')
  const download = async () => {
    saving(true)
    let content = ''
    try {
      content = report(segment, atlas, marks, full, cursor)
      const done = await save('AgentAtlas-' + new Date().toISOString().slice(0,10) + (full ? '.json' : '.md'), content)
      if (done) { close(); toast(extension ? '报告已保存' : '已生成导出文件') }
      else if (panel) show(content)
    } catch { if (panel && content) show(content); else fail('保存失败，请检查目标目录或下载权限。') }
    finally { saving(false) }
  }
  if (preview) return <Dialog title="复制探索报告" icon={FileText} close={close} footer={<>
    <button className="btn" onClick={() => { show(''); fail('') }}>返回</button>
    <button className="btn primary" onClick={async () => {
      try { await copy(preview); close(); toast('报告已复制') } catch { fail('请选择报告文本后手动复制。') }
    }}><Copy />复制 {full ? 'JSON' : 'Markdown'}</button>
  </>}>
    <p className="muted-copy">{error || '面板未完成下载。可在这里复制报告，分享前请核对代码和项目内容。'}</p>
    <textarea className="prompt-editor" value={preview} aria-label="报告内容" readOnly onFocus={e => e.target.select()} />
  </Dialog>
  return <Dialog title="导出探索报告" icon={Download} close={close} footer={<>
    <button className="btn" onClick={close}>取消</button><button className="btn primary" onClick={download} disabled={busy}><Download />导出 {full ? 'JSON' : 'Markdown'}</button></>}>
    <p className="body-copy">当前片段 · {atlas.nodes.length} 个节点 · {atlas.concepts.length} 个概念 · {cursor + 1} 条可见事件</p>
    {['Markdown 摘要', 'JSON 证据包'].map((label, i) => {
      const Icon = i ? FileJson : FileText
      return <button className={`export-choice ${full === !!i ? 'selected' : ''}`} key={label} onClick={() => set(!!i)}>
        <Icon /><span><strong>{label}</strong><small>{i ? '包含命令、输出片段、代码变更和证据关联。' : '节点、方案说明和知识边界，不附原始证据。'}</small></span>
        {full === !!i && <Check />}</button>
    })}
    <p className="notice"><CircleAlert />{error || '文件可能含有项目名称、代码或敏感信息。已过滤常见凭据格式，分享前仍请手动检查。'}</p>
  </Dialog>
}

export type Settings = { theme: 'light' | 'dark' | 'system'; mini: boolean }
export function Preferences({ close, settings, change, connected, trace, count, reset }: Close & {
  settings: Settings; change: (s: Settings) => void; connected: boolean; trace: boolean; count: number; reset: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  return <Dialog title="偏好设置" icon={Settings2} close={close} className="preferences">
    <div className="setting"><div><b>外观</b><small>选择工作台主题</small></div><select aria-label="界面主题" value={settings.theme}
      onChange={e => change({ ...settings, theme: e.target.value as Settings['theme'] })}>
      <option value="light">浅色</option><option value="dark">深色</option><option value="system">{panel ? '跟随 Codex' : '跟随系统'}</option></select></div>
    <label className="setting"><div><b>画布小地图</b><small>在执行树右下角显示位置概览</small></div><input type="checkbox" checked={settings.mini} onChange={e => change({ ...settings, mini: e.target.checked })} /></label>
    <div className="setting"><div><b>{panel ? 'Codex 对话面板' : standalone ? '离线文件版' : trace ? '独立事件流' : connected ? `已识别 ${count} 个本地会话` : '未连接本地会话'}</b>
      <small>{panel ? '按对话 ID 匹配本机记录。切换后，点击定位图标返回本对话。' : standalone ? 'JSONL 在浏览器内解析。' : trace ? '只跟踪指定的 JSONL 文件，不扫描会话目录。' : '从 CODEX_HOME 或 ~/.codex/sessions 只读加载，不上传记录。'}</small></div><ShieldCheck size={19} /></div>
    <div className="help-text">
      <h4>AgentAtlas {ATLAS_VERSION} · 读图说明</h4>
      <p>路线树按任务绘制候选方案和改进分支。点路线看为什么尝试、发现和取舍，点依据可回到原始记录。检查通过不代表最终采用。执行树按编辑、检查与重试分组，点连线可校正关系。</p>
      <p>知识图按本地规则识别概念。连线表示同一节点内共现，线越粗，共现越多。掌握程度由你自评，保存在当前浏览器或扩展中。</p>
      <p>拖动画布或节点，滚轮缩放。双击失败节点看证据。Ctrl K 搜索，F 专注，← / → 逐条回放。</p>
    </div>
    <div className="setting"><div><b>本地偏好与标注</b><small>清除本应用的自评、笔记、项目术语和关系标注，不影响 Codex。</small></div>
      {confirm ? <button className="btn danger" onClick={() => { clearMemory(); reset(); close() }}>确认清除</button> :
        <button className="icon" aria-label="清除本地标注" onClick={() => setConfirm(true)}><Trash2 /></button>}</div>
  </Dialog>
}
