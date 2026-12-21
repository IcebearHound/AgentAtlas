import type { Direction } from './directions.ts'
import type { Statement, Verdict } from './directionFacts.ts'
import { anchors, answerLines, concise, futureCue, sentences } from './directionText.ts'
import { conditional, emptyField, motive, observed, problem, proposed, publicLines } from './solutionText.ts'
import type { Proof, Solution } from './solutions.ts'
import { brief } from './types.ts'

export interface EvidenceLine { label: string; proof: Proof }

export function suiteCheck(check:Pick<Verdict,'label'|'key'>) {
  // Display labels omit arguments. The exact retry key still distinguishes
  // "npm test -- startup" from a project-wide "npm test".
  const command = check.key?.includes('\0') ? check.key.split('\0').at(-1)! : check.label
  return /\b(?:(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(?:verify|build|lint|check|test(?::(?:e2e|extension|portable|codex))?)|(?:npx\s+)?playwright test)(?=\s*(?:$|[;>&|]))/i.test(command)
}

// Publishing a build or passing a gate is evidence about that build. It is
// not the observed benefit of each individual technique.
export function supportingOnly(text: string) {
  const t = text.trim()
  if (emptyField(t) || t === '待验证') return true
  if (/^(?:[✓✔✖×☑]|pass(?:ed)?\s*\d+|fail\s*\d+|\d+ (?:passed|failed)|(?:npm|npx|git|pnpm|yarn|node|python)\s|(?:[A-Z]:\\|\/(?:home|tmp)\/)|建议首次|建议先|请(?:先|点|在|打|按|关)|安装包[：:])/i.test(t)) return true
  if (/把.{0,25}(?:测试|检查|用例)通过|不代表|不能证明|分开判断/.test(t)) return false
  if (/(?:\d+(?:\.\d+)?\s*(?:ms\b|s\b|秒|%|倍|[KMG]B\b|个节点|条路线)|不再|无需|解决了|修复了|恢复正常|现在(?:能|可以)|从.{1,22}\d+.{0,15}(?:到|为|至)\s*\d+)/i.test(t)) return false
  return /(?:已(?:经)?(?:安装|装到|发布|推送|打包|上传|注册到|更新到)|已(?:经)?通过.{0,36}(?:测试|检查|验证|验收)|\d+\s*(?:项|个|组|条)?\s*(?:测试|用例|断言|检查|核心测试|端到端|通过|tests? (?:passed|succeeded))|(?:测试|用例|构建|打包|检查)(?:全部|均|已|都)?通过|^(?:v?\d+\.\d+[\d.]*|[0-9a-f]{7,40})$|\b(?:all tests passed|tests? passing|installed|published|pushed to)\b)/i.test(t)
}

const issue = /丢了|丢掉|缺乏|缺少|漏掉|漏了|没有|只看|误判|误导|混淆|混在|不清|不准|不见|不对|不够|很慢|偏高|未能|会导致|影响|麻烦|太碎|压在|割裂|重叠|遮挡|耗时|瓶颈|报错|滞后|inconsistent|missing|slow|broken|wrong|bug\b/i
const effect = /不再|不会再|无需|不需要|不必|减少了|解决了|修复了|恢复正常|可以(?:给|从|在|按|直接|同时|并排|正常|独立|只|查看|看到|找到)|能够|现在(?:能|可|会|只|已)|只读(?:取)?|只处理|原文都|归到|下降了|降低了|提升了|改进了|缩短了|避免了|剩下|原来|节省了|已(?:经)?(?:能|支持|恢复|验证|确认|修复|解决)|变成了|使得|从.{1,32}(?:降|升|减|缩|增|提|变|到|至)|\b(?:no longer|now (?:works|can|shows|uses)|reduced|restored|fewer|prevented|fixed|dropped from|recovered|unchanged)\b/i
const namedResult = /(?:实测|复测|测得|复跑|结果|确认|验证|发现|仍然?|现在|目前|依然|依旧|回放|采用后|启用后|之后|无法|成功|失败|不再|降低|恢复|减少|缩短|提高|提升|导致|下降|换成后|after|observed|measured|now|dropped|led to|resulted in)/i
const planned = /^(?:(?:这次|目前|之后|同时|接下来|这一步|随后|现在)?我(?:们)?(?:会|将|正在|准备|打算|先)|将会|接下来|希望|预计|准备|只要|后续|预期|计划)|\b(?:expected to|would|should|will|to be tested)\b/i
const noise = /^(?:安装|版本|这次|这个|我们|当前|开发|技术|选择|方案|方法|使用|采用|尝试|操作|验证|实际|结果|支持|已经|可以|实现|增加|改为|改成|增加|目标|显示|问题|记录|任务|功能|其他|避免|查看|执行|之前|默认|测试|现在|没有|分支|数据|内容|添加|更新|切换|处理|调用|工具|生成|用于|the|for|from|with|use|used|this|that|test|tests|into|after|using|have|were|now)$/i
function keywords(text: string) { return [...anchors(text)].filter(w => !noise.test(w)) }
function overlap(text: string, words: string[]) {
  const lower = text.toLowerCase()
  return words.reduce((score,word) => score + Number(lower.includes(word)),0)
}
function excerpt(source: Statement, text: string): Proof {
  return {source, text:brief(text,216), basis:source.type === 'request' ? 'user' : 'agent'}
}
function best(lines: string[], words: string[]) {
  return lines.map(text => ({text, score:overlap(text,words)})).sort((a,b) => b.score - a.score)[0]
}
// A heading like "失败复盘：..." and a promise to fix something are
// not evidence that the immediately following technique was failing.
function reportedIssue(text:string) {
  if (conditional.test(text) || planned.test(text) || supportingOnly(text) ||
      /^(?:现在)?我(?:们)?(?:正在|在|会|打算)|仍按|仍然?(?:能|会|可)|没有(?:再)?(?:使用|出现|发现|产生|空(?:白|树)|丢失|失败|报错|错误|异常|重复|遗漏|超时|冲突)|可以同时|尚未尝试/.test(text)) return false
  if (/^[^，。,:：]{2,14}[:：]/.test(text) && !/^(?:瓶颈|问题|限制|原[因来]|根因|缺点|背景|故障|原方案|失败原因|实际发现|issue|problem|limitation)[:：]/i.test(text)) return false
  const body = text.replace(/^[^，。,:：]{2,14}[:：]/,'')
  return issue.test(body) || problem.test(body)
}
function laterObservation(text:string) {
  if (futureCue.test(text) || proposed.test(text) || planned.test(text) || supportingOnly(text) || conditional.test(text)) return false
  return observed.test(text) || (namedResult.test(text) || /已(?:经)?(?:能|支持|实现|解决|恢复)/.test(text)) &&
    (effect.test(text) || problem.test(text) || /验证了.{1,20}[：:]能|识别出.{0,20}\d/.test(text))
}
// A later check can explicitly report that a previously described symptom
// has disappeared or persists without repeating the name of the method. Keep
// that a follow-up observation, not proof of causation or of adoption.
const rechecked = /(?:已(?:经)?(?:消失|解决|修复|排除|恢复|不再)|不再出现|没有再出现|依然存在|仍然存在|仍在复现|仍会复现|仍然会|问题消失|\b(?:no longer occurs|still occurs|has disappeared|is now fixed|still persists)\b)/i
function revisit(node:Solution, peers:Solution[], checks:Proof[]) {
  if (!checks.length) return
  const problem = node.why || (node.context?.label === '问题' || node.context?.label === '用户反馈' ? node.context.proof : undefined)
  if (!problem) return
  const terms = keywords(problem.text).filter(term => !/^(?:没有|之前|时候|一直|这个|那个|所有|同一|现在|系统|无法|失败|已经|目前|导致|这里|会有|一次|多个|两个|一个|不能|可能|它们|还是|版本|可以)$/.test(term) &&
    !peers.some(r=>r!==node && [r.title,r.why?.text,r.context?.proof.text].some(t=>t?.includes(term))))
  if (terms.length < 2) return
  const proof = checks.findLast(p => (p.source.order ?? 0) > (node.origin.source.order ?? 0) &&
    overlap(p.text,terms) >= 2 && !peers.some(r=>r!==node && p.text.includes(r.title)))
  if (proof) return {label:'问题回访',proof}
}
export function goalContext(source:Statement, text:string):EvidenceLine {
  const complaint = !/^(?:修复|解决|避免|优化|改进|请|我想|想要|支持|希望|让|需要|防止|fix|avoid|prevent|support|improve)/i.test(text) &&
    (issue.test(text) || /大量空|很多空|空白|摸不着|看不懂|错误|异常|卡顿|报错|未生效|太慢|出错|无法|不能|失败|too many empty|missing|doesn't work|broken|crashes/i.test(text))
  return {label:complaint ? '用户反馈' : '任务目标',proof:excerpt(source,concise(text,90))}
}
function target(task: Direction, words: string[]) {
  if (!task.request) return
  const goals = sentences(task.request.text).flatMap(t => t.split(/[，,]/)).filter(l => l.length >= 4 && l.length < 130)
  const match = best(goals, words)
  const text = match?.score && !/^(?:我让你|请你|我想要|我之前|这次是)|的时候$/.test(match.text) ? match.text : task.title
  if (text) return goalContext(task.request, text)
}

export function whyLine(node: Solution): EvidenceLine | undefined {
  const p = node.why
  return p ? {label:p.basis === 'inferred' ? '推断依据' : p.basis === 'user' ? '用户反馈' : '为什么试',proof:p} : node.context
}

export function resultLine(node: Solution): EvidenceLine | undefined {
  const p = node.finding
  if (p && !supportingOnly(p.text) && !(node.state === 'retest' && p.basis === 'record')) {
    const label = p.basis === 'record' ? (node.state === 'failed' ? '检查发现' : '实测结果') :
      p.basis === 'user' ? '用户确认' : '实际发现'
    return {label,proof:p}
  }
  return node.effect
}

// Attach missing context on the *same* task only. A specific request can
// explain the target, not the agent's private motive. An expected benefit
// remains an expectation even if a later, unrelated build succeeds.
export function enrichSolutions(task: Direction, routes: Solution[]) {
  if (!routes.length) return
  const messages = task.facts.filter((f): f is Statement => f.type === 'progress' || f.type === 'answer')
  const facts = messages.map((source,index) => ({ source, index, content:publicLines(source.text), lines:sentences(answerLines(source.text).join('\n')).filter(t =>
    !conditional.test(t) && !/^(?:图例|[^\p{L}\p{N}]*[🔴🟠🟢⚪●✓✗]|怎样|如何|是否)/u.test(t) && !supportingOnly(t)) }))
  const byId = new Map(facts.map(f => [f.source.id, f]))
  const checks = facts.flatMap(({source,lines}) => lines
    .map(l=>l.split(/[，,]\s*(?:还|另|并且|同时|但|不过)/)[0])
    .filter(l=>rechecked.test(l) && !futureCue.test(l) && !planned.test(l))
    .map(l=>excerpt(source,l)))
  const names = new Map<string,number>()
  for (const r of routes) names.set(r.title, (names.get(r.title) || 0)+1)
  const methods = new Map(routes.map(r => [r.id, r]))
  for (const node of routes) {
    if (node.origin.basis === 'example') continue
    const name = node.title
    const words = keywords((node.area || '') + ' ' + name)
    const fact = byId.get(node.origin.source.id)
    const source = fact?.source
    const parent = node.parent ? methods.get(node.parent) : undefined
    const content = fact?.content || []
    const exact = content.indexOf(node.origin.text)
    const start = exact >= 0 ? exact : content.findIndex(l => l.includes(name))
    const before = start >= 0 ? content.slice(Math.max(0,start-2),start) : []
    const nearby = before.findLast(reportedIssue)
    if (!node.why && !node.context) {
      // For an actual refinement, the parent failure is stronger context
      // than a second copy of the overall user request.
      if (parent && parent.origin.source.id === node.origin.source.id && parent.origin.text === node.origin.text && (parent.why || parent.context)) {
        node.context = {label:'上游目标', proof:parent.why || parent.context!.proof}
      } else if (nearby && source && nearby.length > 4) node.context = {label:'问题',proof:excerpt(source,nearby)}
      else if (node.origin.basis === 'agent') {
        const prior = fact && facts[fact.index-1]
        const relevant = prior && best(prior.lines.filter(reportedIssue), words)
        if (prior && relevant && relevant.score)
          node.context = {label:'问题',proof:excerpt(prior.source,relevant.text)}
      }
      node.context ??= target(task,words)
    }
    if (node.finding && supportingOnly(node.finding.text)) {
      if (!node.evidence.includes(node.finding)) node.evidence.push(node.finding)
      node.finding = undefined
    }
    if (!fact || !source || node.state === 'unselected') continue
    // A bare “实测 …” in a later multi-topic message can be nearer in
    // the text than the sentence naming the method. Prefer a named result
    // from that very message, preserving the other line as evidence.
    const previous = node.finding
    if (previous && (previous.basis !== 'agent' || previous.source.id === source.id ||
        previous.text.toLowerCase().includes(name.toLowerCase()) ||
        !node.evidence.some(e=>e.source.id===previous.source.id))) continue

    // Recover a delayed named measurement even after another approach was
    // discussed. Ambiguous shared names and multi-method sentences are skipped.
    const unique = names.get(name) === 1 && name.length >= 2
    if (unique && node.state !== 'retest') {
      const lower = name.toLowerCase()
      for (let i=facts.length-1; !previous && i>fact.index; i--) {
        const later = facts[i]
        const text = later.lines.findLast(l => l.toLowerCase().includes(lower) && laterObservation(l) &&
          !routes.some(other => other !== node && !name.includes(other.title) && l.toLowerCase().includes(other.title.toLowerCase())))
        if (text) { node.finding = excerpt(later.source,text); break }
      }
      // Some follow-ups use a shorter name ("本地全文索引" → "全文索引").
      // Accept it only on the method's own timeline and with a unique anchor.
      // Judge ambiguity at the observation, not at the end of the log. A
      // later variant must not disown an earlier result or replace it with
      // a sentence matching a generic word in a heading such as "识别".
      const anchors = keywords(name).filter(word =>
        !/^(?:对话|当前|本机|本地|页面|内容|记录|这条|情况|默认|已经|目前|视图|这次|功能|工作|显示|文件|目录|直接|上下|问题|确认|方案|用户|界面|代码|识别|效果|方法|同一|判断|加入|改动|项目|现在|能够)$/.test(word))
      const related = node.evidence.findLast(p => {
        const at = p.source.order ?? -1
        if (p.basis !== 'agent' || at <= (source.order ?? 0) || !laterObservation(p.text) ||
            previous && p.source.id !== previous.source.id) return false
        const others = routes.filter(r=>r !== node && (r.origin.source.order ?? 0) <= at)
        const line = p.text.toLowerCase()
        if (others.some(r=>line.includes(r.title.toLowerCase()))) return false
        const shared = anchors.filter(word => line.includes(word) && !previous?.text.toLowerCase().includes(word) &&
          !others.some(r=>r.title.toLowerCase().includes(word)))
        return shared.length >= 2 || shared.some(word=>word.length >= 3 || line.startsWith(word))
      })
      if (related && previous) {
        node.evidence = node.evidence.map(e=>e===related ? previous : e)
        node.finding = related
      } else node.finding ??= related
      if (node.finding) {
        if (node.state === 'planned') node.state = 'tried'
        continue
      }
    }
    if (node.finding) continue
    if (node.state !== 'retest') node.effect = revisit(node,routes,checks)
    if (node.effect || start < 0) continue
    const line = content[start]
    const materials = line.match(/^(?:再|先|并)?从(.{2,42}?)(?:中|里)?(?:补齐|补全|恢复|提取|还原|重建)/)?.[1]
    if (materials && !node.why && node.context?.label === '任务目标')
      node.context = {label:'取证范围',proof:excerpt(source,materials)}
    // Titles omit quotes and punctuation. Locate the end of the actual
    // title in the original before extracting its stated effect.
    const title = name.replace(/[「」“”"']/g,'')
    const bare = line.replace(/[「」“”"']/g,'')
    const at = bare.indexOf(title)
    const tail = at < 0 ? '' : bare.slice(at+title.length).replace(/^[\s）)，,:：]+/,'').trim()
    const addressed = (text: string) => routes.some(r => r !== node && r.origin.source.id === source.id &&
      (text === r.origin.text || text.includes(r.title)))
    for (const next of [tail,content[start+1]]) {
      if (!next || next.length < 4 || addressed(next) || conditional.test(next) || motive.test(next) || supportingOnly(next)) continue
      const verified = /^(?:已(?:经)?验证|复测(?:后|确认)|实测)/.test(line) && /不会|没有再|不会再|不受|已能|不影响|仍可|保持|可正常|未再/.test(next)
      if (!verified && !effect.test(next) && !observed.test(next) &&
          !/^(?:从.{1,25}后|点击|点开|打开|返回|保留|优先展示|先看|让|默认|只(?:用|读|在|有)|技术词|标出|按.{2,12}(?:区分|组织|划分)|不上传|不执行|并标明|直接|区分|读写)/.test(next)) continue
      // A new paragraph may be reporting the outcome of a different issue.
      // Adjacency in the stripped sentence list is not evidence of a link.
      if (next !== tail && /\n\s*\n/.test(source.text) && !source.text.split(/\n\s*\n/).some(part => {
        const pieces = publicLines(part)
        return pieces.includes(line) && pieces.includes(next)
      })) continue
      const pending = node.state === 'planned' || planned.test(line) || planned.test(next) || /(?:也会|将会|会移到|会改成|会恢复|会合并)/.test(line) ||
        proposed.test(next) && !/时[，,]/.test(next)
      const proof = excerpt(source,next)
      if (!pending && !/对比|展示|标出|区分|看看|预期|未测试|未验证/.test(next) &&
          (verified || observed.test(next) || /(?:已(?:经)?|不再|现在|复测|恢复正常)/.test(next))) node.finding = proof
      else node.effect = {label:pending ? '预期' : '作用',proof}
      break
    }
    if (!node.effect && !node.finding && node.state === 'confirmed' && !supportingOnly(line) &&
        (effect.test(line) || /(?:实现|接通|启用|引入|已经|现已|改为|改用|切换|限制|接入|支持|迁移)/.test(line)) &&
        !/^(?:最终|已采用|选择了|决定用)/.test(line)) node.effect = {label:'已实现',proof:excerpt(source,line)}
  }
}
