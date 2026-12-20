import type { Branch, Entry } from './types.ts'

interface Measure { label: string; value: number; unit: string; event: Entry; excerpt: string }
export interface Comparison { label: string; left: Measure; right: Measure; change: number }
export interface Trail {
  previous: Branch
  current: Entry
  prior: Entry
  count: number
  changed: boolean
}
export const commandKey = (e: Entry) => {
  // A long output may be excerpted even when the complete command is known.
  if (!e.command || e.command.endsWith('\n…') || /〈(?:已隐藏|媒体已省略)〉/.test(e.command)) return
  if (!['check','run','read','search'].includes(e.kind)) return
  return (e.cwd || '') + '\0' + e.command.trim()
}

/** Follow a failure forward only within the visible replay prefix. A check on
 * the same file is a lead, never an equivalent rerun or proof of a fix. */
export function nextAttempt(entries: Entry[], failed: Entry) {
  const from = entries.indexOf(failed)
  if (from < 0 || failed.result !== 'error') return
  const key = commandKey(failed)
  const paths = new Set(failed.kind === 'check' ? failed.files : [])
  let related = -1
  for (let i = from + 1; i < entries.length; i++) {
    const other = entries[i]
    if (other.cwd !== failed.cwd) continue
    if (key && commandKey(other) === key) return between(i, 'command')
    if (related === -1 && paths.size && other.kind === 'check' && other.files?.some(f => paths.has(f))) related = i
  }
  if (related !== -1) return between(related, 'file')

  function between(to: number, match: 'command' | 'file') {
    const changes = entries.slice(from + 1, to).filter(e =>
      !e.turnSnapshot && (e.kind === 'edit' || e.kind === 'revert') && (e.result === 'ok' || e.result === 'observed'))
    return { match, next: entries[to], changes }
  }
}

/** Direct repeats only. Whitespace and quoting inside a shell command can be significant. */
export function repetitions(nodes: Branch[], selected: Branch): Trail | undefined {
  const seen = new Map<string, { previous: Branch; prior: Entry; count: number; writes: number }>()
  let writes = 0, trail: Trail | undefined
  for (const node of nodes) {
    for (const e of node.entries) {
      if (!e.turnSnapshot && (e.kind === 'edit' || e.kind === 'revert')) writes++
      const key = commandKey(e)
      if (!key) continue
      const last = seen.get(key)
      const count = (last?.count || 0) + 1
      if (node === selected && last) {
        const item = { previous: last.previous, current: e, prior: last.prior, count, changed: last.writes !== writes }
        if (!trail || e.kind === 'check' || count > trail.count && trail.current.kind !== 'check') trail = item
      }
      seen.set(key, { previous: node, prior: e, count, writes })
    }
    if (node === selected) break
  }
  return trail
}

const pattern = /\b(p50|p90|p95|p99|recall(?:@\d+)?|precision(?:@\d+)?|accuracy|f1|auc|loss|throughput|qps)\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)\s*(ms|µs|us|s|%|qps|req\/s|ops\/s)?(?=$|[\s·;,)])/gi
export function measures(node: Pick<Branch,'entries'>) {
  const result = new Map<string, Measure>()
  for (const e of node.entries) {
    if (!e.output || !['check','run'].includes(e.kind) || !['ok','error'].includes(e.result)) continue
    const seen = new Set<string>()
    for (const m of e.output.matchAll(pattern)) {
      const metric = m[1].toUpperCase()
      // Do not compare a named sub-stage ("Queue wait P95") with end-to-end P95.
      const before = e.output.slice(e.output.lastIndexOf('\n', m.index) + 1, m.index).trim()
        .replace(/^(?:pass|passed|fail|failed|ok|success)\b\s*/i, '').trim()
      const qualifier = /^[\p{L} _.-]{1,60}$/u.test(before) ? before.replace(/\s+/g, ' ') + ' ' : ''
      const label = qualifier + metric
      let value = Number(m[2]), unit = m[3]?.toLowerCase() || ''
      if (!Number.isFinite(value)) continue
      if (/^P\d+$/.test(metric)) {
        if (!['ms','µs','us','s'].includes(unit)) continue
        if (unit === 's') value *= 1000
        if (unit === 'us' || unit === 'µs') value /= 1000
        unit = 'ms'
      }
      const key = label.toLowerCase() + ':' + unit
      if (!seen.has(key)) result.set(key, { label, unit, value, event: e, excerpt: qualifier + m[0].trim() })
      seen.add(key)
    }
  }
  return result
}
export function compareMetrics(a: Branch, b: Branch): Comparison[] {
  const left = measures(a), right = measures(b)
  const pairs: Comparison[] = []
  for (const [k,l] of left) {
    const r = right.get(k)
    if (!r) continue
    pairs.push({ label: l.label, left: l, right: r, change: r.value - l.value })
  }
  return pairs
}
export function baseline(nodes: Branch[], selected: Branch) {
  if (!measures(selected).size) return
  for (const n of nodes) {
    if (n === selected) break
    const pairs = compareMetrics(n, selected)
    if (pairs.length) return { node: n, pairs }
  }
}
export function numberLabel(value: number, unit: string, signed = false) {
  const v = Number(value.toPrecision(7))
  return (signed && v > 0 ? '+' : '') + v + (unit === '%' ? signed ? ' 个百分点' : '%' : unit ? ' ' + unit : '')
}
export function failureExcerpt(e: Entry) {
  const lines = e.output?.trim().split('\n') || []
  const index = lines.findIndex(line => /(?:^\s*[×✖]|error\b|^fail(?:ed)?\b|assertion|mismatch|exception\b|not found|失败|错误|无法|找不到)/i.test(line))
  return lines.slice(Math.max(0,index),Math.max(0,index)+3).join('\n') || (e.exit != null ? '退出码 ' + e.exit : '未记录错误输出')
}
