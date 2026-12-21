import type { Direction, DirectionMap } from './directions.ts'
import type { Statement } from './directionFacts.ts'
import { anchors, concise, prose } from './directionText.ts'
import type { Insight, Topic } from './knowledge.ts'
import { hypothetical, statementLabel, statements, underway, type Point } from './narrative.ts'
import { brief } from './types.ts'

// Read the user's outline before prose() removes Markdown list markers.
// A procedure, a code block or a list of files is not a list of questions.
const marker = /(?:^|\n|[：:；;。？！?]\s*|[ \t]+(?=\d{1,2}[.)、]))[ \t]*(?:#{1,5}\s*)?(?:\*{0,2}(?:[（(]?\d{1,2}(?:[）)、．]|\.(?!\d))|[一二三四五六七八九十]+、|问题\s*[一二三四五六七八九十\d]+[：:])|[-*•]\s+)[ \t]*/g
const asks = /[?？]|为何|为什么|如何|能否|是否|不够|局限|限制|偏[窄弱高低狭]|质疑|争议|难点|缺陷|瓶颈|困境|过于|不足|\b(?:why|whether|limitation|concern|weakness)\b/i
const procedure = /^(?:打开|关闭|运行|执行|安装|下载|提交|推送|启动|重新启动|部署|npm |git |pip |run |install |open |commit |push )/i
const withoutCode = (text: string) => text.replace(/(\x60{3}|~~~)[\s\S]*?(?:\1|$)/g, '\n')

function outline(s: Statement) {
  const text = withoutCode(s.text)
  const marks = [...text.matchAll(marker)].filter(m => !/(?:theorem|lemma|figure|section|定理|图|表|引理)$/i.test(text.slice(0,m.index)))
  const listed = marks.length >= 2
  const parts = listed
    ? marks.map((m,i) => text.slice(m.index + m[0].length, marks[i+1]?.index))
    : text.match(/[^。！？!?\n；;：:]+[?？]/g) || []
  if (parts.length < 2 || parts.length > 24) return
  const intro = prose(text.slice(0, listed ? marks[0].index : text.indexOf(parts[0])))
  const items = parts.map(part => prose(part)).filter(item =>
    item.length >= 3 && /\p{L}/u.test(item) && !procedure.test(item) && !/^(?:[A-Z]:\\|[./\\]|[\w.-]+\.\w+$)/i.test(item))
  const hasPrompt = /(?:问题|疑问|质疑|不足|难点|挑战|局限|争议|论文|审稿|questions?|concerns?|criticisms?|paper|reviewer)/i.test(intro)
  if (items.length < 2 || (!hasPrompt && items.filter(item => asks.test(item)).length < 2)) return
  return { intro, items }
}

function heading(item: string) {
  const first = item.split(/[：:\n。！？?；;]/)[0].trim()
  return concise(first.length >= 3 && !/^(?:问题|疑问|质疑)\s*[\d一二三四五六七八九十]+$/.test(first) ? first : item, 54)
}

// Keep numbers attached to their object. "Theorem 2" is not a match for
// "Theorem 1", even though nearly all the other words might be shared.
const numbered = (text: string) => [...text.toLowerCase().replace(/theorem/g,'定理').replace(/lemma/g,'引理')
  .matchAll(/(?:定理|引理|命题|假设|推论|实验|图|表|章节|proposition|figure|experiment|section)\s*\d+(?:\.\d+)*/g)]
  .map(m => m[0].replace(/\s/g,''))
const generic = /^(?:问题|这个|方法|结果|情况|是否|能否|如何|可以|还是|如果|需要|已经|验证|证明|定理|论文|限制|目前|可能|theorem|lemma|paper|mathrm|frac|left|right|will|would|does|are|what|why)$/
function words(text: string) {
  const keys = anchors(text)
  if (/(?:双|两|多|任意|不同|[2-9])个?人|人数/.test(text)) keys.add('人数')
  for (const key of keys) if (generic.test(key)) keys.delete(key)
  return keys
}

function matcher(items: string[]) {
  const subjects = items.map(item => ({ ids: numbered(item), title: words(heading(item)), all: words(item) }))
  const unique = new Map<string,number>()
  for (const [i,s] of subjects.entries()) for (const key of s.all) unique.set(key, unique.has(key) ? -1 : i)
  return (text: string) => {
    const ids = numbered(text)
    if (ids.length) {
      const named = subjects.flatMap((s,i) => s.ids.some(id => ids.includes(id)) ? [i] : [])
      if (named.length || subjects.some(s => s.ids.length)) return named.length === 1 ? named[0] : -1
    }
    const ordinal = text.match(/第([一二三四五六七八九]|\d+)个?(?:问题|质疑|疑问)/)
    if (ordinal) return (Number(ordinal[1]) || '零一二三四五六七八九'.indexOf(ordinal[1])) - 1
    const scores = subjects.map(() => 0)
    for (const key of words(text)) {
      const i = unique.get(key)
      if (i == null || i < 0) continue
      scores[i] += subjects[i].title.has(key) || key.length >= 4 || key === '人数' ? 2 : 1
    }
    const best = Math.max(...scores)
    return best >= 2 && scores.indexOf(best) === scores.lastIndexOf(best) ? scores.indexOf(best) : -1
  }
}

function evidence(p: Point): Insight | undefined {
  const { source, rank } = p
  const text = p.topic ? p.topic + '：' + p.text : p.text
  if (text.length < 4 || underway.test(p.text) || hypothetical.test(p.text) ||
      /(?:脚本|编译|打包|构建|单元测试).{0,15}(?:成功|通过|完成|跑通)|(?:运行|执行)(?:完|了).{0,15}脚本/.test(text)) return
  let kind: Insight['kind']
  if (source.type === 'plan' || p.kind === 'plan' || /可以(?:直接|进一步)?(?:研究|尝试|探索|验证)|优先攻关/.test(text)) kind = 'proposal'
  else if (p.kind === 'open' || /可能|猜想|推测|疑似|尚无|未证明|未证实|待复核|需要重查|不能断言|是否|能否|\b(?:may|might|conjecture|possibly|unproven|not (?:yet )?proven)\b/i.test(text)) kind = 'open'
  else if (p.kind === 'trial') kind = 'proposal'
  else if (p.kind === 'constraint' || /反例|不成立|不适用|只覆盖|仅覆盖|只对|仅对/.test(text)) kind = 'limit'
  else if (p.kind === 'progress' && !/成立|构造|推导出|得到|给出|推广到|证明了|存在|等价|满足/.test(text)) return
  else kind = 'knowledge'
  return { kind, text, rank, sources: [{ source, label: statementLabel(source), text, quote: source.text.includes(text) }] }
}

// A heading may identify the subject of subsequent sentences. Never carry
// this context into another message, or across an explicit conflicting ID.
function* passages(source: Statement) {
  for (const block of withoutCode(source.text).split(/(?=^#{1,6} +)/m)) {
    const section = block.match(/^#{1,6} +(.+)/)?.[1]
    for (const p of statements({ ...source, text:block })) {
      const subject = [p.topic,p.text].join(' ')
      yield { point: { ...p, source }, subject: section && !numbered(subject).length ? section + ' ' + subject : subject }
    }
  }
}

function questions(g: Direction) {
  const request = g.request
  if (!request) return
  const set = outline(request)
  if (!set) return
  const match = matcher(set.items)
  const topics: Topic[] = set.items.map((item,i) => ({
    id: 'question/' + request.id + '/' + (i+1), number: i+1, label: heading(item),
    question: request, side: g.side, problem: brief(item, 350), insights: [],
  }))
  for (const s of g.facts) {
    if (s.type !== 'answer' && s.type !== 'progress' && s.type !== 'plan') continue
    for (const {point, subject} of passages(s)) {
      const topic = topics[match(subject)]
      if (!topic) continue
      const insight = evidence(point)
      if (!insight || topic.insights.some(i => i.kind === insight.kind && i.text === insight.text)) continue
      topic.insights.push(insight)
      // Bound repeated status updates, retaining independent findings and gaps.
      const same = topic.insights.filter(i => i.kind === insight.kind)
      if (same.length > 10) topic.insights.splice(topic.insights.indexOf(same[0]),1)
    }
  }
  return { topics, intro: set.intro }
}

export function explicitQuestions(map: DirectionMap, reviewedThrough?: number) {
  const remaining: Direction[] = [], topics: Topic[] = [], sides: Topic[] = []
  let title: string | undefined
  const first = map.goals.find(g => !g.side && g.request) || map.goals.find(g => g.request)
  for (const g of map.goals) {
    const reviewed = !g.side && reviewedThrough != null && Number(g.id.split(':').at(-1)) <= reviewedThrough
    const result = !reviewed && questions(g)
    if (!result) { remaining.push(g); continue }
    if (g.side) sides.push(...result.topics)
    else topics.push(...result.topics)
    if (g !== first) continue
    const name = map.conversationTitle
    const intro = result.intro.split(/[。\n]/)[0].replace(/[：:]$/,'')
    title = name && name.length <= 60 && !/^(?:Codex · |未命名)|\.jsonl?$|…$/.test(name) &&
      (/(?:论文|研究|paper|study)/i.test(name) || !intro) ? name : intro ? concise(intro,64) : g.title
  }
  if (topics.length || sides.length) return { topics, sides, remaining, title }
}
