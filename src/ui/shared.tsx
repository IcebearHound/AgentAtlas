import { createElement, useEffect, useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { Activity, ArrowLeftRight, BadgeCheck, Binary, BookOpen, BrainCircuit, Check, ChevronDown,
  CircleDashed, CircleHelp, CircleX, Code2, Database, FilePenLine, FileSearch, Gauge, GitBranch,
  GitFork, GitPullRequestArrow, Globe, Lightbulb, ListChecks, MessageSquareText, Microscope, Network,
  OctagonPause, RotateCcw, ScanSearch, Search, ShieldCheck, SlidersHorizontal, Sparkles, SquareTerminal,
  TestTubeDiagonal, Timer, Trash2, UserRound, Wrench, X, type LucideIcon } from 'lucide-react'
import { isAction, type Action, type Branch, type EvidenceLevel, type Mastery, type NodeStatus, type Provenance, type Relation } from '../core/types.ts'

export type View = 'directions' | 'tree' | 'knowledge' | 'messages' | 'journal'
export type Detail = 'overview' | 'evidence' | 'diff'
export type DialogType = 'switch' | 'guide' | 'settings' | 'updates' | 'relation' | 'revisit' | 'compare' | 'search' | 'export' | 'terms' | 'checks' | 'failures' | 'seek' | 'note' | null

export const STATUS: Record<NodeStatus, { label: string; icon: LucideIcon; tone: string }> = {
  passed: { label: '检查通过', icon: BadgeCheck, tone: 'green' },
  failed: { label: '执行失败', icon: CircleX, tone: 'red' },
  active: { label: '等待结果', icon: Activity, tone: 'blue' },
  observed: { label: '已记录', icon: Check, tone: 'blue' },
  proposal: { label: '仅提议', icon: CircleDashed, tone: 'amber' },
  stopped: { label: '已中断', icon: OctagonPause, tone: 'gray' },
}
export const LEVELS: Record<EvidenceLevel, { label: string; tone: string; icon: LucideIcon }> = {
  checked: { label: '关联检查通过', tone: 'green', icon: BadgeCheck },
  failed: { label: '关联检查失败', tone: 'red', icon: CircleX },
  applied: { label: '涉及操作', tone: 'blue', icon: Code2 },
  mentioned: { label: '仅提及', tone: 'gray', icon: MessageSquareText },
}
export const MASTERY: Record<Mastery, { label: string; tone: string; icon: LucideIcon }> = {
  known: { label: '已掌握', tone: 'green', icon: BadgeCheck },
  partial: { label: '部分理解', tone: 'amber', icon: BookOpen },
  learn: { label: '待学习', tone: 'red', icon: Lightbulb },
  unconfirmed: { label: '未确认', tone: 'gray', icon: CircleHelp },
}
export const RELATIONS: Record<Relation, string> = { CHILD_OF: '继续探索', ALTERNATIVE_TO: '替代路线', REVISITS: '重新尝试' }
export const SOURCES: Record<Provenance, string> = { record: '事件记录', inferred: '系统推断', confirmed: '已手动确认', demo: '示例标注' }
export const ACTIONS: Record<Action, [string, LucideIcon]> = {
  task: ['任务', UserRound], note: ['进度', MessageSquareText], plan: ['计划', ListChecks], read: ['读取', FileSearch],
  edit: ['修改', FilePenLine], check: ['检查', TestTubeDiagonal], run: ['命令', SquareTerminal], revert: ['回退', RotateCcw],
  search: ['检索', Search], tool: ['工具', Wrench], summary: ['总结', Sparkles], end: ['结束', Check],
}

export const masteryKeys = Object.keys(MASTERY) as Mastery[]
export const statusKeys = Object.keys(STATUS) as NodeStatus[]
export const levels = Object.keys(LEVELS) as EvidenceLevel[]
let clockFormat: Intl.DateTimeFormat | undefined
export function formatTime(t?: number) {
  if (t == null) return '—'
  clockFormat ??= new Intl.DateTimeFormat('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return clockFormat.format(t)
}
export function shortDate(n: number) {
  const d = new Date(n), now = new Date()
  return d.toDateString() === now.toDateString() ? formatTime(n).slice(0, 5) :
    `${d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '/'}${d.getMonth() + 1}/${d.getDate()}`
}
export function clock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(seconds / 3600) || null, Math.floor(seconds / 60) % 60, seconds % 60].filter(n => n != null)
    .map(n => n.toString().padStart(2, '0')).join(':')
}
export function elapsed(ms?: number) {
  if (ms == null) return '—'
  if (ms < 1000) return Math.round(ms) + ' ms'
  if (ms < 60000) return (ms / 1000).toFixed(ms < 10000 && ms % 1000 > 0 ? 1 : 0) + 's'
  return Math.floor(ms / 60000) + 'm ' + Math.floor(ms / 1000 % 60) + 's'
}
export function size(n: number) {
  if (n < 1024) return `${n} B`
  const index = Math.min(3, Math.floor(Math.log2(n) / 10))
  return (n / 1024 ** index).toFixed(1) + ' ' + ['B', 'KiB', 'MiB', 'GiB'][index]
}
export function branchIcon(n: Branch): LucideIcon {
  if (n.isRoot) return GitFork
  if (n.status === 'proposal') return Lightbulb
  if (/调度|并行|并发/.test(n.title)) return Network
  if (/HNSW|索引/.test(n.title)) return ScanSearch
  if (/搜索宽度|参数/.test(n.title)) return SlidersHorizontal
  if (/隔离/.test(n.title)) return ShieldCheck
  if (/ID|查询|数据库|缓存/.test(n.title)) return Database
  if (/验证/.test(n.title)) return TestTubeDiagonal
  if (/性能|延迟/.test(n.title)) return Gauge
  const primary = n.entries.find(e => e.kind === 'edit') || n.entries.find(e => e.kind !== 'note')
  return primary ? ACTIONS[primary.kind][1] : GitBranch
}
export const groupIcon = (g: string) => ({
  数据库: Database, 并发: GitPullRequestArrow, 性能: Timer, 检索: Microscope, 前端: Globe,
  测试: TestTubeDiagonal, 智能体: BrainCircuit, 网络: ArrowLeftRight, 语言: Code2, 数据: Binary,
  工具链: Wrench, 可靠性: ShieldCheck, 项目模块: GitBranch, 项目术语: BookOpen, 自定义术语: BookOpen,
})[g] ?? BookOpen
export function statusLabel(n: Branch) {
  if (n.status === 'failed' && n.entries.some(e => e.kind === 'check' && e.result === 'error')) return '检查失败'
  if (n.status === 'observed' && n.entries.some(e => isAction(e) && e.result === 'ok')) return '已执行'
  return STATUS[n.status].label
}
export function Badge({ node }: { node: Branch }) {
  const { icon: Icon, tone } = STATUS[node.status]
  return <span className={`badge ${tone}`}><Icon size={14} />{statusLabel(node)}</span>
}
// A real flex child lets long selected titles ellipsize without clipping the
// chevron. Older webviews keep their platform's built-in selected label.
export function TextSelect({ children, ...props }: ComponentProps<'select'>) {
  return <select {...props}>
    {CSS.supports('appearance:base-select') && <button type="button">{createElement('selectedcontent')}</button>}
    {children}
  </select>
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="brand">
    <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path d="M2.5 27.9 14.9 5.4a3.55 3.55 0 0 1 6.2 0l12.4 22.5a2.6 2.6 0 0 1-3.6 3.5L18 24.5l-11.9 6.9a2.6 2.6 0 0 1-3.6-3.5Z" fill="#6855ef"/>
      <path d="M18 3.6v20.9L6.1 31.4a2.6 2.6 0 0 1-3.6-3.5L14.9 5.4A3.55 3.55 0 0 1 18 3.6Z" fill="#5141d9"/>
      <path d="M18 12v8.5m0 0L10 25m8-4.5 8 4.5" stroke="white" strokeWidth="2.25" strokeLinecap="round" />
      <g fill="white"><circle cx="18" cy="12" r="2.5"/><circle cx="10" cy="25" r="2.4"/><circle cx="26" cy="25" r="2.4"/></g>
    </svg>
    {!compact && <span>AgentAtlas</span>}
  </span>
}

export function Disclosure({ title, icon: Icon, summary, open, toggle, children }: {
  title: string; icon?: LucideIcon; summary?: ReactNode; open: boolean; toggle: () => void; children: ReactNode
}) {
  const id = useId()
  const section = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) section.current?.scrollIntoView({ block: 'nearest' })
  }, [open])
  return <div ref={section} className="disclosure">
    <button type="button" className="disclosure-toggle" aria-expanded={open} aria-controls={id}
      aria-label={title} aria-describedby={summary ? id + '-summary' : undefined} onClick={toggle}>
      {Icon && <Icon size={17} />}<span>{title}</span>
      <small id={id + '-summary'}>{summary}</small><ChevronDown size={16} />
    </button>
    <div id={id} hidden={!open}>{open && children}</div>
  </div>
}

export function ConfirmRemoval({ title, children, cancel, confirm, action = '确认移除' }: {
  title: string; children: ReactNode; cancel: () => void; confirm: () => void; action?: string
}) {
  const description = useId()
  return <Dialog title={title} icon={Trash2} close={cancel} className="confirm-removal" describedBy={description} footer={<>
    <button data-initial className="btn" onClick={cancel}>取消</button>
    <button className="btn danger" onClick={confirm}>{action}</button>
  </>}>
    <p id={description}>{children}</p>
  </Dialog>
}

export function Dialog({ title, icon: Icon, children, close, className = '', footer, describedBy }:
  { title: string; icon?: LucideIcon; children: ReactNode; close: () => void; className?: string; footer?: ReactNode; describedBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    window.dispatchEvent(new Event('atlas:dialog'))
    const focus = el.querySelector<HTMLElement>('[data-initial]')
    focus?.focus()
    return () => el.close()
  }, [])
  return <dialog ref={ref} className={'dialog ' + className} onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === e.currentTarget) close() }} aria-label={title} aria-describedby={describedBy}>
    <div className="dialog-wrap">
      <header className="dialog-title"><h2>{Icon && <Icon size={19} />}{title}</h2>
        <button className="icon" onClick={close} aria-label="关闭弹窗"><X /></button></header>
      <div className="dialog-body">{children}</div>
      {footer && <footer className="dialog-foot">{footer}</footer>}
    </div>
  </dialog>
}
export function Blank({ icon: Icon, title, hint, children }: { icon?: LucideIcon; title: string; hint?: string; children?: ReactNode }) {
  return <div className="blank">{Icon && <Icon size={29} />}<strong>{title}</strong>{hint && <p>{hint}</p>}{children}</div>
}
