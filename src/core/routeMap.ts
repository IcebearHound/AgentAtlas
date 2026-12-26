import { basisLabel, buildSolutions, isAdopted, stateLabel, type Proof, type Solution, type SolutionTree, type State } from './solutions.ts'
import { resultLine, supportingOnly, whyLine } from './solutionEvidence.ts'
import { attributeTopics, mergeTopics } from './semanticTopics.ts'
import type { TopicEncoder } from './topicEncoder.ts'
import { exploration, type Stage } from './exploration.ts'
import type { Reference, Statement } from './directionFacts.ts'
import { concise, prose, sentences } from './directionText.ts'
import type { Direction, DirectionMap } from './directions.ts'
import { safe } from './report.ts'
import { brief } from './types.ts'
import { progressFor, type Progress } from './progress.ts'
import { notesOnly, readingLines, readingsByTopic, topicReadings, type Reading } from './topicReadings.ts'

export const routeStates = { ...stateLabel, unresolved: '待解决' }
export type RouteState = State | 'unresolved'
export interface Citation { source: Reference; label: string; text: string; quote?: boolean }
export interface RouteDecision {
  state: RouteState
  why?: string
  whyLabel?: string
  whySource?: Reference
  finding?: string
  findingLabel?: string
  findingSource?: Reference
  decision?: string
  decisionSource?: Reference
  code?: { version: string; commit: string; file: string }
  evidence: Citation[]
}
export interface RouteNode {
  id: string
  title: string
  caption?: string
  goal?: string
  taskId?: string
  section?: boolean
  request?: Statement
  members?: {id:string; title:string; side?:string}[]
  continuation?: string
  side?: string
  event?: Reference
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
  missing: { id: string; title: string; side?: string; group?: string; current?: boolean; statement?: Citation }[]
  start?: number
  end?: number
  latest?: string
  stages: Stage[]
  readings: Reading[]
  originalTopics: number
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

function automatic(s: Solution, taskId: string, side?: string): RouteNode {
  const evidence: Citation[] = []
  const describe = (p?: Proof) => p && (p.basis === 'inferred' ? '推断：' : '') + p.text
  const why = whyLine(s), result = resultLine(s)
  for (const p of [s.origin, why?.proof, result?.proof, s.decision, s.finding, ...s.evidence]) {
    if (!p) continue
    const source = p.source
    const statement = 'type' in source && ('text' in source) && p.basis !== 'example' ? source as Statement : undefined
    const fragment = statement && quote(statement, p.text)
    const label = statement?.type === 'progress' ? '公开进展' : statement?.type === 'answer' ? '公开回复' :
      statement?.type === 'request' ? '原始目标' :
      statement?.type === 'plan' ? '公开计划' : basisLabel[p.basis]
    const text = fragment || p.text
    if (evidence.some(e => e.source.id === source.id && e.text === text)) continue
    evidence.push({ source, label, text, quote: !!fragment })
  }
  const event = [s.decision,s.finding,s.effect?.proof].reduce<Reference>((latest,p) => p && p.basis !== 'inferred' &&
    (p.source.order ?? 0) > (latest.order ?? 0) && !supportingOnly(p.text) &&
    !('type' in p.source && p.source.type === 'check') ? p.source : latest, s.origin.source)
  return { id: s.id, title: s.title, taskId, side, event, children: [], detail: {
    state: s.state, why: describe(why?.proof), whyLabel:why?.label, whySource:why?.proof.source,
    finding: describe(result?.proof), findingLabel:result?.label, findingSource:result?.proof.source,
    decision: describe(s.decision), decisionSource:s.decision?.source, evidence,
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
export function buildRouteMap(map: DirectionMap, title: string, review?: RouteReview, encoder?: TopicEncoder,
  trees?: Map<string, SolutionTree>): RouteMap {
  const roots = [...(review?.roots || [])]
  const reviewed = flattenRoutes(roots).filter(n => n.detail).length
  const result: RouteMap = { title: review?.title || title, subtitle: review?.subtitle, roots,
    reviewed, count: reviewed, focus: review?.focus, missing: [], stages:[],readings:[],originalTopics:0,recent: progressFor(map) }
  const lastRoot = new Map<string,string>()
  const history = new Map<string,Direction[]>()
  for (const goal of map.goals) {
    const stream = (goal.request || goal.facts[0])?.id.split(':')[0] || goal.id
    const previous = history.get(stream) || []
    if (encoder) history.set(stream, [...previous.slice(-11),goal])
    for (const f of [goal.request,...goal.facts]) if (f?.time != null) {
      result.start = Math.min(result.start ?? f.time, f.time)
      result.end = Math.max(result.end ?? f.time, f.time, f.type === 'work' ? f.lastEdit?.time ?? f.time : f.time)
    }
    const newer = (f: Reference) => !review || !!goal.side || Number(f.id.slice(f.id.lastIndexOf(':') + 1)) > review.through
    const facts = review ? goal.facts.filter(newer) : goal.facts
    const fresh = goal.request && newer(goal.request)
    if (!fresh && !facts.some(f => f.type !== 'end')) continue
    const tree = (!review && trees?.get(goal.id)) || buildSolutions({ ...goal, facts })
    if (!tree.routes.length) {
      // A trailing check or a file read after the review boundary is not
      // another unanswered task. A new request still deserves a visible gap.
      if (review && !fresh && !facts.some(f => f.type === 'request')) continue
      const statement = facts.findLast(f => f.type === 'progress' || f.type === 'answer' || f.type === 'plan')
      const excerpt = statement && 'text' in statement && sentences(statement.text)[0]
      result.missing.push({ id: goal.id, title: goal.title, side:goal.side, current: goal.current && !goal.ended,
        statement: excerpt && statement ? { source: statement, label: statement.type === 'answer' ? '公开回复' : '公开进展',
          text: brief(prose(excerpt), 116) } : undefined })
      continue
    }
    const group: RouteNode = { id: 'task/' + goal.id, title: goalName(goal.title, goal.request?.text), goal: goal.title,
      taskId: goal.id, side:goal.side, children: [] }
    if (/^(?:请)?(?:参考|接着|沿用|照着|按照?|继续用)(?:上(?:一[轮条版次]|述|面|图)|刚才|之前|前面|这个|原来)(?:.{0,12})(?:[，,。；; \n]|$)/.test(goal.request?.text || '') &&
        !/(?:新增|另外|另一个|独立|新任务|新项目|新建|换个)/.test(goal.title)) {
      group.continuation = lastRoot.get(stream) || (goal.side ? undefined : review?.roots.at(-1)?.id)
    }
    lastRoot.set(stream,goal.id)
    const areas = new Map<string, RouteNode>()
    const aims = encoder && attributeTopics(tree,previous,encoder)
    const nodes = new Map(tree.routes.map(s => [s.id, automatic(s, goal.id, goal.side)]))
    for (const s of tree.routes) {
      let parent = s.parent ? nodes.get(s.parent)! : group
      const aim = aims?.get(s.id)
      const name = aim?.title || (s.area && !/^已(?:经)?(?:验证|确认|实测)/.test(s.area) ? s.area : undefined)
      if (!s.parent && name && name.length <= 28 && !group.title.includes(name) &&
          !/^(?:Agent|插件|项目|首屏|系统|这里|前端|后端|合并)$/i.test(name)) {
        if (!areas.has(name)) {
          const area: RouteNode = { id: 'area/' + s.id, title:name, taskId:goal.id, section:!!aim, request:aim?.request, side:goal.side, children: [] }
          group.children.push(area)
          areas.set(name,area)
        }
        parent = areas.get(name)!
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
  result.originalTopics = roots.length
  if (encoder) result.roots = mergeTopics(roots, encoder, result.missing)
  result.readings = topicReadings(map,result.roots,review,!!encoder)
  result.stages = exploration(map, result.roots, result.recent,3,result.readings)
  result.latest = result.stages.at(-1)?.id
  return result
}

// The full tree and single-task selector use the same inferred methods.
// Retain even empty trees here: their prompts can still supply context.
export function projectTasks(map: DirectionMap, title:string, encoder?: TopicEncoder) {
  const all = map.goals.map(buildSolutions)
  const routeMap = buildRouteMap(map, title, undefined, encoder, new Map(all.map(t => [t.task.id,t])))
  return { routeMap, tasks: () => selectTasks(map, all, routeMap, encoder) }
}

export function taskTrees(map: DirectionMap, encoder?: TopicEncoder) {
  return projectTasks(map, map.top, encoder).tasks()
}

/** Keep only real methods and their own task references, even when a
 * recap spans topics. */
function selectTasks(map:DirectionMap, all:SolutionTree[], projected:RouteMap, encoder?:TopicEncoder) {
  const trees = all.filter(t => t.routes.length)
  if (!trees.length) return trees
  const methods = new Map(trees.flatMap(t => t.routes.map(s => [s.id,s] as const)))
  const lookup = new Map(map.goals.map(g => [g.id,g]))
  const summaries = readingsByTopic(projected.readings)
  if (!encoder) {
    for (const t of trees) t.readings = summaries.get('task/'+t.task.id) || []
    const latest = trees.find(t => t.routes.some(r=>r.id===projected.latest))
    if (latest) latest.latest = true
    return trees
  }
  return projected.roots.flatMap(root => {
    const goal = root.taskId && lookup.get(root.taskId)
    const routes = flattenRoutes([root]).flatMap(n => methods.get(n.id) || [])
    if (!goal || !routes.length) return []
    const adopted = routes.filter(isAdopted)
    const readings = summaries.get(root.id) || []
    const recent = projected.stages.findLast(s=>routes.some(n=>n.id===s.id))
    const focus = routes.find(r => r.id === recent?.id) ||
      routes.find(r=>readings.length===1 && readings[0].approach?.method===r.id) || adopted.at(-1) || routes.at(-1)
    const section = root.id.startsWith('area/')
    const task = section || root.members?.length || root.title !== goalName(goal.title,goal.request?.text)
      ? { ...goal, id:root.id, title:root.title, side:root.side, request:section ? root.request : goal.request } : goal
    return [{ task, routes, adopted, focus, latest:focus?.id === projected.latest, readings }]
  })
}

export function finding(node: RouteNode) {
  const d = node.detail
  if (!d) return node.caption
  const value = [d.finding, d.decision, d.whyLabel !== '任务目标' && d.why || undefined].find(v => v && v !== node.title && v !== routeStates[d.state])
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
    const matched = !term || [node.title, node.goal, node.caption, node.side, ...(node.members?.map(m => m.title) || []),
      d && routeStates[d.state], d?.why, d?.finding, d?.decision,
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
  if (map.stages.length) {
    lines.push('## 最近探索','')
    for (const [i,s] of map.stages.entries()) {
      lines.push((i+1)+'. **'+safe(s.topic)+'** · '+safe(s.problem), '   - 尝试：'+safe(s.method))
      if (s.result) lines.push('   - '+s.result.label+'：'+safe(s.result.text))
      if (s.followUp) lines.push('   - '+(s.followUp.label||'同主题后续观察')+'：'+safe(s.followUp.text)+'（'+safe(s.followUp.source.id)+'）')
    }
    lines.push('')
  }
  const r = map.recent
  if (r) {
    lines.push('## 补充验证 · ' + r.state,'')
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
    lines.push(indent + '- **' + safe(node.members ? node.title : node.goal || node.title) + '**' + (d ? ' · ' + routeStates[d.state] + ' · ' + source : '') +
      (node.side ? ' · 侧聊：'+safe(node.side) : '') +
      (node.caption ? ' · ' + safe(node.caption) : ''))
    if (d) {
      const add = (label: string, value?: string) => value && lines.push(indent + '  - ' + label + '：' + safe(value))
      add(d.whyLabel || '尝试动机', d.why)
      add(d.findingLabel || '实际发现', d.finding)
      add('最终取舍', d.decision)
      if (d.code) add('代码位置', [d.code.version, d.code.commit, d.code.file].join(' · '))
      for (const e of d.evidence) add('依据 · ' + e.label, e.text + '（' + e.source.id + '）')
    }
    node.children.forEach(n => visit(n, indent + '  '))
  }
  const summaries = readingsByTopic(map.readings)
  for (const root of map.roots) {
    visit(root)
    for (const r of summaries.get(root.id) || []) {
      lines.push('  - **主题小结**'+(r.side?' · 侧聊：'+safe(r.side):''))
      for (const p of readingLines(r)) lines.push('    - '+p.label+'：'+safe(p.text)+'（'+safe(p.source.id)+'）')
    }
  }
  const notes = notesOnly(map.readings,map.missing.map(m=>m.id))
  if (notes.length) {
    lines.push('', '## 已有发现（未提取到独立方案）', '')
    for (const n of notes) {
      lines.push('- **'+safe(n.title)+'**')
      for (const p of readingLines(n)) lines.push('  - '+p.label+'：'+safe(p.text)+'（'+safe(p.source.id)+'）')
    }
  }
  const remaining = map.missing.filter(m=>!m.group && !notes.some(n=>n.id==='goal/'+m.id))
  if (remaining.length) lines.push('', '## 仅有上下文的请求（保留在对话树）', '', ...remaining.map(g => '- ' + safe(g.title)))
  return lines.join('\n')
}
