import { brief } from './types.ts'

// Extractive labels only. Keep the source landmark for every excerpt; never
// generate goals, motives or success claims from a command's exit status.
export function prose(raw: string) {
  return raw.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, ' ')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/https?:\/\/[^\s，。；、)]+/gi, '').replace(/<image\b[^>]*>|<\/image>/gi, '')
    .replace(/^(?:\s*(?:#{1,6}|[-+*>]|\d+[.)、])\s+)+/gm, '')
    .replace(/[*`~]{1,3}/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim()
}

const trim = (s: string) => s.trim().replace(/^[：:，,、\s]+|[，。；：！？!?;,\s]+$/g, '')
const filler = /^(?:好[的吧]?|可以|收到|明白(?:了)?|完成|没问题|需要注意的是|可以的|接下来|okay|sure|yes|done|here['’]s (?:the |my )?(?:plan|summary))$/i
export function sentences(text: string) {
  return prose(text).split(/[\n。！？!?；;]+|(?<=[a-z0-9)])\.\s+(?=[A-Z])/i)
    .map(trim).filter(s => s && !filler.test(s) && !/^(:{2}|[|#<>]|[{[]["{]|(?:[A-Z]:\\)|\/(?:usr|home|Users)\/)/.test(s))
}

export function concise(s: string, length = 64) {
  const text = trim(s).replace(/^(?:我(?:们)?(?:会|将|打算|准备|要|正在|来|想要?)|接下来我(?:会|要)?|现在我(?:会|在)?|我这边|I(?:['’]ll| will| am)\b|We(?:['’]ll| will| are)\b)\s*/i, '')
  if (text.length <= length) return text
  const parts = text.split(/([，,、：])/)
  let lead = parts.shift() || ''
  while (parts.length && lead.length + parts[0].length + parts[1].length <= length) lead += parts.shift()! + parts.shift()!
  return lead.length > Math.min(18, length / 2) ? brief(lead, length) : brief(text, length)
}

export const followUp = /^(?:请?(?:只)?(?:复盘|回顾|总结)(?:刚才|这个|本次|当前|之前).{0,24}(?:技术路线|方案取舍|尝试过的方案)|(?:继续(?:吧|做|推进|优化|进行|执行)?|好(?:的|啊)?|是的|按(?:你|原|此).{0,12}(?:来|做|办|继续|执行)|就按这个|没问题|可以|确认|同意|行|对|ok(?:ay)?|go ahead|sounds good|keep going|continue|yes)[。\s！!.]*$)/i
export const clarification = /^(?:不[，,]|不对|(?:我|其实我)?(?:的意思是|是说|说的是|指的是|想说的是|要的(?:是|不是))|(?:这|现在|你|目前|上[一个]版).{0,80}?[，,。；]\s*我(?:真正)?(?:要的|指的|想要的)是|不是.{1,58}(?:而是|是|我要)|改成|改为|换成|换个|不要.{1,45}(?:而是|改|换)|I (?:meant|mean)|not .{1,50} but |instead[,\s]|actually[,\s])/i
const goalPhrase = /(?:^|[，,：:]\s*)(?:我(?:想要|希望|想|要|需要)(?:的是)?|请(?!求|示|假|问)(?:帮我)?|帮我|I (?:want|need)(?: you)? to |please )\s*(?:能够|能|让我|直接|帮我|可以)?\s*(.+)/i
const goalAction = /(?:^|[，,：:]\s*)((?:开发|设计|实现|创建|新建|制作|解决|修复|排查|重构|优化|增加|新增|提供|添加|把|改进|支持|接入|构建|分析|研究|调查|比较|验证|生成|完成|部署|发布|集成|改造|改成|切换到|展示|显示|可视化).{3,})/
export function objective(text: string, fallback: string) {
  const lines = sentences(text)
  const wanted = lines.map(l => l.match(goalPhrase)?.[1]).find(x => x && x.length > 3)
  const action = lines.map(l => l.match(goalAction)?.[1]).find(Boolean)
  const chosen = wanted || action || lines[0] || prose(fallback) || '对话目标'
  return concise(chosen.replace(/^(?:有(?:没有)?(?:办法|方法|可能)|能不能|可不可以|是否可以|能否|请问|可否|麻烦你|我的意思是|我是说|我要的是)\s*/,'')
    .replace(/(?:那种|那样|就行了|可以吗|吗|呢|吧)$/, ''), 68) || brief(chosen, 68)
}

export const switchCue = /(?:^|[，；:：,]\s*)(?:所以|因此|现在|接下来|决定|so |instead,? )?(?:我们?|I |we )?(?:会|将|准备|决定|需要|选择|will )?\s*((?:改用|转(?:向|而)|换用|改走|换一种|换一条|改为|切换到|改试|另一(?:个|条|种)方案|switch(?:ing|ed)? to\b|instead[ ,]+(?:of .{1,50}, )?(?:use|try|using)\b|try (?:another|a different)\b).*)/i
export const revisitCue = /^(?:回到此前|重试(?:这个|原|之前)|重新(?:尝试|评估|验证)(?:此前|之前|旧|原)|revisit(?:ing)?\b|retry(?:ing)?\b)/i
export const alternativeCue = /^(?:备选(?:路线|方案|实验|路径)?[：:]|(?:方案|路线|方向|选项|路径)\s*(?:[A-Z\d]|[一二三四五六])[.、:：\s·]|(?:(?:alternative|option|approach|path)\s+[A-Z\d]\b))|尚未尝试|仅为建议|可以考虑|未实施的方案|\b(?:proposed alternative|not (?:yet )?tried)\b/i
export const rejectCue = /(?:放弃|已排除|改回|回退到|未采用|不再(?:采用|使用|继续)|不可行|行不通|不合适|不适合|无法满足|不满足|否决|没有收益|未能达标|不达标|驳回|\b(?:abandoned|ruled out|rejected|reverted|did not work|didn't work|not viable)\b)/i
export const resultCue = /(?:完成(?:了|开发|验证|安装|打包|接入|实现|发布|部署|迁移|修复)|已(?:经)?(?:实现|发布|部署|支持|接通|修复|修正|解决|找到|验证|通过|生成|安装|注册|上线|完成|打开|切换|推送|确认|加入|集成|恢复|提交|更新|生效)|实测|达标|验证(?:了|通过)|成功|已生效|测试通过|检查通过|修好|已确认|可以(?:正常|直接)|能(?:直接|正常)|生效了|根因|原因是|结果是|从.{1,40}(?:降|增|升|缩短)至|\b(?:verified|fixed|completed|implemented|found|released|deployed|passed|resolved|reduced|works|built|shipped|root cause)\b)/i
export const problemCue = /(?:但(?:是)?|发现|因为|由于|问题|限制|风险|失败|未通过|无法|不足|冲突|不一致|缺(?:少|乏)|丢失|瓶颈|超时|太慢|不支持|不能|受阻|没有(?:达到|成功|权限)|\b(?:failed|error|because|could(?:n't| not)|cannot|blocked|slower|missing|incorrect|mismatch|bottleneck)\b)/i
export const futureCue = /(?:接下来|下一步|我(?:会|要|将|先|打算|准备)|计划(?:先|把|将|增加|是|做)|准备(?:先|把|改|试)|优先(?:尝试|检查)|打算|建议(?:先|尝试|改)|尚(?:未|需)|还(?:需|要)(?:要)?|待(?:核对|确认|验证|检查)|\b(?:next|I['’]ll|I will|we will|plan to|still need|remaining|TODO|pending)\b)/i
const decisive = /(?:采用|改用|选择|决定|定位到|找到了|识别到|确定|保留|改成|原因|确认|关键|需要|应该|推荐|改为|优先|而是|所以|因此|\b(?:use|choose|chosen|decided|recommend|prefer|instead|enable)\b)/i
const concrete = /(?:\d+\s*(?:个|项|条|次|ms\b|%|秒|分钟).{0,40}(?:得到|降到|缩短|提高|减少|归出|归为|分成|识别出|通过)|(?:我|我们)(?:新?加了|加入了|补了|实现了|修复了|接通了)|已(?:把|将).{2,36}(?:接入|改为|切换到|迁移到|集成到)|(?:降到|降至|提升至|缩短至|减少到|减至|提高到)\s*\d+)/i

// Only show milestones whose object can be read directly from the statement.
// Avoid extracted fragments ending halfway through an instruction or filename.
export function milestone(text: string) {
  const lines = sentences(text).slice(0, 5)
  const patterns = [
    /^(?:我(?:们)?(?:还|也)?|现已|已(?:经)?)?(?:新?加了|新增了?|加入了|补了|实现了|修复了|接通了|加上了|增加了|补上了|补齐了)\s*([^，。；：,]{3,44})/,
    /^(.{3,30}?)(?:已(?:经)?|现已)(?:接通|接入|打通|上线|落地|支持|生效|可用|就绪|修正|修复)/,
    /(?:^|[，,：:])(?:所以|因此|现在|接下来)?(?:我(?:们)?(?:会|要|将|准备|打算))?((?:先(?:读|验证|排查|分析|检查|定位|实现|测试|修复|比较|尝试)|重点(?:排查|检查)|优先(?:解决|修复)|采用|选用|改用|改走|转向|按.{1,8}隔离)[^，,：:]{2,39})/,
    /^(?:I |we )?(?:added|implemented|fixed|tested|verified|integrated|isolated) (.{3,40}?)(?:[,.]|$)/i,
  ]
  for (const pattern of patterns) {
    for (const line of lines) {
      const name = line.match(pattern)?.[1]?.trim().replace(/^[“「]|[”」]$/g, '')
      if (name && name.length <= 32 && !/[的与及在、/“「]$/.test(name) && !/^(这个|这两|它|两者|也|这处)/.test(name)) return name
    }
  }
}

// Named alternatives can be compared in a single answer. Separating only on
// newlines/explicit punctuation avoids turning a mention of "方案 B" into a branch.
const named = /^((?:方案|路线|选项|路径|方向|实验|option|approach|path)\s*([A-Z\d]|[一二三四五六七八九十]))[.、:：\s·\-–—]+(.+)$/i
const selected = /(?:已(?:经)?(?:选择|采用|选用|选定|决定)|(?:最终|决定|选择|优先)(?:采用|选用|保留)|选用这个方案|采用该方案|选定此方案|已实施|已落地|\b(?:chosen|selected|adopted|implemented)\b)/i
export function alternatives(text: string) {
  const lines = sentences(text)
  const items = lines.flatMap(line => {
    const m = line.match(named)
    if (!m) return []
    const title = m[3].split(/[，,（(]/)[0].trim()
    if (!title) return []
    return [{ key: m[2].toUpperCase(), line, title: concise(title, 54), excluded: rejectCue.test(line),
      picked: selected.test(line) && !/(?:尚未|不会|不能|没有|不建议|\bnot\b|\bnever\b)/i.test(line) }]
  })
  if (items.length < 2 || new Set(items.map(i => i.key)).size !== items.length) return
  return { items, conclusion: lines.filter(line => !named.test(line)).join('。') }
}

export function pickedOption(text: string) {
  if (/(?:未|没有|不|别)(?:再|要|能|建议)?(?:选择|选定|选用|采用|保留|使用)|\b(?:not|never|don't)\s+(?:choose|use|select)\b/i.test(text)) return
  return text.match(/(?:^用户选择：|(?:选择|选定|选用|采用|保留|最终选|决定用|改用|使用|choose|chose|picked|select(?:ed)?|use)\s*)(?:方案|路线|选项|路径|方向|option|approach|path)?\s*([A-Z\d一二三四五六七八九十])(?=[\s，,：:。；、！？.!?]|$)/i)?.[1].toUpperCase()
}

/** A single public recap may contain both the failed attempt and its replacement. */
export function transition(text: string, pivot: string) {
  const lines = sentences(text)
  const i = lines.findIndex(line => line.endsWith(pivot))
  if (i < 0) return
  const prefix = trim(lines[i].slice(0, -pivot.length).replace(/(?:所以|因此|现在|接下来|决定|so |instead,? )?(?:我们?|I |we )?(?:会|将|准备|决定|选择|will )?\s*$/i, ''))
  const before = [...lines.slice(0, i), prefix].filter(Boolean)
  const initial = before.find(l => /(?:先试|起初|最初|首先|先用|先尝试|尝试了|原(?:先|来)|一开始|initially|first (?:tried|used)|we tried|started with)/i.test(l))
  const reason = before.findLast(l => problemCue.test(l) || rejectCue.test(l))
  return {
    initial: initial?.split(/[,，](?=(?:但|结果|发现|却|由于|因为|未|不|只有|but |which |however |because ))/i)[0],
    reason, rejected: before.some(l => rejectCue.test(l)),
    next: readStatement([pivot, ...lines.slice(i + 1)].join('\n')),
  }
}

export function effect(text: string, focus: string) {
  return sentences(text).slice(1, 4).find(line => !line.includes(focus) &&
    /(?:可以|你能|支持|现在能|现在可|会区分|用于|从而|\b(?:so that|can now|allows|enables)\b)/i.test(line))
}

export function remaining(text: string) {
  return sentences(text).flatMap(line => line.split(/[，,]\s*/)).find(line =>
    /^(?:(?:但|不过|目前|现在|其中|本次|暂时|还有|有一项|yet )\s*)?(?:尚未|仍(?:未|需)|还(?:没有|没|需|要确认)|待(?:核对|确认|验证|检查)|未(?:实测|测试|验证|覆盖|确认)|下一步[：:]?|\b(?:still (?:need|missing|pending)|not (?:yet )?(?:tested|verified)|remaining|to do|todo)\b).{2,}/i.test(line))
}

export interface Reading {
  lead: string
  point: string
  reason: string
  next: string
  outcome: string
  pivot: string
  rejected: boolean
  alternative: boolean
  retry: boolean
}

export function readStatement(text: string): Reading {
  const lines = sentences(text).filter(l => l.length >= 2)
  const lead = lines[0] || ''
  const pick = (pattern: RegExp) => lines.find(l => pattern.test(l)) || ''
  const pivot = lines.slice(0, 3).map(l => l.match(switchCue)?.[1])
    .find(s => s && !/^(?:另一.|替代)(?:方案|路线)[、，,]/.test(s)) || ''
  const reason = pick(problemCue) || pick(rejectCue)
  const next = pick(futureCue)
  const outcome = lines.slice(0, 3).find(l => (resultCue.test(l) || rejectCue.test(l) || concrete.test(l)) &&
    !/^(?:如果|若|还未|尚未|待|需要|我会|接下来|请|将要|未能|目前还没|还没|是否|能否|计划|if |when |will |I will|I['’]ll)/i.test(l) &&
    !/(?:后|再)(?:会|将|再)?(?:确认|检查|验证|发布)|(?:未|没有|不能|不算|无法)(?:完成|通过|确认|验证|成功)|避免.{0,42}(?:当成|误|提前)|\b(?:not|never) (?:yet )?(?:verified|passed|fixed|completed|implemented)/i.test(l)) || ''
  const point = pivot || outcome || pick(decisive) || reason || next || lead
  return { lead, point, reason, next, outcome, pivot,
    rejected: !!pick(rejectCue), alternative: alternativeCue.test(lead), retry: revisitCue.test(lead) }
}

/** Distinct phrases let a late answer return to an interrupted goal in the same turn. */
export function anchors(value: string) {
  const result = new Set<string>()
  const tokens = value.toLowerCase().match(/[\u3400-\u9fff]+|[a-z][a-z0-9_-]{2,}|v?\d+(?:\.\d+)+/g) || []
  for (const token of tokens) {
    if (/^[\u3400-\u9fff]/.test(token)) {
      for (let i = 1; i < token.length; i++) result.add(token.slice(i - 1, i + 1))
    } else if (!/^(?:this|the|and|for|with|that|from|not|you|can|how|your|codex|use|please|using)$/.test(token)) result.add(token)
  }
  return result
}
