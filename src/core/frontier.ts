import type { CheckLinks, Concept, Entry, Marks, Mark } from './types.ts'

/** A gap means "missing from this observation window", never "not tested anywhere". */
export type Gap = 'failed' | 'changed' | 'waiting' | 'attempt' | 'planned' | 'used' | 'mentioned'
export const gapLabels: Record<Gap, string> = {
  failed: '最近关联检查失败',
  changed: '改动后未见关联检查结果',
  waiting: '检查未返回结果',
  attempt: '操作未完成或执行失败',
  planned: '计划尚无执行证据',
  used: '仅见操作，未见关联检查',
  mentioned: '仅在说明中提及',
}
const order: Gap[] = ['failed','changed','waiting','attempt','planned','used','mentioned']

export function gap(c: Concept): Gap | undefined {
  if (c.level === 'failed') return 'failed'
  if (c.level === 'checked') return
  const last = c.entries.findLast(e => e.kind === 'check' || e.kind === 'edit' || e.kind === 'revert')
  if (last?.kind === 'check' && last.result === 'pending') return 'waiting'
  if (c.entries.some(e => (e.kind === 'edit' || e.kind === 'revert') && (e.result === 'ok' || e.result === 'observed'))) return 'changed'
  if (c.level === 'applied') return 'used'
  if (c.entries.some(e => ['error','stopped','pending'].includes(e.result))) return 'attempt'
  return c.entries.some(e => e.kind === 'plan') ? 'planned' : 'mentioned'
}

export function gaps(concepts: Concept[]) {
  return concepts.map(c => ({ c, reason: gap(c) })).filter(o => o.reason)
    .sort((a, b) => order.indexOf(a.reason!) - order.indexOf(b.reason!)).map(o => o.c)
}

/** Keep first sighting and recent changes of evidence, not a history of self-ratings. */
export function milestones(c: Concept) {
  const result: { label: string; entry: Entry; tone: string }[] = []
  for (const entry of c.entries) {
    let label = '', tone = 'gray'
    if (entry.kind === 'check' && entry.result === 'error') { label = '检查失败'; tone = 'red' }
    else if (entry.kind === 'check' && entry.result === 'ok') { label = '检查通过'; tone = 'green' }
    else if (entry.kind === 'check' && entry.result === 'pending') { label = '等待检查'; tone = 'amber' }
    else if ((entry.kind === 'edit' || entry.kind === 'revert') && (entry.result === 'ok' || entry.result === 'observed')) {
      label = entry.kind === 'edit' ? '修改' : '回退'
      tone = 'blue'
    } else if (!result.length) label = '初见'
    if (label) {
      if (result.at(-1)?.label === label) result.pop()
      result.push({ label, tone, entry })
    }
  }
  return result.length > 4 ? [result[0], ...result.slice(-3)] : result
}

// Standard concepts can travel between projects. Local identifiers and personal
// notes stay attached to a single project or imported trace.
const local = (id: string) => id.startsWith('file:') || id.startsWith('symbol:') || id.startsWith('term:')
const prefix = (scope: string) => 'project/' + scope.length + '/' + scope + '/'
export function marksFor(saved: Marks, scope: string) {
  const visible: Marks = {}
  const key = prefix(scope)
  for (const [id, value] of Object.entries(saved)) {
    if (!id.startsWith('project/') && !local(id)) visible[id] = { state: value.state, checked: value.checked }
  }
  for (const [id, value] of Object.entries(saved)) {
    if (!id.startsWith(key)) continue
    const term = id.slice(key.length)
    if (local(term)) visible[term] = value
    else if (visible[term]) visible[term] = { ...visible[term], note: value.note }
  }
  return visible
}
export function withMark(saved: Marks, scope: string, id: string, value: Mark) {
  const next = { ...saved }, key = prefix(scope) + id
  if (local(id)) next[key] = value
  else {
    next[id] = { state: value.state, checked: value.checked }
    if (value.note) next[key] = { state: 'unconfirmed', note: value.note }
    else delete next[key]
  }
  return next
}
export function forgetTerm(saved: Marks, scope: string, id: string) {
  const next = { ...saved }
  delete next[prefix(scope) + id]
  return next
}

export function linkableChecks(entries: Entry[], concept: Concept) {
  const existing = new Set(concept.entries.map(e => e.id))
  const manual = new Set(concept.manualChecks)
  const first = entries.indexOf(concept.entries[0])
  if (first < 0) return []
  return entries.slice(first + 1).filter(e => e.kind === 'check' && (e.result === 'ok' || e.result === 'error') &&
    (!existing.has(e.id) || manual.has(e.id))).reverse()
}

export function associate(links: CheckLinks, concept: string, candidates: string[], chosen: Set<string>) {
  const next = { ...links }
  for (const id of candidates) {
    const values = new Set(next[id])
    if (chosen.has(id)) values.add(concept)
    else values.delete(concept)
    if (values.size) next[id] = [...values]
    else delete next[id]
  }
  return next
}
