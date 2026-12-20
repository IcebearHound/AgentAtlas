import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { cmd, decode, encode, item, message, row, session, trace } from './fixtures.ts'
import { buildDirections, changes, handover, leadingPath, milestones, recoveryLine, routeStatus, takeaway, workAreas } from '../src/core/directions.ts'
import { indexDirections, readDirectionPage, type DirectionFact } from '../src/core/directionFacts.ts'
import { objective, prose, readStatement } from '../src/core/directionText.ts'
import { WindowReader } from '../src/core/segments.ts'
import { demo } from '../src/core/demo.ts'
import { buildAtlas } from '../src/core/tree.ts'

const map = (...rows: unknown[]) => buildDirections(indexDirections(decode(...rows)), '对话')
const user = (n: number, text: string) => message(n, text, 'user')
const choice = (n: number, answer: string) => user(n, '<send_user_message_question_reply>\n' +
  JSON.stringify([{ questionItemId: 'opaque-token-do-not-display', answer }]) + '\n</send_user_message_question_reply>')
const edit = (n: number) => item(n, 'FileChange', { changes: { 'src/cache.ts': {
  type:'update', unified_diff:'@@\n+export function cacheBySnapshot(key: string) {\n+  return secretImplementation()\n+}' } }, status:'completed' })

test('goals are requests, not calls, acknowledgments or structured choices', () => {
  const entries = decode(
    user(0, '有办法在 IDE 里展示性能数据吗'),
    message(1, '推荐把火焰图放在独立的预览窗口里。'),
    ...Array.from({length: 220}, (_, i) => cmd(i+2, 'cat src/code' + i + '.ts', 0, 'unused content')),
    user(222, '# Files mentioned by the user:\n## My request:\n我是说直接放在代码下方\n<image name="Image #1" path="D:/x.png"></image>'),
    message(223, '你指的是底部「分析器」里的标签页，我会先核对入口。'),
    choice(224, '项目级安装（推荐）'), user(225,'继续'), choice(226,'已确认，数据可以显示'),
    message(227,'::browser-complete{opaque}'),
    user(228,'缺少数据，面板只显示目录。我要能够显示完整耗时分布那种'),
    message(229,'我会把首屏改成分位数直方图，优先展示各阶段的耗时。'),
    message(230,'试算后，近 300 条采样记录归出了 2 个热点。最重要的瓶颈在渲染阶段。'))
  const result = buildDirections(indexDirections(entries), '对话')
  const [first, second] = result.goals
  assert.equal(result.goals.length, 2)
  assert.deepEqual(first.paths.map(p => p.title), ['把火焰图放在独立的预览窗口里','底部「分析器」里的标签页'])
  assert.equal(first.paths[1].reason?.text, '我是说直接放在代码下方')
  assert.deepEqual(first.paths[1].steps.slice(-2).map(s => s.text), ['项目级安装','已确认，数据可以显示'])
  assert.equal(second.title,'显示完整耗时分布')
  assert.equal(second.context?.text,'缺少数据，面板只显示目录')
  assert.match(second.intent!.text,/把首屏改成分位数直方图/)
  assert.match(takeaway(second.summary), /归出了 2 个热点/)
  const byEntry=buildAtlas(entries,session()).byEntry
  const chosen=entries.find(e=>e.choice)!
  assert.equal(byEntry.get(chosen.id),byEntry.get(entries[entries.indexOf(chosen)-1].id))
  assert.doesNotMatch(JSON.stringify(indexDirections(entries)), /browser-complete|questionItemId|opaque-token|x\.png|unused content/)
  const output=handover(result,'完整对话')
  assert.match(output,/预览窗口里[\s\S]*你补充：我是说直接放在代码下方[\s\S]*你的选择：项目级安装/)
  assert.doesNotMatch(output,/cat src|调用 js|send_user_message|\.ts|预览窗口里[\s\S]{1300}/)
})

test('a single request with a false start keeps the rejection, reason, new path and measured result', () => {
  const result=map(user(0,'优化向量检索延迟'), message(1,'先试降低搜索宽度。'),
    cmd(2, './bench --sample 1000',0,'P95: 97 ms\nRecall@10: 91%'),
    message(3,'召回率不足，已排除。改用按快照隔离的缓存。'),
    cmd(4,'./bench --sample 1000',0,'P95: 38 ms\nRecall@10: 97.8%'))
  const [a,b]=result.goals[0].paths
  assert.equal(a.status,'已排除')
  assert.equal(b.relation,'pivot')
  assert.equal(b.title,'改用按快照隔离的缓存')
  assert.equal(b.reason?.text,'召回率不足，已排除')
  assert.equal(b.reason?.source.id,'test:300')
  assert.equal(takeaway(b.result),'P95: 38 ms · Recall@10: 97.8%')
  assert.doesNotMatch(handover(result,'完整对话'),/\.\/bench|--sample/)
})

test('one public recap can describe two attempts without transferring the rejection to the second',()=>{
  const result=map(user(0,'优化检索延迟'),
    message(1,'最初尝试缩小候选集。召回率不足，已排除。改用批量取数。实测 P95 降至 38 ms。'))
  const [a,b]=result.goals[0].paths
  assert.equal(a.title,'最初尝试缩小候选集')
  assert.equal(a.status,'已排除')
  assert.equal(b.title,'改用批量取数')
  assert.match(b.reason!.text,/召回率不足/)
  assert.equal(b.result?.text,'实测 P95 降至 38 ms')
  assert.equal(a.origin?.id,b.origin?.id)
})

test('in sparse traces, describe literal changes and rollback rather than inventing intent',()=>{
  const patch=(n:number,body:string)=>item(n,'FileChange',{changes:{'src/cache.ts':{type:'update',unified_diff:body}},status:'completed'})
  const result=map(user(0,'排查缓存'),
    patch(1,'@@\n-const ttl = 10\n+const ttl = 20\n@@\n-const pin = 1234\n+const pin = 4321'),
    cmd(2,'git restore -- src/cache.ts'),patch(3,'@@\n-return cache.get(key)\n+return cache.get(snapshot.id, key)'),
    cmd(4,'pytest',0,'2 passed'))
  const [a,b]=result.goals[0].paths
  assert.equal(a.status,'已回退')
  assert.equal(b.status,'检查通过')
  assert.equal(b.relation,'execution')
  assert.deepEqual(changes(a).map(h=>h.text),['ttl：10 → 20'])
  assert.deepEqual(changes(b).map(h=>h.text),['cache.get 增加参数 snapshot.id'])
  assert.equal(changes(b)[0].source.id,'test:300')
  assert.doesNotMatch(handover(result,'完整对话'),/1234|4321|已解决|^[-+]return/m)
})

test('an unsuccessful check precedes a pivot without fabricating the reason; replay excludes the fix', () => {
  const rows=trace('thread')
  const before=map(...rows.slice(0,-3))
  assert.equal(before.goals[0].paths.length,1)
  assert.equal(before.current!.paths[0].status,'检查未通过')
  assert.doesNotMatch(handover(before,'截至回放位置'), /隔离缓存|2 tests|重试通过/)
  const after=map(...rows)
  const [a,b]=after.goals[0].paths
  assert.equal(b.reason?.label,'此前检查')
  assert.equal(b.reason?.source.id,a.checks[0].id)
  assert.equal(b.status,'检查通过')
  assert.equal(takeaway(b.result),'PASS 2')
  assert.doesNotMatch(handover(after,'完整对话'), /npm test|cache\.test\.ts/)
})

test('same-check recovery is distinct from an unrelated success, even in untimed logs', () => {
  const actions=[user(0,'修复跨会话缓存'),cmd(1,'pytest -q',1,'expected snapshot 4'),edit(2)]
  const a=map(...actions,cmd(3,'pytest -q',0,'3 passed')).goals[0].paths[0]
  assert.equal(a.status,'重试通过')
  assert.match(recoveryLine(a),/未通过 → 修改 cacheBySnapshot → 同一检查重试通过/)
  assert.equal(a.recovery?.failed.id,'test:100')
  const b=map(...actions,cmd(3,'npm run check')).goals[0].paths[0]
  assert.equal(b.status,'有失败记录')
  assert.equal(b.recovery,undefined)
  const entries=decode(cmd(1,'pytest'),edit(2)).map(e=>({...e,time:undefined}))
  const map2=buildDirections(indexDirections(entries),'无标题')
  assert.equal(map2.goals[0].paths[0].status,'改动待复验')
  assert.equal(map2.goals[0].title,'修改 cacheBySnapshot')
  assert.doesNotMatch(JSON.stringify(map2), /secretImplementation/)
})

test('co-located alternatives and the selected path retain provenance, not list order', () => {
  const input=[user(0,'评估数据库优化路线'),message(1,'方案 A：降低搜索宽度，召回不足，已排除。\n方案 B：按快照隔离缓存，选用这个方案。\n方案 C：限制并发，尚未尝试。')]
  const result=map(...input,edit(2),cmd(3,'pytest',0,'4 passed'))
  const [a,b,c]=result.goals[0].paths
  assert.equal(a.status,'已排除')
  assert.deepEqual([a.title,b.title,c.title],['降低搜索宽度','按快照隔离缓存','限制并发'])
  assert.equal(leadingPath(result.goals[0]),b)
  assert.equal(b.status,'检查通过')
  assert.equal(b.origin?.id,'test:100')
  assert.equal(workAreas(b).edits,1)
  assert.equal(c.status,'备选')
  assert.equal(c.checks.length,0)
  assert.match(handover(result,'完整对话'),/召回不足[\s\S]+按快照隔离缓存[\s\S]+限制并发/)
  const options=[user(1,'Compare options'),message(2,'Option A: local cache\nOption B: remote cache')]
  const question=map(...options)
  assert.equal(routeStatus(question.goals[0])[0],'待选择')
  assert.equal(question.goals[0].summary,undefined)
  const chosen=map(...options,choice(3,'A'),cmd(4,'npm test'))
  assert.equal(leadingPath(chosen.current!).named,'A')
  assert.equal(chosen.current!.paths[0].checks.length,1)
  const unknown=map(...options,cmd(4,'npm test'))
  assert.deepEqual(unknown.current!.paths.map(p => p.checks.length),[0,0,1])
  assert.equal(leadingPath(unknown.current!).relation,'execution')
})

test('updates to an explicit plan do not create competing routes or certify execution', () => {
  const update=(i: number, done: boolean) => row(i,'turn.plan.updated',{plan:[
    {step:'对比过期规则',status:done?'completed':'in_progress'},
    {step:'迁移到快照键',status:done?'in_progress':'pending'}]})
  const goal=map(user(0,'修复缓存可见性'),update(1,false),update(2,true)).goals[0]
  assert.equal(goal.paths.length,1)
  assert.deepEqual(goal.paths[0].plan.map(p=>[p.label,p.done]),[['已完成',true],['进行中',false]])
  assert.equal(goal.paths[0].status,'待验证')
  assert.equal(goal.summary?.text,'迁移到快照键')
  assert.equal(goal.summary?.source.id,'test:200')
})

test('open questions, superseded plans and edits since a failed run keep their own state',()=>{
  const inputs=[user(0,'检查查询缓存'),row(1,'turn.plan.updated',{plan:[{step:'修改 TTL',status:'pending'}]}),
    row(2,'turn.plan.updated',{plan:[{step:'检查并发隔离',status:'completed'}]}),
    cmd(3,'pytest',0,'7 passed'),message(4,'缓存隔离检查通过。尚未验证多租户的权限边界。')]
  const result=map(...inputs)
  const p=result.goals[0].paths[0]
  assert.deepEqual(p.plan.map(s=>s.text),['检查并发隔离'])
  assert.equal(p.status,'待核对')
  assert.equal(p.unresolved?.text,'尚未验证多租户的权限边界')
  assert.match(handover(result,'完整对话'),/待核对：尚未验证多租户的权限边界/)
  const after=map(...inputs,message(5,'多租户权限检查已经通过。'))
  assert.equal(after.goals[0].paths[0].unresolved,undefined)
  assert.equal(map(user(0,'修复缓存'),cmd(1,'pytest',1,'failed'),edit(2)).goals[0].paths[0].status,'改动待复验')
  const proposal=map(user(0,'验证提议'),row(1,'response_item',{type:'custom_tool_call',name:'apply_patch',input:'*** Update File: src/a.ts\n+x',call_id:'p'}),
    row(2,'response_item',{type:'custom_tool_call_output',call_id:'p',output:'recorded'}),row(3,'event_msg',{type:'task_complete'}))
  assert.equal(proposal.goals[0].paths[0].status,'有补丁')
})

test('a sub-stage measurement keeps its qualifier and an unselected option does not own a later check',()=>{
  const stage=map(user(0,'Measure latency'),cmd(1,'./bench queue',0,'Queue wait P95: 19 ms'))
  assert.equal(takeaway(stage.goals[0].summary),'Queue wait P95: 19 ms')
  const v=map(user(0,'Compare'),message(1,'Option A: local cache, not selected\nOption B: server cache'),
    message(2,'Do not use option A.'),cmd(3,'npm test'))
  assert.equal(v.goals[0].paths[0].checks.length,0)
  assert.equal(leadingPath(v.goals[0]).relation,'execution')
})

test('an answer to an interrupted goal in the same turn belongs to that goal', () => {
  const [publish,panel]=map(row(0,'event_msg',{type:'task_started',turn_id:'t1'}),
    user(1,'打包发布地图组件 3.2.0'),user(2,'有办法接入编辑器侧边栏吗'),
    message(3,'地图组件 3.2.0 正式版已发布。'),message(4,'推荐把它放在内置浏览器里。')).goals
  assert.match(publish.summary!.text,/已发布/)
  assert.match(panel.summary!.text,/内置浏览器/)
})

test('extractive titles and milestones keep actual objects, and conditional success stays conditional', () => {
  assert.equal(objective('优化请求响应时间','对话'),'优化请求响应时间')
  assert.equal(objective('我的缓存不稳定','对话'),'我的缓存不稳定')
  assert.equal(prose('打开[新菜单](docs/menu.md)然后访问[文档](https://example.org/guide)。'),'打开新菜单然后访问文档。')
  assert.equal(readStatement('如果测试通过，我会发布。').outcome,'')
  assert.equal(readStatement('This is not yet verified.').outcome,'')
  const g=map(user(0,'做一个面板'),message(1,'我加了“失败复盘”。'),message(2,'我加了按文件位置跳转，并验证了小窗口。'),
    message(3,'项目知识对照和自定义术语已经接通。')).goals[0]
  assert.deepEqual(milestones(g.paths[0]),['失败复盘','按文件位置跳转','项目知识对照和自定义术语'])
})

test('dense prefix pagination covers earlier goals exactly once without later tasks or raw payloads',async()=>{
  const data=Buffer.from(encode([
    ...trace('s'), ...Array.from({length:4900},(_,i)=>row(30+i,'response_item',{type:'reasoning',text:'never-show'})),
    user(5000,'第二个目标'), ...Array.from({length:5000},(_,i)=>row(5001+i,'event_msg',{type:'ignored'})),
    user(10002,'第三个目标'),message(10003,'已经接通。'),
  ]))
  const s={...session(),size:data.length}
  const read=async (offset:number,length:number)=>data.subarray(offset,offset+length)
  const tail=await new WindowReader(s.id).get(s,read)
  assert.ok(tail.start>0)
  const facts:DirectionFact[]=[]
  let pos=0,pages=0
  while(pos<tail.start){
    const page=await readDirectionPage(s,read,pos,tail.start)
    assert.equal(page.from,pos)
    assert.equal(page.skipped,0)
    assert.ok(page.end>pos && page.end<=tail.start)
    pos=page.end
    facts.push(...page.facts)
    pages++
  }
  assert.equal(pages,2)
  assert.doesNotMatch(JSON.stringify(facts), /第三个目标|never-show|DO NOT DISPLAY|cache\.get\(/)
  const result=buildDirections([...facts,...indexDirections(tail.entries)],s.title)
  assert.deepEqual(result.goals.map(g=>g.title),['修复缓存可见性','第二个目标','第三个目标'])
  const first=Number(result.goals[0].request!.id.split(':')[1])
  const proof=await new WindowReader(s.id).get(s,read,{from:first})
  assert.equal(proof.entries[0].id,result.goals[0].request!.id)
  for(const [from,until] of [[-1,3],[0,0],[4,3],[0.5,5],[0,s.size+1]]){
    await assert.rejects(readDirectionPage(s,read,from,until),/长度已变化/)
  }
})

test('the authored example distinguishes a rollback, measured success and an unexecuted plan',()=>{
  const result=buildDirections(indexDirections(demo.entries),demo.session.title)
  const [a,failed,b,c]=result.goals[0].paths
  assert.deepEqual([a.status,failed.status,b.status,c.status],['已回退','检查未通过','检查通过','待验证'])
  assert.equal(b.title,'按快照隔离缓存')
  assert.match(takeaway(b.result),/38 ms/)
  assert.equal(c.steps.at(-1)?.label,'待探索')
  assert.equal(c.checks.some(c=>c.type==='check'),false)
})
