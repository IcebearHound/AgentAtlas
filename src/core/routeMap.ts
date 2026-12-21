import { basisLabel, buildSolutions, stateLabel, type Proof, type Solution, type State } from './solutions.ts'
import type { Reference, Statement } from './directionFacts.ts'
import { concise, prose, sentences } from './directionText.ts'
import type { DirectionMap } from './directions.ts'
import { safe } from './report.ts'
import { brief } from './types.ts'
import { progressFor, type Progress } from './progress.ts'

export const routeStates = { ...stateLabel, unresolved: '待解决' }
export type RouteState = State | 'unresolved'
export interface Citation { source: Reference; label: string; text: string; quote?: boolean }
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
  goal?: string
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
  missing: { id: string; title: string; current?: boolean; statement?: Citation }[]
  start?: number
  end?: number
  latest?: string
  recent?: Progress
}

export function flattenRoutes(roots: RouteNode[]): RouteNode[] {
  const result: RouteNode[] = []
  function visit(node: RouteNode) { result.push(node); node.children.forEach(visit) }
  roots.forEach(visit)
  return result
}

function quote(source: Statement, text: string) {
  const lines = source.text.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, '').split(/\n|(?<=[。！？])|(?<=[a-z)])\.\s+/i)
  const part = text.split(/[，,：:。]/).find(t => t.trim().length > 1) || text
  const match = lines.find(l => l.includes(text)) || lines.find(l => l.includes(part))
  if (!match) return
  const position = Math.max(0, match.indexOf(part) - 45)
  return (position ? '…' : '') + brief(match.slice(position).trim(), 230)
}

function automatic(s: Solution, taskId: string): RouteNode {
  const evidence: Citation[] = []
  const describe = (p?: Proof) => p && (p.basis === 'inferred' ? '推断：' : '') + p.text
  for (const p of [s.origin, s.why, s.finding, s.decision, ...s.evidence]) {
    if (!p) continue
    const source = p.source
    const statement = 'type' in source && ('text' in source) && p.basis !== 'example' ? source as Statement : undefined
    const fragment = statement && quote(statement, p.text)
    const label = statement?.type === 'progress' ? '公开进展' : statement?.type === 'answer' ? '公开回复' :
      statement?.type === 'plan' ? '公开计划' : basisLabel[p.basis]
    const text = fragment || p.text
    if (evidence.some(e => e.source.id === source.id && e.text === text)) continue
    evidence.push({ source, label, text, quote: !!fragment })
  }
  return { id: s.id, title: s.title, taskId, children: [], detail: {
    state: s.state, why: describe(s.why), finding: describe(s.finding), decision: describe(s.decision), evidence,
  } }
}

// Keep task navigation, but do not use a paragraph-length request as the
// technical heading. The complete goal remains available on the group.
export function subject(title: string) {
  if (title.length <= 18) return title
  const named = title.match(/[“「"《]([^”」"》]{2,18})[”」"》]/)?.[1]
  if (named) return named
  const phrases = title.split(/[，,。；;：:]/).map(x => x.trim().replace(/^(?:请|帮我|给我看看|给我看|我想要|就拿|我需要|确保|务必|我要|可以|能否|开发一款(?:能)?|制作一个|真实的)/, ''))
  const focus = phrases.find(x => /^(?:可视化|实现|优化|修复|接入|改进|重构|多层|解决|比较|生成|降低|支持|集成|显示|开发)/.test(x) && !/为例$/.test(x))
  return concise((focus || phrases[0] || title).replace(/的(?:程序|工具|问题)$/, ''), 23)
}

// Prefer a concrete action over the first sentence of a multi-part complaint.
// Keep the unabridged prompt for evidence and the conversation timeline.
export function goalName(title: string, prompt?: string) {
  if (!prompt || title.length <= 22) return subject(title)
  const clauses = sentences(prompt).flatMap(line => line.split(/[，,]/)).map(l => l.trim())
  const direct = clauses.filter(l => /^(?:[^。]{1,12}?(?:需要|要|应当|应该|也要|默认))?(?:支持|采用|使用|添加|允许|展示|显示|提供|实现|切换到|返回|可视化|改用|接入|加入|生成|合并|保留|减少|新增|增加|优化|分析|集成|解决|对比|修复|建立|开发|降低|提升|缩短|减少|创建|重构)/.test(l))
  const focused = direct.find(l => l.length >= 6 && l.length < 27 && !/^(?:提供|支持|采用|使用|返回|参考|添加到|生成一个|开发一款)/.test(l))
  const named = title.match(/(?:真实的|完整的?)([^，,。：“”"]{2,12}(?:路线树|对话树|执行树|决策树|流程图|技术报告|测试报告))(?=[，,。]|$)/)?.[1]
  return subject(named || focused || title)
}

// A review covers a prefix ending at a public statement. Never merge older
// conclusions back into newer work, even if a follow-up belongs to the same task.
export function buildRouteMap(map: DirectionMap, title: string, review?: RouteReview): RouteMap {
  const roots = [...(review?.roots || [])]
  const reviewed = flattenRoutes(roots).filter(n => n.detail).length
  const result: RouteMap = { title: review?.title || title, subtitle: review?.subtitle, roots,
    reviewed, count: reviewed, focus: review?.focus, missing: [], recent: progressFor(map) }
  let latestOrder = -1
  for (const goal of map.goals) {
    for (const f of [goal.request,...goal.facts]) if (f?.time != null) {
      result.start = Math.min(result.start ?? f.time, f.time)
      result.end = Math.max(result.end ?? f.time, f.time, f.type === 'work' ? f.lastEdit?.time ?? f.time : f.time)
    }
    const newer = (f: Reference) => !review || Number(f.id.slice(f.id.lastIndexOf(':') + 1)) > review.through
    const facts = review ? goal.facts.filter(newer) : goal.facts
    const fresh = goal.request && newer(goal.request)
    if (!fresh && !facts.some(f => f.type !== 'end')) continue
    const tree = buildSolutions({ ...goal, facts })
    if (!tree.routes.length) {
      // A trailing check or a file read after the review boundary is not
      // another unanswered task. A new request still deserves a visible gap.
      if (review && !fresh && !facts.some(f => f.type === 'request')) continue
      const statement = facts.findLast(f => f.type === 'progress' || f.type === 'answer' || f.type === 'plan')
      const excerpt = statement && 'text' in statement && sentences(statement.text)[0]
      result.missing.push({ id: goal.id, title: goal.title, current: goal.current && !goal.ended,
        statement: excerpt && statement ? { source: statement, label: statement.type === 'answer' ? '公开回复' : '公开进展',
          text: brief(prose(excerpt), 116) } : undefined })
      continue
    }
    const group: RouteNode = { id: 'task/' + goal.id, title: goalName(goal.title, goal.request?.text), goal: goal.title, taskId: goal.id, children: [] }
    const areas = new Map<string, RouteNode>()
    const nodes = new Map(tree.routes.map(s => [s.id, automatic(s, goal.id)]))
    for (const s of tree.routes) {
      const order = Math.max(...[s.origin, s.why, s.finding, s.decision].map(p => p?.source.order ?? -1))
      if (order >= latestOrder) { result.latest = s.id; latestOrder = order }
      let parent = s.parent ? nodes.get(s.parent)! : group
      if (!s.parent && s.area && !group.title.includes(s.area)) {
        if (!areas.has(s.area)) {
          const area: RouteNode = { id: 'area/' + s.id, title: s.area, taskId: goal.id, children: [] }
          group.children.push(area)
          areas.set(s.area, area)
        }
        parent = areas.get(s.area)!
      }
      parent.children.push(nodes.get(s.id)!)
    }
    if (group.children.length === 1 && !group.children[0].detail && group.children[0].title === group.title) {
      group.children = group.children[0].children
    }
    // A nudge after a review checkpoint may add further experiments to the
    // same goal. Reuse the root with the latest matching citation, never a
    // similarly named topic or a branch from a different conversation.
    let index = -1
    if (review && !fresh && goal.request) {
      const known = new Set([goal.request.id, ...goal.facts.filter(f => !newer(f)).map(f => f.id)])
      let newest = -1
      review.roots.forEach((root, i) => {
        for (const node of flattenRoutes([root])) for (const { source } of node.detail?.evidence || []) {
          const offset = Number(source.id.slice(source.id.lastIndexOf(':') + 1))
          if (known.has(source.id) && offset > newest) { index = i; newest = offset }
        }
      })
    }
    if (index < 0) roots.push(group)
    else roots[index] = { ...roots[index], children: [...roots[index].children, ...group.children] }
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

export const outcomes = { all: '全部路线', adopted: '已采用', redirected: '转向', discarded: '淘汰', open: '未定案', stopped: '转向与放弃' }
export type Outcome = keyof typeof outcomes
export function verdict(state: RouteState) {
  if (state === 'adopted' || state === 'confirmed') return 'adopted'
  if (state === 'discarded' || state === 'reverted' || state === 'unselected') return 'discarded'
  if (state === 'replaced' || state === 'limited') return 'redirected'
  return 'open'
}
export function inOutcome(node: RouteNode, outcome: Outcome) {
  const state = node.detail?.state
  if (!state) return false
  if (outcome === 'all') return true
  const choice = verdict(state)
  return choice === outcome || outcome === 'stopped' && (choice === 'discarded' || choice === 'redirected')
}

export function filterRoutes(roots: RouteNode[], term: string, outcome: Outcome = 'all'): RouteNode[] {
  if (!term && outcome === 'all') return roots
  return roots.flatMap(node => {
    const d = node.detail
    const matched = !term || [node.title, node.goal, node.caption, d && routeStates[d.state], d?.why, d?.finding, d?.decision,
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
  const r = map.recent
  if (r) {
    lines.push('## 最近进展 · ' + r.state,'')
    const item = (label:string, value:Progress['activity']) => {
      if (value) lines.push('- '+label+'：'+safe(value.text)+'（'+safe(value.source.id)+'）')
    }
    item(r.activity?.source.id === r.goal ? '目标' : r.planned ? '计划' : '进展',r.activity)
    item(r.baseline ? '同项对比' : '结果',r.impact)
    if (r.baseline) lines.push('- 基线：' + safe(r.baseline.id))
    if (r.retried) lines.push('- 上次失败：' + safe(r.retried.id))
    for (const check of r.checks || []) item('检查',check)
    item('改动前的结果',r.previous)
    item('待确认',r.next)
    lines.push('','## 方案与取舍','')
  }
  function visit(node: RouteNode, indent = '') {
    const d = node.detail
    const source = node.taskId ? '自动归纳' : '本地复盘'
    lines.push(indent + '- **' + safe(node.goal || node.title) + '**' + (d ? ' · ' + routeStates[d.state] + ' · ' + source : '') +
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
