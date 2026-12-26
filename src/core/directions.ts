import { base, brief } from './types.ts'
import type { DirectionFact, Statement, Verdict, Work, Reference } from './directionFacts.ts'
import { alternatives, anchors, clarification, concise, effect, futureCue, milestone, minorRevision, nudge, objective,
  pickedOption, problemCue, prose, readStatement, remaining, sentences, transition } from './directionText.ts'

export type Tone = 'active' | 'good' | 'issue' | 'muted' | 'pending'
export interface Highlight {
  source: Reference
  label: string
  text: string
  detail?: string
  focus?: string
  tone: Tone
}
export interface PlanStep extends Highlight { done: boolean }
export interface Approach {
  id: string
  title: string
  relation: 'start' | 'pivot' | 'retry' | 'option' | 'clarify' | 'execution'
  origin?: Reference
  named?: string
  selected?: boolean
  reason?: Highlight
  steps: Highlight[]
  checks: Verdict[]
  work: Work[]
  plan: PlanStep[]
  unresolved?: Highlight
  rejected?: boolean
  recovery?: { failed: Verdict; change?: Work; passed: Verdict }
  result?: Highlight
  status: string
  tone: Tone
}
export interface Direction {
  id: string
  side?: string
  title: string
  request?: Statement
  /** Same bounded landmarks, in task order, before the overview shortens them. */
  facts: DirectionFact[]
  paths: Approach[]
  ended?: Verdict
  current: boolean
  summary?: Highlight
  context?: Highlight
  intent?: Highlight
}
export interface DirectionMap {
  goals: Direction[]
  prompts: { goal: string; prompt: Statement }[]
  current?: Direction
  top: string
  conversationTitle?: string
  landmarks: number
}

function route(id: string, relation: Approach['relation'], title = ''): Approach {
  return { id, title, relation, steps: [], checks: [], plan: [], work: [], status: '有进展', tone: 'muted' }
}
function highlight(source: Reference, label: string, text: string, tone: Tone = 'muted', detail?: string): Highlight {
  return { source, label, text: brief(text, 174), tone, detail: detail && !text.includes(detail) ? brief(detail, 158) : undefined }
}
function record(path: Approach, point: Highlight) {
  if (!point.text || path.steps.at(-1)?.text === point.text) return
  path.steps.push(point)
}

/** The last listed alternative is not necessarily the one the user chose. */
export function leadingPath(goal: Direction) {
  const last = goal.paths.at(-1)!
  if (!last.named) return last
  for (let i = goal.paths.length - 1; i >= 0 && goal.paths[i].named; i--) {
    if (goal.paths[i].selected) return goal.paths[i]
  }
  return last
}

function chooseOption(goal: Direction, text: string) {
  if (!goal.paths.at(-1)?.named) return
  const key = pickedOption(text)
  if (!key) return
  const options: Approach[] = []
  for (let i = goal.paths.length - 1; i >= 0 && goal.paths[i].named; i--) options.push(goal.paths[i])
  const path = options.find(p => p.named === key)
  if (!path) return
  for (const p of options) p.selected = p === path
  path.rejected = false
  return path
}

function compareOptions(goal: Direction, s: Statement) {
  const group = alternatives(s.text)
  if (!group) return false
  const initial = goal.paths[0]
  if (goal.paths.length === 1 && !initial.steps.length && !initial.work.length && !initial.checks.length && !initial.plan.length) goal.paths.pop()
  const selected = group.items.filter(i => i.picked && !i.excluded)
  for (const item of group.items) {
    const p = route(s.id + '/' + item.key, 'option', item.title)
    p.named = item.key
    p.origin = s
    p.rejected = item.excluded
    p.selected = selected.length === 1 && selected[0] === item
    const state = p.rejected ? '排除' : p.selected ? '选定' : '备选'
    const signal = highlight(s, state, item.line, p.rejected ? 'issue' : p.selected ? 'active' : 'pending')
    record(p, signal)
    if (p.selected) p.result = signal
    goal.paths.push(p)
  }
  const decision = chooseOption(goal, group.conclusion)
  if (decision) {
    decision.result = highlight(s, '选定', group.conclusion, 'active')
    record(decision, decision.result)
  }
  return true
}

// A response can arrive after a second request has already started in the same
// turn. Reattach only strong, distinctive matches; otherwise keep the live topic.
function owner(goals: Direction[], source: Statement, fallback: Direction) {
  if (!source.turn || goals.length < 2) return fallback
  const candidates = goals.slice(-10, -1).filter(g => !g.ended && g.request?.turn === source.turn)
  if (!candidates.length) return fallback
  const words = anchors(sentences(source.text).slice(0, 2).join(' '))
  const score = (g: Direction) => [...anchors(g.title)].reduce((sum, w) => sum + (words.has(w) ? /[a-z0-9]/i.test(w) ? 2 : 1 : 0), 0)
  let found = fallback, best = Math.max(3, score(fallback) + 2)
  for (const g of candidates) {
    const n = score(g)
    if (n > best) { best = n; found = g }
  }
  return found
}

function plan(path: Approach, s: Statement) {
  const rows = s.text.split('\n').map(line => line.match(/^(已完成|进行中|待开始)\s*·\s*(.+)/)).filter(Boolean)
  if (!rows.length) return false
  // Codex reports a full plan snapshot, including changes to the wording and scope.
  path.plan = []
  for (const m of rows) {
    const text = prose(m![2])
    if (!text) continue
    const existing = path.plan.findIndex(p => p.text === brief(text, 174))
    const status = m![1]
    const step = { ...highlight(s, status, text, status === '进行中' ? 'active' : 'muted'), done: status === '已完成' }
    if (existing === -1) path.plan.push(step)
    else path.plan[existing] = step
  }
  return true
}

function declare(goal: Direction, s: Statement) {
  if (s.type === 'plan' && plan(leadingPath(goal), s)) return
  if (!s.example && (s.type === 'answer' || s.type === 'progress') && compareOptions(goal, s)) return
  const decision = chooseOption(goal, s.text)
  let path = decision || leadingPath(goal)
  let r = readStatement(s.text)
  const demo = s.example
  if (!r.lead && !demo && s.type !== 'choice') return
  // Elicited choices carry more signal than the menu of answers above them.
  if (s.type === 'answer' && /[？?]/.test(s.text) && /\n\s*[-•]\s/.test(s.text)) return
  if (s.type === 'choice') {
    const answer = s.text.replace(/^用户选择：/, '').replace(/（推荐）$/, '')
    const signal = highlight(s, '你的选择', answer, 'active')
    record(path, signal)
    if (decision || /^(?:看到了|已确认|已经|已打开|可以了|成功了|works|confirmed)/i.test(answer)) path.result = signal
    return
  }
  const correction = path.relation === 'clarify' && path.steps.length === 0
  const pivot = !demo && r.pivot && !correction && !r.alternative ? transition(s.text, r.pivot) : undefined
  if (pivot?.initial && !path.steps.length) {
    path.title = concise(pivot.initial, 58)
    path.origin = s
    record(path, highlight(s, '起初', path.title))
  }
  const hasWork = !!(path.steps.length || path.work.length || path.checks.length)
  const proposal = !demo && (r.alternative || s.type === 'plan')
  const relation = demo ? demo.parent === goal.request?.example?.key && hasWork ? 'option' :
    hasWork && demo.reason && readStatement(demo.reason).pivot ? 'pivot' : undefined :
    decision || correction || !hasWork ? undefined : proposal ? 'option' : r.retry ? 'retry' : r.pivot ? 'pivot' : undefined
  if (relation) {
    const before = path
    path = route(s.id, relation, demo?.title || concise(r.pivot || r.lead, 60))
    path.origin = s
    const why = demo?.reason || pivot?.reason || (!r.pivot ? r.reason : '')
    if (why) path.reason = highlight(s, relation === 'pivot' ? '转向依据' : '依据', why)
    else if (relation === 'pivot' || relation === 'retry') {
      const previous = before.steps.at(-1)
      const failed = before.checks.at(-1)
      if (previous && ['排除','发现'].includes(previous.label)) path.reason = { ...previous, label: '先前发现' }
      else if (failed?.result === 'error') path.reason = highlight(failed, '此前检查', failed.detail || '未通过', 'issue')
    }
    if (relation === 'pivot' && pivot?.rejected) before.rejected = true
    if (pivot) r = pivot.next
    goal.paths.push(path)
    goal.intent = undefined
  }
  if (correction) {
    const clarified = r.lead.match(/^(?:(?:我明白了|明白)[，,]\s*)?(?:你(?:指|要|说|想要)的(?:是)?|你希望|你的意思是|you mean)\s*([^，,。]+)/i)?.[1]
    if (clarified) { path.title = concise(clarified, 64); path.origin = s }
  }
  if (demo && !path.title) { path.title = demo.title; path.origin = s }
  if (!path.title && !path.steps.length && !demo && !proposal && !r.rejected) {
    const method = sentences(s.text).find(line => /(?:推荐|^尝试|先从|先试|先用|先检查|先分析|先验证|采用|选用|计划用|通过.{1,24}来|用.{1,32}方案|start with|try |recommend|use )/i.test(line))
    if (method) {
      path.title = concise(method.replace(/^.*?(?:推荐|建议)(?=把|将|用|先|在)/,''), 58)
      path.origin = s
    }
  }
  if (!demo && !proposal && !goal.intent && s.type === 'progress' && r.next && !r.outcome) {
    const intent = concise(r.next.replace(/^.*?[，,](?:所以|因此)?(?=我会|我们会)/, ''), 88)
    if (intent) goal.intent = highlight(s, '做法', intent)
  }
  const report = s.type === 'answer'
  const rejected = r.rejected && (!r.pivot || !!pivot)
  if (!demo && !proposal && !rejected) {
    const pending = remaining(s.text)
    if (pending) path.unresolved = highlight(s, '待核对', pending, 'pending')
    else if (report || r.outcome) path.unresolved = undefined
  }
  if (rejected) path.rejected = true
  const label = demo ? s.type === 'plan' ? '待探索' : '尝试' : decision ? '选定' : rejected ? '排除' : proposal ? '备选' :
    relation === 'pivot' ? '改道' : relation === 'retry' ? '重试' : report ? '答复' : r.outcome ? '进展' : r.reason ? '发现' : '思路'
  const point = demo?.title || (report ? r.outcome || r.lead : r.outcome || r.pivot || r.point)
  const extra = demo?.hypothesis || (r.reason !== point && r.reason) || (r.next !== point && r.next) || (r.lead !== point && r.lead) || undefined
  const signal = highlight(s, label, point, rejected ? 'issue' : proposal || s.type === 'plan' ? 'pending' : relation ? 'active' : 'muted', extra)
  signal.focus = demo?.title || (!report && !rejected ? milestone(s.text) : undefined)
  if (signal.focus && !demo && point.includes(signal.focus) && point.length < signal.focus.length + 12) {
    const detail = effect(s.text, signal.focus)
    if (detail) signal.text = brief(detail, 150)
  }
  record(path, signal)
  if (!demo && !proposal && (report || r.outcome || decision)) {
    const result = r.outcome || r.lead
    const confirmed = path.result?.label === '你的选择'
    if (result && !(confirmed && /(?:现在能|可以|已确认|看到了|看见了)/.test(result) && !problemCue.test(result)) &&
        !/^(请|我会|如果|接下来|建议你)/.test(result))
      path.result = highlight(s, decision ? '选定' : report ? '答复' : '进展', result)
  }
}

export function workAreas(path: Approach) {
  const files = new Set<string>(), symbols = new Set<string>(), seen = new Set<string>()
  let edits = 0, written = 0
  for (const part of path.work) {
    edits += part.edits
    written += part.written
    for (const f of part.files) files.add(f)
    for (const f of part.observed) seen.add(f)
    for (const s of part.symbols) symbols.add(s)
  }
  return { edits, written, files: [...files], symbols: [...symbols], seen: [...seen] }
}
function topic(files: string[]) {
  const names = files.map(base).map(s => s.replace(/\.(?:spec|test|stories)\b/gi, '').replace(/\.[^.]*$/, ''))
    .filter(s => s && !/^(index|main|test|__init__|types|mod|README)$/i.test(s))
  return [...new Set(names)].slice(0, 3).join('、')
}

export function changes(path: Approach): Highlight[] {
  return path.work.flatMap(w => w.changes).map(c => highlight(c, c.confirmed ? '改动' : '补丁', c.text))
}

export function checkPoint(v: Verdict): Highlight {
  const label = v.type === 'measurement' ? '实测' : v.type === 'revert' ? v.result === 'ok' ? '已回退' : '尝试回退'
    : v.result === 'ok' ? '检查通过' : v.result === 'error' ? '未通过' : v.result === 'pending' ? '检查中' : '检查记录'
  return highlight(v, label, v.detail || v.label, v.result === 'error' ? 'issue' : v.result === 'ok' ? 'good' : 'muted',
    v.detail ? v.label : undefined)
}

function finish(path: Approach, goal: Direction) {
  const areas = workAreas(path)
  const last = path.checks.at(-1)
  const checks = path.checks.filter(c => c.type === 'check')
  const latest = new Map<string, Verdict>()
  for (const v of checks) {
    const prior = v.key && latest.get(v.key)
    if (prior && v.result === 'ok' && prior.result === 'error') {
      const change = path.work.find(w => w.edits && w.order! > prior.order! && w.order! < v.order!)
      path.recovery = { failed: prior, passed: v, change }
    }
    latest.set(v.key || v.id, v)
  }
  const failed = [...latest.values()].findLast(c => c.result === 'error')
  const passed = checks.findLast(c => c.result === 'ok')
  const after = path.work.findLast(w => w.edits > 0)
  const tested = checks.findLast(c => c.result === 'ok' || c.result === 'error')
  const newerEdits = !!(after && tested && after.order! > tested.order!)
  const latestPlan = path.plan.find(p => p.tone === 'active') || path.plan.find(p => !p.done)
  const lastStep = path.steps.at(-1)
  const lastRoute = leadingPath(goal) === path
  const terminal = lastRoute && goal.ended
  const set = (status: string, tone: Tone) => { path.status = status; path.tone = tone }
  if (path.rejected) set('已排除', 'muted')
  else if (path.named && !path.selected) set('备选', 'pending')
  else if (last?.type === 'revert' && last.result === 'ok') set('已回退', 'muted')
  else if (terminal && ['error','stopped'].includes(terminal.result)) set('已中断', 'issue')
  else if (newerEdits) set('改动待复验', 'pending')
  else if (failed && checks.at(-1)?.result === 'error') set('检查未通过', 'issue')
  else if (path.unresolved) set('待核对', 'pending')
  else if (passed) set(failed ? '有失败记录' : path.recovery ? '重试通过' : '检查通过', failed ? 'pending' : 'good')
  else if (path.selected && !areas.edits) set('已选定', 'active')
  else if (lastStep?.tone === 'pending' && !areas.edits || latestPlan && !areas.edits && !path.result) set('待验证', 'pending')
  else if (path.result) set(path.result.label === '答复' ? '有答复' : '有进展', 'muted')
  else if (areas.edits) set(areas.written ? '已修改' : '有补丁', 'muted')
  else if (path.plan.length && !latestPlan) set('计划已勾完', 'muted')
  else if (!path.steps.length && !path.work.length) set('待展开', 'muted')
  else set('探索中', 'muted')

  if (!path.title) {
    const name = areas.symbols.slice(0, 2).join('、') || topic(areas.files) || topic(areas.seen)
    const first = path.steps.find(s => s.label !== '你的选择')
    const scope = name && (areas.written ? '修改 ' : areas.edits ? '补丁涉及 ' : '排查 ') + name
    path.title = first?.focus || (first ? concise(first.text, 56) : scope || goal.title)
    path.origin = first?.source || after || path.work[0]
    if (!goal.request && !path.steps.length && scope) goal.title = scope
  }
  const measurement = path.checks.findLast(c => c.metrics)
  if (failed && !path.rejected && !newerEdits && (!path.result || path.tone === 'issue')) path.result = checkPoint(failed)
  else if (last?.type === 'revert' && last.result === 'ok') path.result = checkPoint(last)
  else if (!path.result && measurement && !newerEdits && path.tone !== 'pending') path.result = checkPoint(measurement)
  else if (!path.result && last && !newerEdits && path.tone !== 'pending') path.result = checkPoint(last)
  if (!path.result && latestPlan) path.result = latestPlan
  if (!path.result && lastStep) path.result = lastStep
  if (!path.result && path.work.length) {
    const change = changes(path).at(-1)
    const target = areas.symbols.slice(0, 4).join('、') || topic(areas.files) || topic(areas.seen)
    const hint = areas.written ? '改动集中在 ' : areas.edits ? '补丁涉及 ' : '主要查看了 '
    path.result = change || highlight(after || path.work[0], '据操作归纳', target ? hint + target : '没有记录公开的方案说明')
  }
  if (lastRoute && goal.current && !terminal && path.tone === 'muted' && !path.rejected) set('当前方向', 'active')
}

interface Stream { id?: string; side?: string; order: number[] }
export function buildDirections(facts: DirectionFact[], title: string, stream?: Stream): DirectionMap {
  const goals: Direction[] = []
  const prompts: DirectionMap['prompts'] = []
  let active: Direction | undefined
  function start(s?: Statement) {
    const id = s?.id || (stream?.id ? stream.id + '/earlier' : 'earlier')
    const goal: Direction = { id, side: stream?.side, title: s?.example?.title || objective(s?.text || '', title),
      request: s, facts: [], paths: [route(id, 'start')], current: false }
    const context = s && sentences(s.text).find(line => problemCue.test(line) && !line.includes(goal.title))
    if (s && context) goal.context = highlight(s, '缘由', context)
    goals.push(goal)
    return goal
  }
  for (const [order, fact] of facts.entries()) {
    const place = {order:stream?.order[order] ?? order, side:stream?.side}
    const s = { ...fact, ...place }
    // A coalesced edit has its own byte offset, but still belongs to this
    // landmark. Preserve its place relative to later statements and checks.
    if (s.type === 'work') {
      if (s.lastEdit) s.lastEdit = { ...s.lastEdit,...place }
      if (s.issue) s.issue = { ...s.issue,...place }
      if (s.changes.length) s.changes = s.changes.map(c=>({...c,...place}))
      if (s.definitions?.length) s.definitions = s.definitions.map(c=>({...c,...place}))
    }
    if (s.type === 'request') {
      const text = prose(s.text)
      const keep = (goal: Direction) => prompts.push({ goal: goal.id, prompt: s })
      if (!text || nudge(text)) {
        active ??= start()
        keep(active)
        active.ended = undefined
        continue
      }
      if (active && chooseOption(active, text)) {
        keep(active)
        active.facts.push({ ...s, type: 'choice' })
        declare(active, { ...s, type: 'choice' })
        active.ended = undefined
        continue
      }
      if (active && (active.request?.text === s.text || minorRevision(text, active.title + ' ' + (active.request?.text || '')))) {
        keep(active)
        if (active.request?.text !== s.text) active.facts.push({ ...s, refinement: true })
        active.ended = undefined
        continue
      }
      if (active && clarification.test(text)) {
        keep(active)
        active.facts.push(s)
        const path = route(s.id, 'clarify', objective(text, title))
        path.origin = s
        path.reason = highlight(s, '你补充', text, 'active')
        active.intent = undefined
        active.ended = undefined
        active.paths.push(path)
        continue
      }
      active = start(s)
      keep(active)
      continue
    }
    if (!active && s.type === 'end') continue
    active ??= start()
    if ('text' in s) {
      if (s.type === 'choice') prompts.push({ goal: active.id, prompt: s })
      const g = s.type === 'progress' || s.type === 'answer' ? owner(goals, s, active) : active
      g.facts.push(s)
      declare(g, s)
      continue
    }
    active.facts.push(s)
    let path = leadingPath(active)
    if (path.named && !path.selected && ['work','check','revert','measurement'].includes(s.type)) {
      // Evidence with no explicit selection must not validate a listed candidate.
      path = route(s.id, 'execution', '后续执行 · 未说明选用哪条路线')
      active.paths.push(path)
    }
    const prior = path.checks.at(-1)
    if (s.type === 'work' && s.edits && prior?.type === 'revert' && prior.result === 'ok') {
      path = route(s.id, 'execution')
      path.reason = highlight(prior, '此前操作', '回退后再次修改')
      active.paths.push(path)
    }
    if (s.type === 'work') path.work.push(s)
    else if (s.type === 'end') active.ended = s
    else if (s.type === 'check' || s.type === 'measurement' || s.type === 'revert') path.checks.push(s)
  }
  if (active) active.current = !active.ended
  let landmarks = 0
  for (const g of goals) {
    for (const path of g.paths) {
      finish(path, g)
      landmarks += path.steps.length + path.plan.length + path.checks.length
    }
    const last = leadingPath(g)
    const recent = last.steps.at(-1)
    const later = recent && (recent.source.order ?? 0) > (last.result?.source.order ?? -1)
    g.summary = last.named && !last.selected ? undefined :
      g.current && later && recent.label !== '你的选择' && last.tone !== 'issue' && !futureCue.test(recent.text)
        ? recent : last.result || recent
  }
  return { goals, prompts, current: active, top: goals.find(g => g.request)?.title || title, conversationTitle: title, landmarks }
}

export interface AttachedFacts { id: string; title: string; facts: DirectionFact[] }

/** Order public landmarks together, but reduce each thread independently.
 * A side chat's check, clarification or decision cannot validate a parent
 * approach, even when recorded between two parent messages. */
export function combinedDirections(main: DirectionFact[], title: string, sides: AttachedFacts[], onlySide = false) {
  if (!sides.length) return buildDirections(main, title)
  const streams = [
    ...onlySide ? [] : [{ facts: main, title, id: undefined, side: undefined }],
    ...sides.map(s => ({ ...s, side: s.title })),
  ].map(stream => ({ ...stream, order: [] as number[] }))
  const timeline = streams.flatMap(stream => {
    let last = 0
    return stream.facts.map((fact, i) => {
      last = Math.max(last, fact.time || 0)
      return { time: last, stream, i }
    })
  })
  timeline.sort((a,b) => a.time - b.time).forEach(({stream,i}, k) => { stream.order[i] = k })
  const maps = streams.map(s => buildDirections(s.facts, s.title, s))
  const goals = maps.flatMap(m => m.goals)
  const first = (g: Direction) => g.request?.order ?? g.facts[0]?.order ?? 0
  const latest = (g: Direction) => g.facts.at(-1)?.order ?? first(g)
  goals.sort((a,b) => first(a) - first(b))
  const current = maps.flatMap(m => m.current || []).sort((a,b) => latest(a) - latest(b)).at(-1)
  return { goals, current, top: maps[0].top, conversationTitle: maps[0].conversationTitle, landmarks: maps.reduce((sum,m) => sum + m.landmarks, 0),
    prompts: maps.flatMap(m => m.prompts).sort((a,b) => a.prompt.order! - b.prompt.order!) }
}

/** Keep one line of evidence out of the compact map until it is opened. */
export function takeaway(point?: Highlight) {
  if (!point) return ''
  if ('type' in point.source && ['check','measurement','revert'].includes(String(point.source.type))) {
    return (point.source as Verdict).detail || point.label
  }
  return concise(point.text, 102)
}

export function milestones(path: Approach) {
  const hints = new Set<string>()
  for (const h of path.steps) if (h.focus && h.focus !== path.result?.text) hints.add(h.focus)
  return [...hints]
}

export function recoveryLine(path: Approach) {
  const recovery = path.recovery
  if (!recovery) return ''
  const changed = recovery.change
  const name = changed && (changed.symbols[0] || topic(changed.files))
  return ['检查未通过', changed ? '修改' + (name ? ' ' + name : '代码') : '', '同一检查重试通过'].filter(Boolean).join(' → ')
}

export function routeStatus(g: Direction): [string, Tone] {
  const path = leadingPath(g)
  if (path.tone === 'issue') return [path.status, path.tone]
  if (path.rejected && !path.named) return [path.status, path.tone]
  if (path.named && !path.selected) return ['待选择', 'pending']
  if (path.unresolved) return ['待核对', 'pending']
  if (path.selected) return ['已选定', 'active']
  if (g.current) return ['当前', 'active']
  if (path.tone === 'good') return [path.status, path.tone]
  if (path.result?.label === '你的选择') return ['已确认', 'active']
  if (path.checks.some(c => c.type === 'measurement' && c.detail)) return ['有实测', 'muted']
  if (path.relation === 'clarify' || path.relation === 'pivot') return ['已转向', 'muted']
  if (path.steps.some(s => s.label === '答复')) return ['有答复', 'muted']
  if (path.result?.label === '进展') return ['有进展', 'muted']
  return [path.status, path.tone]
}

export function handover(map: DirectionMap, scope: string) {
  const out = ['# 探索方向 · ' + map.top, '', scope + ' · 依据公开记录归纳，检查结果仅对应被检查的内容。', '']
  for (const [i, g] of map.goals.entries()) {
    out.push('## ' + (i + 1) + '. ' + g.title + (g.current ? '（当前）' : ''), '')
    if (g.side) out.push('- 侧聊：' + g.side)
    if (g.context) out.push('- 缘由：' + g.context.text)
    if (g.intent && g.current) out.push('- 做法：' + g.intent.text)
    for (const p of g.paths) {
      if (g.paths.length > 1) out.push('', '### ' + (p.named ? '方案 ' + p.named + ' · ' : '') + p.title + ' · ' + p.status, '')
      else if (p.title !== g.title && (!g.current || p.title !== g.intent?.text) && !p.result?.text.includes(p.title)) out.push('- 路线：' + p.title)
      if (p.reason) out.push('- ' + p.reason.label + '：' + p.reason.text)
      const names = milestones(p).filter(name => name !== p.title)
      if (names.length) out.push('- 主要步骤：' + names.join(' → '))
      if (p.steps.length < 2) {
        for (const h of changes(p).slice(0,3)) if (h.text !== p.result?.text) out.push('- ' + h.label + '：' + h.text)
      }
      for (const step of p.plan) out.push('- [' + (step.done ? 'x' : ' ') + '] ' + step.text)
      for (const h of p.steps) {
        if (['你的选择','排除','选定','备选'].includes(h.label) && h.text !== p.result?.text) out.push('- ' + h.label + '：' + h.text)
      }
      if (p.recovery) out.push('- 复验：' + recoveryLine(p))
      if (p.result && (p.result.text !== p.title || g.paths.length === 1) && (!g.current || p.result.text !== g.intent?.text) && !p.plan.includes(p.result as PlanStep)) {
        const point = takeaway(p.result)
        out.push('- ' + p.result.label + (point !== p.result.label ? '：' + point : ''))
      }
      if (p.unresolved && !p.result?.text.includes(p.unresolved.text)) out.push('- 待核对：' + p.unresolved.text)
      const checked = p.checks.filter(c => c.type === 'check' && ['ok','error'].includes(c.result))
      const evidence = checked.findLast(c => c.detail)
      if (checked.length) out.push('- 检查记录：' + checked.filter(c => c.result === 'ok').length + ' 次通过，' +
        checked.filter(c => c.result === 'error').length + ' 次失败' + (p.status === '改动待复验' ? '；改动待复验' : '') +
        (evidence && evidence !== p.result?.source ? '。' + evidence.detail : ''))
    }
    out.push('')
  }
  return out.join('\n')
}
