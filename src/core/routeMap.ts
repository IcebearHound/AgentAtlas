import { basisLabel, buildSolutions, stateLabel, type Proof, type Solution, type State } from './solutions.ts'
import type { Reference } from './directionFacts.ts'
import type { DirectionMap } from './directions.ts'
import { safe } from './report.ts'
import { brief } from './types.ts'

export const routeStates = { ...stateLabel, unresolved: '待解决' }
export type RouteState = State | 'unresolved'
export interface Citation { source: Reference; label: string; text: string }
export interface RouteDecision {
  state: RouteState
  why?: string
  finding?: string
  decision?: string
  code?: { version: string; commit: string; file: string }
  evidence: Citation[]
}
export interface RouteNode {
  id: string
  title: string
  caption?: string
  taskId?: string
  detail?: RouteDecision
  children: RouteNode[]
}
export interface RouteReview {
  title: string
  subtitle?: string
  through: number
  focus?: string
  roots: RouteNode[]
}
export interface RouteMap {
  title: string
  subtitle?: string
  roots: RouteNode[]
  focus?: string
  reviewed: number
  count: number
  missing: { id: string; title: string }[]
}

export function flattenRoutes(roots: RouteNode[]): RouteNode[] {
  const result: RouteNode[] = []
  function visit(node: RouteNode) { result.push(node); node.children.forEach(visit) }
  roots.forEach(visit)
  return result
}

function automatic(s: Solution, taskId: string): RouteNode {
  const evidence: Citation[] = []
  const describe = (p?: Proof) => p && (p.basis === 'inferred' ? '推断：' : '') + p.text
  for (const p of [s.origin, s.why, s.finding, s.decision, ...s.evidence]) {
    if (!p || evidence.some(e => e.source.id === p.source.id && e.text === p.text)) continue
    evidence.push({ source: p.source, label: basisLabel[p.basis], text: p.text })
  }
  return { id: s.id, title: s.title, taskId, children: [], detail: {
    state: s.state, why: describe(s.why), finding: describe(s.finding), decision: describe(s.decision), evidence,
  } }
}

// A review covers a prefix ending at a public statement. Never merge older
// conclusions back into newer work, even if a follow-up belongs to the same task.
export function buildRouteMap(map: DirectionMap, title: string, review?: RouteReview): RouteMap {
  const roots = [...(review?.roots || [])]
  const reviewed = flattenRoutes(roots).filter(n => n.detail).length
  const result: RouteMap = { title: review?.title || title, subtitle: review?.subtitle, roots,
    reviewed, count: reviewed, focus: review?.focus, missing: [] }
  for (const goal of map.goals) {
    const facts = review ? goal.facts.filter(f => Number(f.id.slice(f.id.lastIndexOf(':') + 1)) > review.through) : goal.facts
    if (!facts.some(f => f.type !== 'end')) continue
    const tree = buildSolutions({ ...goal, facts })
    if (!tree.routes.length) {
      // A trailing check or a file read after the review boundary is not
      // another unanswered task. A new request still deserves a visible gap.
      if (review && facts.length < goal.facts.length && !facts.some(f => f.type === 'request')) continue
      result.missing.push({ id: goal.id, title: goal.title })
      continue
    }
    const group: RouteNode = { id: 'task/' + goal.id, title: goal.title, taskId: goal.id, children: [] }
    const areas = new Map<string, RouteNode>()
    const nodes = new Map(tree.routes.map(s => [s.id, automatic(s, goal.id)]))
    for (const s of tree.routes) {
      let parent = s.parent ? nodes.get(s.parent)! : group
      if (!s.parent && s.area) {
        if (!areas.has(s.area)) {
          const area: RouteNode = { id: 'area/' + s.id, title: s.area, taskId: goal.id, children: [] }
          group.children.push(area)
          areas.set(s.area, area)
        }
        parent = areas.get(s.area)!
      }
      parent.children.push(nodes.get(s.id)!)
    }
    roots.push(group)
    result.count += tree.routes.length
    if (!review?.focus && tree.focus) result.focus = tree.focus.id
  }
  return result
}

export function finding(node: RouteNode) {
  const d = node.detail
  if (!d) return node.caption
  const value = [d.finding, d.decision, d.why].find(v => v && v !== node.title && v !== routeStates[d.state])
  return value && brief(value, 100)
}

export const outcomes = { all: '全部路线', adopted: '已采用', stopped: '转向与放弃', open: '未定案' }
export type Outcome = keyof typeof outcomes
export function inOutcome(node: RouteNode, outcome: Outcome) {
  const state = node.detail?.state
  if (!state) return false
  if (outcome === 'all') return true
  if (state === 'adopted' || state === 'confirmed') return outcome === 'adopted'
  if (['discarded','reverted','replaced','limited','unselected'].includes(state)) return outcome === 'stopped'
  return outcome === 'open'
}

export function filterRoutes(roots: RouteNode[], term: string, outcome: Outcome = 'all'): RouteNode[] {
  if (!term && outcome === 'all') return roots
  return roots.flatMap(node => {
    const d = node.detail
    const matched = !term || [node.title, node.caption, d && routeStates[d.state], d?.why, d?.finding, d?.decision,
      d?.code?.file, d?.code?.version, d?.code?.commit, ...(d?.evidence.map(e => e.text) || [])]
      .some(s => s?.toLowerCase().includes(term))
    if (matched && outcome === 'all') return [node]
    const children = filterRoutes(node.children, matched ? '' : term, outcome)
    return children.length || matched && inOutcome(node, outcome) ? [{ ...node, children }] : []
  })
}

export function routeReport(map: RouteMap, scope: string) {
  const lines = ['# 全程路线树 · ' + safe(map.title), '', scope + ' · ' + map.count + ' 条路线',
    ...(map.reviewed ? ['本地复盘：' + map.reviewed + ' 条 · ' + safe(map.subtitle) + '（引文已匹配）'] : []), '']
  function visit(node: RouteNode, indent = '') {
    const d = node.detail
    const source = node.taskId ? '自动归纳' : '本地复盘'
    lines.push(indent + '- **' + safe(node.title) + '**' + (d ? ' · ' + routeStates[d.state] + ' · ' + source : '') +
      (node.caption ? ' · ' + safe(node.caption) : ''))
    if (d) {
      const add = (label: string, value?: string) => lines.push(indent + '  - ' + label + '：' + safe(value || '未记录'))
      add('尝试动机', d.why)
      add('实际发现', d.finding)
      add('最终取舍', d.decision)
      if (d.code) add('代码位置', [d.code.version, d.code.commit, d.code.file].join(' · '))
      for (const e of d.evidence) add('依据 · ' + e.label, e.text + '（' + e.source.id + '）')
    }
    node.children.forEach(n => visit(n, indent + '  '))
  }
  map.roots.forEach(n => visit(n))
  if (map.missing.length) lines.push('', '## 尚未识别出技术路线的任务', '', ...map.missing.map(g => '- ' + safe(g.title)))
  return lines.join('\n')
}
