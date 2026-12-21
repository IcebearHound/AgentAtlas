import { base, brief, type NodeStatus } from './types.ts'
import { concise, futureCue, milestone, objective, problemCue, resultCue, sentences, vagueAction } from './directionText.ts'
import type { Direction } from './directions.ts'
import type { DirectionFact, Reference, Statement, Verdict, Work } from './directionFacts.ts'
import { delivery, hypothetical, quantitative, statements as points, underway } from './narrative.ts'
import { buildSolutions, isAdopted, stateLabel, type Solution } from './solutions.ts'

export interface Landmark {
  kind: '发现' | '改动' | '核验' | '结论' | '回退' | '测量' | '进展' | '计划' | '反馈'
  text: string
  source: Reference
  status?: NodeStatus
}
export interface Stage {
  id: string
  title: string
  purpose?: string
  summary: string
  status: NodeStatus
  label: string
  highlights: Landmark[]
  evidence: Landmark[]
  files: string[]
  operations: number
}
export interface Execution {
  goal: Direction
  stages: Stage[]
  files: number
  checks: number
  operations: number
  summary?: string
}

const unique = (values: string[]) => Array.from(new Set(values.filter(Boolean)))
const fileNames = (files: string[]) => files.slice(0, 2).map(base).join('、') + (files.length > 2 ? ' 等 ' + files.length + ' 个文件' : '')
const technical = /^(?:先|继续|重点|再|将|尝试|试用|针对|重构|改用|分析|排查|定位|接入|修复|核对|检查|比较|验证|测试|实现|用|通过|把|采用|基于|检查|investigate|fix|verify|compare|try|test|check|use|implement|investigating|checking|tracing|comparing)/i
const noise = /^(?:请|点击|选择一下|打开方式|使用方式|可以看到|现在的效果|下一步|这个|这样|也可以|推荐的|源码已|[>~`]||[-$]|https?:|npm |npx |git |node |python |pwsh |bash |cat |rg |ls |cd |echo |\w+:\\)/i
function publicText(s: Statement) {
  return sentences(s.text).filter(l => l.length >= 3 && !noise.test(l) && !hypothetical.test(l) && !/^\d+[.)、]?$/.test(l))
}
// A stage needs an object, not a bare "I'll fix this" or the test total
// that happens to follow the description of the change.
function taskName(s: Statement) {
  const lines = publicText(s)
  if (lines[0] && delivery.test(lines[0]) && !underway.test(lines[0]) && !futureCue.test(lines[0])) return concise(lines[0],30)
  const change = lines[0]?.match(/^(?:我(?:们)?)?(?:已(?:经)?|刚刚?)((?:修复|解决|修正|补齐|接入|新增|实现|改用|替换|恢复|移除)了?[^，,：:]{3,36})/)
  if (change && !vagueAction.test(change[1])) return change[1].replace(/^(修复|解决|修正)了?(.{4,})的问题$/,'$1$2')
  const list = lines[0]?.match(/^(.{2,18}?)(?:将|会)?(?:直接)?(?:展示|呈现|回答|说明|解决|覆盖)(?:以下|这)?[二两三四五六\d]个?(?:件事|问题|方面|重点|指标|点)[：:](.+)/)
  if (list) return concise(list[1] + ' · ' + list[2],34)
  const name = milestone(lines.join('。'))
  if (name && !vagueAction.test(name) && !/^(?:先用|先做|现在|这个|这次|处理|按你)/.test(name)) return concise(name, 34)
  const intent = lines.find(l => !/^(?:有.{1,14}就|等到)/.test(l) && (futureCue.test(l) || technical.test(l)))
  const point = (intent && !vagueAction.test(intent) ? intent : undefined) ||
    lines.find(l => !vagueAction.test(l) && (resultCue.test(l) || problemCue.test(l))) || lines[0]
  if (!point) return
  const compact = point.replace(/^(?:接下来|目前|所以|因此|现在|首先|然后|这次|刚才|刚刚|第一步|我会先|我先|我接下来)[:：，,\s]*/, '')
    .replace(/^(?:(?:.{1,10})?发现了?|我确认了?|已确认|问题在于|根因是|根因|问题)[^：:]{0,20}[：:]/, '')
    .replace(/^我(?:们)?(?:也|还)?用.{4,64}?(验证|检查|确认)了([^，,]{3,24})$/,'$1$2')
  return concise(compact, 30)
}

function workText(w: Work) {
  if (w.changes.length) return w.changes.map(c => c.text).join('；')
  if (w.definitions?.length) return w.definitions.slice(0, 3).map(c => c.text).join('、')
  if (w.edits) return (w.written ? '修改 ' : '补丁涉及 ') + (fileNames(w.files) || w.edits + ' 处')
  if (w.observed.length) return '查阅 ' + fileNames(w.observed)
  if (w.operations?.build) return '构建与打包'
  if (w.operations?.preview) return '查看运行效果'
  if (w.operations?.search || w.operations?.read) return '检索实现与相关资料'
  return '执行记录 · ' + w.activities + ' 次操作'
}

function workName(work: Work[], checks: Verdict[], postFailure: boolean) {
  const files = unique(work.flatMap(w => w.files))
  const change = work.find(w => w.changes.length)?.changes[0] || work.find(w => w.definitions?.length)?.definitions?.[0]
  if (change) return change.text
  if (files.length) {
    if (files.every(f => /\.(s?css|less|sass|styl)$/i.test(f))) return '调整界面样式'
    if (files.every(f => /(?:^|[.\/_-])(?:test[s]?|spec)(?:[.\/_-]|$)/i.test(f))) return '补充测试覆盖'
    if (files.every(f => /\.(md|rst|txt)$/i.test(f))) return '更新说明文档'
    return (postFailure ? '继续修改 ' : '调整 ') + fileNames(files)
  }
  if (checks.length) return checks.some(c => c.type === 'revert') ? '回退变更' :
    checks.some(c => c.type === 'measurement') ? '测量运行效果' : '核验执行结果'
  const read = unique(work.flatMap(w => w.observed))
  if (read.length) return '检查 ' + fileNames(read)
  if (work.some(w => w.operations?.build)) return '构建项目'
  if (work.some(w => w.operations?.preview)) return '检查运行效果'
  return '收集执行证据'
}

// An edit invalidates a previous pass. A failure survives a different passing
// command. Only an identical, known check can close its own failure.
function validation(facts: DirectionFact[], failures: Set<string>) {
  const events: Landmark[] = []
  const attempted = new Set<string>()
  let latest: Landmark | undefined
  for (const fact of facts) {
    if (fact.type === 'work') {
      if (fact.edits && latest?.status === 'passed') latest = undefined
      if (fact.issue) events.push({ kind:'发现', text:'有操作未成功', source:fact.issue, status:'failed' })
      continue
    }
    if (fact.type !== 'check' && fact.type !== 'measurement' && fact.type !== 'revert') continue
    const kind = fact.type === 'check' ? '核验' : fact.type === 'revert' ? '回退' : '测量'
    const isCheck = fact.type === 'check'
    const status = fact.result === 'error' ? 'failed' : fact.result === 'pending' ? 'active' :
      fact.result === 'stopped' ? 'stopped' : fact.result === 'ok' && isCheck ? 'passed' : 'observed'
    const matched = isCheck && fact.key && failures.has(fact.key)
    if (isCheck && fact.result === 'error') {
      failures.add(fact.key || fact.id)
      attempted.add(fact.key || fact.id)
    }
    if (matched && status === 'passed') failures.delete(fact.key!)
    const label = status === 'passed' ? matched ? '同项复验通过' : '检查通过' : status === 'failed' ? kind + '未通过' :
      status === 'active' ? '等待结果' : status === 'stopped' ? '已中断' : kind + (fact.result === 'ok' ? '完成' : '已记录')
    const text = [label, fact.detail || fact.metrics].filter(Boolean).join(' · ')
    const item: Landmark = { kind, text, source: fact, status }
    events.push(item)
    if (isCheck) latest = item
  }
  return { events, latest, outstanding: [...attempted].some(k => failures.has(k)), unresolved:failures.size > 0 }
}

function segment(goal: Direction, methods: Map<string, Solution[]>) {
  const groups: DirectionFact[][] = []
  let current: DirectionFact[] = []
  let hasWork = false, hasMessage = false, failed = false
  const flush = () => {
    if (current.length) groups.push(current)
    current = []
    hasWork = hasMessage = failed = false
  }
  for (const fact of goal.facts) {
    if (fact.type === 'end') { flush(); continue }
    const anchor = fact.type === 'progress' || fact.type === 'plan'
    // A rerun and its intervening edits still serve this milestone. Only a
    // new public direction (or an end event) starts the next one.
    if (anchor && (hasMessage && (hasWork || methods.has(fact.id)) || failed)) flush()
    current.push(fact)
    if (anchor) hasMessage = true
    if (fact.type === 'work' || fact.type === 'check' || fact.type === 'revert') hasWork = true
    if (fact.type === 'check' && fact.result === 'error') failed = true
  }
  flush()
  return groups
}

/** Goal → public milestone → significant change, result or decision.
 * This projection doesn't re-key or overwrite the underlying evidence tree. */
export function executionFor(goal: Direction): Execution {
  const tree = buildSolutions(goal)
  const methods = new Map<string, Solution[]>()
  for (const s of tree.routes) {
    const key = s.origin.source.id
    if (!methods.has(key)) methods.set(key, [])
    methods.get(key)!.push(s)
  }
  const failures = new Set<string>()
  const stages: Stage[] = []
  let count = 0
  for (const facts of segment(goal, methods)) {
    const work = facts.filter((f): f is Work => f.type === 'work')
    const checks = facts.filter((f): f is Verdict => f.type === 'check' || f.type === 'measurement' || f.type === 'revert')
    const statements = facts.filter((f): f is Statement => 'text' in f)
    const named = facts.flatMap(f => methods.get(f.id) || [])
    const first = statements.find(s => s.type === 'progress' || s.type === 'plan')
    const direct = statements.findLast(s => s.type === 'answer')
    const clarification = statements.find(s => s.type === 'request')
    if (!work.length && !checks.length && !first && !direct) continue
    const options = named.filter(s => s.origin.source.id === named[0].origin.source.id && !s.parent && s.origin.basis === 'agent')
    const preferred = options.find(isAdopted) || options[0] || named[0]
    const sameArea = options.every(s=>s.area === preferred.area)
    const changes = work.filter(f => f.edits)
    const files = unique(changes.flatMap(w => w.files))
    const operations = work.reduce((n,w) => n + w.activities, 0) + checks.length
    const priorFailure = failures.size > 0
    const { events, latest, outstanding, unresolved } = validation(facts, failures)
    count += checks.filter(f => f.type === 'check').length
    const sources = new Set(facts.map(f => f.id))
    const publicGoal = first && taskName(first)
    const area = preferred?.area?.trim()
    const target = options.length > 1 && sameArea ? options.length + ' 种做法 · ' + preferred.title :
      preferred?.origin.basis === 'agent' && !vagueAction.test(preferred.title) ? (area && !preferred.title.includes(area) && area.length + preferred.title.length < 26 ?
        area + ' · ' + preferred.title : preferred.title) : publicGoal ||
        (clarification && !clarification.refinement && concise(objective(clarification.text, goal.title),34))
    const title = target || (!operations && direct && taskName(direct)) || workName(work, checks, priorFailure)
    const purpose = preferred?.why ? (preferred.why.basis === 'inferred' ? '推断：' : '') + preferred.why.text :
      first && publicText(first).find(l => problemCue.test(l) || /为了|以便|避免/.test(l))
    const evidence: Landmark[] = []
    const highlights: Landmark[] = []
    const put = (point?: Landmark) => {
      if (point && !highlights.some(p => p.text === point.text)) highlights.push(point)
    }
    for (const s of statements) {
      const text = publicText(s).slice(0, 3).join('。')
      if (text) evidence.push({ kind: s.type === 'answer' ? '结论' : s.type === 'plan' ? '计划' :
        s.type === 'choice' || s.type === 'request' ? '反馈' : '进展', text: brief(text, 290), source: s })
    }
    for (const w of work) {
      const c = w.changes[0] || w.definitions?.[0]
      evidence.push({ kind:w.edits ? '改动' : '进展', text:workText(w), source:c || w })
    }
    evidence.push(...events)
    const delta = changes.find(w => w.changes.length)?.changes[0]
    if (changes.length) {
      const what = delta?.text && delta.text !== title ? delta.text :
        (changes.some(w => w.written) ? '修改 ' : '补丁涉及 ') + (files.length > 2 && target ? files.length + ' 个文件' :
          fileNames(files) || changes.length + ' 处')
      put({ kind:'改动', text:what, source:delta || changes.at(-1)!.lastEdit || changes.at(-1)! })
    }
    const issue = events.findLast(e => e.status === 'failed' && e.kind === '核验' && (!outstanding ||
      failures.has((e.source as Verdict).key || e.source.id))) || events.findLast(e => e.status === 'failed')
    if (issue && issue !== latest && (issue.kind !== '发现' || !latest && !changes.length) &&
        (issue.kind !== '核验' || outstanding)) put(issue)
    if (latest) put(latest)
    const finding = preferred?.finding
    const conclusion = preferred?.decision
    const decision = conclusion?.basis === 'agent' && sources.has(conclusion.source.id) ? conclusion : undefined
    const reported = evidence.findLast(e => e.kind === '结论')
    const detail = statements.flatMap(points).filter(p=>p.kind !== 'plan' && p.kind !== 'progress' && p.kind !== 'trial')
    const noted = detail.find(p=>p.kind==='observation' && quantitative.test(p.text)) ||
      detail.find(p=>p.kind==='principle' || p.kind==='observation' && resultCue.test(p.text))
    const observation: Landmark | undefined = noted && { kind:'发现', text:noted.text, source:noted.source }
    const result = decision ? { kind:'结论' as const, text:decision.text, source:decision.source } :
      finding && finding.basis === 'agent' && sources.has(finding.source.id) ?
        { kind:'发现' as const, text:finding.text, source:finding.source } : observation || reported
    if (result && result.text !== title && highlights.length < 3) put(result)
    if (result && observation && result.text !== observation.text && highlights.length < 3 &&
      quantitative.test(observation.text)) put(observation)
    if (!highlights.length && events.length) put(events.at(-1))
    if (!highlights.length && work.some(w => w.observed.length)) {
      const w = work.find(w => w.observed.length)!
      if (workText(w) !== title) put({ kind:'进展', text:workText(w), source:w })
    }
    const status: NodeStatus = latest?.status === 'failed' || issue?.kind === '核验' && outstanding ? 'failed' :
      latest?.status === 'active' || work.some(w => w.pending) ? 'active' :
      latest?.status === 'passed' && !unresolved ? 'passed' : latest?.status === 'stopped' ? 'stopped' :
      !operations && first && !direct && !decision && (first.type === 'plan' || futureCue.test(first.text)) ? 'proposal' : 'observed'
    const label = status === 'failed' ? '检查未通过' : status === 'passed' ? latest!.text.split(' · ')[0] :
      status === 'active' ? '等待结果' : status === 'stopped' ? '已中断' : unresolved ? '仍有未通过项' :
      decision && preferred ? stateLabel[preferred.state] : reported ? '已回复' : status === 'proposal' ? '已提出' :
      changes.length ? changes.some(w => w.written) ? '已修改' : '有补丁' : issue ? '有操作异常' : '已记录'
    const summary = outstanding ? issue!.text : unresolved && latest?.status==='passed' ? '本次检查通过，之前的失败项还没有同项通过记录' : result?.text || latest?.text ||
      highlights.find(e => e.kind === '改动')?.text || evidence.find(e => e.kind === '进展' || e.kind === '计划')?.text ||
      highlights.at(-1)?.text || label
    stages.push({ id: 'stage/' + facts[0].id, title, purpose, status, label, summary, files, operations, highlights,
      evidence: evidence.sort((a,b) => (a.source.time ?? 0) - (b.source.time ?? 0)) })
  }
  return { goal, stages, files: new Set(stages.flatMap(s => s.files)).size, checks: count,
    operations: stages.reduce((n,s) => n + s.operations, 0), summary: stages.at(-1)?.summary }
}
