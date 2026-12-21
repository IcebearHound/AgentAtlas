import { prose, sentences } from './directionText.ts'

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
function cells(line: string) {
  return line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(s =>
    prose(s.replaceAll('\\|', '|').replace(/<br\s*\/?>/gi, '；')).replace(/^(?:[-—–]+|未记录|无|n\/a)$/i, ''))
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
      if (row.title && (row.why || row.finding || row.decision || row.reason)) rows.push(row)
    }
    i--
  }
  return rows
}

export const problem = /(?:失败|报错|未达|未通过|异常|阻塞|损失|受限|冲突|超时|过[多高低慢大长]|太[多高低慢大长]|不可|不够|不满足|达不到|行不通|不能|没有收益|不支持|不符合|不足|无法|不一致|遗漏|丢失|瓶颈|代价|风险|下降|破坏|退化|仍然?|仅有|[<>]\s*\d|\b(?:failed|error|blocked|timed? out|slower|too \w+|broke|insufficient|cannot|couldn['’]t|missed|lost|regressed|overhead|stale|unacceptable|exceeded)\b)/i
export const proposed = /(?:未尝试|尚未|还未|还没|未验证|未实施|未执行|未测试|待验证|备选|仅(?:为|提出|建议)|暂不|计划尝试|可考虑|可以考虑|未定|待定|未决定|未选定|还没有决定|\b(?:not (?:yet )?(?:tried|tested|implemented|decided)|pending|proposed|untested|considering|undecided)\b)/i
export const conditional = /^(?:如果|若|假[如设]|假使|是否|能否|应该|比如|例如|举例|举个|示例|示范|请|待|你可以|我会在|等到|等.+后|when |if |should |example|for example|you (?:can|could|should)|would )|(?:通过|成功|达标|完成)后(?:再|才|就|将)|\b(?:might|would|could) (?:use|choose|adopt|switch)\b/i
export const rejected = /(?:放弃|排除|淘汰|未采用|不采用|不选|舍弃|弃用|不再(?:用|使用|继续|考虑|采用)|没有采用|否决|不予采纳|不可行|行不通|取消这|已回退|已回滚|不适合|\b(?:abandon(?:ed)?|ruled out|discarded|reject(?:ed)?|dropped|reverted|rolled back|not (?:chosen|selected|adopted|viable)|didn['’]t (?:choose|use|work))\b)/i
export const chosen = /(?:最终(?:决定)?(?:选(?:择|定|用)?|用|采用|保留|确定)|决定(?:采|选)?用|选定|已(?:经)?(?:采用|选用|选择|选定|落地)|采用(?:了|该|这|此)|选用(?:了|该|这|此)|选择了|^(?:采用|选用|保留$|是$)|\b(?:chose|picked|selected|adopted|settled on|went with|decided (?:on|to use)|final choice|chosen|kept|accepted)\b)/i
const negated = /(?:(?:尚未|未曾|不(?:能|会|要|再|是|打算|准备)?|没有|还没|并未|无需|避免|不能算)(?:被|算作|决定|直接|马上|最终|真正|已)?(?:选择|放弃|排除|选定|采用|选用|回滚|回退)|\b(?:never|not|didn['’]t|don['’]t) (?:yet )?(?:adopt|choose|select|reject|abandon|picked|revert|drop)\b)/i
export type Resolution = 'adopted' | 'discarded' | 'limited' | 'replaced' | 'planned' | 'reverted'
export function resolution(text: string, decisionCell = false): Resolution | undefined {
  if (conditional.test(text) || negated.test(text) && !/(?:不采用|没有采用)/.test(text)) return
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
export function publicLines(text: string) {
  const lines = stripCode(text).split('\n').filter(line =>
    !/^\s*(?:[|>]|[-*]?\s*\[(?:x| )\]|-{2,}\s*\|)/i.test(line) && !/\|.*\|/.test(line) &&
    // Keep explicit decisions like “- 已采用：事件订阅”. A color-key
    // entry such as “- 🔴 已放弃：展示失败原因” is only a legend.
    !(/^\s*(?:(?:[-+*•]|\d+[.)、])\s+)?\**\p{Extended_Pictographic}/u.test(line) && legend.test(prose(line))))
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
      .replace(/^(基于[^，,]{1,32}?)[，,]\s*(?=进一步|改为|改用|增加|加入|优化为|扩展为)/,'$1')
      .replace(/^(building on [^,]{1,36},)\s*(?:we |I )/i,'$1')
      .replace(/([，,])\s*(?=(?:但|而|之后|后[来续]|接着|于是|最后|再|然后|改|转|另|最终|所以|因此|然而|实际|结果|发现|实测|已|并|先|最初|起初|我|尝试|是?因为|由于|为[了使]|希望|目的是|以便|理由是|避免|无需|放弃|决定|采用|选用|why|but |so |then |instead |we |i |because |which |to |however ))/gi, '\n')
      .split(/\n|\s+(?=(?:but|because|so (?:I|we)|then (?:I|we)|instead (?:I|we))\s)/i)
      .map(x => x.trim()).filter(Boolean)
  })
}

export const named = /^(?:技术)?(?:方案|路线|选项|路径|方向|实验|option|approach|path|route|strategy|alternative)\s*([A-Z]\d*|\d+|[一二三四五六七八九十])(?:\s*[.、:：·\-–—)）]\s*|\s+)(.+)$/i
export const whyCue = /^(?:尝试(?:原因|动机|理由)|动机|原因|假设|目标|为什么(?:要)?试|理由|预期|why(?: try)?|rationale|motivation|hypothesis)\s*[：:]\s*(.+)/i
export const findingCue = /^(?:发现|验证|观察|结果|证据|实测|测试结果|实际发现|局限|限制|问题|evidence|finding|observation|result|outcome)\s*[：:]\s*(.+)/i
export const decisionCue = /^(?:取舍|结论|决策|去留|最终方案|最后选择|最终选择|decision|verdict|final choice|status)\s*[：:]\s*(.+)/i
export const rationale = /^(?:为什么|为何|why )?(放弃|淘汰|弃用|排除|采用|选定|选择|选用|保留|rejected|dropped|chosen|adopted)(?:的?(?:原因|理由|依据))?\s*[：:]\s*(.+)/i
export const discardName = /^(?:我(?:们)?)?(?:所以|于是|因此|最终|后来|最后|决定|已)?(?:放弃了?|排除了?|淘汰了?|弃用了?|(?:I |we )?(?:dropped|discarded|rejected|ruled out) )\s*([^，,。:：]{1,48})$/i
export const motive = /^(?:是?因为|由于|为了|目的是|希望(?:能|通过)?|以便|旨在|好处是|考虑到|这样可以|借此|用于|想通过|看中(?:的)?是|避免|来(?:解决|减少|降低|避免)|便于|只需|无需|能(?:直接|复用|避免|减少|降低)|because (?:of )?|to (?:avoid |reduce |save |prevent |allow |improve |keep |reuse |limit |isolate |support |cut |speed |get |make |ensure )|so that )/i
export const observed = /(?:实测|基准显示|已验证|确认了|发现|测得|可以正常|能正常|达标|已通过|[下降至为]\s*\d+(?:\.\d+)?\s*(?:%|ms|秒|倍)|\d+(?:\.\d+)?\s*(?:ms\b|%|秒|毫秒|MB\b)|\b(?:found|measured|works|passed|confirmed|observed|reduced|improved|succeeded|resulted in)\b)/i

export interface Attempt {
  title: string
  kind: 'try' | 'switch' | 'refine' | 'choose' | 'offer' | 'implement' | 'describe'
  key?: string
  base?: string
  tail?: string
  alternative?: string
}
export const clean = (value: string) => value.trim().replace(/^[「“‘「"'\s:：、]+|[」”’"'\s:：，,。;；]+$/g, '').trim()
const lead = /^(?:(?:所以|因此|于是|随后|另外|接着|但是|然而|之后|后来|然后|这次|现在|我这边|这一步|接下来|第一步|接下来再|so |instead |then |however )[,，:：\s]*)?(?:(?:我们?|I |we |I['’]ll |we['’]ll )(?:已经|也|再|又|就|还|先后|还会|会|将|准备|打算|正在|决定|have |will |also |am |are )?)?/i
const head: [Attempt['kind'],RegExp][] = [
  ['choose', /^(?:最终(?:决定)?(?:选择|采用|选用|选定|保留|使用|方案|用|选)|最后(?:选择|采用|选用)|决定(?:采|选)?用|已(?:经)?(?:采用|选定|选择|选用)|选定|采用了?|选择了?|选用了?|(?:finally |ultimately )?(?:chose|adopted|picked|selected|settled on|went with|decided (?:on|to use)|final choice:))[\s:：]*(.+)/i],
  ['switch', /^(?:(?:再|又|转而|转为|决定|随后|后续|也)?(?:转向|改用|改走|改试|切换到|换成|换用|改为|转而(?:使用|试用|尝试|用)?|改成)|switched to |switching to |moved to |pivoted to |instead (?:use|try) )\s*(.+)/i],
  ['refine', /^(?:(?:进一步|继续)?(?:改进为|细化为|优化为|改良为|扩展为|修正为|改进方案[：:]|改进版[：:])|refined (?:it )?(?:to |with )|extended (?:it )?with )\s*(.+)/i],
  ['try', /^(?:(?:最初|一开始|起初|最早|首先|先|优先|再|之前|曾经|也|又|还|同时)?(?:尝试(?:过|了)?|试过|试了|试用(?:了)?|试着|试(?:一下)?(?!验)|测试了|实验了|评估了|验证了)|(?:最初|一开始|起初|首先|先|原先|原来)(?:采用|使用|用了?|选择了?|走|做了?)|(?:(?:initially|first|also|next|originally) )?(?:tried|tested|evaluated|started with|experimented with|prototyped|try|used) )\s*(.+)/i],
  ['offer', /^(?:(?:备选(?:方案|路线)?|候选(?:方案|路线)?|另一(?:套|个|种|条)(?:方案|思路|路线|路径)|替代方案|可选方案|尝试方案|技术路线|做法|方案|路线|思路|alternative|approach|option|method)\s*[:：]\s*|(?:推荐|考虑过?|可考虑|可以考虑|建议尝试|建议先用|不妨试试|(?:also )?(?:considered|recommend) )\s*)(.+)/i],
  ['implement', /^(?:实现了|引入了|用上了|implemented |introduced |built |integrated )\s*(.+)/i],
]
function phrase(kind: Attempt['kind'], value: string, extra: Partial<Attempt> = {}): Attempt | undefined {
  const [first, ...rest] = value.trim().split(/[,，]|[：:]\s*(?=(?:便于|动机|实测|可以|只需|能够|避免|因为|为[了使]|希望|无需|达标|失败|为了|未|优点))|(?<!\d)[（(](?=[^）)]*(?:已|因|实测|放弃|采用|未))|\s+(?=to (?:avoid|reduce|keep|prevent|allow|save|speed|improve|limit|reuse|support|cut|isolate|ensure)\b)|(?=(?:因为|为了|以便|来减少|来避免|来解决|来降低|从而|因[^，,]+(?:放弃|被弃)))/i)
  const title = clean(first.replace(/^(?:先|采用|使用|用(?=\s|[A-Za-z「“]))\s*/,'').replace(/(?:，?但)?(?:因此|所以)?(?:已放弃|已排除|已采用)$/,'').replace(/\s+后$/,''))
  if (!/[\p{L}\p{N}]/u.test(title) || legend.test(title)) return
  if (!title || title.length > 80 || /^(?:这(?:套|个|条|种|一|样|里)|该(?:方案|方法|策略|路线)|它|原方案|当前|上面|如下|此方案|其他|另一种|以下|的|了|一下|同一|一些|几种|多种|两种|一个|没|是否|能否|the following|this (?:one|approach|solution|option)|it$)|验证能否|验证能还原|确认是否/i.test(title)) return
  if (/^(?:什么|哪些|哪条|哪一个|哪种|哪个|还是|此处|点击|这里|方式|原因|why |which |what )/i.test(title)) return
  if (/^(?:测试|检查|验证|查看|读[取文]|打开|运行|执行|重跑|确认|搜索|定位|观察|看一下|查一下|修复一下|重新运行|读取|查找|查看|跑一遍|npm |npx |git |cat |ls |rg |node |python |run |rerun |check |verify |read |inspect |look |test )/i.test(title)) return
  return { kind, title, tail: rest.join('，').trim(), ...extra }
}
export function attempt(line: string): Attempt | undefined {
  if (conditional.test(line)) return
  const lineBody = line.replace(lead, '').trim()
  if (rationale.test(lineBody) || whyCue.test(lineBody) || findingCue.test(lineBody)) return
  const explicit = lineBody.match(/^尝试(?:方案|路线)\s*[:：]\s*(.+)/)
  if (explicit) return phrase('try',explicit[1])
  const option = lineBody.match(named)
  if (option) return phrase('offer', option[2], { key: option[1].toUpperCase() })
  const refinement = lineBody.match(/^(?:在(.{1,40}?)基础上|基于(.{1,32}?)(?=进一步|改为|改用|增加|加入|优化为|扩展为)|building on (.{1,36}?),)\s*[,，]?\s*(?:我(?:们)?|继续|进一步|改用|改为|采用|引入|新增|换成|又|再|we |I )*\s*(.+)$/i)
  if (refinement) return phrase('refine', refinement[4], { base: clean(refinement[1] || refinement[2] || refinement[3]).replace(/的$/,'') })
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
      return phrase(kind, title, other ? { alternative: other } : undefined)
    }
  }
}
