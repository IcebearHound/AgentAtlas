import type { Direction, DirectionMap } from './directions.ts'
import type { Reference, Statement } from './directionFacts.ts'
import { brief } from './types.ts'
import { flattenRoutes, goalName, verdict, type Citation, type RouteNode, type RouteReview } from './routeMap.ts'
import { similar, statementLabel, statements, type Point } from './narrative.ts'
import { anchors } from './directionText.ts'
import { safe } from './report.ts'
import { explicitQuestions } from './questionTopics.ts'

export interface Insight {
  kind: 'knowledge' | 'limit' | 'open' | 'proposal'
  text: string
  label?: string
  sources: Citation[]
  rank: number
}
export interface Topic {
  id: string
  label: string
  number?: number
  problem?: string
  period?: string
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

export function knowledgeMap(map: DirectionMap, review?: RouteReview): KnowledgeMap {
  const first = map.goals.find(g => !g.side && g.request) || map.goals.find(g => g.request)
  const goal = first?.request
  const title = first ? first.title : map.top
  const outline = explicitQuestions(map, review?.through)
  const other = outline ? { ...map, goals: outline.remaining } : map
  const inferred = inferredTopics(other, title, review)
  return { goal, title: outline?.title || title, reviewed: inferred.reviewed, topics: outline
    ? [...outline.topics.map(order), ...inferred.topics, ...outline.sides.map(order)] : inferred.topics }
}

function inferredTopics(map: DirectionMap, title: string, review?: RouteReview) {
  const reviewed = (review?.roots || []).flatMap(r => readReview(r) || []).map(order)
  const topics = new Map<string, Topic>()
  const newer = (f: Reference) => !review || !!f.side || Number(f.id.slice(f.id.lastIndexOf(':') + 1)) > review.through
  for (const g of map.goals) {
    const facts = g.facts.filter(f => newer(f) && (f.type === 'answer' || f.type === 'progress' || f.type === 'plan')) as Statement[]
    const selected = new Set<string>()
    for (const s of facts) {
      const points = statements(s)
      for (const p of points) {
        if (p.kind === 'progress' || p.text.length < 5 || /(?:到底要|接下来我会检查|要不要|你希望|你需要|怎么选)/.test(p.text)) continue
        const kind = p.kind === 'constraint' ? 'limit' : p.kind === 'open' ? 'open' :
          p.kind === 'plan' || p.kind === 'trial' ? 'proposal' : 'knowledge'
        const tag = labelOf(p, g)
        if (tag.id.startsWith('goal/') && (p.kind === 'plan' || p.kind === 'observation' && p.rank < 9 || p.kind === 'trial') &&
          (!g.current || selected.size)) continue
        const existing = topics.get(tag.id)
        const label = !g.request && !p.topic && tag.id.startsWith('goal/') ? '当前记录中的发现' : tag.label
        if (label.length < 2) continue
        const topic: Topic = existing || { id: tag.id, label, insights: [], question: g.request }
        selected.add(tag.id)
        if (topic.insights.some(i => i.kind === kind && (i.label || label) === p.topic &&
          i.sources[0]?.source.id.split(':')[0] === s.id.split(':')[0] && similar(i.text, p.text))) continue
        topic.insights.push({ kind, text: p.text, rank: p.rank, label: p.topic !== label ? p.topic : undefined,
          sources: [{ source: s, label: (s.side ? '侧聊 · ' : '') + statementLabel(s), text: p.text, quote: s.text.includes(p.text) }] })
        // Bound the cost of repeated status updates in very long conversations.
        if (topic.insights.length > 48) {
          const best = order(topic).insights
          topic.insights = (['knowledge','limit','open','proposal'] as const).flatMap(k => best.filter(i => i.kind === k).slice(0,9))
        }
        if (!existing) topics.set(tag.id, topic)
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
  return { topics: [...reviewed,...active], reviewed: reviewed.length }
}

export function knowledgeReport(data: KnowledgeMap, scope: string) {
  const names = { knowledge: '结论与发现', limit: '限制与反例', open: '待确认', proposal: '探索中' }
  const lines = ['# 知识边界 · ' + safe(data.title), '', safe(scope), '']
  for (const topic of data.topics) {
    lines.push('## ' + safe(topic.label) + (topic.period ? ' · ' + safe(topic.period) : ''), '')
    if (topic.problem) lines.push('问题：' + safe(topic.problem) +
      (topic.number && topic.question ? '（用户请求 · ' + safe(topic.question.id) + '）' : ''), '')
    if (!topic.insights.length) lines.push('没有可归纳的公开结论。')
    for (const p of topic.insights) {
      const refs = [...new Set(p.sources.map(s => s.source.id))].join('、')
      lines.push('- ' + names[p.kind] + ' · ' + (p.label ? safe(p.label) + '：' : '') + safe(p.text) + '（' + safe(refs) + '）')
    }
    lines.push('')
  }
  return lines.join('\n')
}
