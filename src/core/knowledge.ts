import type { Direction, DirectionMap } from './directions.ts'
import type { Reference, Statement } from './directionFacts.ts'
import { brief } from './types.ts'
import { buildRouteMap, flattenRoutes, goalName, verdict, type Citation, type RouteMap, type RouteNode, type RouteReview } from './routeMap.ts'
import { similar, statementLabel, statements, type Point } from './narrative.ts'
import { anchors, promiseCue } from './directionText.ts'
import type { TopicEncoder } from './topicEncoder.ts'
import { actionOnly, informative, streamOf, type Reading } from './topicReadings.ts'
import { supportingOnly } from './solutionEvidence.ts'
import { safe } from './report.ts'
import { explicitQuestions } from './questionTopics.ts'

export interface Insight {
  kind: 'knowledge' | 'limit' | 'open' | 'proposal'
  text: string
  label?: string
  basis?: string
  sources: Citation[]
  rank: number
}
export interface Topic {
  id: string
  label: string
  number?: number
  problem?: string
  problemSource?: Reference
  period?: string
  side?: string
  ratingId?: string
  insights: Insight[]
  question?: Statement
}
export interface KnowledgeMap {
  title: string
  goal?: Statement
  topics: Topic[]
  reviewed: number
}

// Facets are questions, not answers. Use a dimension only when the public
// statement names it. Never match filenames, dependencies or tool output.
const dimensions: [string, string, RegExp][] = [
  ['abstraction','信息提炼与主次', /(?:出现次数|颗粒度|粒度|按频率|(?:操作|信息|步骤|记录|命令).{0,14}(?:切一组|切得太碎|分组|抽象|分层|可读性)|主次|主次关系|概念层级|知识层次|重要程度|信息噪声|信噪比)/],
  ['scope','数据归属与隔离', /(?:跨(?:项目|会话|对话|租户|用户|版本)|(?:数据|缓存|权限|快照|租户|账号|对话|会话|项目).{0,13}(?:隔离|串用|误用|混用|归属|共享|不互通|可见性|互相影响|唯一匹配)|按(?:项目|工作目录|对话|会话|用户).{0,8}(?:独立|匹配|分离|分组|存储|保存)|(?:隔离|分开).{0,8}(?:项目|用户|缓存|上下文)|\b(?:isolation|tenant|cross[- ](?:thread|user|project)|visibility|permission boundaries)\b)/i],
  ['validity','结论的成立条件', /(?:不等于|不代表|不能证明|证据(?:链|不足|缺口|失效)|(?:测试|验证|检查|回退|证据|失败).{0,25}(?:重新|重验|区分|选用|误判|证明|时效|复验|不再|失效|算作|修复成功)|确认(?:采用|掌握)|推断关系|验证范围|\b(?:does not imply|invalidates?|evidence of|proof of|not sufficient)\b)/i],
  ['representation','方案与分支的关系', /(?:备选方案|技术(?:方案|路线).{0,28}(?:并列|分[支叉组]|父子|层级|关系|派生)|(?:根节点|父节点|子节点|子方案|分支|分叉|建树|决策树|搜索树|路线树)|按(?:提问|操作|请求|用户请求|方案).{0,10}(?:分|拆|切|合|建)|\b(?:decision tree|search tree|parent node|subtree|alternative paths)\b)/i],
  ['history','先后顺序与因果', /(?:回放|去重|重复上报|乱序|时间戳|时序|重复记录|提前出现|重放|因果|\b(?:out of order|ordering|replay|deduplicat\w*|causal\w*|timestamps?)\b)/i],
  ['scale','大规模数据与增量更新', /(?:分段(?:读|加载|处理)|分页|逐页|文件位置|增量(?:读|更新|分析|加载)|流式(?:读|解析|加载)|按需加载|[GM]i?B\b|内存占用|全量加载|大文件|新增字节|大规模|\b(?:incremental|streaming|pagination|large files?|batch size|memory use)\b)/i],
  ['trade','性能与质量的权衡', /(?:延迟|吞吐|耗时|召回率|准确率|基准测试|内存开销|性能瓶颈|响应时间|资源占用|计算成本|加速比|\b(?:p(?:95|99)|latency|throughput|accuracy|recall|benchmark|bottleneck|precision|false positives?)\b)/i],
  ['integrity','一致性与正确性', /(?:一致性|过期数据|事务快照|缓存键|并发写|丢失更新|脏读|原子性|竞争条件|幂等|重复写入|数据损坏|\b(?:race condition|stale|consistency|cache key|idempotenc\w*|atomicity)\b)/i],
  ['recovery','失败与恢复', /(?:异常恢复|自动重试|降级|回退到|超时|容错|死锁|重连|丢包|重试上限|断点续传|\b(?:fallback|retry|retries|timeout|recovery|failover|deadlock)\b)/i],
  ['interface','信息呈现与交互', /(?:布局|控件|视口|拖拽|缩放|界面|窄屏|小屏|侧栏|侧边栏|画布|图例|右键菜单|菜单栏|横向滚动|可读性|重叠|图表|遮挡|字号|\b(?:viewport|responsive|layout|readability|accessibility|keyboard navigation|sidebar|canvas)\b)/i],
  ['integration','系统接入与权限', /(?:权限|注册(?:到|为|一个)|接入|应用入口|原生入口|宿主|对话 ID|客户端|API 接口|只读|离线|外部服务|\b(?:integrat\w*|authentication|authorization|permissions?|offline)\b)/i],
  ['delivery','交付与兼容性', /(?:兼容性|版本兼容|打包|正式版|部署|发布|跨平台|安装包|本机安装|仓库|安装到|\b(?:deployment|compatibility|release|migration|packaging)\b)/i],
]
const dimension = (text: string) => dimensions.find(([, , pattern]) => pattern.test(text))
const labelOf = (p: Point, g: Direction) => {
  const d = dimension((p.topic || '') + ' ' + p.text)
  if (d) return { id: 'facet/' + d[0], label: d[1] }
  const name = p.topic && !/^(?:方案|实验|方法|测试|试验|验证|实验组|对照组|option|experiment|test|method)(?:\s*[A-Z0-9一二三四五]+)?$/i.test(p.topic) &&
    !/[了我你]/.test(p.topic) ? p.topic : undefined
  return name ? { id: 'field/' + g.id + '/' + name, label: name } :
    { id: 'goal/' + g.id, label: goalName(g.title, g.request?.text) }
}
function readReview(root: RouteNode): Topic | undefined {
  const insights: Insight[] = []
  let problem: string | undefined
  for (const node of flattenRoutes([root])) {
    const d = node.detail
    if (!d || !d.evidence.length) continue
    const result = verdict(d.state)
    const kind = result === 'adopted' ? 'knowledge' : result !== 'open' ? 'limit' : d.state === 'unresolved' ? 'open' : 'proposal'
    const text = kind === 'knowledge' ? d.decision || d.finding : d.finding || d.why || d.decision
    if (!text) continue
    const key = kind === 'knowledge' && !problem
    if (key) problem = d.why
    const rank = key ? 20 : /(?:不等于|才能|只有|仅有|证据|不再|否则|不代表)/.test(text) ? 12 : 8
    insights.push({ kind, label: node.title, text: brief(text, 260), rank, sources: d.evidence })
  }
  return insights.length ? { id: root.id, label: root.title, period: root.caption || '早期复盘', insights, problem } : undefined
}
const weight = { knowledge: 40, limit: 20, open: 10, proposal: 0 }
function order(t: Topic) {
  t.insights.sort((a,b) => weight[b.kind] - weight[a.kind] || b.rank - a.rank ||
    (b.sources[0]?.source.order || 0) - (a.sources[0]?.source.order || 0))
  return t
}

function fromPoint(p:Point, title:string):Insight {
  const s = p.source
  const kind = p.kind==='constraint' ? 'limit' : p.kind==='open' ? 'open' :
    p.kind==='plan' || p.kind==='trial' || promiseCue.test(p.text) ? 'proposal' : 'knowledge'
  const label = p.topic !== title && !/我|你|这[次轮个]|现在|已|也加了|还有|还修了|刚才/.test(p.topic || '') ? p.topic : undefined
  return {kind,text:p.text,rank:p.rank,label,
    sources:[{source:s,label:statementLabel(s),text:p.text,quote:s.text.includes(p.text)}]}
}

function addInsight(topic:Topic, insight:Insight) {
  const duplicate = topic.insights.find(i=>i.kind===insight.kind && similar(i.text,insight.text))
  if (!duplicate) topic.insights.push(insight)
  else if (duplicate.rank < insight.rank) Object.assign(duplicate,insight)
}

// For multi-goal conversations the question is the named feature/problem,
// not a global category such as "performance". Use the same per-stream
// readings as the route tree, retaining the original citation on every line.
function byQuestion(routes:RouteMap, review?:RouteReview) {
  const reviewed = new Map((review?.roots || []).map(r=>[r.id,readReview(r)]))
  const gaps = new Set(routes.missing.filter(m=>!m.group).map(m=>'goal/'+m.id))
  const methods = new Map(flattenRoutes(routes.roots).map(n=>[n.id,n]))
  const result:Topic[] = []
  for (const r of routes.readings) {
    if (!r.approach && !gaps.has(r.id)) continue
    const earlier = !r.side ? reviewed.get(r.id) : undefined
    const key = r.side ? r.stream+'/'+r.id : r.id
    const topic:Topic = {id:key,label:!r.approach ? goalName(r.title,r.question?.text) : r.title,
      question:r.question,side:r.side,insights:[],problem:r.problem?.text||earlier?.problem,problemSource:r.problem?.source}
    const node = r.approach && methods.get(r.approach.method)
    const verified = node?.taskId && node.detail && ['confirmed','adopted'].includes(node.detail.state)
    const source = r.approach?.source
    const outcome = r.result
    // Implementation, reported outcome, and subsequent user feedback are
    // independent observations. A later complaint must not be buried under
    // a green build or rewritten into a new decision.
    let action:Point|undefined
    if (verified && r.approach && source && !/^(?:v?\d|版本号)/.test(r.approach.text)) {
      const entries = r.points.filter(p=>p.source.id===source.id && p.kind!=='plan' && p.kind!=='trial')
      action = entries.find(p=>p.text.includes(r.approach!.text)) ||
        entries.find(p=>p.topic===r.title || p.topic && node.detail!.evidence[0]?.text.includes(p.topic))
      let text = action?.text || node.detail!.decision || r.approach.text
      // Quote the actual action, not an unmeasured purpose clause. A later
      // user report can contradict that purpose without undoing the change.
      if (r.boundary?.label==='用户反馈') text = actionOnly(text)
      if (!promiseCue.test(text) && !/^(?:已采用|采用|最终采用|选定|已落地)$/.test(text) &&
          !/已(?:经)?(?:发布|安装|推送|打包|装到)|(?:测试|用例)通过/.test(text)) {
        addInsight(topic,{kind:'knowledge',basis:node.detail!.state==='confirmed'?'方案说明':'选用方案',text,
          sources:[{label:'公开说明',source,text}],rank:32})
      }
    }
    if (outcome && node?.taskId && !['取舍','作用','已实现','预期','检查发现','改动前','目的'].includes(outcome.label) &&
        !/^(?:已采用|已放弃|后续决定：)/.test(outcome.text) && outcome.text.length >= 5 &&
        !topic.insights.some(i=>i.kind==='knowledge' && i.text.includes(outcome.text)) && !promiseCue.test(outcome.text)) {
      const kind = node.detail && ['discarded','limited','replaced','reverted','failed'].includes(node.detail.state) ? 'limit' : 'knowledge'
      const agent = 'type' in outcome.source && ['progress','answer'].includes(String(outcome.source.type))
      addInsight(topic,{kind,basis:outcome.label,text:outcome.text,rank:30,sources:[agent ? {...outcome,label:'公开记录'} : outcome]})
    }
    if (r.boundary?.label==='用户反馈') addInsight(topic,{kind:'open',text:r.boundary.text,rank:48,
      basis:'后续反馈',sources:[r.boundary]})
    for (const p of r.points) {
      if (p===action) continue
      const item = fromPoint(p,r.title)
      if (item.kind==='proposal' && (p.rank<4 || (p.source.order ?? -1)<(source?.order ?? -1))) continue
      if (r.approach && !belongs(p,r,node) && (item.kind!=='open' || p.topic)) continue
      if (item.kind==='limit' && /^(?:旧|初版|原[来先]|上版|此前|之前|当时|当前|目前|截至)/.test(item.text)) item.basis='当时的限制'
      if (item.kind==='knowledge' && p.kind==='observation' && !p.topic && p.rank<7 && r.approach) continue
      if (item.kind==='knowledge' && /(?:旧|原[来先]|此前).{0,20}(?:错误|容易|慢|失败|导致)/.test(item.text)) item.kind='limit'
      if (item.text===topic.problem || item.text===topic.label) continue
      addInsight(topic,item)
    }
    if (earlier) {
      const live = topic.insights.length>0
      if (!live) topic.period=earlier.period
      for (const i of earlier.insights) addInsight(topic,{...i,basis:live ? '早期复盘' : i.basis})
    }
    if (node?.taskId && r.approach && !topic.insights.some(i=>i.kind==='knowledge' || i.kind==='proposal') &&
        source && 'type' in source && ['progress','answer','plan'].includes(String(source.type)) &&
        ['planned','tried'].includes(node.detail!.state) && !supportingOnly(r.approach.text)) {
      const basis = node.detail!.state==='planned'?'仅提出':'已尝试'
      addInsight(topic,{kind:'proposal',basis,text:r.approach.text,rank:2,sources:[r.approach]})
    }
    if (topic.insights.length) result.push(order(topic))
  }
  const priority = (t:Topic) => {
    const open = t.insights.find(i=>i.kind==='open')
    const feedback = open?.basis==='后续反馈'
    const known = t.insights.some(i=>i.kind==='knowledge')
    return [feedback?4:known&&open&&!t.period?3:known?2:open?1:0,
      feedback ? open.sources[0].source.order || 0 : Math.max(...t.insights.filter(i=>i.kind!=='proposal').map(i=>i.sources[0].source.order || 0),0)]
  }
  return result.sort((a,b)=>{
    const x=priority(a),y=priority(b)
    return y[0]-x[0] || y[1]-x[1]
  })
}

function belongs(p:Point,r:Reading,node?:RouteNode) {
  if (p.source.id===r.approach?.source.id && (r.approach.statement?.includes(p.text) || p.topic===r.title ||
      p.topic && node?.detail?.evidence[0]?.text.includes(p.topic))) return true
  if (r.result?.text===p.text || r.problem?.text===p.text) return true
  if (r.title.length>=2 && (p.topic===r.title || p.text.includes(r.title))) return true
  const subject = new Set([...anchors([r.title,r.approach?.text,r.problem?.text].join(' '))])
  const words = [...anchors(p.text)].filter(w=>subject.has(w) &&
    !/^(?:现在|默认|功能|支持|失败|检查|简单|希望|测试|已经|解决|用户|这个|显示|结果|对话|问题|使用|怎么|没有|通过|方案|实现|然后|采用)$/.test(w))
  return words.length>=2 || words.some(w=>w.length>=4) ||
    (!p.topic && p.kind!=='observation' && r.points.length<5)
}

export function knowledgeMap(map: DirectionMap, review?: RouteReview, model?:TopicEncoder, full?:()=>RouteMap): KnowledgeMap {
  const first = map.goals.find(g => !g.side && g.request) || map.goals.find(g => g.request)
  const goal = first?.request
  const title = first ? first.title : map.top
  const outline = explicitQuestions(map, review?.through)
  const other = outline ? { ...map, goals: outline.remaining } : map
  // An explicit outline consumes some goals. Its remaining subset must not
  // inherit methods or outcomes from the complete conversation.
  const routes = !outline && full ? full : () => buildRouteMap(other,other.top,review,model)
  const inferred = inferredTopics(other, title, routes, review)
  return { goal, title: outline?.title || title, reviewed: inferred.reviewed, topics: outline
    ? [...outline.topics.map(order), ...inferred.topics, ...outline.sides.map(order)] : inferred.topics }
}

function inferredTopics(map: DirectionMap, title: string, routes:()=>RouteMap, review?: RouteReview) {
  if (review || map.goals.length>1) {
    const topics = byQuestion(routes(),review)
    if (topics.length) return {topics,reviewed:review?.roots.length||0}
  }
  const topics = new Map<string, Topic>()
  const newer = (f: Reference) => !review || !!f.side || Number(f.id.slice(f.id.lastIndexOf(':') + 1)) > review.through
  for (const g of map.goals) {
    const facts = g.facts.filter(f => newer(f) && (f.type === 'answer' || f.type === 'progress' || f.type === 'plan')) as Statement[]
    const selected = new Set<string>()
    for (const s of facts) {
      const points = statements(s)
      for (const p of points) {
        if (!informative(p)) continue
        const tag = labelOf(p, g)
        if (tag.id.startsWith('goal/') && (p.kind === 'plan' || p.kind === 'observation' && p.rank < 9 || p.kind === 'trial') &&
          (!g.current || selected.size)) continue
        const id = g.side ? streamOf(s)+'/'+tag.id : tag.id
        const existing = topics.get(id)
        const label = !g.request && !p.topic && tag.id.startsWith('goal/') ? '当前记录中的发现' : tag.label
        if (label.length < 2) continue
        const topic: Topic = existing || { id, ratingId:tag.id, side:g.side, label, insights: [], question: g.request }
        selected.add(tag.id)
        addInsight(topic,fromPoint(p,label))
        // Bound the cost of repeated status updates in very long conversations.
        if (topic.insights.length > 48) {
          const best = order(topic).insights
          topic.insights = (['knowledge','limit','open','proposal'] as const).flatMap(k => best.filter(i => i.kind === k).slice(0,9))
        }
        if (!existing) topics.set(id, topic)
      }
    }
    if (!selected.size && g.request && newer(g.request) && g === map.current) {
      // Missing public evidence is a gap. Never turn a question into an answer.
      const id = 'goal/' + g.id
      topics.set(id, { id, label: goalName(g.title,g.request.text), question:g.request, insights: [] })
    }
  }
  const words = anchors(title)
  const relevance = (t: Topic) => {
    const shared = [...anchors(t.label)].filter(w => words.has(w)).length
    const top = t.insights[0]
    return top ? weight[top.kind] + top.rank + Math.min(6,shared*2) + Math.min(t.insights.length,3) +
      (t.id.startsWith('goal/') ? -10 : 0) : -1
  }
  const active = [...topics.values()].map(order).sort((a,b) => relevance(b) - relevance(a))
  // A short correction can stay in a single goal. Don't lose the user's
  // correction just because no second goal caused the overview to regroup.
  const one = map.goals.length===1 && map.goals[0]
  const generic = active.every(t=>(t.ratingId || t.id).startsWith('goal/'))
  if (one && one.request && (generic || one.facts.some(f=>f.type==='request' || f.type==='choice'))) {
    const direct = byQuestion(routes(),review)
    if (generic && direct.some(t=>t.insights.some(i=>i.kind==='knowledge' || i.basis==='后续反馈'))) {
      if (direct.length===1) direct[0].ratingId='goal/'+one.id
      return {topics:direct,reviewed:0}
    }
    for (const t of direct) {
      const correction = t.insights.find(i=>i.basis==='后续反馈')
      if (!correction) continue
      const ids = new Set(t.insights.filter(i=>i.kind!=='open').map(i=>i.sources[0].source.id))
      const targets = active.filter(a=>a.insights.some(i=>ids.has(i.sources[0].source.id)))
      if (targets.length===1) {
        addInsight(targets[0],correction)
        order(targets[0])
      } else if (!active.some(a=>a.id===t.id)) active.unshift(t)
    }
  }
  return { topics: active, reviewed: 0 }
}

export function knowledgeReport(data: KnowledgeMap, scope: string) {
  const names = { knowledge: '结论与发现', limit: '限制与反例', open: '待确认', proposal: '探索中' }
  const lines = ['# 知识边界 · ' + safe(data.title), '', safe(scope), '']
  for (const topic of data.topics) {
    lines.push('## ' + safe(topic.label) + (topic.side ? ' · 侧聊：'+safe(topic.side) : '') + (topic.period ? ' · ' + safe(topic.period) : ''), '')
    if (topic.problem) lines.push('问题：' + safe(topic.problem) +
      (topic.number && topic.question ? '（用户请求 · ' + safe(topic.question.id) + '）' :
        topic.problemSource ? '（' + safe(topic.problemSource.id) + '）' : ''), '')
    if (!topic.insights.length) lines.push('没有可归纳的公开结论。')
    for (const p of topic.insights) {
      const refs = [...new Set(p.sources.map(s => s.source.id))].join('、')
      lines.push('- ' + (p.basis || names[p.kind]) + ' · ' + (p.label ? safe(p.label) + '：' : '') + safe(p.text) + '（' + safe(refs) + '）')
    }
    lines.push('')
  }
  return lines.join('\n')
}
