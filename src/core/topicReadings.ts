import type { Direction, DirectionMap } from './directions.ts'
import type { Reference, Statement } from './directionFacts.ts'
import { anchors, concise, nudge, promiseCue, prose, sentences } from './directionText.ts'
import { hypothetical, quantitative, similar, statements, type Point } from './narrative.ts'
import type { Citation, RouteNode, RouteReview } from './routeMap.ts'
import { supportingOnly } from './solutionEvidence.ts'
import { stateLabel } from './solutionText.ts'
import { topicSubject } from './semanticTopics.ts'
import { brief } from './types.ts'

// A topic is a scope for reading, not a claim that one method caused all
// its results. Even inside a merged heading, keep one account per file.
export interface Reading {
  id: string
  title: string
  stream: string
  side?: string
  question?: Statement
  problem?: Citation
  alternative?: Citation
  approach?: Citation & { method: string; statement?: string }
  expected?: Citation
  result?: Citation
  boundary?: Citation
  points: Point[]
}

export const streamOf = (ref:Reference) => ref.id.split(':',1)[0]
const at = (p?:Citation) => p?.source.order ?? -1
const state = {...stateLabel, patch:'代码改动', unresolved:'待解决'}
const feedback = /还是|仍然|依然|仍有|又出现|不(?:能|对|行|够|生效|直观|清楚|清晰|好用|明白|见了)|看不|没有|没(?:内容|结论|用|变|有|法|效果)|太慢|空白|很多空|一堆空|摸不着|混在|缺少|缺乏|出错|错误|失败|报错|重叠|无法|仍旧|still |doesn['’]t|didn['’]t|not working|no longer|broken|missing|crash/i
const gate = /(?:\d+\s*(?:项|个)?(?:单元|集成|回归|端到端|自动化)?(?:测试|检查|用例|断言).{0,48}(?:通过|失败)|已(?:经)?(?:上传|推送|发布|安装|装到)|\b(?:git push|tests? pass(?:ed)?|pushed to|release v?\d+))/i
const operational = /^(?:请|关闭旧|重启|重新打开|你(?:看|想|可以|需要|希望)|发一张|点击|用法|查看.{1,22}(?:界面|截图)|我先检查|建议先|等你|本次改进|[0-9.]+$)|(?:怎么选|告诉我|哪一种|看得到吗|这[两几]处具体问题|这里是|确实不够$|使用新版|生效方式|安装步骤|下载地址|→.{0,16}(?:打开|重启)|安装到你的|已整合进.{1,24}\d+\.\d+\.\d+)/i
const fact = /(?:实测|复测|测得|已验证|已确认|回放|复盘后|从.{1,25}(?:降到|提升|减少|增加|变成|缩短)|解决了|已消失|不再|恢复正常|现在(?:能|可|会)|已(?:经)?(?:能|支持|解决|消失|恢复|修复)|导致|根因|原因|失败|无法|measured|no longer|now works|fixed|root cause)/i
const measure = /(?:\d+\s*(?:ms\b|s\b|[KMG]i?B\b|%|秒|倍)|\d+.{0,22}(?:减少|归成|降到|增至|降至|降为|变为|缩短|提高|增加|归为|提升|合成|保留|降|升|到|→|to ).{0,12}\d+)/i
const replay = /(?:回放|复盘)(?:发现|了|时|后|中|显示|验证|确认|结果[：:]|[，,])/
const recap = /(?:这[条轮段次]?(?:对话|记录|开发过程|真实对话).{0,20}找到了|这一轮只写了|后面才报告|之前(?:说过|提到|报告)|当时(?:说|提到)的是|上次(?:回复|答复)(?:中|里)|你(?:刚才|后来)反馈的)/
const purpose = /[，,]\s*(?=(?:消除|解决|让|确保|避免|保证|从而|以便|以防)(?!了)|to |so that )/i
export const actionOnly = (text:string) => text.split(purpose,1)[0]

// A question, a download link and a suite total cannot answer what changed.
export function informative(p:Point) {
  return p.kind !== 'progress' && p.text.length >= 5 && !supportingOnly(p.text) &&
    !gate.test(p.text) && !recap.test(p.text) && !operational.test((p.topic || '') + p.text) &&
    !hypothetical.test(p.text) && !/^(?:我(?:在|正在|会先)|[A-Za-z]+ v?\d+\.\d+\.\d+|(?:下一步|接下来)(?:我|要))/.test(p.text)
}
function asCitation(p:Point, label:string):Citation {
  return { label, text:brief(p.text,154), source:p.source, quote:p.source.text.includes(p.text) }
}

type Bucket = { reading: Reading; methods: RouteNode[]; peers?:Map<RouteNode,RouteNode[]>; feedback?: Citation }
const normalize = (s:string) => s.toLowerCase().replace(/[\s「」“”"‘’]/g,'')
const generic = /^(?:数据|问题|功能|体验|记录|任务|项目|方案|方法|回放|方向|开发|操作|结果|验证|详情|界面|当前|直接|支持|默认|实现|对话|反馈|测试|技术|功能模块|技术方案|技术路线|使用|检查|进展|本地|标题|执行|切换|修改|可用|查看|all|fix|test|build|with|from|this)$/i
const filler = /^(?:还是|是有|仍然|仍有|依然|很多|有一|一堆|没有|空的|空白|没法|不能|错误|失败|看不|这个|这里|仍旧|现在|不行|无法|不对|时候|内容|still|does|have|with|doesn't|work|there)$/i
const signature = (s:string) => normalize(s).replace(/^(?:先试|使用|采用|直接|引入|支持|合并|归并|按|增加|保留|改为|换成|改用|新增|启用|补齐|实现|优化|提升|提高|修复|改善|降低|解决)/,'')
  .replace(/(?:卡顿|太慢|故障|出错|异常|失败|报错)$/,'')
const methodNames = (title:string) => signature(title).split(/归并|合并|改为|改成|拆分|加入|切换|接入|打进|补全|支持|保留|使用/)
  .filter(key=>useful(key) && key.length>=3)
const useful = (s:string) => s.length >= 2 && s.length <= 32 && !generic.test(s) && /\p{L}/u.test(s)
const one = <T>(set?:Set<T>) => set?.size === 1 ? [...set][0] : undefined
function add<K,V>(map:Map<K,Set<V>>, key:K, item:V) {
  if (!map.has(key)) map.set(key,new Set())
  map.get(key)!.add(item)
}

// Name lookup is per conversation, exact and ambiguity-aware. An embedding
// can group related tasks; it is never sufficient to attach a measurement.
function index() {
  const names = new Map<string,Set<Bucket>>()
  const origins = new Map<string,Set<Bucket>>()
  const tasks = new Map<string,Set<Bucket>>()
  const claims = new Map<string,Set<Bucket>>()
  const label = (name:string,b:Bucket) => {
    const key = normalize(name)
    if (useful(key)) add(names,key,b)
  }
  const named = (s:string, min:number) => {
    const text = normalize(s)
    let longest = min-1, owner:Bucket|undefined, tied = false
    // Bound lookups by excerpt length even if there are thousands of tasks.
    const check = (word:string,set:Set<Bucket>) => {
      if (word.length < longest) return
      const next = one(set)
      if (word.length > longest) { longest = word.length; owner = next; tied = !next }
      else if (next !== owner) tied = true
    }
    if (names.size <= 200) {
      for (const [word,set] of names) if (word.length >= min && text.includes(word)) check(word,set)
    } else {
      for (let i=0; i<text.length; i++) for(let n=Math.max(min,longest); n<=32 && i+n<=text.length; n++) {
        const word = text.slice(i,i+n), matches = names.get(word)
        if (matches) check(word,matches)
      }
    }
    return tied ? undefined : owner
  }
  return { origins, tasks, claims, label, named }
}

function summarize(b:Bucket) {
  const r = b.reading
  const fresh = b.methods.filter(n=>n.taskId)
  const candidates = fresh.some(n=>n.detail!.state!=='planned') ? fresh : b.methods
  const chosen = candidates.filter(n=>['adopted','confirmed'].includes(n.detail!.state))
  const effectiveness = (p:Point) =>
    (measure.test(p.text) ? 22 : 0) + (fact.test(p.text) ? 9 : 0) + (p.topic ? 4 : 0) +
    (quantitative.test(p.text) ? 3 : 0) + (p.kind === 'observation' ? 3 : 0) + p.rank
  const names = [signature(r.title),normalize(topicSubject(r.title)),...candidates.flatMap(n=>methodNames(n.title))].filter(useful)
  const related = (text:string) => {
    const normalized = normalize(text)
    return names.some(word=>normalized.includes(word))
  }
  const observations = r.points.filter(p=>['observation','decision','principle'].includes(p.kind) &&
    !promiseCue.test(p.text) && !/(?:旧(?:版|逻辑|实现|方案)|原先|早期|最初|过慢|很慢|问题根源)/.test(p.text) &&
    (!b.methods.length ? p.rank>=8 || fact.test(p.text) || measure.test(p.text) :
      related((p.topic || '')+' '+p.text) && (fact.test(p.text) || measure.test(p.text))))
    .sort((a,b)=>effectiveness(b)-effectiveness(a) || (b.source.order||0)-(a.source.order||0))
  // A measured result naming a rejected sibling is still evidence for
  // that sibling, never the measured effect of the selected alternative.
  const eligible = chosen.length ? chosen : candidates
  const lead = observations.find(p=>!candidates.some(n=>!eligible.includes(n) &&
    (p.topic===n.title || p.text.includes(n.title) || n.detail!.finding===p.text)))
  // Prefer the concrete action named in the observation over a later recap
  // of an unrelated sub-feature of this same topic.
  const named = lead && eligible.findLast(n => lead.topic===n.title || lead.text.includes(n.title) ||
    methodNames(n.title).some(key=>normalize(lead.text).includes(key)))
  const method = named || (candidates===fresh ? chosen.at(-1) : chosen[0]) || candidates.at(-1)
  const d = method?.detail
  if (method && d) {
    const origin = d.evidence[0]?.source || method.event
    if (origin) {
      r.approach = {method:method.id, label:state[d.state],text:method.title,
        source:d.decisionSource || origin,statement:d.decision || d.evidence[0]?.text}
      const prior = chosen.includes(method) && b.peers?.get(method)?.findLast(n=>n.detail && n.taskId===method.taskId &&
        candidates.includes(n) &&
        ['discarded','replaced','reverted','limited'].includes(n.detail!.state) &&
        (n.detail!.finding && n.detail!.findingLabel!=='预期' || n.detail!.decision))
      if (prior) {
        const old = prior.detail!
        const observed = old.findingLabel!=='预期' && old.finding
        const note = observed || old.decision!
        const source = (observed && old.findingSource) || old.decisionSource || old.evidence.find(p=>p.text.includes(note))?.source || prior.event
        if (source && !supportingOnly(note) && note.length>3)
          r.alternative = {label:state[old.state],text:brief(note.includes(prior.title)?note:prior.title+' · '+note,110),source}
      }
      if (d.findingLabel==='预期' && d.finding) r.expected = {label:'预期',text:d.finding,source:d.findingSource || origin}
      const repeatsAlternative = d.why && d.whyLabel==='推断依据' && r.alternative?.text.includes(d.why.replace(/^推断：/,''))
      if (d.why && !repeatsAlternative && !supportingOnly(d.why) && !['对应模块','取证范围','原做法'].includes(d.whyLabel || '')) {
        r.problem = {label:d.whyLabel || '为什么试', text:d.why,source:d.whySource || origin}
      }
      const result = !method.taskId && d.decision || (d.finding && d.findingLabel !== '预期' ? d.finding : d.decision)
      const delivery = d.state==='confirmed' && /发布|交付|上线|安装|部署/.test(r.title)
      if (result && result !== method.title && (delivery || !supportingOnly(result))) {
        r.result = {label:result===d.finding ? d.findingLabel || '实际发现' : '取舍',text:result,
          source:result===d.finding ? d.findingSource || origin : d.decisionSource || d.evidence.find(e=>e.text.includes(result))?.source || method.event || origin}
      }
    }
  }
  if (lead && (!r.result || measure.test(lead.text) && !measure.test(r.result.text) ||
      !fact.test(r.result.text) && fact.test(lead.text) && (lead.source.order ?? -1) >= at(r.approach))) {
    r.result = asCitation(lead, replay.test(lead.text) ? '回放结果' : measure.test(lead.text) ? '结果记录' : '实际发现')
  }
  const issue = r.points.find(p=>p.kind==='constraint' && !promiseCue.test(p.text) && related(p.text) &&
    (p.source.order ?? 0) < at(r.approach) && /旧|原[来先]|之前|导致|错误|无法|太慢|失败(?!证据|记录|案例)|误判|混在|缺少/.test(p.text))
  if (issue && (!r.problem || r.problem.label === '任务目标')) r.problem = asCitation(issue,'原问题')
  if (!r.problem && r.question && d?.whyLabel!=='对应模块') r.problem = {label:'目标',text:concise(r.question.text,86),source:r.question}
  const open = r.points.findLast(p=>p.kind==='open' && (p.source.order ?? 0) >= at(r.result) && (!r.approach || (p.source.order ?? 0)>=at(r.approach)))
  if (open) r.boundary = asCitation(open,'待确认')
  if (b.feedback && at(b.feedback)>at(r.result) && at(b.feedback)>=at(r.boundary) &&
      at(b.feedback)>at(r.problem) && (r.result || at(b.feedback)>at(r.approach))) r.boundary = b.feedback
  if (!r.result && !r.boundary) {
    const constraint = r.points.findLast(p=>p.kind==='constraint')
    if (constraint) r.boundary = asCitation(constraint,'限制')
  }
  if (r.problem && (similar(r.problem.text,r.result?.text || '') || similar(r.problem.text,r.boundary?.text || ''))) r.problem = undefined
  return r
}

export function topicReadings(map:DirectionMap, roots:RouteNode[], review?:RouteReview, merged=false) {
  const buckets: Bucket[] = []
  const streams = new Map<string,ReturnType<typeof index>>()
  const stream = (id:string) => {
    if (!streams.has(id)) streams.set(id,index())
    return streams.get(id)!
  }
  const owners = new Map(map.goals.map(g=>[g.id,g]))
  const lastGoal = new Map<string,Direction>()
  for (const goal of map.goals) {
    const ref = goal.request || goal.facts[0]
    if (ref) lastGoal.set(streamOf(ref),goal)
  }
  for (const root of roots) {
    const byStream = new Map<string,Bucket>()
    function visit(n:RouteNode, siblings:RouteNode[] = []) {
      if (n.detail) {
        const d = n.detail
        const source = d.evidence[0]?.source || n.event
        if (source) {
          const key = streamOf(source)
          const ix = stream(key)
          if (!byStream.has(key)) {
            const reading:Reading = {id:root.id,title:root.title,stream:key,side:n.side,points:[]}
            const item = {reading,methods:[],peers:new Map<RouteNode,RouteNode[]>()}
            byStream.set(key,item)
            buckets.push(item)
            ix.label(root.title,item)
            if (merged) ix.label(topicSubject(root.title),item)
          }
          const b = byStream.get(key)!
          b.methods.push(n)
          b.peers!.set(n,siblings)
          if (n.taskId) {
            const request = root.section ? root.request : owners.get(n.taskId)?.request
            add(ix.tasks,n.taskId,b)
            b.reading.question ??= request
            add(ix.origins,source.id,b)
            const term = signature(n.title)
            if (term.length >= 4) ix.label(term,b)
            if (merged && signature(root.title).length>=3) ix.label(signature(root.title),b)
            for (const word of methodNames(n.title)) ix.label(word,b)
            for (const p of d.evidence.slice(0,1)) if (streamOf(p.source)===key && p.text.length >= 5 && p.quote)
              add(ix.claims,p.source.id+'/' + normalize(prose(p.text).replace(/[。！？；.!?;]$/,'')),b)
            if (d.findingSource && d.finding && d.finding.length>=5)
              add(ix.claims,d.findingSource.id+'/'+normalize(d.finding),b)
          }
        }
      }
      for (const child of n.children) visit(child,n.children)
    }
    visit(root)
    for (const m of root.members || []) {
      const key = streamOf(m)
      const b = byStream.get(key)
      if (b) add(stream(key).tasks,m.id,b)
    }
  }
  const newer = (f:Reference) => !review || !!f.side || Number(f.id.slice(f.id.lastIndexOf(':')+1))>review.through
  for (const goal of map.goals) {
    const ref = goal.request || goal.facts[0]
    if (!ref) continue
    const key = streamOf(ref)
    const ix = stream(key)
    const own = one(ix.tasks.get(goal.id))
    let other:Bucket|undefined
    function unassigned(g:Direction) {
      if (!other) {
        other = {reading:{id:'goal/'+g.id,title:g.title,stream:key,side:g.side,question:g.request,points:[]},methods:[]}
        buckets.push(other)
      }
      return other
    }
    const reported = new Map<Bucket,string>()
    for (const f of [goal.request,...goal.facts]) {
      if (!f || !newer(f) || !('text' in f)) continue
      if (f.type==='request' || f.type==='choice') {
        for (const text of sentences(f.text.replace(/^用户选择：/,''))) {
          if (nudge(text) || !feedback.test(text) || /^(?:修复|避免|防止|如何|如果|请|支持|希望|fix |avoid )/i.test(text)) continue
          const related = [...reported].filter(([,s])=>[...anchors(s)].some(w=>w.length>=2 && text.includes(w) && !generic.test(w) && !filler.test(w)))
          // The first sentence can follow this task implicitly. A second
          // named complaint may have no route at all, so never append it
          // to the first heading just because they share a prompt.
          const implicit = !reported.size || /^(?:这[个里]|它|还是|依然|仍然|点[开进]|仍旧|still |it )/i.test(text)
          const owner = (merged && ix.named(text,2)) || (related.length===1 && related[0][0]) || (implicit && own)
          if (owner) {
            reported.set(owner,text)
            owner.feedback = {label:'用户反馈',source:f,text:brief(text,110),quote:true}
          }
        }
        continue
      }
      for (const p of statements(f)) {
        if (!informative(p)) continue
        const linked = one(ix.claims.get(f.id+'/'+normalize(p.text)))
        const named = !linked && merged && ((p.topic && ix.named(p.topic,3)) || ix.named(p.text,3))
        const owner = linked || named || one(ix.origins.get(f.id)) || own || unassigned(goal)
        // “Currently unavailable” in a previous task is a dated limit, not
        // evidence that the entire conversation is still blocked today.
        if (p.kind==='open' && lastGoal.get(key)!==goal && /^(?:当前|目前|截至|当时|at present|currently)/i.test(p.text)) p.kind='constraint'
        const points = owner.reading.points
        if (points.slice(-10).some(old=>old.kind===p.kind && old.topic===p.topic && similar(old.text,p.text))) continue
        points.push(p)
        if (points.length > 96) points.splice(0,16)
      }
    }
  }
  return buckets.map(summarize)
}

export function readingLines(r:Reading) {
  return [r.problem, r.alternative, r.approach, r.result || r.expected, r.boundary].filter((p):p is Citation=>!!p)
}

export function readingsByTopic(readings:Reading[]) {
  const byId = new Map<string,Reading[]>()
  for (const r of readings) {
    if (!byId.has(r.id)) byId.set(r.id,[])
    byId.get(r.id)!.push(r)
  }
  return byId
}

/** Observations from a separate progress update may predate a delivery
 * recap. Show them as topic context, never as that method's verification. */
export function relatedOutcome(r:Reading | undefined, id:string, origin?:Reference, finding?:string) {
  const result = r?.result
  if (!result || id!==r?.approach?.method || !origin || origin.id===result.source.id ||
      result.text===finding || !['回放结果','结果记录','实际发现'].includes(result.label)) return
  return {...result, label:result.label==='回放结果' ? '同主题回放' : '同主题结果'}
}

/** A proposal stays a proposal even if its subject was addressed later.
 * Offer a jump to that decision, without copying the verdict backwards. */
export function laterChoice(r:Reading|undefined, id:string, origin?:Reference, title?:string, problem?:string) {
  const picked = r?.approach
  if (!picked || picked.method===id || !origin || streamOf(origin)!==r.stream ||
      !['已落地','已采用'].includes(picked.label) || at(picked)<=(origin.order ?? Infinity)) return
  const words = methodNames(title||'')
  const quote = picked.statement || picked.text
  if (words.some(w=>normalize(quote).includes(w)) || r.title.length>=3 && title?.includes(r.title) && quote.includes(r.title) ||
      problem && problem.length>=6 && r.problem?.text===problem && r.problem.label==='用户反馈') return picked
}

export function notesOnly(readings:Reading[], missing:string[]) {
  const ids = new Set(missing.map(id=>'goal/'+id))
  return readings.filter(r=>ids.has(r.id) && (r.result || r.boundary))
}
