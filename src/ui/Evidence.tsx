import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy, FileCode2, FileDiff, Files, GitCompareArrows, GitFork, History, Lightbulb, Maximize2, Network, PenLine, RotateCcw, SquareTerminal, Timer, Wrench, X, XCircle } from 'lucide-react'
import { BranchNotes, useBranchName } from './BranchNotes.tsx'
import { facts, visiblePatches } from '../core/tree.ts'
import { baseline, failureExcerpt, numberLabel, repetitions } from '../core/insights.ts'
import { base, brief, duration, type Atlas, type Branch, type Entry } from '../core/types.ts'
import { copy } from './bridge.ts'
import { ACTIONS, Badge, Blank, Dialog, elapsed, formatTime, RELATIONS, SOURCES, type Detail } from './shared.tsx'

export function CopyButton({ value }: { value: string }) {
  const [status, set] = useState<'ok' | 'error'>()
  const handler = async () => {
    try { await copy(value); set('ok') } catch { set('error') }
    setTimeout(() => set(undefined), 1800)
  }
  return <button className="icon copy" title="复制" aria-label="复制" onClick={handler}>
    {status === 'ok' ? <Check /> : status === 'error' ? <span>请手动复制</span> : <Copy />}</button>
}
function block(value?: string, title?: string) {
  if (!value) return null
  return <section className="code-block">{title && <header>{title}<CopyButton value={value} /></header>}<pre>{value}</pre></section>
}
export function Diff({ entries, compact = false }: { entries: Entry[]; compact?: boolean }) {
  const changes = visiblePatches(entries)
  if (!changes.length && entries.some(e => e.turnSnapshot)) return <Blank icon={FileDiff} title="当前快照没有差异" hint="此前的变更快照可以在证据中查看。" />
  if (!changes.length) return <Blank icon={FileDiff} title="没有可用的补丁" hint="这段记录没有包含逐行变更。不会用当前工作区的内容冒充历史版本。" />
  return <div className={'changes ' + (compact ? 'compact' : '')}>{changes.map(e => {
    const lines = e.diff!.split('\n')
    return <article className="patch" key={e.id}>
      <header><FileCode2 size={15} /><b title={e.files?.join('\n')}>{base(e.files?.[0] || e.title)}{e.files && e.files.length > 1 ? ` 等 ${e.files.length} 项` : ''}</b><CopyButton value={e.diff!} /></header>
      <div className="patch-scroll" tabIndex={0}>{lines.map((line, i) => {
        const type = /^(?:\*{3}|[-+]{3}|@@)/.test(line) ? 'meta' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'remove' : ''
        return <div className={`patch-row ${type}`} key={i}><i>{i + 1}</i><code>{line || ' '}</code></div>
      })}</div>
      {(e.turnSnapshot || e.truncated || e.result !== 'ok') && <small>{e.turnSnapshot ? '回合累计快照，不代表一次额外写入。' :
        e.result !== 'ok' ? '补丁记录不代表已成功写入。' : ''}{e.truncated ? '仅展示记录片段。' : ''}</small>}
    </article>
  })}</div>
}
export function RecordContent({ e }: { e: Entry }) {
  return <div className="record-content">
    <div className="row wrap meta"><span>{e.origin === 'demo' ? '示例数据' : e.origin === 'rollout' ? 'Codex JSONL' : e.origin === 'exec' ? 'Codex CLI' : 'App Server'}</span>
      {e.duration != null && <span>{elapsed(e.duration)}</span>}{e.exit != null && <span>退出码 {e.exit}</span>}
      {!!e.tokens && <span title="从上次公开记录以来报告的用量，包含缓存输入">{e.tokens.toLocaleString()} tokens</span>}
    </div>
    {e.text && <p className="original">{e.text}</p>}
    {!!e.files?.length && <div className="file-list">{e.files.map(f => <div title={f} key={f}><FileCode2 size={13} /><code>{f}</code></div>)}</div>}
    {e.cwd && <p className="muted-copy">工作目录：<code>{e.cwd}</code></p>}
    {block(e.command, '命令')}
    {e.checkTarget && <small>只按最后一项「{e.checkTarget}」判定检查结果。</small>}
    {e.diff && <Diff entries={[e]} compact />}
    {block(e.output, '输出')}
    {e.truncated && !e.diff && <small>记录过长，仅展示片段。</small>}
    {!e.text && !e.command && !e.output && !e.diff && !e.files?.length && <small>原始事件没有附带更多可展示的内容。</small>}
  </div>
}
export function EvidenceList({ entries, initial, jump }: { entries: Entry[]; initial?: string; jump?: (e: Entry) => void }) {
  const target = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    const row = target.current
    if (row) {
      row.open = true
      row.querySelector('summary')?.scrollIntoView({ block: 'nearest' })
    }
  }, [initial])
  return <div className="evidence-list">{entries.map(e => {
    const [label, Icon] = ACTIONS[e.kind]
    return <details className={`record ${e.result}`} key={e.id} ref={e.id === initial ? target : undefined} open={e.id === initial || undefined}>
      <summary><Icon size={15} /><span>{label}</span><strong title={e.title}>{e.title}</strong><time>{formatTime(e.time)}</time><ChevronDown size={14} /></summary>
      <RecordContent e={e} />
      {jump && <button className="text-button" onClick={() => jump(e)}><History size={13} />回到此刻</button>}
    </details>
  })}</div>
}
function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="info-section"><h4>{title}{action}</h4>{children}</section>
}

interface InspectorProps {
  atlas: Atlas; node: Branch; detail: Detail; tab: (v: Detail) => void; close: () => void
  select: (id: string) => void; concept: (id: string) => void; onCompare: () => void; compareWith: (id: string) => void; revisit: () => void
  relation: () => void; annotate: () => void; review: (e: Entry) => void; jump: (e: Entry) => void; initial?: string
}
export function Inspector({ atlas, node, detail, tab, close, select, concept, onCompare, compareWith, revisit, relation, annotate, review, jump, initial }: InspectorProps) {
  const name = useBranchName()
  const note = useContext(BranchNotes)[node.id]
  const [large, setLarge] = useState(false)
  const index = atlas.nodes.indexOf(node)
  const { actions, check, changes, files, failure, added, removed, tokens } = facts(node)
  const evidence = failure || check || actions.findLast(e => e.output) || node.entries.findLast(e => e.kind === 'summary')
  const outcome = failure ? failureExcerpt(failure) : evidence?.output || evidence?.text
  const trial = baseline(atlas.nodes, node)
  const repeat = repetitions(atlas.nodes, node)
  const firstSeen = atlas.concepts.filter(c => c.branches[0] === node.id).map(c => c.id)
  const link = node.link
  const parent = link ? atlas.nodes.find(n => n.id === link.parent) : undefined
  const prior = link?.from ? atlas.nodes.find(n => n.id === link.from) : undefined
  const time = duration(node)
  const tabs: [Detail, string, number?][] = [['overview', '概览'], ['evidence', '证据', node.entries.length], ['diff', '代码变更', changes.length]]
  const [fileExpanded, setFileExpanded] = useState(false)
  return <aside className="inspector" aria-label="节点详情">
    <div className="inspect-top">
      <h3><GitFork size={16} />节点详情</h3>
      <div className="row">
        <button className={`icon small ${note ? 'on' : ''}`} aria-label="标注节点" title="设置别名和个人判断" onClick={annotate}><PenLine /></button>
        <i className="divider" />
        <button className="icon small" aria-label="上一个节点" disabled={!index} onClick={() => select(atlas.nodes[index - 1].id)}><ChevronLeft /></button>
        <button className="icon small" aria-label="下一个节点" disabled={index === atlas.nodes.length - 1} onClick={() => select(atlas.nodes[index + 1].id)}><ChevronRight /></button>
        <i className="divider" /><button className="icon small" aria-label="关闭详情" onClick={close}><X /></button>
      </div>
    </div>
    <div className="inspect-heading">
      <div className="row inspect-tags"><span className="branch-tag">{node.label}</span>{!node.isRoot && <Badge node={node} />}
        {node.isRoot && <span className="meta">任务起点</span>}
        {failure && <button className="text-button" onClick={() => review(failure)}>失败复盘<ArrowUpRight size={13} /></button>}
      </div>
      <h2 title={node.title}>{name(node)}</h2>
      <div className="inspect-cost row">
        {time != null && <span title="首末记录间隔，包含等待"><Clock size={14} />{elapsed(time)}</span>}
        {actions.length ? <span><Wrench size={14} />{actions.length} 次操作</span> : <span>{node.entries.length} 条记录</span>}
        {!!files.length && <span><Files size={14} />{files.length} 个文件</span>}
        {!!tokens && <span title={`${tokens.toLocaleString()} tokens · 相邻事件间报告的用量，含缓存输入，不等同于计费量`}>{Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(tokens)} tok</span>}
      </div>
    </div>
    <div className="inspect-tabs" role="tablist">
      {tabs.map(([id, label, n]) => <button key={id} role="tab" aria-selected={detail === id} onClick={() => tab(id)}>
        {label}{n != null && <span>{n}</span>}</button>)}
    </div>
    <div className="inspect-scroll" key={node.id + detail}>
      {detail === 'overview' && <>
        {note && <Section title="我的标注" action={<button className="text-button" onClick={annotate}>编辑<PenLine size={13} /></button>}>
          {note.name && <p className="original-caption">原始标题：{node.title}</p>}
          {note.text && <p className="body-copy personal-note">{note.text}</p>}
        </Section>}
        <Section title={node.isRoot ? '任务目标' : node.status === 'proposal' ? '待验证方案' : node.hypothesis ? (node.session === 'demo' ? '方案假设' : '公开说明') : '操作摘要'}>
          {node.hypothesis ? <p className="body-copy">{brief(node.hypothesis, 250)}</p> :
            <div className="action-summary">{actions.slice(0, 4).map(e => {
              const Icon = ACTIONS[e.kind][1]
              return <div key={e.id} title={e.title}><Icon size={14} /><span>{e.title}</span></div>
            })}{!actions.length && <p className="body-copy">{brief(node.entries[0]?.text || node.title, 250)}</p>}</div>}
        </Section>
        {evidence && outcome && <Section title={failure ? '失败证据' : check ? '验证结果' : '记录摘要'}
          action={<button className="text-button" onClick={() => tab('evidence')}>查看证据<ArrowUpRight size={13} /></button>}>
          <div className={`result-box ${failure ? 'red' : check?.result === 'ok' ? 'green' : 'neutral'}`}>
            <strong>{failure ? <XCircle /> : check?.result === 'ok' ? <CheckCircle2 /> : <SquareTerminal />}{brief(evidence.title, 38)}</strong>
            <p>{outcome.trim().split('\n').slice(0, 3).map(s => brief(s.replace(/^(PASS|FAIL)\s+/, ''), 66)).join('\n')}</p>
            {trial && <button className="metric-link" onClick={() => compareWith(trial.node.id)}>
              <GitCompareArrows size={14} />对比 {trial.node.label} · {trial.pairs[0].label} {numberLabel(trial.pairs[0].change, trial.pairs[0].right.unit, true)}<ChevronRight size={14} />
            </button>}
          </div>
        </Section>}
        {repeat && <Section title="重复操作" action={repeat.previous !== node ? <button className="text-button" onClick={() => compareWith(repeat.previous.id)}>
          对比上次<ArrowUpRight size={13} /></button> : undefined}>
          <p className="body-copy">{repeat.prior.result === 'error' && repeat.current.result === 'ok' ? '相同命令从失败变为成功。' :
            `相同命令出现 ${repeat.count} 次。`}{repeat.changed ? '两次执行之间有变更记录。' : '两次执行之间未记录文件变更。'}</p>
          <code className="repeat-cmd">{brief(repeat.current.command || '',120)}</code>
        </Section>}
        {node.status === 'proposal' && <p className="notice"><Lightbulb />这是公开计划，未记录实验结果。</p>}
        {!!node.concepts.length && <Section title="关联知识" action={<span className="subtle">{firstSeen.length ? `本段首次出现 ${firstSeen.length} 项` : node.concepts.length}</span>}>
          <div className="chips">{node.concepts.map(id => {
            const c = atlas.concepts.find(c => c.id === id)!
            return <button key={id} onClick={() => concept(id)} title={(firstSeen.includes(id) ? '本段首次出现 · ' : '') + c.explanation}>
              <Network size={13} />{c.label}{firstSeen.includes(id) && <i className="new-dot" />}</button>
          })}</div>
        </Section>}
        {link && parent && <Section title="分支来源" action={<button className="text-button" onClick={relation}>{SOURCES[link.provenance]}<ArrowUpRight size={13} /></button>}>
          <button className="from-link" onClick={() => select(parent.id)} title={parent.title}>
            <span className="branch-tag">{parent.label}</span><span>{name(parent)}</span><ChevronRight size={14} /></button>
          <p className="muted-copy">{RELATIONS[link.relation]} · {link.reason}</p>
          {prior && <button className="text-button" onClick={() => compareWith(prior.id)}>
            <GitCompareArrows size={14} />与先前方案 {prior.label} 对比</button>}
        </Section>}
        {node.isRoot && <Section title="直接分支">
          <div className="from-list">{atlas.nodes.filter(n => n.link?.parent === node.id).map(n => <button key={n.id} className="from-link" onClick={() => select(n.id)}>
            <span className="branch-tag">{n.label}</span><span>{name(n)}</span><ChevronRight size={14} /></button>)}</div>
          {atlas.nodes.length === 1 && <p className="muted-copy">当前时间点还没有后续节点。</p>}
        </Section>}
        {!!files.length && <Section title="涉及文件" action={changes.length ? <button className="text-button" onClick={() => tab('diff')}>查看变更<ArrowUpRight size={13} /></button> : undefined}>
          <div className="file-list">{files.slice(0, fileExpanded ? undefined : 4).map(file => <div key={file} title={file}><FileCode2 size={14} /><code>{file}</code></div>)}</div>
          {files.length > 4 && <button className="text-button" onClick={() => setFileExpanded(v => !v)}>{fileExpanded ? '收起' : '显示全部'}</button>}
        </Section>}
        {node.started != null && <div className="time-stamp"><Timer size={13} />{formatTime(node.started)} — {formatTime(node.finished)}</div>}
      </>}
      {detail === 'evidence' && <EvidenceList entries={node.entries} initial={initial || evidence?.id} jump={jump} />}
      {detail === 'diff' && <>
        {!!changes.length && <div className="diff-bar"><div><span>+{added}</span> <span>−{removed}</span> 补丁行</div>
          <button className="text-button" onClick={() => setLarge(true)}><Maximize2 size={14} />展开</button></div>}
        <Diff entries={node.entries} compact />
      </>}
    </div>
    <div className="inspect-foot">
      <button className="btn" onClick={onCompare} disabled={atlas.nodes.length < 2}><GitCompareArrows />对比</button>
      <button className="btn primary" onClick={revisit}><RotateCcw />{node.status === 'proposal' ? '设计验证实验' : '重新评估'}</button>
    </div>
    {large && <Dialog className="large-dialog" title={'代码变更 · ' + name(node)} icon={FileDiff} close={() => setLarge(false)}><Diff entries={node.entries} /></Dialog>}
  </aside>
}
