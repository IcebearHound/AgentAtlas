import type { DirectionMap } from './directions.ts'
import type { Reference } from './directionFacts.ts'
import { futureCue, sentences } from './directionText.ts'
import { conditional, proposed } from './solutionText.ts'
import type { RouteNode } from './routeMap.ts'
import type { Progress } from './progress.ts'
import { suiteCheck, supportingOnly } from './solutionEvidence.ts'
import { actionOnly, relatedOutcome, type Reading } from './topicReadings.ts'
import { brief } from './types.ts'

export interface Stage {
  id: string
  topic: string
  method: string
  order: number
  time?: number
  problem: string
  result?: { label: string; text: string; source?: Reference }
  followUp?: { text:string; source:Reference; label?:string }
  progress?: Progress
}
type Candidate = { node: RouteNode; root:RouteNode; event: Reference; order:number; priority:number }
const rank = { adopted:6, confirmed:5, selected:4, failed:3, discarded:3, reverted:3, limited:2, planned:0 }
const measurement = /(?:\d+(?:\.\d+)?\s*(?:ms\b|s\b|[KMG]B\b|%|倍|秒|毫秒)|\d+\s*→\s*\d+|从.{0,20}\d+.{0,22}(?:到|至|降|升|变|减|增).{0,4}\d+)/i

function summarize(c: Candidate, progress?: Progress): Stage {
  const { node, root:{title:topic}, event, order } = c
  const d = node.detail!
  const context = d.why?.replace(/^推断：/,'')
    .replace(/^(?:我们?)?(?:又|还|也)?(?:发现|复现|找到|定位)了?一[个种处项](?:问题|漏读|异常|错误|故障|瓶颈)[：:]\s*/,'')
  const problem = context && !supportingOnly(context) && context !== node.title ?
    brief(context,96) : topic
  const stage: Stage = { id:node.id, method:node.title, topic, problem, order, time:event.time }
  const point = (label:string, text:string, source?:Reference) => {
    stage.result = { label, text:brief(text,96), source:source || d.evidence.find(e => e.text.includes(text))?.source }
  }
  // Restating "now <method>" is not an observed improvement. Keep that
  // statement in the cited detail, and leave room for the actual outcome.
  const echo = (text:string) => text.replace(/^(?:现在|目前|现已|已(?:经)?|本次)\s*/,'').replace(/[。.]+$/,'')===node.title
  const observation = d.finding && !supportingOnly(d.finding) && !echo(d.finding)
  if (observation) point(d.findingLabel || '效果',d.finding!,d.findingSource)
  else if (d.decision && !supportingOnly(d.decision) && !echo(d.decision) &&
      !/^(?:采用|放弃|转向|选定|已采用|未选用|仅提出|已放弃|已尝试|通过|采用了?|最终采用|最终选择|选择了)[。！]?$/.test(d.decision))
    point(d.state==='confirmed' && actionOnly(d.decision)!==d.decision ? '目的' : '取舍',d.decision)

  // A release/check unrelated to the selected branch never becomes its
  // effect. Only an unambiguously linked measurement can replace a finding.
  if (progress && progress.goal === node.taskId) {
    const r = progress
    stage.progress = r
    const p = r.impact
    const gate = r.check && r.check.id === p?.source.id && suiteCheck(r.check)
    const measured = p && ('type' in p.source && p.source.type === 'measurement' || r.baseline)
    // A retained citation may be about a different candidate or another
    // clause of the same message. It is not by itself an outcome link.
    const direct = p && d.findingSource?.id === p.source.id && d.finding &&
      (d.finding.includes(p.text) || p.text.includes(d.finding))
    const linked = p && (direct || (measured || r.check?.id === p.source.id) &&
      d.evidence.some(e => e.source.id === p.source.id))
    const stale = r.edit && /改后待验证|回退待验证/.test(r.state)
    if (stale && stage.result && !['预期','取舍','作用','目的','已实现'].includes(stage.result.label) &&
        (r.edit?.order ?? Infinity) >= (stage.result.source?.order ?? -1)) {
      // Do not erase a known observation just because a new patch arrived.
      // Keep it dated, and keep stale check counts out of the foreground.
      if (stage.result.source && 'type' in stage.result.source && stage.result.source.type === 'check')
        stage.result = undefined
      else stage.result.label = '改动前'
    }
    if (p && !gate && !supportingOnly(p.text) && (linked || p.text.includes(node.title)) && !stale &&
        (!stage.result || measured || measurement.test(p.text) || r.tone === 'red') &&
        (measured || !r.check || r.check.id !== p.source.id || r.tone === 'red'))
      point(r.baseline ? '同项对比' : r.tone === 'red' ? '检查发现' : measured ? '实测结果' : '实际发现',p.text,p.source)
  }
  return stage
}

// A follow-up can quantify a whole feature after reporting a narrower
// implementation check. Keep that observation separate from the verdict:
// it needs a named subject in this topic, the same task AND the same stream.
function topicCheck(c:Candidate, candidates:Candidate[], map:DirectionMap) {
  const goal = map.goals.find(g=>g.id === c.node.taskId)
  if (!goal) return
  const stream = c.event.id.split(':')[0]
  const terms = candidates.filter(other=>other.root===c.root && other.node.taskId &&
    other.event.id.split(':')[0] === stream && other.order <= c.order)
    .map(o=>o.node.title.replace(/^(?:按|合并|优化|使用|采用|支持|增加|启用|引入|改用|拆分|压缩|切换到|调整|新增)/,''))
    .filter(t=>t.length>=4 && t.length<=24 && !/^(?:默认|现在|直接|当前|其他|同一|这|一个)/.test(t))
  if (!terms.length) return
  for (let i=goal.facts.length-1; i>=0; i--) {
    const f = goal.facts[i]
    if ((f.order ?? 0) <= c.order) break
    if (f.type !== 'answer' && f.type !== 'progress') continue
    const text = sentences(f.text).findLast(l => terms.some(t=>l.includes(t)) &&
      !futureCue.test(l) && !proposed.test(l) && !conditional.test(l) && !supportingOnly(l) &&
      (measurement.test(l) || /\d+.{0,18}(?:降到|提升|减少|缩短|增加|保留|归成|合成|整合|归并|从|变为|转为|变成|降至|提高).{0,12}\d+/i.test(l)))
    if (text) return {source:f,text:brief(text,110)}
  }
}

/** Rank technical landmarks, not the order of displayed siblings or the
 * time of the most recent shell invocation. A comparison table occupies
 * one step before using additional peers to fill a short history. */
export function exploration(map: DirectionMap, roots: RouteNode[], progress?: Progress, limit = 3, readings:Reading[]=[]) {
  const sourceOrder = new Map<string,number>()
  const highlighted = new Map(readings.filter(r=>r.approach && (r.boundary?.label==='用户反馈' ||
    r.result?.label==='回放结果' || r.result?.label==='结果记录')).map(r=>[r.approach!.method,r]))
  for (const goal of map.goals) for (const f of [goal.request,...goal.facts]) if (f && f.order != null) sourceOrder.set(f.id,f.order)
  const candidates:Candidate[] = []
  function visit(node:RouteNode, root:RouteNode) {
    const d = node.detail
    if (d) {
      const event = node.event || d.evidence.map(e=>e.source).sort((a,b) =>
        (sourceOrder.get(b.id) ?? -1) - (sourceOrder.get(a.id) ?? -1) || (b.time || 0) - (a.time || 0))[0]
      if (event) candidates.push({node,root,event,order:sourceOrder.get(event.id) ?? event.order ?? -1,
        priority: (rank[d.state as keyof typeof rank] ?? 1) + (d.finding && d.findingLabel !== '预期' ? 1 : 0) +
          (highlighted.has(node.id) && d.state==='confirmed' ? 1.5 : 0) })
    }
    for (const child of node.children) visit(child,root)
  }
  for (const root of roots) visit(root,root)
  const sort = (a:Candidate,b:Candidate) => b.order - a.order || (b.event.time || 0) - (a.event.time || 0) ||
    b.priority - a.priority
  candidates.sort(sort)
  const seen = new Set<string>()
  const steps:Candidate[] = []
  for (const c of candidates) {
    // A single progress message may report independent outcomes for several
    // topics. Treat a table of alternatives for one problem as one step.
    const key = c.event.id + '/' + c.root.id
    if (seen.has(key)) continue
    seen.add(key)
    steps.push(c)
    if (steps.length === limit) break
  }
  if (steps.length < limit) for (const c of candidates) {
    if (!steps.includes(c)) steps.push(c)
    if (steps.length === limit) break
  }
  return steps.sort(sort).reverse().map((step,i) => {
    const stage = summarize(step, i === steps.length-1 ? progress : undefined)
    if (!steps.slice(i+1).some(s=>s.root===step.root) && !measurement.test(stage.result?.text || '')) {
      const observation = topicCheck(step,candidates,map)
      if (observation && observation.source.id !== stage.result?.source?.id) stage.followUp = observation
      if (!stage.followUp) {
        const form = highlighted.get(step.node.id)
        const related = relatedOutcome(form,step.node.id,step.node.detail?.evidence[0]?.source,stage.result?.text)
        if (related) {
          if (stage.result?.label==='目的') stage.result=related
          else stage.followUp=related
        }
      }
    }
    return stage
  })
}
