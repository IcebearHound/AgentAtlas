import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { TopicEncoder, similarity } from '../src/core/topicEncoder.ts'
import { buildDirections, combinedDirections } from '../src/core/directions.ts'
import { indexDirections, type DirectionFact } from '../src/core/directionFacts.ts'
import { buildRouteMap, filterRoutes, flattenRoutes, routeReport, taskTrees, type RouteReview } from '../src/core/routeMap.ts'
import { resultLine, whyLine } from '../src/core/solutionEvidence.ts'
import { buildSolutions, solutionReport } from '../src/core/solutions.ts'
import { laterChoice, notesOnly, readingLines, relatedOutcome } from '../src/core/topicReadings.ts'
import { conversation } from '../src/core/conversation.ts'
import { knowledgeMap } from '../src/core/knowledge.ts'
import { cmd, decode, delayedOutcome, message } from './fixtures.ts'

const encoder = new TopicEncoder(readFileSync('assets/topics.bin'))
const book = (...rows:unknown[]) => buildDirections(indexDirections(decode(...rows)), '项目开发')
const ask = (n:number, t:string) => message(n,t,'user')
const project = (...rows:unknown[]) => buildRouteMap(book(...rows),'项目开发',undefined,encoder)

test('opening a topic finds the method, dated observation and later correction across turns and both views',()=>{
  const rows = delayedOutcome()
  const source = book(...rows)
  const map = buildRouteMap(source,'项目开发',undefined,encoder)
  const topic = map.readings.find(r=>r.title==='商品卡片')!
  assert.equal(map.roots.length,3)
  assert.equal(map.missing[0].group,topic.id)
  assert.equal(topic.problem?.text,'很多空的商品卡片')
  assert.equal(topic.approach?.text,'离线模型归并商品类别')
  assert.equal(topic.approach?.source.id,'test:600')
  assert.equal(topic.result?.source.id,'test:500')
  assert.equal(topic.result?.label,'回放结果')
  assert.match(topic.result!.text,/16 个商品类别归成 8 组/)
  assert.equal(topic.boundary?.source.id,'test:800')
  assert.match(topic.boundary!.text,/点进去没内容/)
  assert.equal(map.readings.find(r=>r.title==='预览窗口')?.boundary?.text,'预览窗口还是会重叠')
  const upload = map.readings.find(r=>r.title.includes('上传'))!
  assert.doesNotMatch(readingLines(upload).map(p=>p.text).join(' '),/重叠|商品|43 passed|类别/)
  const task = taskTrees(source,encoder).find(t=>t.task.title==='商品卡片')!
  const [planned,action]=task.routes
  assert.equal(planned.state,'planned')
  assert.equal(task.focus?.id,action.id)
  assert.equal(laterChoice(topic,planned.id,planned.origin.source,planned.title)?.method,action.id)
  assert.equal(relatedOutcome(topic,planned.id,planned.origin.source),undefined)
  assert.equal(relatedOutcome(topic,action.id,action.origin.source)?.source.id,'test:500')
  assert.equal(map.stages.find(s=>s.id===action.id)?.result?.label,'同主题回放')
  assert.equal(action.finding,undefined)
  for (const report of [solutionReport(task,'全部'),routeReport(map,'全部')])
    assert.match(report,/回放结果：.{0,60}120 条记录.+\n.*用户反馈：有商品标题，点进去没内容/)
  const key = knowledgeMap(source,undefined,encoder).topics[0]
  assert.equal(key.label,'商品卡片')
  assert.equal(key.problemSource?.id,'test:200')
  assert.deepEqual(key.insights.map(i=>i.basis),['方案说明','回放结果','后续反馈'])
  assert.doesNotMatch(key.insights.map(i=>i.text).join(' '),/消除空白|重叠|断点续传|43 passed/)
  assert.equal(key.insights.at(-1)?.kind,'open')
  const earlier = project(...rows.slice(0,4)).readings.find(r=>r.title.includes('商品卡片'))!
  assert.equal(earlier.approach?.label,'仅提出')
  assert.equal(earlier.result,undefined)
  assert.equal(earlier.boundary,undefined)
  const other = project(...rows.slice(0,7),ask(7,'还是有一堆空的商品卡片\n编辑器还是没有保存功能'))
  assert.equal(other.readings.find(r=>r.title==='商品卡片')?.boundary?.text,'还是有一堆空的商品卡片')
})

test('a diagnosis without a method remains readable; a checklist or tool-only task is not a diagnosis',()=>{
  const map=project(ask(0,'为何会串单'),message(1,'根因是两个租户共用了缓存键。'),
    message(2,'跨区请求尚未验证。'),ask(3,'确认配置'),cmd(4,'git status'),
    message(5,'你看到的错误是哪一种？\n- 缓存损坏\n- 页面显示不完整'),cmd(6,'npm test',0,'12 passed'))
  const notes=notesOnly(map.readings,map.missing.map(m=>m.id))
  assert.equal(map.count,0)
  assert.equal(notes.length,1)
  assert.match(notes[0].result!.text,/共用了缓存键/)
  assert.equal(notes[0].boundary?.text,'跨区请求尚未验证')
  assert.match(routeReport(map,'全部'),/已有发现[\s\S]*租户共用了缓存键[\s\S]*跨区请求尚未验证/)
  assert.doesNotMatch(notes.map(n=>readingLines(n).map(p=>p.text)).join(' '),/12 passed|缓存损坏|页面显示/)
})

test('a question heading does not erase the report beneath it or count suggested replies as findings',()=>{
  const target = book(ask(0,'优化查询'), message(1,[
    '### 为什么改用索引？','- 先试全表扫描。实测 850 ms，放弃。',
    '- 改用倒排索引。实测 82 ms。','- 最终采用倒排索引，因为满足延迟目标。',
    '', '你看到的是哪一种？', '- 缓存损坏', '- 已修复分页',
  ].join('\n')))
  const map = buildRouteMap(target,'项目开发',undefined,encoder)
  assert.equal(map.count,2)
  assert.equal(map.readings[0].approach?.text,'倒排索引')
  assert.match(map.readings[0].alternative!.text,/全表扫描.+850 ms/)
  assert.match(map.readings[0].result!.text,/82 ms/)
  const claims = knowledgeMap(target,undefined,encoder).topics.flatMap(t=>t.insights.map(i=>i.text)).join(' ')
  assert.match(claims,/82 ms/)
  assert.doesNotMatch(claims,/缓存损坏|已修复分页/)
})

test('filtering inputs is not a rejection of the previous technique, and a quoted heading is not a new switch',()=>{
  const map = project(ask(0,'改进报告的提取'),message(1,'已将文档拆成独立章节。'),
    message(2,'当作者用“为什么改用索引？”作标题时，旧解析器会把整段误当成问卷。现在只排除可勾选的选项。'))
  const methods = flattenRoutes(map.roots).filter(n=>n.detail)
  assert.equal(methods.length,2)
  assert.equal(methods[0].detail!.state,'confirmed')
  assert.equal(methods[1].title,'只排除可勾选的选项')
  assert.match(methods[1].detail!.why!,/“为什么改用索引？”作标题时.+误当成问卷/)
  assert.match(map.stages.at(-1)!.problem,/误当成问卷/)
  assert.equal(map.stages.at(-1)!.result,undefined)
  assert.doesNotMatch(methods[0].detail!.decision!,/问卷|可勾选/)
})

test('a short correction in one goal survives in both views, with the reported fix and its cause',()=>{
  const rows = [ask(0,'解决卡片不显示'),message(1,'根因是父级容器没有设置高度。已给外层增加最小高度，卡片恢复正常。')]
  const before=knowledgeMap(book(...rows),undefined,encoder).topics[0]
  assert.match(before.problem!,/父级容器没有设置高度/)
  assert.match(before.insights[0].text,/增加最小高度.+卡片恢复正常/)
  const after = book(...rows,ask(2,'还是不行'))
  assert.equal(after.goals.length,1)
  const topic = knowledgeMap(after,undefined,encoder).topics[0]
  assert.equal(topic.ratingId,before.ratingId)
  assert.equal(topic.insights.find(i=>i.basis==='后续反馈')?.text,'还是不行')
  const route = buildRouteMap(after,'项目开发',undefined,encoder).readings[0]
  assert.equal(route.approach?.text,'给外层增加最小高度')
  assert.equal(route.boundary?.source.id,'test:200')
  assert.equal(project(ask(0,'补全回归用例'),message(1,'已给显示模块增加了回归测试。')).count,0)
  const facet = knowledgeMap(book(ask(0,'修复商品卡片'),message(1,'现在已接入商品缓存。'),ask(2,'还是不对')),undefined,encoder)
  assert.equal(facet.topics.length,1)
  assert.ok(facet.topics[0].insights.some(i=>i.basis==='后续反馈' && i.text==='还是不对'))
})

test('a completed switch keeps its own measurements; former setup limits are dated rather than current',()=>{
  const data = book(ask(0,'解决接口超时'),message(1,'先试全表扫描。实测 850 ms。'),
    message(2,'改用了游标分页。实测 43 ms。当前游标分页尚未验证跨区请求。当前项目尚未连接发布平台。'),
    ask(3,'配置发布渠道'),message(4,'已给构建阶段增加发布入口。'))
  const map = buildRouteMap(data,'项目开发',undefined,encoder)
  assert.equal(map.readings[0].approach?.text,'游标分页')
  assert.match(map.readings[0].result!.text,/43 ms/)
  assert.match(map.readings[0].alternative!.text,/全表扫描.+850 ms/)
  assert.equal(map.readings[0].boundary,undefined)
  const items = knowledgeMap(data,undefined,encoder).topics.flatMap(t=>t.insights)
  assert.equal(items.find(i=>i.text.includes('跨区请求'))?.basis,'当时的限制')
  assert.equal(map.readings[0].points.find(p=>p.text.includes('尚未连接'))?.kind,'constraint')
  assert.ok(!items.some(i=>i.text.includes('尚未连接')))
})

test('only a measured alternative owns its metrics, and dual-purpose progress is not an implementation',()=>{
  const alternative = project(ask(0,'优化检索速度'),message(1,'先试分片加载。实测耗时 300 ms，放弃。'),
    message(2,'改用内存索引。实测耗时 41 ms。最终采用内存索引。'))
  const [r]=alternative.readings
  assert.match(r.alternative!.text,/分片加载.+300 ms/)
  assert.equal(r.problem?.text,'优化检索速度')
  assert.equal(r.approach?.text,'内存索引')
  assert.match(r.result!.text,/41 ms/)
  const different = project(ask(0,'提高检索效率'),message(1,'先试分段索引。实测查询耗时 120 ms。'),
    message(2,'最终采用内存预热，因为能减少磁盘访问。'),message(3,'回放发现分段索引从 800 条减少到 200 条。'))
  assert.doesNotMatch(different.readings[0].result?.text||'',/200 条|120 ms/)
  const pending = book(ask(0,'优化缓存'),message(1,'我这次会先核对缓存失效问题，再把缓存改为按账户拆分。'),
    ask(2,'继续'),cmd(3,'npm test',0,'23 passed'),ask(4,'查看缺少哪些文档'),cmd(5,'git status'))
  const proposed=buildRouteMap(pending,'项目开发',undefined,encoder).readings[0]
  assert.equal(proposed.approach?.label,'仅提出')
  assert.equal(proposed.result,undefined)
  assert.equal(knowledgeMap(pending,undefined,encoder).topics[0].insights[0].kind,'proposal')
})

test('same heading and same display name never mix results, feedback or ratings between attached chats',()=>{
  const part = (id:string,ms:number):DirectionFact[] => [
    {id:id+':1',time:1,type:'request',text:'优化商品搜索'},
    {id:id+':2',time:2,type:'answer',text:'采用倒排表。实测耗时 '+ms+' ms。'},
    {id:id+':3',time:3,type:'request',text:'商品搜索还是太慢，等待了 '+ms+' ms'},
  ]
  const map = combinedDirections(part('main',420),'主线',[
    {id:'one',title:'同名实验',facts:part('one',12)},{id:'two',title:'同名实验',facts:part('two',98)}])
  const whole = buildRouteMap(map,'项目开发',undefined,encoder)
  assert.equal(whole.roots.length,1)
  const readings=whole.readings.filter(r=>r.approach)
  assert.equal(readings.length,3)
  for (const r of readings) {
    assert.ok(readingLines(r).every(p=>p.source.id.startsWith(r.stream+':')))
    assert.ok(r.result && r.boundary)
    assert.notEqual(r.result.source.id,r.boundary.source.id)
  }
  const related=knowledgeMap(map,undefined,encoder).topics
  assert.equal(new Set(related.map(t=>t.id)).size,3)
  for (const topic of related) assert.equal(new Set(topic.insights.flatMap(i=>i.sources.map(s=>s.source.id.split(':')[0]))).size,1)
})

test('offline model groups paraphrases across intervening tasks without using an outcome as a topic', () => {
  assert.ok(similarity(encoder.embed('身份认证'),encoder.embed('登录验证')) >
    similarity(encoder.embed('图片上传'),encoder.embed('登录验证')) + .25)
  const source = book(
    ask(0,'修复登录验证失败'), message(1,'先试刷新令牌，实测登录耗时 230 ms。'),
    ask(2,'图片裁剪'), message(3,'先试居中取景。'),
    ask(4,'用户身份认证报错'), message(5,'最终采用短期凭证，因为可以限制凭证寿命。'),
    ask(6,'继续'), ask(7,'图片上传'), message(8,'先试直传存储。'),
    ask(9,'缩短检索耗时'), message(10,'先试倒排表。'),
    ask(11,'降低搜索延迟'), message(12,'采用内存索引。'),
    ask(13,'降低下载延迟'), message(14,'先试边缘缓存。'),
    ask(15,'这个有其他办法吗'), ask(16,'给我列一下配置项'),cmd(17,'npm test',0,'42 passed'))
  const raw = buildRouteMap(source,'开发')
  const view = buildRouteMap(source,'开发',undefined,encoder)
  assert.equal(raw.roots.length,7)
  assert.equal(view.roots.length,5)
  assert.equal(view.count,raw.count)
  assert.deepEqual(flattenRoutes(view.roots).filter(n=>n.detail).map(n=>n.id).sort(),
    flattenRoutes(raw.roots).filter(n=>n.detail).map(n=>n.id).sort())
  assert.deepEqual(view.roots[0].children.map(c=>c.title),['刷新令牌','短期凭证'])
  assert.match(view.roots[0].children[0].detail!.finding!,/230 ms/)
  assert.doesNotMatch(JSON.stringify(view.roots[0].children[1].detail), /230 ms/)
  assert.deepEqual(view.roots[3].children.map(c=>c.title),['倒排表','内存索引'])
  assert.equal(filterRoutes(view.roots,'用户身份认证')[0].title,view.roots[0].title)
  assert.equal(view.stages.at(-1)?.method,'边缘缓存')
  assert.doesNotMatch(JSON.stringify(view.stages), /42 passed|npm test/)
  assert.ok(view.roots.every(r=>r.children.length > 0))
  const groups = taskTrees(source,encoder)
  assert.equal(groups.length,view.roots.length)
  assert.ok(groups.every(g=>g.routes.length > 0))
  assert.deepEqual(groups[0].routes.map(n=>n.title),['刷新令牌','短期凭证'])
  assert.equal(taskTrees(source).length,7)
  assert.equal(conversation(source).turns.filter(t=>t.prompt).length,10)
  assert.equal(source.goals.length, raw.roots.length + raw.missing.length)
})

test('same visual suffix and parallel component names are not interchangeable topics',()=>{
  const topics = ['执行树','对话树','路线树','前端缓存','后端缓存','图片裁剪','图片加载','图片上传','知识边界面板','知识边界要支持返回上一步']
  const map = project(...topics.flatMap((q,i)=>[ask(i*2,q),message(i*2+1,'先试思路'+i+'。')]))
  assert.equal(map.roots.length,9)
  assert.equal(map.roots.at(-1)?.children.length,2)
  const recap = project(ask(0,'图片裁剪'),message(1,'先试中心取景。'),ask(2,'用户搜索'),message(3,
    '- 图片裁剪：支持指定宽高。\n- 用户搜索：按姓氏分组。\n- 标签管理：支持标签排序。\n- 导出面板：默认采用本地导出。'))
  assert.equal(recap.roots.filter(n => n.title === '图片裁剪').length,1)
  assert.ok(recap.roots.find(n=>n.title === '图片裁剪')?.children.some(n=>n.title === '支持指定宽高'))
  assert.ok(recap.roots.some(n=>n.title === '标签管理'))
  const image = recap.roots.find(n=>n.title==='图片裁剪')!.children.at(-1)!.detail!
  assert.equal(image.why,'图片裁剪')
  assert.notEqual(image.whySource?.id,image.evidence[0].source.id)
  const newSection=recap.roots.find(n=>n.title==='标签管理')!.children[0].detail!
  assert.notEqual(newSection.why,'用户搜索')
  const alternate = project(ask(0,'优化路线图'),message(1,'先试纵向布局。'),
    ask(2,'查看路线树'),message(3,'先试横向布局。'),
    ask(4,'右键菜单'),message(5,'先试系统菜单。'),
    ask(6,'所有内容选择后右键复制、添加到对话'),cmd(7,'git status'))
  assert.equal(alternate.roots.length,2)
  assert.equal(alternate.missing[0].group,alternate.roots[1].id)
})

test('one compound request can have two topics and a delayed integration result can return to an earlier topic',()=>{
  const input=book(
    ask(0,'优化商品搜索'),message(1,'先试倒排表。正在比较新的分词模型。'),
    ask(2,'修复图片上传。降低查询延迟。'),message(3,'图片上传已改用直传对象存储。先试查询缓存。'),
    message(4,'分词模型已经打进插件，离线环境能正常加载。'))
  const grouped=buildRouteMap(input,'项目',undefined,encoder)
  assert.deepEqual(grouped.roots.map(n=>n.title),['商品搜索','修复图片上传','查询延迟'])
  const integration = grouped.roots[0].children.at(-1)!
  assert.equal(integration.detail?.finding,'离线环境能正常加载')
  assert.equal(integration.detail?.why,'优化商品搜索')
  assert.equal(integration.detail?.findingSource?.id,integration.event?.id)
  assert.equal(grouped.latest,integration.id)
  const tasks = taskTrees(input,encoder)
  assert.equal(tasks.find(t=>t.latest)?.focus?.id,integration.id)
  assert.equal(tasks[2].task.request?.text,'修复图片上传。降低查询延迟。')
  assert.equal(taskTrees(input).length,2)
  const composite=project(ask(0,'支持文件管理。新增图片裁剪。'),message(1,
    '文件管理：按日期分组，避免同名文件覆盖。图片裁剪：默认使用居中取景，支持手动调整。'))
  assert.equal(composite.roots.length,2)
  assert.equal(composite.roots[1].children[0].detail?.why,'新增图片裁剪')
})

test('a verified effect survives an unrelated suite failure, but not as a claim about a subsequent edit',()=>{
  const change:DirectionFact={type:'work',id:'m:2',edits:1,written:1,files:[],observed:[],symbols:[],
    changes:[],activities:1,lastEdit:{id:'m:3'}}
  const ask:DirectionFact={id:'m:1',type:'request',text:'减少加载时间'}
  const proof:DirectionFact={id:'m:4',type:'progress',text:'采用分段加载，因为首屏只需 20 行。实测耗时 50 ms。'}
  const failure:DirectionFact={id:'m:5',type:'check',label:'npm test',detail:'actual: false, expected: true',result:'error'}
  const stage=(...facts:DirectionFact[])=>buildRouteMap(buildDirections([ask,...facts],'对话'),'对话').stages.at(-1)!
  const good=stage(change,proof)
  assert.match(good.result?.text || '',/50 ms/)
  assert.equal(good.result?.label,'实际发现')
  assert.equal(stage(proof,change).result?.label,'改动前')
  const gated=stage(change,proof,failure)
  assert.equal(gated.progress?.state,'检查未通过')
  assert.match(gated.result?.text || '',/50 ms/)
  assert.doesNotMatch(gated.result?.text || '',/false/)
})

test('recap metrics stay on the named method or topic, not the last method in a nearby sentence',()=>{
  const same = project(ask(0,'提高检索效率'),
    message(1,'先试分段索引。实测查询耗时 120 ms。'),
    message(2,'最终采用内存预热，因为能减少磁盘访问。'),
    message(3,'回放发现分段索引从 800 条减少到 200 条。'))
  const [a,b] = same.roots[0].children
  assert.match(a.detail!.finding!,/200 条/)
  assert.doesNotMatch(JSON.stringify(b.detail),/200 条/)
  const different = project(ask(0,'修复登录验证失败'),message(1,'先试刷新令牌。'),
    ask(2,'图片裁剪'),message(3,'先试中心取景。'),ask(4,'用户身份认证报错'),
    message(5,'最终采用短期凭证，因为可以限制凭证寿命。'),
    message(6,'回放发现刷新令牌从 120 次减少到 15 次。'))
  const stage=different.stages.at(-1)!
  assert.equal(stage.method,'短期凭证')
  assert.doesNotMatch(stage.result?.text || '',/15 次/)
  assert.match(stage.followUp!.text,/15 次/)
  assert.ok(stage.followUp!.source.id)
})

test('the latest stages use technical landmarks, an adopted sibling wins ties, and a newer empty prompt cannot steal focus',()=>{
  const data=project(ask(0,'降低首页加载耗时'),message(1,'先试预加载。'),message(2,'实测 900 ms，放弃。'),
    message(3,'改用并行读取，为了减少串行等待。'),message(4,'实测 340 ms。'),
    message(5,'在并行读取基础上增加请求合并，实测 89 ms。最终采用带请求合并的并行读取。'),
    message(6,'v1.3.5 已安装，102 项测试通过。'),ask(7,'继续'),cmd(8,'npm test',0,'102 passed'),
    ask(9,'发我使用文档'))
  assert.equal(data.stages.length,3)
  const latest = data.stages.at(-1)!
  assert.equal(latest.method,'增加请求合并')
  assert.match(latest.result?.text || '',/89 ms/)
  assert.equal(data.latest,latest.id)
  assert.doesNotMatch(JSON.stringify(data.stages),/v1\.3|102|使用文档/)
  assert.match(routeReport(data,'完整对话'),/最近探索[\s\S]+增加请求合并/)
  const table = project(ask(0,'减少传输成本'),message(1,
    '| 方案 | 实际效果 | 取舍 |\n|---|---|---|\n| 增量编码 | 输入带宽减少 30% | 已采用 |\n| 整包重发 | 超过限额 | 已放弃 |'))
  assert.equal(table.stages.at(-1)?.method,'增量编码')
})

test('model matching cannot transfer conclusions across executions; an old review never masks a new side chat',()=>{
  const main:DirectionFact[] = [
    {id:'main:1',order:0,time:1,type:'request',text:'优化登录验证'},
    {id:'main:2',order:1,time:3,type:'progress',text:'先试令牌续期。'},
    {id:'main:3',order:2,time:6,type:'progress',text:'实测 220 ms，放弃。'},
  ]
  const side:DirectionFact[] = [
    {id:'side:1',time:2,type:'request',text:'身份认证报错'},
    {id:'side:2',time:4,type:'progress',text:'采用短期凭证，因为避免长时间授权。'},
    {id:'side:3',time:7,type:'answer',text:'实测 83 ms。现在可以正常登录。'},
  ]
  const input=[{id:'side',title:'凭证实验',facts:side}]
  const both=combinedDirections(main,'主会话',input)
  const grouped = buildRouteMap(both,'主会话',undefined,encoder)
  assert.equal(grouped.count,2)
  assert.equal(grouped.roots.length,1)
  const [a,b] = grouped.roots[0].children
  assert.match(a.detail!.finding!,/220 ms/)
  assert.equal(a.detail!.state,'discarded')
  assert.equal(b.detail!.state,'adopted')
  assert.equal(b.detail!.why,'避免长时间授权')
  assert.equal(b.detail!.whyLabel,'采用理由')
  assert.equal(b.side,'凭证实验')
  assert.match(b.detail!.finding!,/83 ms/)
  assert.ok(b.detail!.evidence.every(p=>p.source.id.startsWith('side:')))
  assert.equal(grouped.latest,b.id)
  assert.deepEqual(conversation(both).turns.map(t=>t.prompt?.id),['main:1','side:1'])
  const review:RouteReview={through:10,title:'已核对的记录',roots:[{id:'review/0',title:'登录验证',children:[
    {id:'review/old',title:'提前续期',detail:{state:'discarded',evidence:[{source:main[2],text:'220 ms',label:'公开进展'}]},children:[]}
  ]}]}
  const annotated = buildRouteMap(both,'混合记录',review,encoder)
  assert.equal(annotated.count,2)
  assert.equal(annotated.latest,b.id)
  assert.equal(review.roots[0].children.length,1)
  assert.ok(knowledgeMap(both,review).topics.some(t=>t.insights.some(i=>i.sources.some(e=>e.source.side==='凭证实验'))))
  assert.equal(combinedDirections(main,'主会话',input,true).goals[0].request?.id,'side:1')
  assert.equal(combinedDirections(main,'主会话',[]).goals.length,1)
  const duplicate = combinedDirections(main,'主会话',[...input,
    {id:'other',title:'凭证实验',facts:[{id:'other:1',time:9,type:'request',text:'身份认证报错'}]}],true)
  const one = buildRouteMap(duplicate,'两个同名侧聊',undefined,encoder)
  assert.equal(one.missing[0].id,'other:1')
  assert.equal(one.missing[0].group,undefined)
  assert.equal(one.count,1)
  assert.equal(one.latest,b.id)
})

test('recover public context, impact, named comparisons and expectations without turning a prompt into an observed cause',()=>{
  const parse = (...texts:string[]) => buildSolutions(book(ask(0,'减少列表打开时间'), ...texts.map((t,i)=>message(i+1,t))).current!)
  const slow = parse('旧实现每次都扫描磁盘，首屏很慢。我加了目录索引。现在打开列表不再读取全部文件。').routes[0]
  assert.match(whyLine(slow)!.proof.text,/很慢/)
  assert.match(resultLine(slow)!.proof.text,/不再读取全部文件/)
  const [a,b]=parse('先试 WebSocket。又试了事件订阅。WebSocket 实测 91 ms，事件订阅实测 35 ms。').routes
  assert.match(a.finding!.text,/91 ms/)
  assert.doesNotMatch(a.finding!.text,/35 ms/)
  assert.match(b.finding!.text,/35 ms/)
  assert.equal(whyLine(a)!.label,'任务目标')
  assert.equal(a.why,undefined)
  const planned = parse('我会把总览改成横向布局，优先展示取舍和结果。').routes[0]
  assert.equal(planned.state,'planned')
  assert.equal(resultLine(planned)?.label,'预期')
  assert.equal(planned.finding,undefined)
  const delayed = parse('我会把首屏改成覆盖整个项目的方向图，优先展示目标。','方向图已经能从长记录中找回最早的目标。').routes[0]
  assert.match(delayed.finding!.text,/找回最早的目标/)
  assert.notEqual(delayed.state,'planned')
  const unrelated = parse('先试缓存预热。','单独验证登录重试后，登录已经能正常运行。').routes[0]
  assert.equal(unrelated.finding,undefined)
  const feedback = parse('旧版会把备注文字误判为菜单按钮。先试类型过滤。',
    '用户列表加载失败。','复查后，备注文字被误判为菜单按钮的问题已消失。').routes[0]
  assert.equal(resultLine(feedback)?.label,'问题回访')
  assert.match(resultLine(feedback)!.proof.text,/菜单按钮的问题已消失/)
  assert.equal(feedback.decision,undefined)
  assert.equal(feedback.finding,undefined)
  const other = parse('先试服务端缓存。','编译脚本能正常运行。').routes[0]
  assert.equal(other.finding,undefined)
  const missing = parse('| 路线 | 为什么试 | 结果 | 取舍 |\n|---|---|---|---|\n| D. 🔴 | 无 | 未记录 | 已放弃 |\n| E. ⚪ 仅提出 | 无 | 暂无结果记录 | 已采用 |\n| 目录索引 | 降低首屏开销 | 只读 20 条 | 已采用 |')
  assert.deepEqual(missing.routes.map(s=>s.title),['目录索引'])
})

test('ignore missing-value markers but keep negative outcomes and specific symptom follow-ups',()=>{
  const methods = (askFor:string,...texts:string[]) => buildSolutions(book(ask(0,askFor),
    ...texts.map((text,i)=>message(i+1,text))).current!).routes
  const [blocked] = methods('打开图片预览','先试流式加载。动机：未记录。实际结果：无法读取加密文件。')
  assert.equal(whyLine(blocked)?.label,'任务目标')
  assert.equal(resultLine(blocked)?.proof.text,'无法读取加密文件')
  const [planned] = methods('整理共享目录','先试索引分片。为什么试：暂无记录。结果：无结果记录。')
  assert.equal(whyLine(planned)?.proof.text,'整理共享目录')
  assert.equal(resultLine(planned),undefined)
  const [fixed] = methods('很多空白图片占位符','我会先试延迟加载。','复查：空白图片占位符已消失。')
  assert.equal(whyLine(fixed)?.label,'用户反馈')
  assert.match(resultLine(fixed)?.proof.text || '',/空白图片占位符已消失/)
  assert.equal(fixed.decision,undefined)
  const table = methods('加快读取','| 方案 | 动机 | 实际结果 | 取舍 |\n|---|---|---|---|\n| D 🔴 | 未记录 | 无 | 已放弃 |\n| E ⚪ 仅提出 | 未记录 | 暂未记录 | 已尝试 |\n| 批量预取 | 尝试动机未记录 | 无匹配项 | 已放弃 |')
  assert.deepEqual(table.map(s=>s.title),['批量预取'])
  assert.equal(whyLine(table[0])?.label,'任务目标')
  assert.equal(resultLine(table[0])?.proof.text,'无匹配项')
})

test('a later correction cannot change the source of a past outcome in a multi-topic recap',()=>{
  const rows = [ask(0,'改进分区同步和清理误报'),
    message(1,'已验证分区识别：只纳入同一目录下的分区。'),
    message(2,'上次误识别的数据已消失，实测重新加载 33 MB 数据。分区已经能正常同步。')]
  const before = buildSolutions(book(...rows).current!).routes
  const [a,b] = buildSolutions(book(...rows,
    message(3,'我修复了一处数据串用：切换分区时，缓存现在按分区保存。'),
    message(4,'实测两个分区的记录不会互相覆盖。')).current!).routes
  assert.match(before[0].finding!.text,/分区已经能正常同步/)
  assert.equal(a.finding?.text,before[0].finding?.text)
  assert.equal(b.title,'缓存现在按分区保存')
  assert.equal(whyLine(b)?.label,'问题')
  assert.match(whyLine(b)?.proof.text || '',/数据串用/)
  assert.match(resultLine(b)?.proof.text || '',/不会互相覆盖/)
})
