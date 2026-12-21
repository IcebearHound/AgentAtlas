import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { buildSolutions, solutionReport } from '../src/core/solutions.ts'
import { indexDirections } from '../src/core/directionFacts.ts'
import { buildDirections } from '../src/core/directions.ts'
import { demo } from '../src/core/demo.ts'
import { layout } from '../src/ui/solutionLayout.ts'
import { cmd, decode, item, message, row, trace } from './fixtures.ts'

const user = (i: number, text: string) => message(i, text, 'user')
const map = (...rows: unknown[]) => buildDirections(indexDirections(decode(...rows)), '导入对话')
const parse = (...rows: unknown[]) => buildSolutions(map(user(0,'减少消息推送延迟'), ...rows).current!)

test('inline comparisons create siblings with their own attributed findings, never an invented rejection',()=>{
  const t=parse(message(1,'我比较了全量重算和增量缓存。'),
    message(2,'全量重算对大数据太慢，增量缓存将延迟从 240 ms 降到 94 ms。'),message(3,'最后保留增量缓存。'))
  assert.deepEqual(t.routes.map(r=>[r.title,r.state,r.parent]),[['全量重算','tried',undefined],['增量缓存','adopted',undefined]])
  assert.match(t.routes[0].finding!.text,/太慢/)
  assert.doesNotMatch(t.routes[0].finding!.text,/94 ms/)
  assert.match(t.adopted[0].finding!.text,/94 ms/)
  const en=parse(message(1,'We compared batched queries and streaming.'),
    message(2,'Batched queries timed out. Streaming was measured at 84 ms.'),message(3,'We chose streaming.'))
  assert.match(en.routes[0].finding!.text,/timed out/)
  assert.equal(en.adopted[0].title,'streaming')
  assert.match(en.adopted[0].finding!.text,/84 ms/)
  const planned=parse(message(1,'我会比较 Redis 和本地缓存。'),cmd(2,'npm test'))
  assert.deepEqual(planned.routes.map(r=>r.state),['planned','planned'])
  assert.equal(parse(message(1,'我比较了前后版本的性能和耗时。')).routes.length,0)
})

test('natural-language switches, refinements and progress without a comparison table still have technical parents',()=>{
  const t=parse(message(1,'我先用全量加载，因为实现简单。'),message(2,'全量加载内存占用高，换成流式解析。'),
    message(3,'在这个版本上，我加入了分块读取。'),message(4,'最终选用流式解析，保留分块读取。'))
  assert.equal(t.routes.length,3)
  assert.equal(t.routes[0].state,'replaced')
  assert.match(t.routes[1].why!.text,/内存占用高/)
  assert.equal(t.routes[1].state,'adopted')
  assert.equal(t.routes[2].parent,t.routes[1].id)
  const en=parse(message(1,"I'm using batched fetches to reduce network calls."),message(2,'Batches timed out, so I switched to streaming.'),message(3,'I chose streaming.'))
  assert.deepEqual(en.routes.map(r=>r.title),['batched fetches','streaming'])
  assert.match(en.routes[0].why!.text,/reduce network calls/)
  assert.match(en.adopted[0].why!.text,/timed out/)
  const feature=parse(message(1,'列表页也加了增量加载：只读取可见记录。'))
  assert.equal(feature.routes[0].area,'列表页')
  assert.equal(feature.routes[0].title,'增量加载')
  assert.equal(feature.routes[0].state,'confirmed')
})
const edit = (i: number, start: number, end: number) => item(i, 'FileChange', {changes:{'src/client.ts':{
  type:'update',unified_diff:'@@ -1 +1 @@\n-const interval = ' + start + '\n+const interval = ' + end }},status:'completed'})

test('one user goal branches on technical attempts, not each instruction, tool, or edit', () => {
  const data = parse(message(1,'先试定时轮询，因为现有接口可以直接复用。'),
    ...Array.from({length:120},(_,i)=>cmd(i+2,'cat app.ts')),
    cmd(122,'./bench --http',0,'P95: 2100 ms'),
    message(123,'延迟超过 500 ms，放弃。改用服务端推送，因为只需要单向更新。'),
    message(124,'实测 P95 降到 160 ms。'),
    message(125,'在服务端推送基础上增加断线续传，为了避免离线期间漏消息。'),
    cmd(126,'npm test',0,'28 passed'),
    message(127,'实测 P95 为 180 ms，断线后零丢失。最终采用带断线续传的服务端推送，因为没有漏消息。'))
  const [a,b,c] = data.routes
  assert.deepEqual(data.routes.map(s=>s.title),['定时轮询','服务端推送','增加断线续传'])
  assert.equal(a.why!.text,'现有接口可以直接复用')
  assert.equal(a.state,'discarded')
  assert.match(a.decision!.text,/超过 500 ms/)
  assert.equal(a.decision!.source.id,'test:12300')
  assert.equal(b.why!.text,'只需要单向更新')
  assert.equal(b.parent,undefined)
  assert.equal(b.finding!.text,'实测 P95 降到 160 ms')
  assert.equal(c.parent,b.id)
  assert.deepEqual(data.adopted,[c])
  assert.equal(c.why!.source.id,'test:12500')
  assert.match(c.decision!.text,/没有漏消息/)
  const report = solutionReport(data,'完整对话')
  assert.match(report,/服务端推送[\s\S]*\n  - \*\*增加断线续传\*\* · 已采用/)
  assert.doesNotMatch(report,/cat app|npm test/)
})

test('a single ordinary recap retains reasons on either side of several pivots in English or Chinese',()=>{
  const data = parse(message(1,'先试全文索引，因为可以复用现有数据。但查询延迟仍高达 210 ms，所以放弃。改用向量检索，为了支持模糊匹配。实测耗时 12 ms。最终采用向量检索，因为达到了 15 ms 的目标。'))
  assert.deepEqual(data.routes.map(r=>r.state),['discarded','adopted'])
  assert.equal(data.routes[0].why!.text,'可以复用现有数据')
  assert.match(data.routes[0].decision!.text,/210 ms/)
  assert.equal(data.routes[1].why!.text,'为了支持模糊匹配')
  assert.match(data.routes[1].decision!.text,/达到了 15 ms/)
  assert.doesNotMatch(data.routes[1].decision!.text,/210/)
  const en = parse(message(1,'We first tried Redis because it was easy to deploy. But stale reads broke consistency, so we dropped it. We switched to MVCC to isolate reads. We chose MVCC because it passed all 5 tests.'))
  assert.deepEqual(en.routes.map(s=>[s.title,s.state]),[['Redis','discarded'],['MVCC','adopted']])
  assert.match(en.routes[0].why!.text,/easy to deploy/)
  assert.match(en.routes[0].finding!.text,/stale reads/)
  assert.match(en.adopted[0].decision!.text,/passed all 5 tests/)
})

test('named choices preserve separate hypotheses; selection, verification and adoption are different',()=>{
  const list = message(1,'方案 A：进程内缓存，因为延迟更低。\n方案 B：磁盘缓存，因为重启后能保留数据。\n方案 C：预读，尚未尝试。')
  const data = parse(list, message(2,'方案 A 的命中率不足，放弃。最终选择方案 B，因为命中率更高。'))
  assert.deepEqual(data.routes.map(s=>[s.title,s.why?.text,s.state]),[
    ['进程内缓存','延迟更低','discarded'],['磁盘缓存','重启后能保留数据','adopted'],['预读',undefined,'planned']])
  assert.match(data.adopted[0].decision!.text,/命中率更高/)
  const userChoice = parse(list,user(2,'选用方案 B。'),cmd(3,'npm test',0,'7 passed'))
  assert.equal(userChoice.focus!.state,'selected')
  assert.equal(userChoice.focus!.decision!.basis,'user')
  assert.equal(userChoice.adopted.length,0)
  const notChosen = parse(list, cmd(3,'npm test',0,'13 passed'))
  assert.ok(notChosen.routes.every(r=>!r.finding))
  const contrast = parse(message(1,'我们选择 WebSocket 而不是长轮询，因为需要双向推送。'))
  assert.deepEqual(contrast.routes.map(r=>r.state),['adopted','unselected'])
  assert.equal(contrast.routes[1].finding,undefined)
})

test('a clarification can supersede a working alternative without claiming it failed',()=>{
  const data = map(user(0,'有办法在编辑器里放图表吗'),
    message(1,'推荐把图表放到独立的预览窗口里。现有版本就能用。实测 400 像素宽时能正常显示。'),
    user(2,'我是说直接放进工具栏里。'),
    message(3,'你指的是顶部工具栏里的入口。可以沿用现有页面，以本地扩展的形式接入。'),
    message(4,'扩展已注册到本机，所有项目可用。'),
    user(5,'<send_user_message_question_reply>\n[{"questionItemId":"x","answer":"看到了，已打开面板"}]\n</send_user_message_question_reply>'),
    user(6,'新建一个文档站点。'))
  assert.equal(data.goals.length,2)
  const [first,second] = buildSolutions(data.goals[0]).routes
  assert.equal(first.title,'独立的预览窗口')
  assert.equal(first.state,'replaced')
  assert.match(first.finding!.text,/400 像素/)
  assert.match(first.decision!.text,/顶部工具栏/)
  assert.equal(second.title,'本地扩展')
  assert.equal(second.state,'confirmed')
  assert.match(second.why!.text,/沿用现有页面/)
  assert.equal(second.finding!.basis,'user')
  assert.equal(buildSolutions(data.goals[1]).routes.length,0)
})

test('public comparison tables give explicit hierarchy, rationale, partial use and a traceable final choice',()=>{
  const record = [
    '| 编号 | 技术路线 | 基于 | 为什么试 | 实际发现 | 取舍 |',
    '|---|---|---|---|---|---|',
    '| A | 扫全表 | — | 无需索引 | 慢查询 640 ms | 放弃，超过预算 |',
    '| B | 哈希索引 | | 常数时间查找 | 键冲突 | 只用于小表 |',
    '| C | 分片索引 | B | 降低竞争 | 读写 20 ms | 采用，锁等待消失 |',
    '| D | 预热 | C | 避免冷启动 | 未记录 | 尚未尝试 |',
  ].join('\n')
  const data = parse(message(1,record),message(2,record))
  assert.deepEqual(data.routes.map(s=>s.state),['discarded','limited','adopted','planned'])
  const [a,b,c,d] = data.routes
  assert.equal(a.why!.text,'无需索引')
  assert.equal(b.parent,undefined)
  assert.equal(c.parent,b.id)
  assert.equal(c.finding!.text,'读写 20 ms')
  assert.equal(d.parent,c.id)
  assert.equal(c.decision!.source.id,'test:200')
  assert.equal(data.focus,c)
  const view=layout(data,new Set(),{width:790,height:600})
  const position=(id:string)=>view.items.find(n=>n.id===id)!
  assert.ok(position(a.id).x < position(b.id).x)
  assert.equal(position(a.id).y,position(b.id).y)
  assert.ok(position(c.id).y > position(b.id).y)
  assert.ok(view.info.get(b.id)!.chosen)
  assert.ok(!view.info.get(a.id)!.chosen)
  assert.ok(!layout(data,new Set([b.id]),{width:680,height:550}).info.has(c.id))
  const recap = parse(user(1,'请只复盘刚才这个任务的实际技术路线，使用公开证据。'),message(2,record))
  assert.equal(recap.task.title,'减少消息推送延迟')
})

test('malformed parent links cannot lose roots, and proposed tables are not completed experiments',()=>{
  const data = parse(message(1,'| Approach | Parent | Why try | Result | Decision |\n|---|---|---|---|---|\n| alpha | beta | simplicity | - | proposed |\n| beta | alpha | speed | - | not yet tried |'))
  assert.equal(data.routes.length,2)
  assert.equal(data.routes.filter(r=>!r.parent).length,1)
  assert.equal(data.adopted.length,0)
  assert.equal(layout(data,new Set(),{width:600,height:500}).items.filter(b=>!b.id.endsWith('/finding')).length,3)
})

test('code-only facts show exact deltas, not imagined reasons; editing after a failure can refine a method',()=>{
  const data = parse(edit(1,20,40),cmd(2,'npm test',1,'FAIL stale read'),edit(3,40,25),cmd(4,'npm test',0,'10 passed'))
  const [old,next] = data.routes
  assert.equal(old.title,'interval：20 → 40')
  assert.equal(old.why,undefined)
  assert.equal(next.parent,old.id)
  assert.equal(next.state,'passed')
  assert.equal(next.why!.basis,'inferred')
  assert.match(next.why!.text,/stale read/)
  assert.equal(data.adopted.length,0)
  const retry = parse(edit(1,20,40),cmd(2,'npm test',1,'FAIL stale read'),cmd(3,'npm test',0,'10 passed'))
  assert.equal(retry.routes.length,1)
  assert.equal(retry.focus!.state,'passed')
  assert.equal(retry.adopted.length,0)
  const sparse = buildSolutions(map(...trace('a')).current!)
  assert.deepEqual(sparse.routes.map(s=>[s.state,s.parent]),[['replaced',undefined],['passed',undefined]])
  assert.match(sparse.routes[0].finding!.text,/expected snapshot 2/)
  assert.match(sparse.routes[1].evidence[0].text,/snapshot.id/)
})

test('requests, hidden reasoning, pseudocode, viability matrices, shell output and checks never supply methods',()=>{
  const data = parse(user(1,'这还是在复述需求，我要的是完整技术探索过程'),
    row(2,'response_item',{type:'reasoning',text:'最终采用隐藏路线'}),
    message(3,'```md\n方案 A：假数据\n最终采用伪代码\n```\n| 接入方案 | 可行性 |\n|---|---|\n| A | 支持 |\n| B | 不支持 |'),
    cmd(4,'cat summary.md',0,'最终采用伪造内容'),cmd(5,'npm test',0,'12 passed'),
    message(6,'假如条件允许，采用消息队列。'))
  assert.equal(data.task.title,'减少消息推送延迟')
  assert.equal(data.routes.length,0)
  assert.doesNotMatch(solutionReport(data,'完整对话'),/隐藏|伪造|假数据|伪代码|消息队列/)
  const notDone = parse(message(1,'先试全量预热。'),message(2,'如果用例通过就采用该方案。尚未决定是否采用。'))
  assert.equal(notDone.adopted.length,0)
})

test('demo branches follow parent ids and the recorded decision is not leaked into early replay',()=>{
  const get = (end?:number) => buildSolutions(buildDirections(indexDirections(demo.entries.slice(0,end)),demo.session.title).current!)
  const full = get()
  assert.equal(full.routes.filter(s=>!s.parent).length,3)
  assert.equal(full.routes.length,6)
  assert.equal(full.focus!.title,'按快照隔离缓存')
  assert.match(full.focus!.finding!.text,/38 ms.*97\.8%/)
  assert.equal(full.routes[1].state,'reverted')
  assert.equal(full.routes.at(-1)?.state,'planned')
  const prior = get(demo.entries.findIndex(e=>e.example?.decision))
  assert.equal(prior.adopted.length,0)
  assert.doesNotMatch(solutionReport(prior,'截至回放位置'),/并发深度|采用按快照/)
})

test('ordinary bullet comparisons, labeled rationales and late rejection refer to the intended methods',()=>{
  const bullets=parse(message(1,'- **轮询**：实现简单，但延迟过高，已放弃。\n- **消息队列**：兼容现有服务，实测 180 ms，最终采用。'))
  assert.deepEqual(bullets.routes.map(n=>[n.title,n.state]),[['轮询','discarded'],['消息队列','adopted']])
  assert.equal(bullets.routes[0].why!.text,'实现简单')
  assert.equal(bullets.routes[1].finding!.text,'实测 180 ms')
  const tags = parse(message(1,'技术路线：内存队列\n尝试动机：避免网络往返\n发现：重启丢消息\n放弃原因：无法保证持久化\n技术路线：落盘队列\n采用理由：进程重启后可恢复。'))
  assert.equal(tags.routes[0].decision!.text,'无法保证持久化')
  assert.equal(tags.adopted[0].decision!.text,'进程重启后可恢复')
  const late=parse(message(1,'先试轮询。又试了流式通知。'),message(2,'放弃轮询，因为重复请求太多。最终采用流式通知。'))
  assert.equal(late.routes.length,2)
  assert.match(late.routes[0].decision!.text,/重复请求太多/)
  assert.equal(late.adopted[0].title,'流式通知')
})

test('legends describe the drawing, never solutions or subsequent rejections',()=>{
  const result = parse(message(1,'先试短轮询，响应太慢，已放弃。最终采用服务端推送。'),
    message(2,'图例：\n- 🔴 **已放弃**：展示具体失败原因。\n- 🟠 **已转向**：表示有替代方案。\n- 🟢 **已采用**：高亮最终采用的方案。\n- ⚪ **仅提出**：未实际尝试。'))
  assert.deepEqual(result.routes.map(n => [n.title, n.state]), [['短轮询','discarded'],['服务端推送','adopted']])
  assert.equal(result.adopted[0].decision?.source.id, 'test:100')
  const explicit = parse(message(1,'- **已采用**：事件订阅，因为无需重复查询。'))
  assert.equal(explicit.adopted[0].title,'事件订阅')
})

test('punctuation in explicit refinements does not turn a child into a replacement',()=>{
  const result = parse(message(1,'先试流式读取。基于流式读取，改用滑动窗口。在此基础上，又增加跨块缓冲。'))
  assert.deepEqual(result.routes.map(n => n.title), ['流式读取','滑动窗口','增加跨块缓冲'])
  assert.equal(result.routes[1].parent, result.routes[0].id)
  assert.equal(result.routes[2].parent, result.routes[1].id)
})

test('a literal algorithm change can surface without exposing argument values or claiming a patch was applied',()=>{
  const one = (diff:string)=>parse(item(1,'FileChange',{changes:{'lib.ts':{type:'update',unified_diff:diff}},status:'completed'}))
  const data=one('@@\n-return parseAll(events)\n+return parseStream(events)')
  assert.equal(data.routes[0].title,'parseAll → parseStream')
  assert.equal(data.routes[0].origin.basis,'record')
  assert.equal(data.routes[0].why,undefined)
  assert.equal(one('@@\n-getUserToken(token)\n+fetchToken(token)').routes.length,0)
  const patch=parse(row(1,'response_item',{type:'custom_tool_call',name:'apply_patch',call_id:'p',
    input:'*** Update File: lib.ts\n@@\n-const interval = 12\n+const interval = 17'}),row(2,'response_item',{type:'custom_tool_call_output',call_id:'p',output:'recorded'}))
  assert.equal(patch.routes[0].state,'patch')
})

test('related candidate names, broad build failures and conditional recommendations are not decisions',()=>{
  const data=parse(message(1,'Option A: cache\nOption B: shared cache\nOption C: scoped shared cache'),
    message(2,'I chose option B because cold starts were too slow.'),cmd(3,'npm run build',1,'Error: unrelated CSS'))
  assert.deepEqual(data.routes.map(s=>s.title),['cache','shared cache','scoped shared cache'])
  assert.equal(data.adopted[0].title,'shared cache')
  assert.equal(data.adopted[0].finding,undefined)
  assert.equal(parse(message(1,'最终采用什么方案？')).routes.length,0)
  assert.equal(parse(message(1,'先试共享缓存。'),message(2,'还没有决定是否采用这个方案。')).adopted.length,0)
})
