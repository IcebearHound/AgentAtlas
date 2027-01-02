import type { DirectionPage } from './directionFacts.ts'
import type { RouteReview } from './routeMap.ts'

/** Allowed, displayable facts. Raw protocol objects never cross the adapter boundary. */
export type Action = 'task' | 'note' | 'plan' | 'read' | 'edit' | 'check' | 'run' | 'revert' | 'search' | 'tool' | 'summary' | 'end'
export type Result = 'observed' | 'pending' | 'ok' | 'error' | 'stopped'
export type Origin = 'rollout' | 'app-server' | 'exec' | 'demo'
export type Relation = 'CHILD_OF' | 'ALTERNATIVE_TO' | 'REVISITS'
export type Provenance = 'record' | 'inferred' | 'confirmed' | 'demo'

export interface Entry {
  /** Stable within a log by byte offset, or by normalized event ordinal for JSON snapshots. */
  id: string
  time?: number
  start?: number
  duration?: number
  turn?: string
  kind: Action
  result: Result
  title: string
  text?: string
  /** A reply to a structured question is a decision inside a task, not a new objective. */
  choice?: boolean
  /** An attachment marker is enough for navigation. Never load a media URL. */
  images?: number
  command?: string
  /** Command working directory when explicitly recorded; not inferred from the project. */
  cwd?: string
  /** Only a terminal check or one whose result is explicitly returned. */
  checkTarget?: string
  /** Full invocation, including setup, minus a verified log-display wrapper. */
  checkInvocation?: string
  output?: string
  diff?: string
  /** A turn-wide snapshot is not an additional file write. */
  turnSnapshot?: boolean
  files?: string[]
  exit?: number
  origin: Origin
  truncated?: boolean
  tokens?: number
  /** Only used for authored, labelled example traces. Never accepted from untrusted logs. */
  example?: { key: string; parent?: string; relation?: Relation; reason?: string; hypothesis?: string; decision?: string }
}

export interface Session {
  id: string
  thread?: string
  title: string
  project: string
  /** Local project handle used to isolate project-specific learning notes. */
  scope?: string
  cwd: string
  updated: number
  size: number
  archived?: boolean
  document?: boolean
  source: 'codex' | 'import' | 'demo' | 'trace'
  parentThread?: string
  parentKind?: 'spawn' | 'fork' | 'side'
  agent?: string
  agentRole?: string
  model?: string
}
export interface Segment {
  session: Session
  start: number
  end: number
  /** Start of the incomplete final record, if any. */
  partialFrom?: number
  entries: Entry[]
  review?: RouteReview
  reviewError?: string
  warnings: { invalid: number; oversized: number; partial: boolean }
}
export interface Catalog {
  sessions: Session[]
  preferred?: string
  /** Only the native thread panel anchors to an exact host conversation. */
  threadState?: 'matched' | 'pending' | 'unlinked' | 'ambiguous'
  unavailable: number
  connected: boolean
  archiveCount?: number
}
export type Request =
  | { method: 'catalog'; archives?: boolean }
  | { method: 'sides'; id: string }
  | { method: 'directions'; id: string; from: number; until: number }
  | { method: 'segment'; id: string; start?: number; end?: number; version?: string }
  | { method: 'project'; ids: string[] }
export type Response = Catalog | Segment | (Segment | null)[] | DirectionPage | null

export type NodeStatus = 'passed' | 'failed' | 'active' | 'observed' | 'proposal' | 'stopped'
export interface Link {
  parent: string
  relation: Relation
  provenance: Provenance
  reason: string
  /** Prior attempt being contrasted or revisited, when different from the tree parent. */
  from?: string
}
export interface Branch {
  id: string
  session: string
  label: string
  title: string
  hypothesis: string
  link?: Link
  status: NodeStatus
  entries: Entry[]
  concepts: string[]
  isRoot: boolean
  started?: number
  finished?: number
}
export interface LinkEdit { parent: string; relation: Relation }
export type LinkEdits = Record<string, LinkEdit>
/** Explicit user associations from recorded check IDs to concepts, not new test results. */
export type CheckLinks = Record<string, string[]>
export type Mastery = 'known' | 'partial' | 'learn' | 'unconfirmed'
export type EvidenceLevel = 'mentioned' | 'applied' | 'checked' | 'failed'
export interface Teaching {
  label: string
  group: string
  explanation: string
  probe: string
  quiz?: { choices: string[]; correct: number; because: string }
}
export interface Concept extends Teaching {
  id: string
  level: EvidenceLevel
  entries: Entry[]
  branches: string[]
  links: Record<string, number>
  manualChecks?: string[]
}
export interface Atlas {
  nodes: Branch[]
  concepts: Concept[]
  byEntry: Map<string, Branch>
}
export interface Mark { state: Mastery; note?: string; checked?: boolean }
export type Marks = Record<string, Mark>
export const EMPTY_CATALOG: Catalog = { sessions: [], connected: false, unavailable: 0 }
export const WINDOW_SIZE = 16 * 1024 * 1024
export const PROJECT_WINDOW = 3 * 1024 * 1024
export const PROJECT_LIMIT = 8
export const versionOf = (s: Session) => `${s.size}:${s.updated}`
export const base = (s: string) => s.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || s
export const projectKey = (cwd: string) => {
  const clean = cwd.replace(/^\\\\\?\\/, '').replace(/[\\/]+$/, '') || cwd
  return /^[a-z]:[\\/]|^\\\\/i.test(clean) ? clean.replaceAll('\\', '/').toLowerCase() : clean
}
// The display path may be redacted. Do not merge projects based on that label.
export const projectHandle = (s: Session) => s.scope || projectKey(s.cwd) || s.id
export const isAction = (e: Entry) => !e.turnSnapshot && !['task', 'note', 'summary', 'plan', 'end'].includes(e.kind)
export const brief = (s: string, limit: number) => {
  const text = s.replace(/\s+/g, ' ').trim()
  return text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text
}
export function duration(node: Branch) {
  if (node.started != null && node.finished != null && node.finished > node.started) return node.finished - node.started
  return node.entries.reduce((sum, e) => sum + (e.duration ?? 0), 0) || undefined
}
