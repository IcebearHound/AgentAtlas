import { base, brief, isAction, type Entry, type Result, type Session } from './types.ts'
import { WindowReader, type Bytes } from './segments.ts'
import { commandKey, measures } from './insights.ts'

// The overview can span thousands of full evidence windows. Keep landmarks and
// compact intervening work, never the underlying patches, shell output or bodies.
export interface Reference { id: string; time?: number; turn?: string; order?: number; side?: string }
export interface Statement extends Reference {
  type: 'request' | 'choice' | 'progress' | 'answer' | 'plan'
  text: string
  images?: number
  clipped?: boolean
  refinement?: boolean
  example?: Entry['example'] & { title: string }
}
export interface Work extends Reference {
  type: 'work'
  edits: number
  written: number
  files: string[]
  observed: string[]
  symbols: string[]
  /** First declaration in each edited source file, anchored to the actual patch. */
  definitions?: Change[]
  changes: Change[]
  activities: number
  operations?: Partial<Record<'read' | 'edit' | 'build' | 'preview' | 'run' | 'search', number>>
  issue?: Reference
  pending?: number
  lastEdit?: Reference
}
export interface Change extends Reference { text: string; confirmed: boolean; file?: string }
export interface Verdict extends Reference {
  type: 'check' | 'revert' | 'end' | 'measurement'
  result: Result
  label: string
  detail?: string
  metrics?: string
  readings?: { label: string; value: number; unit: string }[]
  key?: string
}
export type DirectionFact = Statement | Work | Verdict
export interface DirectionPage {
  from: number
  end: number
  facts: DirectionFact[]
  skipped: number
}

const totals = /(?:\b\d+\s+(?:tests?\s+)?(?:passed|failed|skipped|errors?|assertions?|checks? passed)\b|\b(?:pass|fail)(?:ed)?\s*:?\s*\d+\b|\d+\s*(?:项|个|条)?(?:通过|失败|错误))/gi

function diagnostic(e: Entry, metrics?: string) {
  if (!e.output || !['ok','error'].includes(e.result)) return
  const lines = e.output.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^(?:[✓✔]|ok\s+\d|at |file:|https?:|[>{[]|.*?node_modules[\\/])/.test(l))
  const errors = e.result === 'error' ? lines.filter(l =>
    /(?:\b(?:expected|actual|assertion[a-z]*|received|missing|fail(?:ed|ure)?|error|timeout|cannot|unable to|not found)\b|(?:Error|Exception):|失败|预期|实际|超时|错误)/i.test(l) &&
    !/^(?:[ℹ#]\s*)?(?:fail(?:ed)?\s*:?\s*\d*|\d+ failed|error|exit code:.*)$/i.test(l) &&
    !/^(?:Error Context:|attachment #)|[\\/](?:error-context\.md|test-failed-\d+\.png|trace\.zip)$/i.test(l)).slice(0, 3) : []
  const counts = lines.filter(l => !/^(?:test|it)\s+.*(?:\.{3}|:)/i.test(l)).join('\n').match(totals)
  return brief([...new Set([metrics, ...errors, ...(counts || []).slice(-3)].filter(Boolean))].join(' · '), 204) || undefined
}

function addUnique(list: string[], values: string[], limit = 12) {
  for (const v of values) {
    if (list.length >= limit) break
    if (v && !list.includes(v)) list.push(v)
  }
}

// Describe only local, unambiguous changes. Don't ship source lines, string
// literals or guessed semantic effects ("faster", "safe", "fixed") to the map.
const setting = /^(?:(?:const|let|var|val|final|static|public|private)\s+)*([a-zA-Z_][\w.]{1,50})\s*[:=]\s*(-?\d{1,8}(?:\.\d{1,6})?|true|false)\s*[,;]?$/i
const call = /^(?:return\s+)?(?:await\s+)?([a-zA-Z_][\w.]{1,42})\(\s*([\w.,\s]*)\s*\)\s*;?$/
const privateName = /(?:token|passw|secret|phone|auth|key$|credential|pin$)/i
function difference(a: string, b: string) {
  const before = a.match(setting), after = b.match(setting)
  if (before && after && before[1] === after[1] && before[2] !== after[2] && !privateName.test(before[1]))
    return before[1] + '：' + before[2] + ' → ' + after[2]
  const older = a.match(call), newer = b.match(call)
  if (!older || !newer || privateName.test(older[1]) || privateName.test(newer[1])) return
  const oldArgs = older[2].split(',').map(a => a.trim())
  const args = newer[2].split(',').map(a => a.trim())
  if (older[1] !== newer[1]) {
    if (oldArgs.join(',') === args.join(',')) return older[1] + ' → ' + newer[1]
    return
  }
  if (args.length !== oldArgs.length + 1 || !args.every(s => /^[a-zA-Z_][\w.]{0,38}$/.test(s))) return
  const extra = args.find(s => !oldArgs.includes(s))
  if (extra && !privateName.test(extra) && args.filter(s => s !== extra).join(',') === oldArgs.join(','))
    return older[1] + ' 增加参数 ' + extra
}
function changesIn(e: Entry) {
  const lines = (e.diff || '').split(/\r?\n/)
  const changes: Change[] = []
  for (let i = 1; i < lines.length && changes.length < 3; i++) {
    if (!lines[i - 1].startsWith('-') || !lines[i].startsWith('+') ||
        lines[i - 2]?.startsWith('-') || lines[i + 1]?.startsWith('+')) continue
    const text = difference(lines[i - 1].slice(1).trim(), lines[i].slice(1).trim())
    if (text) changes.push({ id: e.id, time: e.time, text, confirmed: e.result === 'ok',
      file: e.files?.length === 1 ? base(e.files[0]) : undefined })
  }
  return changes
}

export function indexDirections(entries: Entry[]): DirectionFact[] {
  const facts: DirectionFact[] = []
  for (const e of entries) {
    const ref = { id: e.id, time: e.time, turn: e.turn }
    if (e.kind === 'end') {
      facts.push({ ...ref, type: 'end', label: e.title, result: e.result })
    } else if (!isAction(e)) {
      if (e.turnSnapshot) continue
      const text = (e.text || e.title).trim()
      if (!text) continue
      const type = e.kind === 'task' ? e.choice || /^用户选择：/.test(text) ? 'choice' : 'request'
        : e.kind === 'plan' || /^计划进度 ·/.test(e.title) ? 'plan'
          : e.kind === 'summary' ? 'answer' : 'progress'
      facts.push({ ...ref, type, text: text.slice(0, 5000), images: e.images, clipped: text.length > 5000 || undefined,
        example: e.example ? { ...e.example, title: e.title } : undefined })
    } else if (e.kind === 'check' || e.kind === 'revert' ||
      (e.kind === 'run' && /\b(?:bench(?:mark)?|perf|eval(?:uate)?)\b/i.test(e.command || ''))) {
      const measured = [...measures({entries:[e]}).values()].slice(0,4)
      const metrics = measured.map(m=>m.excerpt).join(' · ') || undefined
      if (e.kind === 'run' && !metrics) continue
      const key = e.kind !== 'revert' && !e.cwd?.includes('〈已隐藏〉') ?
        commandKey(e.checkInvocation ? {...e, command:e.checkInvocation} : e) : undefined
      facts.push({ ...ref, type: e.kind === 'run' ? 'measurement' : e.kind, label: brief(e.title, 100),
        metrics, readings: metrics ? measured.map(({label,value,unit}) => ({label,value,unit})) : undefined,
        detail: diagnostic(e, metrics), result: e.result, key: key && key.length <= 720 ? key : undefined })
    } else {
      const last = facts.at(-1)
      const work: Work = last?.type === 'work' && last.turn === e.turn ? last :
        { ...ref, type: 'work', edits: 0, written: 0, activities: 0, files: [], observed: [], symbols: [], changes: [] }
      if (last !== work) facts.push(work)
      work.activities++
      const operation = e.kind === 'read' || e.kind === 'search' || e.kind === 'edit' ? e.kind :
        /\b(?:build|compile|package|bundle|pack)\b/i.test(e.command || '') ? 'build' :
        /(?:截图|预览|浏览器|检查界面|screenshot|preview|browser)/i.test(e.title) ? 'preview' : 'run'
      const counts = work.operations ??= {}
      counts[operation] = (counts[operation] || 0) + 1
      if (e.result === 'error') work.issue = ref
      if (e.result === 'pending') work.pending = (work.pending || 0) + 1
      const files = (e.files || []).map(f => brief(f.replaceAll('\\','/').split('/').slice(-3).join('/'), 118))
      if (e.kind === 'edit' && ['ok','observed'].includes(e.result)) {
        if (!work.edits) Object.assign(work, ref)
        work.lastEdit = ref
        work.edits++
        if (e.result === 'ok') work.written++
        addUnique(work.files, files, 24)
        if (work.changes.length < 8 && e.diff) work.changes.push(...changesIn(e))
        const file = files.length === 1 ? base(files[0]) : undefined
        for (const m of (e.diff || '').matchAll(/^\+\s*(?:(?:public|private|export|async|default|pub|static)\s+)*(?:class|interface|def|fn|function|struct|type|enum|func)\s+([a-zA-Z_$][\w$]{2,59})\b/gm)) {
          if (privateName.test(m[1])) continue
          addUnique(work.symbols, [m[1]], 12)
          if (!file || !/\.(?:[cm]?[tj]sx?|py|rb|go|rs|cs|java|kt|cpp|cc|swift|php)$/i.test(file) ||
              /(?:^|[.\/_-])(?:test[s]?|spec|fixtures?)(?:[.\/_-]|$)/i.test(files[0]) ||
              /(?:type|interface|enum)\s+\S+$/.test(m[0]) || /^(?:main|init|setup|test\w*|example|props|render)$/i.test(m[1])) continue
          const definitions = work.definitions ??= []
          if (definitions.length < 8 && !definitions.some(d => d.file === file)) {
            definitions.push({ ...ref, file, text: '涉及 ' + m[1], confirmed: e.result === 'ok' })
          }
        }
      } else if (e.kind === 'read' || e.kind === 'search') {
        addUnique(work.observed, files.map(base), 8)
      }
    }
  }
  return facts
}

/** Index a bounded forward window, ending before the detailed replay window. */
export async function readDirectionPage(session: Session, read: Bytes, from: number, until: number): Promise<DirectionPage> {
  if (![from, until].every(Number.isSafeInteger) || from < 0 || from >= until || until > session.size)
    throw new Error('会话长度已变化，请返回最新记录。')
  const page = await new WindowReader(session.id).get({ ...session, size: until }, read, { from })
  if (page.end <= from) throw new Error('无法定位下一段会话记录。')
  return { from, end: page.end, facts: indexDirections(page.entries),
    skipped: page.warnings.invalid + page.warnings.oversized + Number(page.warnings.partial) }
}
