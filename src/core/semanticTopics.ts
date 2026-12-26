import type { RouteMap, RouteNode } from './routeMap.ts'
import { sentences } from './directionText.ts'
import type { Direction } from './directions.ts'
import type { Statement } from './directionFacts.ts'
import type { SolutionTree } from './solutions.ts'
import { goalContext } from './solutionEvidence.ts'
import { similarity, type TopicEncoder } from './topicEncoder.ts'

// UI verbs, project-wide requests and measurements are poor topic keys. Keep
// the object ("搜索") separate from the requested improvement ("快一点").
const action = /^(?:(?:继续|再|请|帮我|给我|麻烦|现在|需要|我要|让|确保|这里|这个|上次的|每个|把|将|查看|新建|新增|添加|增加|完善|修复|支持|开发|重构|设计|解决|降低|缩短|减少|提升|改进|提高|优化|调整|整合|实现|改造|清理|展示|接入|处理|改成|改为|显示|改下|可视化|改进一下|一下|一个|一款|页面上|界面上|方面的|多层|技术|默认|批量|修好|改善|让人|在|针对|关于|为|给|加速|改良|允许|提速)|(?:can you|please|also|improve|reduce|fix|repair|improve|optimize|update|support|add|implement|the|a|an|faster|speed up|make|change|enable|adjust|increase|lower|refactor|show)\s+)+/i
const problem = /(?:有(?:个|些|很大|点)?问题|异常|失败|报错|错误|太慢|很慢|不够快|不工作|不生效|有点慢|有问题|不行|出错|重叠|卡顿|问题|更快|快一点|快一些|优化|改造|一下|功能|性能|方案|细节|样式|体验|配置|改进|的囊括|faster|issues?|errors?|bugs?|broken|failures?|failed|failing|problems?)$/i
const metric = /(?:耗时|延时|时延|响应时间|响应速度|查询时间|速度|延迟|latency|speed|response time|time taken|duration|performance)$/i
const qualifier = /(?:树|画布|面板|模块|页面|列表|记录|管理|策略|系统|服务|缓存|接口|组件|流程|界面|入口|展示|按钮|文件|历史|功能|功能卡片|方法|方案|模式|布局|消息|图片|用户|版本|菜单|动画|面板|列表页|页面|工具栏|侧边栏|\b(?:tree|chart|page|menu|panel|list|history|settings|cache|service|system|api|component|button|layout|app|mode|view|manager|screen|component|module))$/i
const weak = /^(?:目录|实现|布局|插件|界面|页面|检查|验证|切换|功能|测试|优化|配置|显示|改进|问题|技术|目标|项目|默认|系统|工具|性能|状态|结果|方案|分组|合并|内容|设计|平台|使用|更新|入口|版本|首屏|面板|默认入口|工作区|任务|上一步|按钮|模型|执行|展示|整理|默认画布|agent|api|ui|app|system|bug|fix|speed|test|update|change|code|feature|frontend|backend)$/i
const specific = (s: string) => [...s].length >= 2 && !weak.test(s) && /[\p{L}]/u.test(s)
const strip = (s: string) => s.replace(/[「」“”"'《》【】]/g,'').replace(/\s+/g,' ').trim()
  .replace(/^(?:现在|目前)?(?:还是|仍然|依然|仍|还有)?有?(?:很多|大量|一堆|好多|不少|几个|一些)(?:空白?|重复|失效|错误|损坏|缺失|多余|无效)的(?=.{2})/,'')
function subjectOf(text: string) {
  const original = strip(text).split(/[，,。；;：:!?？]/)[0]
    .replace(/^(?:支持)?对(.+?)的(?:囊括|支持|接入|集成|处理|合并|解析|识别|管理)$/,'$1')
  if (/^(?:全局|全部|所有|任意|选中|选择|各个|每个).{0,18}右键(?:菜单|复制|添加|粘贴|操作|选择)/.test(original)) return '右键菜单'
  const t = original.replace(action,'').replace(/^(?:界面|页面|面板)(?:展示|显示|用于|来)/,'').trim()
  const part = t.split(/(?:要|默认|需要|支持|还是|能否|可以|换成|改成|改为|也要|不要|增加|现在|无法|直接|如何|为什么|能不能|的(?:内容|默认|图例|颜色)|\b(?:which|that|does not|is too|should|with|when|by)\b)/i)[0].trim()
  const compound = part.match(/^(.{1,12}?(?:树|菜单|面板|侧边栏|工作区|页面|边界|窗口|编辑器|管理器|服务端))(?=的|内容|面板|默认|上|里|中|布局|有|新增|支持|显示|优化|分类|交互|主题|高亮|里|分组|标题)/)?.[1]
  return (compound || part || original).replace(/的$/, '').trim()
}

/** Use the same named subject for a follow-up complaint and its heading.
 * This is a lexical alias, not permission to transfer a method's result. */
export const topicSubject = (s:string) => subjectOf(s).replace(problem,'').trim()

interface Topic {
  label: string
  key: string
  object: string
  comparable: boolean
  domain?: string
  intent: boolean
  vector: Float32Array
  stem: Float32Array
  tokens: string[]
}
function topic(text:string, model:TopicEncoder): Topic {
  const label = subjectOf(text)
  const normal = label.toLowerCase().replace(problem,'').trim()
  const intent = metric.test(normal) || /(?:太慢|更快|卡顿|加速|快一点|slow|faster|speed up)/i.test(text)
  const key = normal.replace(metric,'').trim().replace(/的$/,'')
  const stem = key.replace(qualifier,'').replace(/的$/,'').trim()
  const object = stem.length >= 2 ? stem : key
  const vector = model.embed(key)
  const comparable = specific(key) && !/(?:[、/＋+]|[^和与]{2,}[和与][^和与]{2,}|\band\b)/i.test(key)
  const domain = key.match(/(?:前端|后端|安卓|苹果|服务端|客户端|生产环境|测试环境|desktop|mobile|android|ios|frontend|backend|client|server)/i)?.[0]
  return { label: specific(normal) && !/[a-z]/i.test(label) ? normal : label, key, object, intent,
    comparable, domain, vector, stem:object===key ? vector : model.embed(object), tokens:model.tokens(key) }
}
// Exact keys are resolved by nearest() before comparing distinct topics.
function affinity(a:Topic, b:Topic, embed:(text:string)=>Float32Array) {
  if (!b.comparable) return 0
  if (Math.max(a.object.length,b.object.length) > Math.min(a.object.length,b.object.length) * 2.5) return 0
  if (a.domain && b.domain && a.domain !== b.domain) return 0
  const semantic = similarity(a.vector,b.vector)
  const objects = a.stem === a.vector && b.stem === b.vector ? semantic : similarity(a.stem,b.stem)
  if (semantic < .19 && objects < .42) return 0
  if (semantic > .5 && /[图树]$/.test(a.key) && /[图树]$/.test(b.key) &&
      a.key.length >= 3 && a.key.slice(0,-1) === b.key.slice(0,-1)) return semantic
  // A frequent noun can dominate the mean embedding. Compare what is
  // *different* as well: image cropping and image upload are distinct.
  const common = a.tokens.filter(t => t.length >= 2 && !t.startsWith('##') && b.tokens.includes(t))
  if (common.length) {
    const rest = (terms:string[]) => terms.filter(t => !common.includes(t)).join(' ').replace(/ ##/g,'')
    const left = rest(a.tokens), right = rest(b.tokens)
    if (left && right && similarity(embed(left),embed(right)) < .24) return 0
  }
  // Shared labels like "树", "cache" or "失败" do not identify the
  // underlying object. Require meaningful agreement after removing them.
  if (a.key !== a.object && b.key !== b.object && objects < .19) return 0
  if (a.intent && b.intent && objects >= .22 && semantic >= .19) return .6 + objects * .35
  if (a.object === b.object && specific(a.object)) return Math.max(.76, semantic)
  if (objects > .42 && semantic > .32) return .55 + objects * .45
  if (semantic >= .58 && objects >= .26) return semantic
  return 0
}

interface Aim { title:string; request?:Statement }
const areaName = (s:string) => s.replace(/^(?:已(?:经)?验证|复测|验证了|现已支持|已实现|已完成)/,'')
const goalClause = (text:string) => text.replace(/^修复(?:很多|大量|一些)?[“”「」"'](.+?)[“”「」"']的?问题$/,'$1')
  .replace(/^(?:我(?:真正)?要的是|我的意思是|我指的是|我说的是|我要|我想要|我希望|请你)/,'')
const goalSubject = (s:string) => subjectOf(goalClause(s))
  .replace(/(?:未记录|未填写|未提供|缺失)(?=、|$)/g,'').replace(/、\s*无(.+?)记录$/,'与$1')

// Compact headings often omit determiners ("合并这些记录" → "合并记录")
// or use a different verb. Match a *unique* explicit phrase, not a fuzzy
// similarity between full replies, which may discuss several other goals.
function recapAim(area:string, goals:Direction[]):Aim | undefined {
  const key = (s:string) => strip(s).toLowerCase().replace(/\s+|[这那][些类批]|[几数两三四五六\d]+个(?:阶段|步骤|版本|模块)的/g,'')
    .replace(/^(?:ai|智能|自动)(?=合并|去重|分组|归并|提取|整理|修复)/,'')
  const heading = key(area)
  const object = heading.replace(/^(?:补齐|补全|提取|恢复|还原|改进|去除|修复|增加|新增|显示|高亮|纳入|优化|最近|最新)/,'')
  if (object.length < 4 || !specific(object)) return
  const matches = goals.flatMap(g => {
    if (!g.request) return []
    const lines = sentences(g.request.text).slice(0,12)
    const targets = lines.map(l => goalSubject(l))
    const named = targets.find(t=>t.length <= 18 && key(t).endsWith(object))
    if (!named && !lines.some(l=>key(l).includes(heading))) return []
    const primary = subjectOf(g.title)
    const title = specific(primary) && heading.endsWith(key(primary)) ? primary : named || primary
    return specific(title) && title.length <= 20 ? [{title,request:g.request}] : []
  })
  return matches.length === 1 ? matches[0] : undefined
}

// A prompt may request two unrelated fixes. Likewise a recap may describe
// several earlier tasks. Match only the heading/goal; the action, verdict and
// sources always travel together, never inferred from another task's result.
export function attributeTopics(tree:SolutionTree, earlier:Direction[], model:TopicEncoder) {
  const {task, routes} = tree
  const request = task.request
  const assignments = new Map<string,Aim>()
  if (!request) return assignments
  const clauses = sentences(request.text).slice(0,12)
  const primary = subjectOf(task.title)
  const aims = clauses.map(text => {
    const reference = specific(primary) && text.includes(primary) && /(?:这些|那些|这批|这几[个条种]|这[类种])/.test(text)
    return {text,title:reference ? primary : goalSubject(text)}
  })
    .filter(a => specific(a.title) && a.title.length <= 20 && !/^(?:不要|而且|参考|还有|例如|我|所有内容|让人|比如)/.test(a.title))
  const split = new Set(aims.map(a=>a.title)).size > 1 && !/(?:不要只是|不是要|我要的是|而是|instead of|rather than)/i.test(request.text)
  const areas = new Map<string,Set<string>>()
  for (const r of routes) if (r.area) {
    const key = r.origin.source.id
    if (!areas.has(key)) areas.set(key,new Set())
    areas.get(key)!.add(r.area)
  }
  const prior = earlier.slice(-12).reverse()
  const setContext = (node:typeof routes[number], source:Statement, text:string) => {
    // A heading that names a different part of a compound request is a
    // stronger cue than an adjacent sentence inferred to be its cause.
    if (split && node.why?.basis === 'inferred' && node.area && text.includes(node.area) &&
        !node.why.text.includes(node.area) && /^再/.test(node.origin.text)) {
      node.why = undefined
      node.context = undefined
    }
    if (source!==request && node.area && !node.why && node.context?.label==='问题' &&
        !node.context.proof.text.includes(node.area) && !node.context.proof.text.includes(node.title))
      node.context=undefined
    if (node.why || node.context && node.context.proof.basis !== 'user') return
    // A missing-value marker quoted in a bug report is the user's
    // complaint, not a missing parser field. Preserve its surrounding verb.
    const quotation = /[「“”"].{0,30}(?:未记录|无结果|未填写|未提供).{0,26}[」“”"]/.test(text)
    node.context = goalContext(source,quotation ? text : goalClause(text))
  }
  for (const [i,node] of routes.entries()) {
    if (node.parent || node.origin.basis !== 'agent') continue
    const area = node.area && areaName(node.area)
    const headings = areas.get(node.origin.source.id)?.size || 0
    const list = 'text' in node.origin.source && (String(node.origin.source.text).match(/^\s*[-•*]\s+/gm)?.length || 0)>=2
    if (area && (headings>=3 || headings>=2 && list) && specific(area)) {
      const aim = recapAim(area,[task,...prior])
      if (aim?.request) {
        const lines = sentences(aim.request.text)
        const target = lines.find(l=>goalSubject(l)===aim.title) || lines.find(l=>l.includes(aim.title))
        setContext(node,aim.request,target || aim.title)
        if (aim.request !== request || aim.title !== primary) assignments.set(node.id,aim)
        continue
      }
      const requests = [task,...prior].flatMap(g => g.request ? [g.request] : [])
      const object = area.replace(qualifier,'')
      const context = requests.find(q=>q.text.includes(area)) ||
        (specific(object) && object !== area && requests.find(q=>q.text.includes(object)))
      if (context) {
        const lines = sentences(context.text)
        setContext(node, context, lines.find(l=>l.includes(area)) || lines.find(l=>l.includes(object)) || area)
        if (context !== request) assignments.set(node.id,{title:area,request:context})
      } else {
        assignments.set(node.id,{title:area})
        if (!node.why && node.context?.label === '任务目标')
          node.context = {label:'对应模块',proof:{source:node.origin.source, text:area,basis:'agent'}}
      }
      continue
    }
    if (split) {
      const text = [area,node.title].filter(Boolean).join(' ')
      const vector = model.embed(text)
      const ranked = aims.map(a => ({...a, score: text.includes(a.title) ? 1 : similarity(vector,model.embed(a.title))}))
        .sort((a,b)=>b.score-a.score)
      const [match] = ranked
      const next = ranked.find(a=>a.title !== match.title)
      if (match.score > .4 && match.score - (next?.score || 0) > .14) {
        setContext(node,request,match.text)
        if (match.title !== primary && !task.title.includes(match.title)) {
          const aim = {title:match.title,request}
          assignments.set(node.id,aim)
          // Keep "first X, then Y" together only within the same statement,
          // when the first step has no competing subject or explicit area.
          const prev = routes[i-1]
          if (prev && !prev.area && !prev.parent && !assignments.has(prev.id) &&
              prev.origin.source.id === node.origin.source.id && /^(?:我会|我们会)?先/.test(prev.origin.text) &&
              /^再/.test(node.origin.text) && !aims.some(a=>prev.title.includes(a.title)))
            assignments.set(prev.id,aim)
        }
        continue
      }
    }
    // An integration update can arrive after another prompt. A distinctive
    // named object must recur in exactly one preceding task in this stream.
    const name = node.origin.text.match(/^([\p{L}\w -]{4,26}?)(?:已经|现已|已)(?:接入|集成|并入|打进|内置|迁到|嵌入|合入|打包|验证|恢复|改用)/u)?.[1]
    if (!name || area || /^(?:我|你|这个|现在|这里|版本|目前)/.test(name)) continue
    const tokens = model.tokens(name)
    let key = ''
    while (tokens.length && key.length < 4) key = tokens.pop()!.replace(/^##/,'') + key
    if (key.length < 4 || request.text.includes(key) || /(?:本地|当前|这个|一个|所有|整个)(?:项目|功能|方案|系统|模型|服务)/.test(key)) continue
    const previous = prior.filter(g=>g.request && (g.request.text.includes(key) ||
      g.facts.some(f=>(f.type==='progress' || f.type==='answer') && f.text.includes(key))))
    if (previous.length !== 1) continue
    const match = previous[0]
    const title = subjectOf(match.title)
    if (!specific(title) || title.length > 20) continue
    assignments.set(node.id,{title,request:match.request!})
    setContext(node,match.request!,match.title)
  }
  return assignments
}

interface Bucket { node: RouteNode; topic: Topic; pinned: boolean }
function groupMembers(n: RouteNode) {
  return n.members || (n.taskId ? [{id:n.taskId, title:n.goal || n.title, side:n.side}] : [])
}
// Names can be identical (especially an untitled pair of sibling chats).
// The goal ID starts with the source file handle, not the display title.
const sameStream = (a?:string,b?:string) => !!a && !!b && a.split(/[:/]/,1)[0] === b.split(/[:/]/,1)[0]
function attach(bucket: Bucket, source: RouteNode, children: RouteNode[]) {
  const root = bucket.node
  const members = groupMembers(root).slice()
  for (const part of groupMembers(source)) if (!members.some(m => m.id === part.id)) members.push(part)
  const label = bucket.topic.label
  if (!bucket.pinned && specific(label) && label.length < root.title.length && label.length <= 22) root.title = label
  root.members = members
  if (root.side && members.some(m => !sameStream(m.id,root.taskId))) root.side = undefined
  // Coalesce category headings only. Even identically named alternatives
  // can have different outcomes and must retain their original evidence.
  for (const child of children) {
    const same = !child.detail && root.children.find(n => !n.detail && n.title === child.title &&
      (!n.side && !child.side || sameStream(n.taskId,child.taskId)))
    if (same) {
      const i = root.children.indexOf(same)
      root.children[i] = {...same, children:[...same.children,...child.children]}
    } else if (!child.detail && !child.id.startsWith('review/') && child.title === root.title) root.children.push(...child.children)
    else root.children.push(child)
  }
}

// One bounded, local projection per visible conversation. Compare every
// candidate with the original topic, not the last follow-up: a chain of
// weak matches must not bridge unrelated subjects. Never rewrite a decision.
export function mergeTopics(roots: RouteNode[], model: TopicEncoder, missing: RouteMap['missing'] = []) {
  const cache = new Map<string,Topic>()
  // A shared noun can produce the same remainder in every comparison
  // against the 160 most recent topics. Keep this bounded to one projection.
  const remainders = new Map<string,Float32Array>()
  const embed = (text:string) => {
    const saved = remainders.get(text)
    if (saved) return saved
    const vector = model.embed(text)
    if (remainders.size >= 1024) remainders.clear()
    remainders.set(text,vector)
    return vector
  }
  const describe = (s:string) => {
    if (!cache.has(s)) cache.set(s, topic(s,model))
    return cache.get(s)!
  }
  const buckets: Bucket[] = []
  const byKey = new Map<string,Bucket>()
  function nearest(t:Topic) {
    if (!specific(t.key)) return
    const exact = byKey.get(t.key)
    if (exact || !t.comparable) return exact
    let best: Bucket | undefined, score = 0
    for (let i = Math.max(0,buckets.length-160); i < buckets.length; i++) {
      const b = buckets[i]
      const next = affinity(t,b.topic,embed)
      if (next > score) { best = b; score = next }
    }
    return best
  }
  function add(root: RouteNode, t:Topic, pinned = false) {
    const b = {node:{...root, children:root.children.slice()},topic:t,pinned}
    buckets.push(b)
    if (specific(t.key)) byKey.set(t.key,b)
    return b
  }
  const sections: {root: RouteNode; child: RouteNode; t: Topic}[] = []
  const labels = [...new Set(roots.map(r => describe(r.title).label).filter(name => specific(name) && name.length <= 12))]
  for (const root of roots) {
    const t = describe(root.title)
    if (!root.taskId || root.detail) { add(root,t,true); continue }
    const inherited = root.continuation && buckets.findLast(b => b.node.id === root.continuation ||
      groupMembers(b.node).some(m=>m.id === root.continuation))
    if (inherited) { attach(inherited,root,root.children); continue }
    const children: RouteNode[] = []
    const areas = root.children.filter(n => !n.request && !n.detail && n.taskId && n.title.length <= 18 && specific(n.title))
    for (const n of root.children) {
      // A final answer may report several components under the last user
      // prompt. Re-home explicitly headed components, not arbitrary snippets.
      const clue = !n.detail && n.children[0]?.detail
      const other = clue && clue.whyLabel !== '任务目标' && labels.filter(l =>
        l.length >= 3 && l !== t.label && clue.why?.replace(/^推断：/,'').startsWith(l))
      if (n.section && !n.detail) {
        sections.push({root, child:n, t:describe(n.title)})
      } else if (other && other.length === 1 && !root.title.includes(other[0])) {
        sections.push({root, child:n, t:describe(other[0])})
      } else if (areas.includes(n) && !root.title.includes(n.title) &&
          roots.some(r => r !== root && r.title.includes(n.title))) {
        sections.push({ root, child:n, t:describe(n.title) })
      } else children.push(n)
    }
    if (!children.length) continue
    const group = nearest(t)
    if (group) {
      attach(group,root,children)
      if (specific(t.key)) byKey.set(t.key,group)
    }
    else add({...root,children,title:specific(t.label) && !/[…，]|(?:的|和|或|为)$/.test(t.label) &&
      t.label.length < root.title.length && (qualifier.test(t.label) || /的囊括$/.test(root.title)) ? t.label : root.title},t)
  }
  for (const {root, child, t} of sections) {
    const group = nearest(t)
    const members = [{id:child.request?.id || root.taskId!,title:child.title,side:root.side}]
    if (group) attach(group,{...root,members},[child])
    else add({...child, goal:child.title, members},t)
  }
  // Prompts that lack a technical action can supply context to an existing
  // category but never start a branch or change any finding or decision.
  for (const q of missing) {
    const match = nearest(describe(q.title))
    if (!match || !groupMembers(match.node).some(m => sameStream(m.id,q.id))) continue
    const members = groupMembers(match.node).slice()
    if (!members.some(m => m.id === q.id)) members.push({id:q.id, title:q.title, side:q.side})
    match.node.members = members
    q.group = match.node.id
  }
  // Re-homing a section must not make an early experiment appear to be the
  // last one. Keep the order of first appearance and leave reviewed trees in
  // their author's order. Only the fresh top-level lists are sorted.
  const positions = new Map<string,number>()
  function record(n:RouteNode) {
    if (n.detail) positions.set(n.id,positions.size)
    n.children.forEach(record)
  }
  roots.forEach(record)
  const first = (n:RouteNode):number => n.detail || !n.children.length ?
    (positions.get(n.id) ?? Infinity) : first(n.children[0])
  for (const b of buckets) if (!b.pinned) b.node.children.sort((a,b)=>first(a)-first(b))
  return buckets.sort((a,b)=>a.pinned || b.pinned ? Number(b.pinned)-Number(a.pinned) :
    first(a.node)-first(b.node)).map(b=>b.node)
}
