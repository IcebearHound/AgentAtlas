import type { Statement } from './directionFacts.ts'
import { anchors, answerLines, futureCue, promiseCue, rejectCue, remaining, resultCue, sentences } from './directionText.ts'
import { comparisons, conditional, problem, proposed, resolution } from './solutionText.ts'
import { brief } from './types.ts'

/** Extractive summaries shared by the knowledge and message views. A tool
 * result is not prose and a request is not something the agent has learned. */
export type Signal = 'principle' | 'decision' | 'observation' | 'constraint' | 'open' | 'trial' | 'plan' | 'progress'
export interface Point {
  kind: Signal
  text: string
  topic?: string
  rank: number
  source: Statement
}
const boilerplate = /^(?:请(?:点|打|关|在|先|重|把|按|用|从|到|看|选择|确认)|使用方式|现在的效果|下一步操作|点击|启动方式|下载|安装包[：:]|打开方式|关闭旧|重新打开|第[一二三四五]步|源码[：:]|版本号[：:]|你可以|如果你|如果能|我可以|要不要|告诉我|需要我|接下来我会检查一下|点开|感谢|这是|您好|好的[，,]|你说得对|here (?:is|are)|click |please (?:open|click|restart)|would you like|let me know|if you |(?:to )?(?:run|install) (?:the |it\b)|[-|#>$\d. ]+$)/i
const code = /^(?:[@$>]|[A-Za-z]:[\\/]|\.?[\\/](?:[^ ]+[\\/])|(?:\w+[\\/]){2}|(?:npm|npx|yarn|pnpm|bun|git|node|cargo|pytest|pip|python\d?|pwsh|powershell|rg|bash|cat|ls|cd|echo|curl|grep|docker|go test|make|mvn|gradle|deno|dotnet|cmake|tsc)\s|(?:const|var|let|function|def|class|import|export)\s+[a-z_$]|(?:tool|functions?|mcp)[.:_]|[\w.-]+\([\w., ]*\)\s*$)/i
const content = /(?:因为|因此|所以|导致|意味着|说明|必须|才(?:能|会|算|可)|只有|依赖|取决于|不代表|不等于|相当于|不能把|只在|仅在|只允许|前提|避免|确保|区别|区分|关键在于|从而|本质|原理|机制|约束|规则[是：:]|定义[为：:]|根[本原]?因|原因(?:是|在)|原因[：:]|需要把|而不是|而非|分别是|由.{1,24}(?:决定|组成)|指的是|是(?:指|一种|为了|因为)|\b(?:because|therefore|so that|requires?|depends on|prevents?|the (?:reason|cause) is|root cause|invariant|means|only if|must|rather than|does not imply|is (?:a|an|the) )\b)/i
const limit = /(?:不(?:代表|等于|能证明|保证|足以|一定|兼容|支持)|没有覆盖|未覆盖|上限|局限|只(?:能|限于|适用于)|仅(?:能|限|在)|边界条件|否则|误(?:判|报|把)|泄漏|遗漏|混入|混在|混淆|却|除非|无法|成本过高|超出|不能|漏掉|瓶颈|代价|权限不足|限制[是：:]|[，,](?:但|不过)|\b(?:unless|cannot|can['’]t|limited to|only works?|does not|doesn['’]t|trade-?off|breaks?|fails?|otherwise|instead of|but|however|except)\b)/i
const uncertain = /(?:尚未|还(?:没|未|需)|暂未|仍(?:未|需|待|有|无法|不能)|有待|待(?:核对|确认|验证|解决|实测|排查|补充)|待定|未决|无法确认|没有(?:证据|实测|验证|确认|覆盖)|未(?:实测|覆盖|确认|解决|验证)|不确定|未能确认|仍然存在|\b(?:unresolved|unverified|uncertain|unknown|to be (?:tested|verified)|not (?:yet )?(?:verified|tested|confirmed|covered)|still (?:needs?|open|pending)|remains? (?:open|unresolved))\b)/i
export const quantitative = /\d+(?:[.]\d+)?\s*(?:ms\b|s\b|[KMGT]i?B\b|%|倍|毫秒|秒|分钟|个节点|个任务|像素|px\b|次|条|种|并发|个样本|个百分点|fps\b|qps\b|tests?\b|requests?\b)/i
const trial = /(?:尝试|实测|对照|做了?实验|实验[组：:]|基线|复跑|试(?:过|了|用|验)|做了比较|测试了|对比了|我先用|改用|换成|\b(?:tried|tested|experiment|baseline|measured|benchmark|switched to)\b)/i
const delivered = /(?:我(?:们)?(?:新增了?|实现了?|加了|加入了|做了|修了|把.{1,30}改)|现在(?:能|可|会)|改用|改成|已(?:经)?(?:按|修|改|把|加|从|移|将|更新|接入|切换|发布|安装|上线|支持|完成|运行|通过|交付|验证|换成|能)|发现(?:了|：)|从.{0,35}(?:降|升|增|减|缩短)[至到])/i
export const hypothetical = /^(?:如果|假如|假设|举例|比如|例如|若|if |for example|suppose |assuming )/i
const conceptIntro = /^(?:我(?:们)?(?:已|已经)?(?:找到了?|查到了?|确认了?|定位到|发现了?)|查到|还发现|查明|根因是|原因是|问题出在|原因在于|实际(?:上|发现)|结论是?|结果是?)[^：:]{0,22}[：:]\s*/
const multiTitle = /^(?:目标|任务|方案|结论|发现|原因|结果|改动|下一步|取舍|问题|限制|风险|决定|实际|注意|方案说明|原理|总结|提醒|进展|重点|说明|证据|复盘|状态|当前|首先|以下|也就是|换句话说|我|[0-9.]+$|note$|result$|conclusion$|today$)/i

export const underway = /^(?:(?:现在|目前|此刻|接下来)[，, ]*)?(?:我(?:们)?)?(?:(?:现在|目前)?正在|正用|在(?:核对|复核|复查|验证|检查|排查|测试|调试|试用|处理|修改|修复|跟进))|^(?:we(?:['’]re| are)|i(?:['’]m| am)) (?:now )?\w+ing\b/i
export const delivery = /已(?:经)?(?:装到|安装|部署|发布|上线|推送|交付|上传|合并|提交)(?!的)|\b(?:deployed|installed|published|shipped|released)\b/i
function classify(line: string, s: Statement): Signal {
  if (s.type === 'plan') return 'plan'
  if (/(?:误(?:判|识别)|错误).{0,30}(?:已(?:经)?消失|不再出现|已修复)/.test(line)) return 'observation'
  if (/(?:是解析错误|识别错误|误(?:判|识别|当|合并)(?:成|为|了|：)|旧(?:版|逻辑|方案).{1,46}(?:容易|导致|所以|才会)|上版只)/.test(line) && !promiseCue.test(line)) return 'constraint'
  const choice = resolution(line)
  if (hypothetical.test(line)) return 'plan'
  if (/^.{0,8}(?:尚未|还没|未能|未经|没有|未)(?:通过|测|复测|验证|确认|核对|完成|启动|结束|记录).{0,8}?(?:的情况下|时|之前)[，,]/.test(line)) return 'principle'
  const status = line.replace(/[「“][^」”]{0,56}(?:未确认|未验证|没验证)[」”]/g,'')
  if (uncertain.test(status) || remaining(status)) return 'open'
  if (underway.test(line)) return 'progress'
  if (promiseCue.test(line) || /(?:也会|会按|会把|将按|将由|会先|会改为|会单独|会使用).{2,55}(?:纳入|验证|检查|处理|实测|展示|隔离|更新|匹配|测试|执行|保留|标明|避免)/.test(line) &&
    !/(?:已(?:经)?|现已|现在|改完|实测过|确认过)/.test(line)) return 'plan'
  if (/(?:我(?:们)?(?:将|会|正在|在补|接下来|计划|准备|打算|预计)|建议首次|可以考虑|接下来会|还可以加|^(?:下一步|接下来|建议|计划|待办|预计)|(?:有望|目标是|预计能|预期能|争取|计划在|将会|会直接)|\b(?:expected to|aim to|planning to|hoping to|targeting|we expect|i expect)\b)/i.test(line)) return 'plan'
  if (/^(?:我(?:们)?(?:将|会|打算)|接下来|为此我会)/.test(s.text) && !resultCue.test(line) && !/(?:已经|实际|此前|原先|目前|当前|原因|发现了|实测|旧版|故障|已有|现状)/.test(line)) return 'plan'
  if (proposed.test(line) || /^(?:现在|这次|所以|接下来|然后|之后|下一步|同时|这里|因此|为此|接着|后面|下面|我接下来|后续|当前)?(?:我(?:们)?(?:也|还|接下来)?(?:将|会|要|打算|准备|先)|计划|将(?:会|采用|使用)|准备|打算|拟|预计|先(?:检查|分析|查|定位|试|验证|确认|尝试|做|看)|可以考虑|待开始|进行中)|\b(?:we|i)(?:['’]ll| will| plan to| am going to)\b/i.test(line) ||
    conditional.test(line) || /(?:将会|计划(?:先|把|将)|接下来会|建议(?:用|先|把|采用))/.test(line)) return 'plan'
  if (choice === 'adopted' || choice === 'replaced' || choice === 'limited' || /(?:改用|转向|切换到|最终选|决定用|改为|决定保留|[，,]换成|switched to)/i.test(line) &&
      !/(?:没有|尚未|不|没|无需|避免)(?:再|会|想|要|应该|直接)?(?:改用|转向|切换到|改为|换成)/.test(line)) return 'decision'
  if (/避免.{1,28}(?:当成|混在|误|提前|混淆)|不把.{1,25}当作/.test(line)) return 'principle'
  if (limit.test(line) || rejectCue.test(line) || choice === 'discarded' || choice === 'reverted') return 'constraint'
  if (content.test(line)) return 'principle'
  if (resultCue.test(line) || delivery.test(line) || delivered.test(line) || quantitative.test(line) && !futureCue.test(line)) return 'observation'
  if (/^(?:实验|试验|对照|方案|路线|策略|方法|实验组|对照组)\s*[A-Z一二三四五六\d]/.test(line)) return 'trial'
  if (trial.test(line)) return 'trial'
  if (problem.test(line) && !/(?:仍按|仍然可以|仍会|仍保持|随后|复盘|避免|看失败)/.test(line)) return 'constraint'
  if (futureCue.test(line)) return 'plan'
  return s.type === 'answer' && line.length > 9 && /(?:[，,]|支持|使用|条件|依靠|通过|基于|由|[为是有在会]|[a-z]{2}\s+\w{3,}\s+\w{2})/i.test(line) ? 'observation' : 'progress'
}

const weight: Record<Signal, number> = {
  principle: 9, decision: 9, constraint: 7, observation: 6, open: 8, trial: 4, plan: 2, progress: 1,
}
export function statements(s: Statement) {
  const points: Point[] = []
  if (s.type === 'request' || s.type === 'choice') return points
  const add = (line: string, tag?: Signal, topic?: string) => {
    const raw = line.trim().replace(/^[•✓✔✗↘]\s*/, '')
    if (raw.length < 3 || boilerplate.test(raw) || code.test(raw) || /(?:\|.*\|||<\/?[a-z_]+\b[^>]*>|\{["']|〈媒体已省略〉|^建议首次|^你指的是|^如果你|^v?\d+\.\d+\.\d+\s*(?:正式|发行|安装)|^.{0,12}[:：](?:哪些|哪一|每个.{0,10}到底|如何|是否|怎么|为什么))/.test(raw)) return
    if (s.type === 'plan' && /^(?:已完成|待开始)\s*·/.test(raw)) return
    const kind = tag || classify(raw, s)
    const value = raw.replace(conceptIntro, '').replace(/^(?:[这上]次|目前|实际|现在|因此|所以|接下来|另外|同时)[，,]\s*/, '')
    const labeled = !topic && value.match(/^([^:：，,]{2,12})[：:]\s*(.{4,})/)
    if (labeled && !multiTitle.test(labeled[1]) && !code.test(labeled[2]) && !/[\\/]|已|可以|问题根源|到了|我在|验证了|确认了/.test(labeled[1])) topic = labeled[1]
    const text = brief(labeled && labeled[1] === topic ? labeled[2] : value, 224)
    if (text.length < 3 || code.test(text) || /^(?:[.·]|https?:|[0-9]+[.、]?$)/.test(text)) return
    const rank = weight[kind] + (quantitative.test(raw) ? 2 : 0) + (content.test(raw) ? 3 : 0) +
      (trial.test(raw) ? 1 : 0) + (s.type === 'answer' ? 1 : 0) - (text.length < 7 || text.length > 145 ? 3 : 0) -
      (hypothetical.test(raw) ? 5 : 0) + (kind === 'plan' && /(?:拆成|改为|改成|替换|合并|采用|增加|标出|分组|切换|分层|存储|接入|显示|展示|布局|组织|转换|归纳|提取)/.test(raw) ? 2 : 0)
    points.push({ kind, text, rank, source: s, topic })
  }
  if (s.example?.decision) add(s.example.decision, 'decision')
  const rows = comparisons(s.text)
  for (const r of rows) {
    const choice = r.decision && resolution(r.decision, true)
    const kind = choice === 'planned' ? 'plan' : choice === 'adopted' ? 'decision' : choice ? 'constraint' : 'trial'
    const summary = [...new Set([r.finding || r.reason || r.why, r.decision].filter(Boolean))].join('，')
    add(summary, kind, r.title)
  }
  const input = answerLines(s.text.replace(/~~~[\s\S]*?(?:~~~|$)/g, '').replace(/```[\s\S]*?(?:```|$)/g, ''))
  let heading: string | undefined
  for (const part of input) {
    const header = part.match(/^\s*(?:#{1,6}\s+|\*\*(?=[^*]{2,48}\*\*\s*$))(.{2,48}?)(?:\*\*)?\s*$/)
    if (header) {
      const name = header[1].replace(/^\d+[.、)]\s*/,'').replace(/[*`：:]+$/g,'')
      heading = /^(?:实验|试验|策略|对照|基线|方案|路线|方法|experiment|trial|approach|baseline|option)[ \d一二三四五A-Z：:—-]/i.test(name) ? name : undefined
      if (/^\s*#/.test(part) || heading && !quantitative.test(name) && !resultCue.test(name)) continue
    }
    if (/^\s*(?:[|>#]|[-*]?\s*\[[ x]\]|[-*]?\s*(?:打开|点击|关闭旧|右键|重启|重新打开)|[-*]?\s*[*]*\p{Extended_Pictographic}|[-*]?\s*(?:安装到|我想|我需要).{0,48}（推荐）)/u.test(part)) continue
    for (const line of sentences(part)) {
      const gap = line.match(/^(.{4,})[，,]\s*(?:但|不过|but )?((?:仍需|仍未|尚未|还没|还需|待验证|未验证|still need|not yet).+)$/i)
      if (gap && !hypothetical.test(line) && (delivered.test(gap[1]) || quantitative.test(gap[1]) || resultCue.test(gap[1]))) {
        add(gap[1],undefined,heading)
        add(gap[2],'open',heading)
      } else add(line,undefined,heading)
    }
  }
  return points
}

export function similar(a: string, b: string) {
  if (a === b) return true
  const x = anchors(a), y = anchors(b)
  if (x.size < 4 || y.size < 4) return false
  let n = 0
  for (const item of x) if (y.has(item)) n++
  return n / Math.max(x.size, y.size) >= .76
}
export const statementLabel = (s: Statement) => s.type === 'answer' ? '公开答复' : s.type === 'progress' ? '公开进展' :
  s.type === 'plan' ? '公开计划' : s.type === 'choice' ? '用户选择' : '用户请求'
