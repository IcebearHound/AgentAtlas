import type { DirectionMap } from './directions.ts'
import type { DirectionFact, Reference, Statement, Verdict } from './directionFacts.ts'
import { brief } from './types.ts'
import { concise } from './directionText.ts'
import { goalName } from './routeMap.ts'
import { safe } from './report.ts'
import { checkSummary } from './progress.ts'
import { hypothetical, quantitative, similar, statements, type Point, type Signal } from './narrative.ts'

export interface Reply {
  kind: Signal | 'check'
  title?: string
  text: string
  source: Reference
}
export interface Exchange {
  id: string
  goal: string
  prompt?: Statement
  replies: Reply[]
  active: boolean
}
export interface MessageBranch {
  id: string
  title: string
  turns: Exchange[]
}
export interface Conversation {
  branches: MessageBranch[]
  turns: Exchange[]
}

export const replyNames: Record<Reply['kind'], string> = {
  principle: '原理', decision: '取舍', constraint: '限制', observation: '发现', open: '待确认',
  trial: '实验', plan: '思路', progress: '进展', check: '检查',
}
function compact(p: Point): Reply {
  const text = p.text.replace(/^(?:我(?:们)?(?:这边|刚才|刚刚|刚|已经|也|还|现在)?(?:确认了|验证了|发现了|看到|发现|查到了|看到的是|确认|查到)(?:一[个处]问题)?[:：，,]\s*)/, '')
  return { kind:p.kind, title:p.topic, text:concise(text, /[\u3400-\u9fff]/.test(text) ? 96 : 165), source:p.source }
}

// One update may contain several experiments. Keep distinct measurements or
// topics, but collapse repetitive progress and installation instructions.
function highlights(s: Statement) {
  const points = statements(s)
  const score = (p: Point) => p.rank + (p.kind !== 'plan' && quantitative.test(p.text) ? 3 : 0)
  const candidates = [...points].sort((a,b) => score(b) - score(a))
  const kept: Point[] = []
  for (const p of candidates) {
    const named = p.topic || /^(?:(?:实验|试验|对照|方案|路线|策略|方法|实验组|对照组)\s*[A-Z一二三四五六\d]|(?:experiment|trial|approach|option)\s+\w+\b)/i.test(p.text)
    const important = (p.kind === 'open' || p.kind === 'decision' || p.kind === 'observation' && quantitative.test(p.text)) &&
      !kept.some(k=>k.kind === p.kind)
    if (hypothetical.test(p.text) && candidates.some(k=>!hypothetical.test(k.text))) continue
    if (p.kind === 'progress' && !named && (p.text.length < 7 || /(?: · |^[a-z0-9.]{3,} ?(?:正式|发行|安装))/i.test(p.text))) continue
    if (!important && (p.rank < 3 && kept.length || !named && kept.length >= (s.type === 'answer' ? 3 : 2))) continue
    if (kept.some(k => k.topic === p.topic && (similar(k.text,p.text) && String(k.text.match(/\d+(?:\.\d+)?/g)) === String(p.text.match(/\d+(?:\.\d+)?/g)) || !named && k.kind === p.kind &&
      !/\d/.test(p.text)))) continue
    if (!important && kept.length && !named && (p.kind === 'progress' || p.kind === 'plan' || p.rank < 6)) continue
    kept.push(p)
    if (kept.length >= 12) break
  }
  return kept.sort((a,b) => points.indexOf(a) - points.indexOf(b)).map(compact)
}

function replySet(facts: DirectionFact[]) {
  const replies: Reply[] = []
  const checks: Verdict[] = []
  let edits = 0, lastEdit: Reference | undefined, lastPlan: Statement | undefined
  for (const s of facts) {
    if (s.type === 'progress' || s.type === 'answer') {
      const notes = highlights(s)
      for (const p of notes) {
        // Only collapse repeat observations inside this one prompt. Don't
        // erase different results, or a later change of mind.
        const same = replies.slice(-8).find(r => r.title === p.title && r.kind === p.kind && similar(r.text, p.text) &&
          String(r.text.match(/\d+(?:\.\d+)?/g)) === String(p.text.match(/\d+(?:\.\d+)?/g)))
        if (same) Object.assign(same,p)
        else replies.push(p)
      }
    } else if (s.type === 'plan') lastPlan = s
    else if (s.type === 'work' && s.edits) { edits += s.edits; lastEdit = { ...(s.lastEdit || s), order:s.order } }
    else if (s.type === 'check') checks.push(s)
    else if (s.type === 'measurement' && s.metrics) replies.push({kind:'trial',text:s.metrics,source:s})
  }
  if (!replies.length && lastPlan) replies.push(...highlights(lastPlan).slice(-1))
  const last = checks.at(-1)
  const needed = !replies.some(r => r.kind !== 'plan' && r.kind !== 'progress')
  if (lastEdit && needed && (!last || (lastEdit.order || 0) > (last.order || 0))) {
    replies.push({ kind:'progress',source:lastEdit,text:'记录到 ' + edits + ' 次修改，尚未看到后续检查。' })
  } else if (last && (needed || last.result === 'error') && (last.order || 0) >= (lastEdit?.order || 0) &&
      !replies.some(r => (r.source.order || 0) > (last.order || 0) && r.kind !== 'plan')) {
    const text = last.result === 'ok' ? checkSummary(last) : last.result === 'error' ? '最近一次检查未通过' :
      last.result === 'stopped' ? '最近一次检查已中断' : '最近一次检查暂无结果'
    replies.push({ kind:'check',text:text + (last.metrics && !text.includes(last.metrics) ? ' · ' + last.metrics : ''), source:last })
  }
  return replies.sort((a,b) => (a.source.order || 0) - (b.source.order || 0))
}

export function conversation(map: DirectionMap): Conversation {
  const branches: MessageBranch[] = []
  const turns: Exchange[] = []
  const prompts = new Map<string, Statement[]>()
  for (const { goal, prompt } of map.prompts) {
    if (!prompts.has(goal)) prompts.set(goal, [])
    prompts.get(goal)!.push(prompt)
  }
  for (const g of map.goals) {
    const questions = prompts.get(g.id) || []
    const branch: MessageBranch = { id:g.id, title:(g.side ? '侧聊 · ' : '') + goalName(g.title,g.request?.text), turns:[] }
    // Partition using input order, not timestamps or command counts. A delayed
    // answer that belongs to an earlier goal stays under that goal.
    let cursor = 0
    const add = (q: Statement | undefined, until: number) => {
      const begin = cursor
      while (cursor < g.facts.length && (g.facts[cursor].order ?? 0) < until) cursor++
      const replies = replySet(g.facts.slice(begin,cursor))
      if (!q && !replies.length) return
      const turn: Exchange = {id:q?.id || 'intro/' + g.id,goal:g.id,prompt:q,replies,active:false}
      branch.turns.push(turn)
      turns.push(turn)
    }
    add(undefined, questions[0]?.order ?? Infinity)
    for (const [i,q] of questions.entries()) add(q,questions[i+1]?.order ?? Infinity)
    const last = branch.turns.at(-1)
    if (last) {
      last.active = g.current && !g.ended
      branches.push(branch)
    }
  }
  const order = (t: Exchange) => t.prompt?.order ?? t.replies[0]?.source.order ?? 0
  return {branches,turns:turns.sort((a,b) => order(a) - order(b))}
}

export const promptBody = (p: Statement) => p.type === 'choice' ? p.text.replace(/^用户选择：/, '') : p.text
export const promptLabel = (turn: Exchange) => turn.prompt ? brief(promptBody(turn.prompt), 48) : '较早的进展'

// An abbreviated chat preview shows one representative of each new topic.
// Full summaries remain one click away and are always included in the export.
export function previewReplies(replies: Reply[]) {
  if (replies.length <= 4) return replies
  const picked = new Set<Reply>()
  const priority: Reply['kind'][] = ['decision','principle','constraint','observation','open','trial','check','progress','plan']
  const experiments = replies.filter(r => r.title && ['decision','constraint','trial','observation'].includes(r.kind))
  if (experiments.length > 1) experiments.slice(0,3).forEach(r => picked.add(r))
  const final = replies.findLast(r => 'type' in r.source && r.source.type === 'answer' && r.kind !== 'plan' && r.kind !== 'open' && r.kind !== 'progress')
  picked.add(final || replies.at(-1)!)
  for (const k of priority) {
    if (picked.size === 4) break
    const point = replies.findLast(r => r.kind === k && !picked.has(r))
    if (point) picked.add(point)
  }
  return replies.filter(r => picked.has(r))
}

export function conversationReport(data: Conversation, scope: string) {
  const names = new Map(data.branches.map(b => [b.id,b.title]))
  const out = ['# 对话树', '', scope + ' · 用户输入及 Agent 摘要', '']
  let goal: string | undefined
  for (const turn of data.turns) {
    if (turn.goal !== goal) out.push('## ' + safe(names.get(turn.goal)), '')
    goal = turn.goal
    if (turn.prompt) out.push('**你**', '', ...promptBody(turn.prompt).split('\n').map(l => '> ' + safe(l)),
      ...(turn.prompt.clipped ? ['> …（长消息仅导出摘要范围）'] : []), '')
    for (const r of turn.replies) out.push('- **' + replyNames[r.kind] + '** ' +
      (r.title ? safe(r.title) + '：' : '') + safe(r.text) + '（' + safe(r.source.id) + '）')
    out.push('')
  }
  return out.join('\n')
}
