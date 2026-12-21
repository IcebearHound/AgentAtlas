import type { Direction, DirectionMap } from './directions.ts'
import type { Reference, Verdict, Work } from './directionFacts.ts'
import { numberLabel } from './insights.ts'
import { delivery, hypothetical, quantitative, statements, underway, type Point } from './narrative.ts'
import { brief } from './types.ts'
import { concise, vagueAction } from './directionText.ts'

interface Detail { text: string; source: Reference }
export interface Progress {
  goal: string
  title: string
  time?: number
  activity?: Detail
  planned?: boolean
  impact?: Detail
  next?: Detail
  state: string
  tone: 'blue' | 'green' | 'amber' | 'red' | 'gray'
  /** A result before the latest change, never a result of a different goal. */
  previous?: Detail
  baseline?: Reference
  edit?: Reference
  editedFiles?: number
  check?: Verdict
  /** Supporting results must belong to the same revision as the headline. */
  checks?: Detail[]
  retried?: Reference
}
const evidence = /(?:实测|测试(?:通过|失败|发现)|验证(?:了|通过)|已(?:经)?(?:验证|确认|通过|测得|修复|解决|完成|生成|支持|上线|部署|发布|安装|推送|实现)|识别出|复跑|可以正常|现在能|不能|未达标|结果[：:]|发现了|根因|原因是|瓶颈|导致|从.{0,34}(?:降|升|增|减|缩短|变|提升)[至到]|(?:提升|减少|降低|下降|缩短|提高)了?\s*\d|\b(?:verified|observed|reduced|measured|solved|implemented|tested|shipped|deployed|passed|fixed|improved|increased|decreased|failed|timed out|from .{1,18} to \d+)\b)/i
const delta = /(?:从|由|原(?:来|先)?|from).{0,35}\d[\d.,]*.{0,28}(?:到|至|→|降|升|变成|\bto\b).{0,9}\d|\d[\d.]*\s*(?:ms|s|%|个|条)?\s*(?:→|->)\s*\d|(?:降低|缩短|减少|节约|提高|加速|提升|下降|增长|节省|降低了|reduced by|faster by)\s*了?\d+(?:\.\d+)?[%倍]/i
const action = /(?:改(?:为|成|用|了)|(?:加|补|新增|增加|实现|接入|引入|做|集成|移除|修复|替换)了|我(?:们)?(?:会|将|正在|先|已经|打算|在|把|用)|现在(?:能|可以)|^(?:先|尝试|比较|采用|最终|优先|已|把|将|通过|接下来|改|从|选择|用)|(?:已(?:经)?(?:改用|切换|支持|加入|完成|安装|上线|替换|增加|移除|修复))|\b(?:added|implemented|changed|using|adopted|chose|switched|deployed|trying|tried|built|replaced|updated)\b)/i
const planIntro = /^(?:目前|现在|接下来|下一步|这次|因此|所以)?[，, ]*我(?:们)?(?:也|还|正在|打算|将|会|先|在)?/
const measurement = /(?:\b(?:p(?:50|90|95|99)|latency|duration|throughput|recall|accuracy|precision|time)\b|耗时|延迟|准确率|成功率|命中率|吞吐量|内存|用时|加载|首屏|时间|实测|通过|失败).{0,24}\d+(?:[.]\d+)?\s*(?:ms\b|s\b|[KMGT]i?B\b|%|倍|毫秒|秒|分钟|项|个|次|条|fps\b|qps\b|tests?\b|requests?\b)/i
const benefit = /(?:不再需要|不再出现|不必|无需|现在(?:能|可)|可以直接|已经能|现在会|可以正常|没有再|恢复正常|不再|避免了|省去|解决了|\b(?:no longer|now (?:works|supports?|allows?|can)|without needing|eliminated|no need to)\b)/i
const verification = /(?:已(?:经)?通过.{0,18}(?:测试|验证|验收|检查)|(?:测试|验证|验收|检查|复测|回归|复验)(?:均|全部|已|都|重新|顺利|已经|现已|再次确认){0,3}通过|(?:验证|确认)(?:了|过).{0,22}(?:正常|生效|成功|无误)|\b(?:all tests passed|verified (?:on|using|that|with)|tested (?:it )?(?:on|with))\b)/i
const quantified = (text: string) => delta.test(text) || measurement.test(text) ||
  quantitative.test(text) && /(?:实测|验证|回放|通过|归[入到]|测试|结果|识别|合并|原来|现在|最多|只有|降到|新增|处理|保留|消除|减少|\d+\s*个)/.test(text)
const keyOutcome = (text: string) => quantified(text) || benefit.test(text) || evidence.test(text) || verification.test(text)

// “已改为增量读取，启动从 8 秒降到 2 秒” is one citation with two
// distinct jobs in the UI. Keep both parts and link them to the same event.
function splitEffect(text: string) {
  const parts = text.split(/，|,(?!\d{3}\b)/)
  const index = parts.findIndex((p,i) => i > 0 && (keyOutcome(p) || /(?:通过|失败|修好|降为|降至|下降|提升|减少|节省|缩短)/.test(p)))
  if (index < 1) return
  const left = parts.slice(0,index).join('，').trim(), right = parts.slice(index).join('，').trim()
  if (left.length < 4 || right.length < 4 || !action.test(left) || quantified(left)) return
  return [left, right]
}
function point(p: Point): Detail {
  const text = (p.topic ? p.topic + '：' : '') + p.text
  return { source:p.source,text:brief(text,122) }
}

function compare(goal: Direction, recent: Verdict) {
  if (!recent.key || !recent.readings?.length) return
  // Same recorded invocation, working directory, named metric and unit. Do
  // not equate two benchmarks merely because they both report a P95.
  for (const f of goal.facts) {
    if (f === recent) break
    if (f.type !== recent.type || !('readings' in f) || f.key !== recent.key || !f.readings?.length ||
        f.result === 'error' || f.result === 'stopped' || f.result === 'pending') continue
    const items: string[] = []
    for (const reading of recent.readings) {
      const before = f.readings.find(r => r.label === reading.label && r.unit === reading.unit)
      if (!before) continue
      const start = numberLabel(before.value,before.unit), end = numberLabel(reading.value,reading.unit)
      items.push(reading.label + ' ' + (start === end ? end + '（持平）' : start + ' → ' + end))
    }
    if (items.length) return { baseline:f, text:items.slice(0,2).join(' · ') }
  }
}

function recent(goal: Direction): Progress {
  const map: Progress = { goal:goal.id,title:goal.title,state:'待开始',tone:'gray' }
  let lastEdit: Work | undefined, lastRevert: Verdict | undefined
  let lastCheck: Verdict | undefined, measured: Verdict | undefined
  let active: Point | undefined, claimed: Point | undefined, issue: Point | undefined
  let verified: Point | undefined
  let recovery: Verdict | undefined, operations = 0
  let prior: Detail | undefined, lastSignal: Reference | undefined
  const files = new Set<string>()
  const failed = new Map<string,Verdict>()
  const passed = new Map<string,Verdict>()
  for (const f of goal.facts) {
    if (f.type === 'request' && !f.refinement) {
      active = undefined
      issue = undefined
      continue
    }
    if (f.type === 'work') {
      operations += f.activities
      if (f.edits) {
        if (measured?.metrics) prior = { source:measured,text:measured.metrics }
        else if (claimed && quantified(claimed.text)) prior = point(claimed)
        f.files.forEach(file=>files.add(file))
        lastEdit = f
        lastSignal = f.lastEdit || f
        lastRevert = lastCheck = measured = undefined
        claimed = verified = undefined
        recovery = undefined
        passed.clear()
      }
    } else if (f.type === 'revert' && f.result === 'ok') {
      lastRevert = f
      lastSignal = f
      active = prior = undefined
      files.clear()
      lastEdit = claimed = verified = lastCheck = measured = undefined
      recovery = undefined
      passed.clear()
    } else if (f.type === 'check' || f.type === 'measurement') {
      lastSignal = f
      if (f.metrics) measured = f
      if (f.type === 'check') {
        if (f.result === 'error') failed.set(f.key || f.id,f)
        recovery = f.result === 'ok' && f.key ? failed.get(f.key) : undefined
        if (recovery) failed.delete(f.key!)
        // A quick smoke check may also be called "test". It only replaces a
        // result for the same invocation, never one for a different suite.
        const key = f.key || f.id
        passed.delete(key)
        if (f.result === 'ok') passed.set(key,f)
        lastCheck = f
      }
    } else if (f.type === 'progress' || f.type === 'answer' || f.type === 'plan') {
      const lines = statements(f).filter(l=>!hypothetical.test(l.text))
      if (lines.length) lastSignal = f
      const task = lines.find(l => l.kind === 'decision') ||
        lines.find(l => l.kind === 'observation' && delivery.test(l.text)) ||
        lines.find(l => l.topic && action.test(l.topic) && l.kind !== 'open') ||
        lines.find(l => !['open','constraint','plan'].includes(l.kind) && action.test(l.text) && !quantified(l.text)) ||
        lines.find(l => l.kind !== 'open' && l.kind !== 'constraint' && l.kind !== 'plan' && action.test(l.text)) ||
        lines.find(l => l.kind === 'trial' || l.kind === 'plan' && !/^(?:预计|预期|目标是|有望|预计能)/.test(l.text))
      if (task) {
        const problem = vagueAction.test(task.text) && lines.find(p=>p !== task && (p.kind === 'constraint' || /(?:问题|没有|导致|原因|失败|出错)/.test(p.text)) && p.text.length>10)
        active = problem ? { ...problem,topic:problem.topic || '发现' } : task
      }
      const actual = lines.filter(p => !['plan','trial','open','progress'].includes(p.kind) &&
        (keyOutcome(p.text) || f.type === 'answer' && p.kind === 'observation'))
      const result = actual.find(p => delta.test(p.text)) ||
        actual.find(p => quantified(p.text)) || actual.find(p=>p !== task && keyOutcome(p.text)) || actual[0]
      const checked = actual.find(p=>verification.test(p.text) && !/(?:未通过|没通过|失败|未验证|没有验证|不代表|不能|不能算|不等于|没有通过)/.test(p.text))
      if (checked) verified = checked
      if (result) claimed = result
      const gap = lines.find(l => l.kind === 'open')
      if (gap || f.type === 'answer' || result) issue = gap
    }
  }
  const edit = lastEdit?.lastEdit || lastEdit || lastRevert
  const failure = [...failed.values()].at(-1)
  map.edit = edit
  map.editedFiles = files.size || undefined
  if (active) {
    const summary = underway.test(active.text) ? active.text.replace(/^我(?:们)?/,'') :
      active.text.replace(planIntro,'').replace(/^(?:已经|接下来|下一步)[：:，,\s]*/,'')
    map.activity = { source:active.source, text:concise((active.topic ? active.topic + ' · ' : '') + summary, 83) }
    map.planned = active.kind === 'plan'
  } else if (edit) {
    const change = lastEdit?.changes.findLast(c=>c.id===edit.id)
    map.activity = change ? {text:change.text,source:change} :
      { text:lastRevert ? '已回退变更' : (lastEdit?.written ? '已修改' : '补丁涉及') +
        (lastEdit?.files.length ? ' ' + lastEdit.files.length + ' 个文件' : '相关实现'), source:edit }
  }
  if (issue) map.next = point(issue)
  const status = (state: string,tone: Progress['tone']) => { map.state = state; map.tone = tone }
  const error = failure && (!edit || (failure.order || 0) > (lastEdit?.order ?? lastRevert?.order ?? 0))
  const changed = !!edit && !lastCheck && !measured
  if (error) {
    status('检查未通过','red')
    map.check = failure
    map.impact = {source:failure,text:failure.detail || checkKind(failure) + '未通过，暂无失败详情'}
  } else if (lastCheck?.result === 'stopped' || goal.ended?.result === 'stopped') {
    status('已中断','amber')
    map.check = lastCheck
  } else if (lastCheck?.result === 'pending') {
    status('正在检查','blue')
    map.check = lastCheck
  } else if (measured?.result === 'error') {
    status('测量未通过','red')
    map.check = measured
    map.impact = {source:measured,text:measured.detail || '测量没有正常完成'}
  } else if (lastCheck?.result === 'ok') {
    status(failure ? '另有检查未通过' : recovery ? '同项复验通过' : '检查通过',failure ? 'amber' : 'green')
    map.check = lastCheck
    map.retried = recovery
  } else if (measured) status('有实测','blue')
  else if (verified && !failure) status('Agent 报告通过','blue')
  else if (changed) status(lastRevert ? '回退待验证' : '改后待验证','amber')
  else if (map.next) status('待确认','amber')
  else if (claimed) status('有公开结果','blue')
  else if (operations || active || lastSignal) status(goal.ended ? '已记录' : '进行中','blue')

  if (!map.impact) {
    const pair = measured && compare(goal,measured)
    if (pair) {
      map.baseline = pair.baseline
      map.impact = {source:measured!,text:pair.text}
    } else if (claimed && (quantified(claimed.text) || !measured)) {
      map.impact = point(claimed)
    } else if (measured?.metrics) map.impact = {text:measured.metrics,source:measured}
    if (!map.next && failure) map.next = {source:failure,text:failed.size+' 项失败检查还没有同项通过记录'}
  }
  if (active && active === claimed && map.impact?.source === active.source) {
    const split = splitEffect(active.text)
    if (split) {
      map.activity = {source:active.source,text:concise((active.topic ? active.topic + ' · ' : '') + split[0],83)}
      map.impact = {source:active.source,text:brief(split[1],122)}
    } else if (quantified(active.text) || benefit.test(active.text) || verification.test(active.text)) map.activity = undefined
    else map.impact = undefined
  }
  if (!map.impact && lastCheck?.result === 'ok' && map.state !== '已中断') {
    map.impact = {source:lastCheck,text:checkSummary(lastCheck)}
  }
  if (map.tone === 'green') {
    const supporting = [...passed.values()].filter(f => !f.metrics).map(source=>({source,text:checkSummary(source)}))
    // Keep measured outcomes in front. A later build should not bury the
    // counts from two suites, and reruns of a suite are never added together.
    const counted = supporting.filter(s => /\d+\s*项/.test(s.text))
    const compact = new Map<string, Detail>()
    for (const item of counted.length ? counted : supporting) {
      const kind = checkKind(item.source)
      compact.delete(kind)
      if (item.source !== map.impact?.source) compact.set(kind,item)
    }
    if (compact.size) map.checks = [...compact.values()].slice(-2)
  }
  if (!map.impact && !map.next && prior) map.previous = prior
  if (map.previous && map.activity && map.previous.text.includes(map.activity.text)) {
    const split = splitEffect(map.previous.text)
    if (split) {
      map.activity = {source:map.activity.source,text:concise(split[0],83)}
      map.previous = {source:map.previous.source,text:brief(split[1],122)}
    } else map.activity = undefined
  }
  if (!map.activity && goal.request) map.activity = {text:goal.title,source:goal.request}
  map.time = lastSignal?.time ?? goal.request?.time
  return map
}

export function progressFor(map: DirectionMap) {
  return map.current && recent(map.current)
}

function checkKind(check: Verdict) {
  const target = check.label
  return /playwright|e2e/i.test(target) ? '端到端测试' :
    /(?:\btsc\b|typecheck|静态检查|lint|run check\b)/i.test(target) ? '静态检查' :
    /(?:build|构建)/i.test(target) ? '构建' : /test|测试/i.test(target) ? '测试' : '检查'
}

/** Keep shell syntax out of the first screen. The source still contains the
 * precise runner, flags, project directory and any test-runner diagnostics. */
export function checkSummary(check: Verdict) {
  const detail = check.detail || ''
  const passed = detail.match(/\bpass(?:ed)?\s*:?\s*(\d+)\b/i)?.[1] || detail.match(/\b(\d+)\s+(?:tests?\s+|checks? )?passed\b/i)?.[1]
  const failed = detail.match(/\bfail(?:ed)?\s*:?\s*(\d+)\b/i)?.[1] || detail.match(/\b(\d+)\s+(?:tests?\s+)?failed\b/i)?.[1]
  const skipped = detail.match(/\b(\d+)\s+(?:tests?\s+)?skipped\b/i)?.[1]
  const kind = checkKind(check)
  if (passed || Number(failed) || Number(skipped)) {
    const counts = [passed && passed+' 项通过', Number(failed) ? failed+' 项失败' : '', Number(skipped) ? skipped+' 项跳过' : '']
    return kind + ' · ' + counts.filter(Boolean).join('，')
  }
  return detail || kind + '正常结束'
}
