import { answerLines, prose, sentences } from './directionText.ts'

// Public solution descriptions are data, not commands. A feasibility matrix,
// tool dump, checklist or an example inside a code fence is not a decision.
export interface Comparison {
  title: string
  area?: string
  key?: string
  parent?: string
  why?: string
  finding?: string
  decision?: string
  reason?: string
}

const columns: [keyof Comparison, RegExp][] = [
  ['area', /^(?:模块|技术方向|子问题|决策点|问题域|area|component|module|subproblem|decision point)$/i],
  ['parent', /^(?:基于|父(?:节点|级|方案|路线)|上级|源自|改进自|parent|based on|derived from)$/i],
  ['key', /^(?:编号|id|key|序号)$/i],
  ['title', /^(?:(?:技术|候选|探索|实现|解决|备选|尝试的)?(?:路线|路径|方案|做法|方法|策略|思路|方向|选项)|(?:technical )?(?:option|path|route|approach|strategy|solution|alternative|method|candidate))$/i],
  ['why', /^(?:为什么(?:要|会)?(?:尝)?试|为何(?:尝)?试|动机|假设|预期(?:收益)?|尝试(?:原因|理由|动机)|初衷|why(?: try| tried| attempt)?|motivation|hypothesis)$/i],
  ['finding', /^(?:(?:实际|关键|验证|实测|测试|实验|观察|执行)?(?:发现|观察|结果|效果|证据|数据|限制|指标|反馈)|实测|问题|outcomes?|results?|observations?|evidence|measurements?|findings?|limits?)$/i],
  ['decision', /^(?:(?:最终|最后)?(?:取舍|决策|结论|处置|去留|选择|状态|处理|是否采用|采用)(?:及原因|与理由|和理由|及理由)?|(?:final )?(?:decision|status|verdict|choice|disposition))$/i],
  ['reason', /^(?:(?:为什么|为何)(?:放弃|选用|选择|采用)(?:[／/]采用)?|(?:放弃|取舍|选择|采用|决策|淘汰|转向)(?:原因|理由|依据)|理由|原因|reason|rationale|why (?:rejected|adopted|chosen|dropped))$/i],
]
// Match whole missing-value markers, never the start of a factual failure
// ("无法读取目录", "无匹配项" and "没有改善" are observations).
export function emptyField(value: string) {
  const text = value.trim().replace(/[。.!！]+$/,'')
  return !text || /^(?:[-—–…]+|(?:暂|尚)?无(?:结果|记录|数据|结论|结果记录|动机记录)?|(?:尝试动机|动机|原因|效果|实际结果|结果|结论|取舍)?(?:暂未|尚未|未|没有)(?:记录|提供|说明|填写)(?:实际结果|尝试动机|结果|原因|动机)?|暂无数据|未知|n\/a|unknown|not (?:recorded|available|provided)|no (?:result|record|data)s?)$/i.test(text)
}
function cells(line: string) {
  return line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(s =>
    prose(s.replaceAll('\\|', '|').replace(/<br\s*\/?>/gi, '；'))).map(s => emptyField(s) ? '' : s)
}
const stripCode = (text: string) => text.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, '')
export function comparisons(text: string) {
  const lines = stripCode(text).split('\n')
  const rows: Comparison[] = []
  for (let i = 0; i + 2 < lines.length; i++) {
    if (!lines[i].includes('|') || !/^\s*\|?\s*:?-{2,}:?\s*\|/.test(lines[i + 1])) continue
    const keys = cells(lines[i]).map(label => columns.find(([, pattern]) => pattern.test(label))?.[0])
    // “技术方向” can also be the only column naming an approach.
    if (!keys.includes('title')) {
      const title = cells(lines[i]).indexOf('技术方向')
      if (title >= 0) keys[title] = 'title'
    }
    if (!keys.includes('title') || !(keys.includes('decision') || keys.includes('why') && keys.includes('finding'))) continue
    i += 2
    for (; i < lines.length && lines[i].includes('|'); i++) {
      const values = cells(lines[i])
      if (values.length !== keys.length) break
      const row: Comparison = { title: '' }
      keys.forEach((key, j) => { if (key && values[j]) row[key] = values[j] })
      if (isMethod(row.title) && (row.why || row.finding || row.decision || row.reason)) rows.push(row)
    }
    i--
  }
  return rows
}

export const problem = /(?:失败|报错|未达|未通过|异常|阻塞|损失|受限|冲突|超时|过[多高低慢大长]|太[多高低慢大长]|不可|不够|不满足|达不到|行不通|不能|没有收益|不支持|不符合|不足|无法|不一致|不收敛|震荡|发散|占用高|开销大|偏慢|不稳定|丢包|遗漏|丢失|瓶颈|代价|风险|下降|破坏|退化|仍然?|仅有|[<>]\s*\d|\b(?:failed|error|blocked|timed? out|slower|too \w+|broke|insufficient|cannot|couldn['’]t|missed|lost|regressed|diverged|didn['’]t converge|unstable|overhead|stale|unacceptable|exceeded)\b)/i
export const proposed = /(?:未尝试|尚未|还未|还没|未验证|未实施|未执行|未测试|待验证|备选|仅(?:为|提出|建议)|暂不|计划尝试|可考虑|可以考虑|未定|待定|未决定|未选定|还没有决定|\b(?:not (?:yet )?(?:tried|tested|implemented|decided)|pending|proposed|untested|considering|undecided)\b)/i
export const conditional = /^(?:如果|若|假[如设]|假使|是否|能否|应该|比如|例如|举例|举个|示例|示范|请|待|你可以|我会在|等到|等.+后|when |if |should |example|for example|you (?:can|could|should)|would )|(?:通过|成功|达标|完成)后(?:再|才|就|将)|\b(?:might|would|could) (?:use|choose|adopt|switch)\b/i
export const rejected = /(?:放弃|排除|淘汰|未采用|不采用|不选|舍弃|弃用|不再(?:用|使用|继续|考虑|采用)|没有采用|否决|不予采纳|不可行|行不通|取消这|已回退|已回滚|不适合|\b(?:abandon(?:ed)?|ruled out|discarded|reject(?:ed)?|dropped|reverted|rolled back|not (?:chosen|selected|adopted|viable)|didn['’]t (?:choose|use|work))\b)/i
export const chosen = /(?:最终(?:决定)?(?:选(?:择|定|用)?|用|采用|保留|确定)|决定(?:采|选)?用|选定|已(?:经)?(?:采用|选用|选择|选定|落地)|采用(?:了|该|这|此)|选用(?:了|该|这|此)|选择了|^(?:采用|选用|保留$|是$)|\b(?:chose|picked|selected|adopted|settled on|went with|decided (?:on|to use)|final choice|chosen|kept|accepted)\b)/i
const negated = /(?:(?:尚未|未曾|不(?:能|会|要|再|是|打算|准备)?|没有|还没|并未|无需|避免|不能算)(?:被|算作|决定|直接|马上|最终|真正|已)?(?:选择|放弃|排除|选定|采用|选用|回滚|回退)|\b(?:never|not|didn['’]t|don['’]t) (?:yet )?(?:adopt|choose|select|reject|abandon|picked|revert|drop)\b)/i
export type Resolution = 'adopted' | 'discarded' | 'limited' | 'replaced' | 'planned' | 'reverted'
export type State = Resolution | 'confirmed' | 'tried' | 'failed' | 'passed' | 'retest' | 'selected' | 'unselected' | 'patch'
export const stateLabel: Record<State, string> = {
  adopted: '已采用', confirmed: '已落地', selected: '已选定', discarded: '已放弃', limited: '仅作辅助', replaced: '已转向',
  reverted: '已回退', planned: '仅提出', tried: '已尝试', failed: '未通过', passed: '检查通过', retest: '待复验', unselected: '未选用', patch: '有补丁',
}
export function resolution(text: string, decisionCell = false): Resolution | undefined {
  if (!decisionCell && /(?:哪(?:条|个|种|些|一条)|为何|为什么|是否|怎么判断|如何|判断.{0,12}是否|what (?:was|to)|which |whether )/i.test(text)) return
  if (conditional.test(text) || negated.test(text) && !/(?:不采用|没有采用)/.test(text)) return
  // An exclusion rule for inputs is not a decision to abandon the active method.
  if (!decisionCell && /(?:只|仅|默认|自动|用于|先|需要)排除/.test(text) && !/放弃|淘汰|弃用/.test(text)) return
  if (/(?:不会|不建议|不能|尚未|还没|不要|请勿|考虑|打算|准备|计划|建议|是否|能否|避免).{0,8}(?:选择|放弃|采用|选用|已落地)|\b(?:might|should|could|would|will|planning to|do not) (?:choose|adopt|drop|use|reject)\b/i.test(text)) return
  if (/^(?:已|决定|最终)?放弃/.test(text)) return 'discarded'
  if (/(?:只|仅)(?:用[于做来]|作[为]?|保留|作为)|保留(?:作|为)|不作(?:为)?主|仅限|\b(?:only (?:used |kept )?(?:for|as)|kept as (?:a )?(?:fallback|backup))\b/i.test(text)) return 'limited'
  if (/已(?:经)?(?:回滚|回退|撤销)|\b(?:reverted|rolled back)\b/i.test(text)) return 'reverted'
  if (proposed.test(text) && !/(?:已放弃|已排除|最终采用)/.test(text)) return 'planned'
  if (rejected.test(text) || decisionCell && /^(?:否|淘汰|弃|拒绝|no)$/i.test(text)) return 'discarded'
  if (chosen.test(text) || decisionCell && /^(?:选用|保留|采用|选中|采纳|通过并采用|推行|落地|yes|use|adopt|keep)(?:[，。,：:\s]|$)/i.test(text)) return 'adopted'
  if (/^(?:已取代|被替代|另选|转向|改用其他|superseded|replaced)/i.test(text)) return 'replaced'
}

// Split only at clause boundaries. Preserve decimals, versions, argument lists
// and compound names. The reducer keeps each reason on its side of a switch.
const legend = /^[^\p{L}\p{N}]*(?:已(?:采用|放弃|转向|落地|回退|尝试|选定)|仅(?:提出|作辅助)|未选用|待复验|检查通过|未通过|有补丁|adopted|discarded|proposed|replaced)\s*(?:$|[：:—–-])/iu
export function isMethod(title: string) {
  title = title.trim().replace(/^(?:(?:方案|路线|选项|option|approach)\s*)?(?:[A-Z]\d*|\d+|[一二三四五六七八九十])\s*(?:[:：、.·–—-]|(?=\p{Extended_Pictographic}))\s*/iu,'')
  return /[\p{L}\p{N}]/u.test(title) && !legend.test(title) && !emptyField(title) &&
    !/^(?:图例|颜色说明|状态说明|待验证|尚未尝试|未解决|已解决|未决定|效果|解释|失败原因|采用依据|未定案|执行证据|原始依据|legend)$/i.test(title)
}
export function publicLines(text: string) {
  const lines = answerLines(stripCode(text)).filter(line =>
    !/^\s*(?:[|>]|[-*]?\s*\[(?:x| )\]|-{2,}\s*\|)/i.test(line) && !/\|.*\|/.test(line) &&
    // Keep explicit decisions like “- 已采用：事件订阅”. A color-key
    // entry such as “- 🔴 已放弃：展示失败原因” is only a legend.
    !((/\p{Extended_Pictographic}|[✓✔✗↘●○]/u.test(line) || /(?:图例|色标|表示|代表|用于展示|说明颜色|高亮最终)/.test(line)) &&
      legend.test(prose(line).replace(/^(?:图例|颜色说明|状态说明)[：:]\s*/, ''))))
  // A bare bullet label is a candidate only inside a comparative list. A
  // changelog, installation guide or "next steps" list is not an experiment.
  const bullets = lines.map(line => {
    if (!/^\s*(?:[-+*•]|\d+[.)、])\s+/.test(line)) return
    const m = prose(line).match(/^([^，,:：。]{2,38}?)(?:[：:]\s*|\s+[—–-]\s+)(.{2,})$/)
    if (!m || named.test(m[0]) || whyCue.test(m[0]) || findingCue.test(m[0]) ||
        decisionCue.test(m[0]) || rationale.test(m[0]) || conditional.test(m[2]) ||
        /^(?:方案|路线|技术路线|建议|测试|验证|安装|实现|补充|目标|结论|取舍|改动|问题|结果|原因|下一步|状态|风险|失败|回退|实测|步骤)/.test(m[1])) return
    if (resolution(m[2]) || /(?:实测|尝试过|试过|(?:we |i )?tried |measured )/i.test(m[2])) return m
  })
  const grouped = bullets.filter(Boolean).length > 1
  const content = lines.map((line,i) => {
    const m = bullets[i]
    return grouped && m ? '技术路线：' + m[1] + '\n' + m[2] : line
  }).join('\n')
  return sentences(content).flatMap(line => {
    if (/^如果你(?:指|说|想要)的是.{1,48}?[，,]\s*(?:推荐|建议)/.test(line)) line = line.slice(line.search(/推荐|建议/))
    if (conditional.test(line) || /^(?:我会先查|你要看的是|你的需求是|你希望|可以参考|你需要|上次我把|建议(?:首次|先|打开|点击|从|你)|[{\[])/.test(line)) return []
    return line.replace(/^(在.{1,38}?基础上)[，,]\s*/,'$1')
      .replace(/^(在(?:这个版本|原方案|现有方案|这一方案)上|on top of (?:this|that))[,，]\s*/i,'$1 ')
      .replace(/^(基于[^，,]{1,32}?)[，,]\s*(?=进一步|改为|改用|增加|加入|优化为|扩展为)/,'$1')
      .replace(/^(building on [^,]{1,36},)\s*(?:we |I )/i,'$1')
      .replace(/([，,])\s*(?=(?:但|而|之后|后[来续]|接着|于是|最后|再|然后|改|转|换[成用]|切换到|另|最终|所以|因此|然而|实际|结果|发现|实测|已|并|先|最初|起初|我|尝试|是?因为|由于|为[了使]|希望|目的是|以便|理由是|避免|无需|放弃|决定|采用|选用|why|but |so |then |instead |we |i |because |which |to |however ))/gi, '\n')
      .split(/\n|\s+(?=(?:but|because|so (?:I|we)|then (?:I|we)|instead (?:I|we))\s)/i)
      .map(x => x.trim()).filter(Boolean)
  })
}

export const named = /^(?:技术)?(?:方案|路线|选项|路径|方向|实验|option|approach|path|route|strategy|alternative)\s*([A-Z]\d*|\d+|[一二三四五六七八九十])(?:\s*[.、:：·\-–—)）]\s*|\s+)(.+)$/i
export const whyCue = /^(?:尝试(?:原因|动机|理由)|动机|原因|假设|目标|为什么(?:要)?试|理由|预期|why(?: try)?|rationale|motivation|hypothesis)\s*[：:]\s*(.+)/i
export const findingCue = /^(?:发现|验证|观察|结果|效果|证据|实测|测试结果|实际(?:发现|效果|结果)|局限|限制|问题|evidence|finding|observation|result|outcome|impact)\s*[：:]\s*(.+)/i
export const decisionCue = /^(?:取舍|结论|决策|去留|最终方案|最后选择|最终选择|decision|verdict|final choice|status)\s*[：:]\s*(.+)/i
export const rationale = /^(?:为什么|为何|why )?(放弃|淘汰|弃用|排除|采用|选定|选择|选用|保留|rejected|dropped|chosen|adopted)(?:的?(?:原因|理由|依据))?\s*[：:]\s*(.+)/i
export const discardName = /^(?:我(?:们)?)?(?:所以|于是|因此|最终|后来|最后|决定|已)?(?:放弃了?|排除了?|淘汰了?|弃用了?|(?:I |we )?(?:dropped|discarded|rejected|ruled out) )\s*([^，,。:：]{1,48})$/i
export const motive = /^(?:是?因为|由于|为了|目的是|希望(?:能|通过)?|以便|旨在|好处是|考虑到|这样可以|借此|用于|想通过|看中(?:的)?是|避免|来(?:解决|减少|降低|避免)|便于|只需|无需|能(?:直接|复用|避免|减少|降低)|because (?:of )?|to (?:avoid |reduce |save |prevent |allow |improve |keep |reuse |limit |isolate |support |cut |speed |get |make |ensure )|so that )/i
export const observed = /(?:实测|基准显示|已验证|确认了|发现|测得|可以正常|能正常|已经能|现已支持|已(?:经)?恢复正常|达标|已通过|[下降至为]\s*\d+(?:\.\d+)?\s*(?:%|ms|秒|倍)|\d+(?:\.\d+)?\s*(?:ms\b|%|秒|毫秒|MB\b)|\b(?:found|measured|works|passed|confirmed|observed|reduced|improved|succeeded|resulted in)\b)/i

export interface Attempt {
  title: string
  kind: 'try' | 'switch' | 'refine' | 'choose' | 'offer' | 'implement' | 'describe'
  key?: string
  base?: string
  tail?: string
  alternative?: string
  issue?: string
  area?: string
  /** A stated change to an already running implementation, not a passing check. */
  implemented?: boolean
  future?: boolean
  parts?: string[]
}
export const clean = (value: string) => value.trim().replace(/^[「“‘「"'\s:：、]+|[」”’"'\s:：，,。.；;]+$/g, '').trim()

// An explicit comparison is a list of peers, not a single method called
// "compare A and B". Metrics, files and changes between versions are not
// candidates. "Will compare" is distinct from "compared".
export function compared(line: string) {
  const zh = line.match(/^(?:我(?:们)?)?(会|将|打算|计划|准备|已(?:经)?|先|分别|先后)?(?:并行|分别|先后)?(?:比较|对比|评估|对照测试|尝试|测试)(了|过)?(?:这[两三四五\d]种(?:方案|做法|方法)[：:])?(.{3,120})$/)
  const en = line.match(/^(?:(?:we|i) )?(?:(will |plan to )?(?:compare|test|evaluate)|(?:also )?(?:compared|tried|evaluated|benchmarked|tested)) (.{3,120})$/i)
  if (!zh && !en) return
  const list = (zh?.[3] || en![2]).replace(/(?:这?[两三四五\d]种(?:方案|做法|方法|路线)|[.])$/, '')
  const names = list.split(/\s*(?:、|以及|和|与|[，,]|\s+(?:vs\.?|versus|and|against)\s+)\s*/i).map(clean).filter(Boolean)
  if (names.length < 2 || names.length > 5 || new Set(names).size !== names.length) return
  if (names.some(n => n.length < 2 || n.length > 32 || !/[\p{L}]/u.test(n) ||
      /(?:^按你|影响|变化|分别|差异|区别|结果|性能|准确率|复杂度|延迟|开销|日志|时间戳|次数|成本|价格|指标|文件|输入|输出|之前|现在|旧版|新版|代码|历史|对话|页面|耗时|版本|实际|预期|如下|发现|分析|记录|截图|是否|哪[种个]|如何|的[优缺]点|的[好坏]处|[\\/:：]|[.](?:js|ts|py|txt|md|json|css)$|\d\s*(?:秒|倍|ms|%|s\b)|\b(?:versions?|results?|tests?|files?|accuracy|throughput|latency|cost|memory|output|input|before|after|old|new|with|for|was|were|is|in|because|and|to)\b)/i.test(n))) return
  const planned = zh ? /^(?:会|将|打算|计划|准备)$/.test(zh[1]) || !zh[2] && !zh[1]?.startsWith('已') :
    !!en?.[1] || /\b(?:compare|test|evaluate)\b/i.test(line)
  return { names, planned }
}
const lead = /^(?:(?:所以|因此|于是|随后|另外|接着|但是|然而|之后|后来|然后|这次|现在|我这边|这一步|接下来|第一步|接下来再|so |instead |then |however )[,，:：\s]*)?(?:(?:我们?|I |we |I['’]ll |we['’]ll )(?:已经|也|再|又|就|还|先后|还会|会|将|准备|打算|正在|决定|have |will |also |am |are )?)?/i
const head: [Attempt['kind'],RegExp][] = [
  ['choose', /^(?:最终(?:决定)?(?:选择|采用|选用|选定|保留|使用|方案|用|选)|最后(?:选择|采用|选用|保留|用)|决定(?:采|选)?用|已(?:经)?(?:采用|选定|选择|选用)|选定|采用了?|选择了?|选用了?|(?:finally |ultimately )?(?:chose|adopted|picked|selected|settled on|went with|decided (?:on|to use)|final choice:))[\s:：]*(.+)/i],
  ['switch', /^(?:(?:再|又|转而|转为|决定|随后|后续|也|已(?:经)?)?(?:转向|改用|改走|改试|切换到|换成|换用|改为|转而(?:使用|试用|尝试|用)?|改成)了?|switched to |switching to |moved to |pivoted to |instead (?:use|try) )\s*(.+)/i],
  ['refine', /^(?:(?:进一步|继续)?(?:改进为|细化为|优化为|改良为|扩展为|修正为|改进方案[：:]|改进版[：:])|refined (?:it )?(?:to |with )|extended (?:it )?with )\s*(.+)/i],
  ['try', /^(?:(?:最初|一开始|起初|最早|首先|先|优先|再|之前|曾经|也|又|还|同时)?(?:尝试(?:过|了)?|试过|试了|试用(?:了)?|试着|试(?:一下)?(?!验)|测试了|实验了|评估了|验证了)|(?:最初|一开始|起初|首先|先|原先|原来)(?:采用|使用|用了?|选择了?|走|做了?)|(?:(?:initially|first|also|next|originally) )?(?:tried|tested|evaluated|started with|experimented with|prototyped|try|used) )\s*(.+)/i],
  ['offer', /^(?:(?:备选(?:方案|路线)?|候选(?:方案|路线)?|另一(?:套|个|种|条)(?:方案|思路|路线|路径)|替代方案|可选方案|尝试方案|技术路线|做法|方案|路线|思路|alternative|approach|option|method)\s*[:：]\s*|(?:推荐|考虑过?|可考虑|可以考虑|建议尝试|建议先用|不妨试试|(?:also )?(?:considered|recommend) )\s*)(.+)/i],
  ['implement', /^(?:实现了|引入了|用上了|implemented |introduced |built |integrated )\s*(.+)/i],
]
function phrase(kind: Attempt['kind'], value: string, extra: Partial<Attempt> = {}): Attempt | undefined {
  const [first, ...rest] = value.trim().split(/[,，]|[：:]\s*(?=(?:便于|动机|实测|可以|只需|能够|避免|因为|为[了使]|希望|无需|达标|失败|为了|未|优点))|(?<!\d)[（(](?=[^）)]*(?:已|因|实测|放弃|采用|未))|\s+(?=to (?:avoid|reduce|keep|prevent|allow|save|speed|improve|limit|reuse|support|cut|isolate|ensure)\b)|(?=(?:因为|为了|以便|来减少|来避免|来解决|来降低|从而|因[^，,]+(?:放弃|被弃)))/i)
  const title = clean(first.replace(/^(?:先|采用|使用|用(?=\s|[A-Za-z「“]))\s*/,'').replace(/(?:，?但)?(?:因此|所以)?(?:已放弃|已排除|已采用)$/,'').replace(/\s+后$/,''))
  if (!isMethod(title)) return
  if (!title || title.length > 80 || /^(?:这(?:套|个|条|种|一|样|里)|该(?:方案|方法|策略|路线)|它|原方案|当前|上面|如下|此方案|其他|另一种|以下|的|了|一下|同一|一些|几种|多种|两种|一个|没|是否|能否|the following|this (?:one|approach|solution|option)|it$)|验证能否|验证能还原|确认是否/i.test(title)) return
  if (/^(?:什么|哪些|哪条|哪一个|哪种|哪个|还是|此处|点击|这里|方式|原因|why |which |what )/i.test(title)) return
  if (/^(?:测试|检查|验证|查看|读[取文]|打开|运行|执行|重跑|确认|搜索|定位|观察|看一下|查一下|修复一下|重新运行|读取|查找|查看|跑一遍|npm |npx |git |cat |ls |rg |node |python |run |rerun |check |verify |read |inspect |look |test )/i.test(title)) return
  return { kind, title, tail: rest.join('，').trim(), ...extra }
}
export function attempt(line: string): Attempt | undefined {
  if (conditional.test(line)) return
  const recap = line.match(/^([^：:，,。]{2,16})[：:]\s*((?:默认|现在|已经?|支持|按|仅|只|基于|保留|实时|采用|自动|从.{2,16}和|使用|通过|只读|合并|把|将|直接在.{1,12}(?:显示|标出|高亮|保留|展示))[^，,。]{2,43})(?:[，,](.*))?$/)
  if (recap && !/^(?:图例|任务|目标|状态|技术路线|版本|测试|验证|注意|方法|结果|结论|发现|提醒|示例|下一步|方案|取舍|实际|说明|建议|例如|解释|检查|安装|下载|使用|部署|选择|实现|观察|变化|原因|预期|影响|风险|限制|入口|参考|命令|尝试|最终|选项|改动|证据|计划|操作|修复|待|实测|分支|路线$|[a-z]\d*$)/i.test(recap[1]) &&
      !whyCue.test(line) && !decisionCue.test(line) && !rationale.test(line) && !legend.test(line) &&
      !/(?:^我|^你|[「“"'」”]|加了|加入|增加|现在|曾经|已经|现已|发现|开发了|试了|实现了|改为|切换到|遇到|例如)/.test(recap[1]) &&
      !/(?:^如何|^是否|哪个|演示|怎么|为什么|哪些|下次|可能|暂未|测试通过)/.test(recap[2])) {
    return phrase('implement',recap[2],{area:recap[1],tail:recap[3],implemented:true})
  }
  const lineBody = line.replace(lead, '').trim()
  // In "修复了 X：切换账户时，缓存现在按账户分开" the defect and the
  // condition describe the problem; neither is the technical approach.
  const fix = lineBody.match(/^(?:补上|修复|修好|修正|解决|处理|改掉)了(?:一[处个项])?([^，,：:]{2,26})[：:]\s*([^，,：:]{2,20}(?:时|后|期间|模式下|情况下))[，,]\s*([^，,。]{4,46})(?:[，,](.*))?$/)
  if (fix && /现在|改为|采用|不再|改成|已经|默认|只(?:读|写|用|保|处理)|按.{1,15}(?:区分|保存|分开)/.test(fix[3]) &&
      !conditional.test(fix[3]) && !proposed.test(fix[3])) {
    return phrase('implement',fix[3],{issue:fix[1] + ' · ' + fix[2], tail:fix[4], implemented:true})
  }
  // Checking an existing build with a tool is execution evidence. A named
  // alternative or explicit choice of a testing strategy still counts.
  if (/^(?:先|再)?(?:用|使用|通过).{1,35}?(?:复查|复核|复验|复测|重跑|重新验证|重新检查|再跑一次)|^(?:using|used?) .{1,60}? to (?:rerun|recheck|retest|re-verify)\b/i.test(lineBody)) return
  if (rationale.test(lineBody) || whyCue.test(lineBody) || findingCue.test(lineBody)) return
  const explicit = lineBody.match(/^尝试(?:方案|路线)\s*[:：]\s*(.+)/)
  if (explicit) return phrase('try',explicit[1])
  const option = lineBody.match(named)
  if (option) return phrase('offer', option[2], { key: option[1].toUpperCase() })
  const refinement = lineBody.match(/^(?:在(.{1,40}?)基础上|基于(.{1,32}?)(?=进一步|改为|改用|增加|加入|优化为|扩展为)|building on (.{1,36}?),)\s*[,，]?\s*(?:我(?:们)?|继续|进一步|改用|改为|采用|引入|新增|换成|又|再|we |I )*\s*(.+)$/i)
  if (refinement) return phrase('refine', refinement[4], { base: clean(refinement[1] || refinement[2] || refinement[3]).replace(/的$/,'') })
  const continuation = lineBody.match(/^(?:在此基础上|在这个版本上|在(?:原|这一|现有)方案上|building on (?:this|that)|on top of (?:this|that))[,，\s]*(?:我们?|I |we )?(?:又|再|继续|进一步|还|also )?(.+)$/i)
  if (continuation) return phrase('refine', continuation[1].replace(/^(?:改用|改为|改成|采用|使用|换成)\s*/, ''))
  const channel = line.match(/(?:^|[，,])\s*以([^，,]{2,40})的形式(?:接入|集成|实现|部署|发布|提供)/)
  if (channel) return { kind: 'describe', title: clean(channel[1]) }
  const placement = line.match(/(?:推荐|建议|可以|先试(?:着)?|先)(?:把|将).{1,38}?(?:放在|放到|嵌入|接入)([^，。]{2,45}?)(?:里|中|内|上)?$/)
  if (placement) return { kind: 'offer', title: clean(placement[1]) }
  const implementation = line.match(/^(?:程序|系统|服务端|后端|客户端|前端|服务|实现上|项目|插件|本次)(?:最终|已)?(?:采用|选用|使用)了?\s*([^，,。]{2,42})/)
  if (implementation) return { kind: 'choose', title: clean(implementation[1]) }
  for (const [kind, pattern] of head) {
    const m = lineBody.match(pattern)
    if (m) {
      const [title, other] = m[1].split(/而不是| rather than | instead of /i)
      const completed = kind==='switch' && /^(?:已(?:经)?|(?:改用|改为|换成|改成)了)/.test(lineBody)
      return phrase(kind, title, { alternative:other, implemented:completed })
    }
  }
  return implementationAttempt(line)
}

// Ordinary progress often names the implementation without “试了 / 选择”.
// Only a change with a concrete object can start a route. Keep list items,
// check commands and tentative recommendations out of the candidate set.
function implementationAttempt(line: string): Attempt | undefined {
  const combined = line.match(/(?:我(?:们)?(?:通过|结合|综合))([^，,]{3,40}?[、和与][^，,]{2,30})[，,]\s*((?:逐条|交叉|逐一|统一|分别)?(?:核对|比对|复核|验证|校验|对照|计算|分析))/)
  if (combined && !conditional.test(line)) return phrase('implement', combined[2] + combined[1])
  const separated = line.match(/^([^，,：:]{1,16}?)?(?:也|还|现已|已经|已)?把([^，,：:]{2,23}[与和、][^，,：:]{2,22})(分开|隔离|拆开|分组|分层|合并|归并|整合|并排显示)了(?:[，,](.+))?$/)
  if (separated && !conditional.test(line) && !/(?:没有|可能|之前|原来|旧版|如果|要是|假如|会|建议|尝试|准备|计划|不应|别|不要)/.test(separated[1]||'')) {
    const area = separated[1]
    return phrase('implement',separated[3]+separated[2],{area:area && !/^我(?:们)?$/.test(area)?area:undefined,
      implemented:true,tail:separated[4]})
  }
  if (proposed.test(line) || /(?:验证(?:了|过|能|是否)|实测|自测|做了验证|做了测试|跑了|通过后|^已(?:经)?通过|举例|演示|假设|如果|是否|[？?])/.test(line)) return
  const [first, ...rest] = line.split(/[,，]/)
  const body = first.replace(/^(?:所以|因此|为此|接下来|这次|现在|然后|并且|并|同时|目前|于是|另外)/, '').trim()
  const subject = /^(?:我(?:们)?(?:这边)?(?:也|还|又|已经|已|现在|正|先)?(?:会|将|准备|正在|在|打算)?|已(?:经)?|现已|将)/
  const verb = body.replace(subject, '').trim()
  if (/^(?:先|已|分别)?(?:比较|对比)(?:了|过|一下)?/.test(verb) && /(?:结果|前后|差异|截图|文件|延迟|耗时|性能|版本|命令|日志|输出|指标)/.test(verb)) return
  const value = (raw: string, extra: Partial<Attempt> = {}) => {
    const title = clean(raw)
    if (title.length < 2 || title.length > 56 || /^(?:它们?|你|我们?|某|之前|另外|这[两几处是些]|本次|全部|所有|对应|一个|一条|上一|如下|已有|同一|图中|上次|相关|更多|两者|后者|前者|原来|[.。]|[\d.]+$)/.test(title) ||
      /(?:一下|的测试|的用例|测试用例|单元测试|端到端测试|覆盖率|回归测试|看看|配置验证|依次检查|确认一下|这个问题|这两处|做清楚|进行验证|是否|完毕|通过了|已完成|^the same\b|^a test\b|\b(?:the (?:tests?|checks?)|to (?:check|test|verify))\b)/i.test(title)) return
    return phrase('implement', title, { ...(rest.length ? {tail: rest.join('，')} : {}), ...extra })
  }
  const integrated = body.match(/^([^，,：:]{2,22}?)(?:已(?:经)?|现已)(接入|集成到|并入|迁到|打进|内置在|并进|嵌入|合入|打包进|迁移至|纳入|拆成|单独放进|从.{2,15}迁移到)(.{2,22})$/)
  if (integrated && !/^(?:我|你|现在|这里|这次|已|曾经|上次|如果|本地包|更新包|v?\d)/.test(integrated[1]))
    return value(integrated[1]+integrated[2]+integrated[3],{implemented:true})
  const add = verb.match(/^(?:新?加了|新增了?|补上了|加上了|加入了|增加了|引入了?|接通了|实现了|接入了|落地了|集成了|补齐了|补了|启用了|部署了)(.+)$/)
  if (add) return value(add[1])
  const applied = body.match(/^(?:我(?:们)?)?(?:现已|已(?:经)?)((?:在|为|给)[^，,：:]{2,18}?(?:新增|增加|添加|引入|启用|接入|补上)了?[^，,：:]{2,30})$/)
  if (applied && !/测试|用例|检查|验证|复测|脚本|日志文件/.test(applied[1])) return value(applied[1],{implemented:true})
  const filter = first.match(/^(?:现在|目前|现已|已改为)((?:只|仅)(?:排除|过滤|跳过|忽略|剔除)[^，,：:]{3,30})$/)
  if (filter && !/(?:该|这[一条个种]?|上[一条个种]?|原|旧)(?:方案|做法|策略)|可能性|故障|嫌疑|原因/.test(filter[1]))
    return value(filter[1],{implemented:true})
  const feature = body.match(/^([^，,：:]{2,18}?)(?:里|上|中)?(?:也|还|又|刚刚|现已|已经|已)?(?:加了|加入了|增加了|新增了|接入了|引入了|启用了|实现了)([^：:]{2,38})(?:[：:]\s*(.+))?$/)
  if (feature && !/(?:如果|没有|建议|需要|还没|尚未|已经?有|是否|不|假设|预计|^(?:我|你|只|它|这|刚才|说明|测试|为了|之前|今天|接下来|目前|如果|随后|先|另))/.test(feature[1]))
    return value(feature[2], { area:feature[1].trim(), implemented:true, tail:feature[3] || rest.join('，') })
  const organized = verb.match(/^(?:([^，,：:]{1,16}?)侧|([^，,：:]{2,15}?)现在|([^，,：:]{2,15}?)会)?(按[^，,：:]{2,20}?(?:拆成|拆分为|合并为|划分为|聚合为|归为|分成|组织成|展示|重组|排序|归档|生成|拆分|合并|分组|分段).{0,15})$/)
  if (organized && !/(?:不|未|假设|如果|可能|建议|是否)/.test(body)) {
    return value(organized[4], { area: (organized[1] || organized[2] || organized[3])?.trim(), future: !!organized[3] })
  }
  const separate = verb.match(/^让([^，,]{3,22})(分别|独立|各自)(.{3,25})$/)
  if (separate && subject.test(body)) {
    if (/^(?:保留|提供|处理|显示|展示|记录)不同(?:的)?(?:内容|信息|东西|数据)$/.test(separate[3]))
      return value('分开' + separate[1].trim())
    return value(separate[2] + separate[3], {area:separate[1].trim()})
  }
  const strategy = /^(?:先|直接|改为)?(?:固定|隔离|对比|比较|限制|收窄|拆分|分离|合并|复用|重用|绕开|并行|串行|批量|缓存|预取|压缩|替换|迁移|引入|启用|关闭|禁用|移除|切分|简化|抽取|延迟加载|按.{1,14}(?:分组|分段|分批|聚合|加载|缓存|校验))[^，,]{1,35}$/
  if (subject.test(body) && strategy.test(verb)) {
    const parts = rest.filter(s => strategy.test(s)).slice(0,3)
    return value(verb, { parts })
  }
  const build = verb.match(/^(?:直接)?(?:采用|使用|用|通过|引入|加入|实现|接入|集成|新增|增加|改造|重构)(.{2,48}?)(?:来(?:实现|处理|解决|减少|降低)|检查|来验证)?$/)
  if (build && subject.test(body) && !/(?:截图|打包后的|对话里|这条对话|本机真实|这次对话|示例会话|读了|测了|^用例|^于)/.test(build[1])) {
    return value(build[1], { implemented: /^已(?:经)?(?:采用|使用|用)/.test(verb) })
  }
  const transform = body.replace(/^(?:我(?:们)?(?:已经?|会|正在)?|已(?:经)?)(?=将)/,'')
  const change = (transform.startsWith('将') ? transform : verb).match(/^(?:再|先)?(?:把|将)(.{1,32}?)(?:改成|改为|换成|替换为|转换为|拆成|拆为|做成|接入到?|放进|放到|移到|迁移到|切换为|存为|统一到|放回|移出|放入|改回)了?(.{2,55})$/)
  if (change) {
    const area = clean(change[1].replace(/从[「“"']?[^从]+$/, '').replace(/(?:单独|分别|统一|直接|都)$/, ''))
    if (/^(?:它|这|你|上次|自己|两个|已有|对应|刚才|我)/.test(area)) {
      if (/(?:放进|移到|放到)/.test(verb) && /[→>]/.test(change[2])) return value(change[2])
      return
    }
    if (/^(?:\d+\.)+\d+$/.test(change[2].trim())) return value(verb)
    if (/(?:放回|移出|放入|改回)/.test(verb)) return value((area + verb.slice(verb.lastIndexOf(change[2])-2)).split(/[：:]/)[0])
    const split = /拆[成为]/.test(verb) ? change[2].split(/、|以及|和/).filter(Boolean) : []
    return split.length >= 2 && split.length <= 5 ? value('拆分' + area, { parts: split }) :
      value(change[2], { area, implemented: /^(?:我(?:们)?)?已(?:经)?(?:把|将)/.test(body) })
  }
  const by = verb.match(/^(?:再|先|并)?从(.{2,36})(?:中)?(补齐|补全|识别|恢复|提取|还原|排除|过滤|重建)(.{2,20})$/)
  if (by && !/^(?:我|你|上次|这里|现在)/.test(by[1]) && !/图例|已通过/.test(by[3]))
    return value(by[2] + by[3], { future:/^(?:再|先)/.test(verb),tail:by[1] })
  const action = verb.match(/^(?:先|再|并|同时)?((?:调整|收紧|放宽|重写|剔除|过滤|排除掉|合并|归并|拆分|高亮|标记|对齐|聚合|去掉|折叠|跳过|隐藏|隔离|归类|补齐|还原|补全|重建|并入|合入|分开|分离)(?:了)?[^，,]{2,32})$/)
  if (action && (subject.test(body) || /^(?:已|并|同时|再)/.test(first))) {
    return value(action[1], { implemented:/^(?:我(?:们)?)?已/.test(body) || /了/.test(action[1]) })
  }
  const revision = body.match(/^([^，,：:]{2,26}?)(?:已(?:经)?|现已|现在|现)?(?:改为|改成|切换为|换成|改用|迁移到|合并为|替换为|升级为)(?:了)?(.{2,42})$/)
  if (revision && !/^(?:我|你|它|这|如果|是否|之前|早先|接下来|下一步|假设|待)/.test(body) &&
      !/(?:还没|计划|准备|考虑|可以|建议|[不未会想将要应]|可能|需要)$/.test(revision[1])) {
    return value(revision[2],{area:revision[1], implemented:/(?:已|现在|了)/.test(body)})
  }
  const direction = verb.match(/^按.{1,12}?(?:改成|改为|换成|实现)(.{2,51})$/)
  if (direction && subject.test(body)) return value(direction[1])
  const design = body.match(/^([^，,：:]{2,23}?)(将会|会|将|已经|已|改为|改成)(移到|移至|放在|放到|保存到|迁移到|拆分为|切换到|改用|改成|改为|按|基于|使用|采用|恢复|保留|合并|分开|复用|缓存|独立|分批|分段|分组|实时|自动加载)([^，,]{2,40})$/)
  if (design && !/^(?:我|你|现在|之后|如果|选择|这样|这里|还|这|以上|上次|目前|只有|旧|一旦|打开|当|它|点击|可以|应该|后续)/.test(body) &&
      !/(?:并未|可能|没有|不会|也许|不再|无法|暂不|可以|是否|需要|建议|不一定|假设|一旦|[不未否]$)/.test(design[1])) {
    return value(design[3]+design[4],{area:design[1],future:/会|将/.test(design[2]),implemented:/^已/.test(design[2])})
  }
  const inUse = body.match(/^([^：:,，]{2,24}?)(?:现在|现已|已(?:经)?|默认|实际)(?:直接)?(?:采用|使用|改用|切换到|改成|改为|开启|启用|打开|改走|基于|依靠|集成|读取)了?(.{2,48})$/)
  if (inUse && !/^(?:我|你|按|如果|只有|建议|预计|等|点击|可以|应该|后续)/.test(body)) return value(inUse[2], { area: inUse[1], implemented: !body.includes('默认') })
  const done = body.match(/^([^：:,，]{2,30}?)(?:已(?:经)?|现已)(?:接通|打通|上线|落地|生效|可用|部署完成|集成完成|发布)$/)
  if (done && !/^(?:这|你|我|它|两|这里|配置|变更|本地|现在)/.test(done[1])) return value(done[1], { implemented: true })
  const english = first.match(/^(?:(?:so |now |then )?(?:i|we)(?:['’](?:m|re|ve|ll)| (?:have|am|are|will|also))? )(?:(?:now |also )?(?:using|use|add(?:ed|ing)?|introduc(?:ed|ing)|implement(?:ed|ing)?|integrat(?:ed|ing)|migrat(?:ed|ing) to|switch(?:ed|ing) to)) (.+)$/i)
  if (english) return value(english[1])
}
