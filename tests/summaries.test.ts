import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { conversation, conversationReport, previewReplies, promptBody } from '../src/core/conversation.ts'
import { buildDirections } from '../src/core/directions.ts'
import { indexDirections } from '../src/core/directionFacts.ts'
import { knowledgeMap } from '../src/core/knowledge.ts'
import { progressFor } from '../src/core/progress.ts'
import { buildRouteMap, flattenRoutes } from '../src/core/routeMap.ts'
import { cmd, decode, item, message, row, trace } from './fixtures.ts'

const user = (n:number, text:string) => message(n,text,'user')
const map = (...rows:unknown[]) => buildDirections(indexDirections(decode(...rows)), '当前对话')
const progress = (...rows:unknown[]) => progressFor(map(user(0,'优化搜索'),...rows))!
const edit = (n:number) => item(n,'FileChange',{changes:{'lib/stream.ts':{type:'update',unified_diff:'@@\n-const size = 32\n+const size = 64'}},status:'completed'})

test('only a forwarded test exit is a check, not a report reader; different test options or environment do not clear a failure',()=>{
  const call = (path:string) => "$env:NO_COLOR='1'; npx tsx --test tests/cache.ts *> "+path+"; $rc=$LASTEXITCODE; gc "+path+" -Encoding utf8|select -Last 26; exit $rc"
  const target = call('results.log')
  const [entry] = decode(cmd(1,target,1,'expected warm data'))
  assert.equal(entry.kind,'check')
  assert.equal(entry.checkInvocation,"$env:NO_COLOR='1'; npx tsx --test tests/cache.ts")
  assert.equal(entry.command,target)
  const failed = cmd(1,target,1,'expected warm data')
  const rerun = call('after.log')
  const fixed = progress(failed,cmd(2,rerun,0,'7 passed'))
  assert.equal(fixed.state,'同项复验通过')
  assert.equal(fixed.impact?.text,'测试 · 7 项通过')
  assert.equal(fixed.retried?.id,'test:100')
  assert.equal(fixed.checks,undefined)
  for (const other of [rerun.replace('cache.ts','ui.ts'),rerun.replace('COLOR','CACHE')])
    assert.equal(progress(failed,cmd(2,other,0,'7 passed')).state,'检查未通过')
  for (const invalid of [target.replace('; exit $rc',''),target.replace('exit $rc','exit $wrong'),
    target.replace('gc results','gc other'),target.replace('exit $rc','$rc = 0; exit $rc'),
    target.replace('npx','echo ok && npx'),target.replace(' *>',' | echo done *>'),
    'pytest > current.txt; rc=$?; tail -n 20 old.txt; exit $rc']) {
    assert.equal(decode(cmd(1,invalid))[0].kind,'run',invalid)
  }
  assert.equal(decode(cmd(1,'pytest -q > out.txt 2>&1; rc=$?; tail -n 20 out.txt; exit "$rc"'))[0].kind,'check')
})

test('retries, tiny revisions and encouragement across turns do not re-root a route or erase messages',()=>{
  const replies = ['继续','请再试下','再来一次！','颜色再浅一点','行距改成 1.5','这里再改一下','还是不对','继续优化一下','keep going','try again','make it a bit smaller']
  const prompt = '改进报表阅读体验\n保留原表头，  不要修改行顺序。'
  const until = [user(1,prompt),message(2,'先试折叠明细，因为可以保留表头。'),
    row(3,'event_msg',{type:'task_complete',turn_id:'t1'}),...replies.map((s,i)=>user(i+4,s)),
    message(20,'在折叠明细基础上增加行分组。')]
  const before = buildRouteMap(map(...until.slice(0,3)),'对话')
  const after = buildRouteMap(map(...until),'对话')
  assert.equal(after.roots.length,1)
  assert.equal(after.roots[0].id,before.roots[0].id)
  assert.equal(after.roots[0].children[0].children.length,1)
  const data = map(...until,user(21,'发布'),user(22,'新建一个独立的问答界面'),user(23,'第二个目标：修复离线同步'))
  assert.equal(data.goals.length,4)
  const chat = conversation(data)
  assert.equal(chat.branches.length,4)
  assert.deepEqual(chat.branches[0].turns.map(t=>t.prompt!.text),[prompt,...replies])
  assert.equal(chat.branches[0].turns.at(-1)!.replies[0].source.id,data.goals[0].facts.at(-1)!.id)
  assert.ok(!chat.branches[0].turns.some(t=>t.active))
  assert.ok(chat.turns.at(-1)!.active)
})

test('chat keeps just the original user content, image count and chosen option, with a bounded long-message index',()=>{
  const long='入口\n'+'保留原句，图中有说明。\n'.repeat(550)+'末句'
  const rows = [user(0,'# AGENTS.md instructions\nPRIVATE INSTRUCTION'),
    user(1,'# Context from my IDE:\nPRIVATE PATH\n# My request for Codex:\n'+long),
    row(2,'response_item',{type:'message',role:'user',content:[{type:'input_image',image_url:'data:image/png;base64,notreal'}]}),
    user(3,'<send_user_message_question_reply>\n[{"questionItemId":"private","answer":"只处理当前项目"}]\n</send_user_message_question_reply>'),
    row(4,'response_item',{type:'reasoning',summary:[{type:'summary_text',text:'PRIVATE TRACE'}]}),
    cmd(5,'cat hidden.md',0,'PRIVATE FILE')]
  const data = map(...rows)
  const chat = conversation(data)
  assert.equal(chat.branches.length,1)
  assert.equal(chat.turns.length,3)
  assert.equal(chat.turns[0].prompt!.text,long.slice(0,5000))
  assert.ok(chat.turns[0].prompt!.clipped)
  assert.equal(decode(...rows)[0].text,long)
  assert.equal(chat.turns[1].prompt!.images,1)
  assert.equal(promptBody(chat.turns[2].prompt!),'只处理当前项目')
  const exportText = conversationReport(chat,'当前对话')
  assert.match(exportText,/长消息/)
  assert.doesNotMatch(JSON.stringify(chat)+exportText,/PRIVATE|notreal|base64|cat hidden|questionItemId/i)
})

test('one reply can carry distinct experiments and open questions; timelines retain separate numbers and provenance',()=>{
  const data = map(user(1,'比较优化方案'),message(2,[
    '| 技术路线 | 为什么试 | 实际发现 | 取舍 |','|---|---|---|---|',
    '| 扫全表 | 无需索引 | 慢查询 640 ms | 放弃，超过预算 |',
    '| 哈希索引 | 常数时间查找 | 键冲突 | 只用于小表 |',
    '| 分片索引 | 降低竞争 | 读写 20 ms | 采用，锁等待消失 |',
  ].join('\n')),message(3,'并发写入还没验证。'),cmd(4,'cat lib/secret.ts',0,'伪造的结论'),
  user(5,'再检查一下'),message(6,'实验 A：缓存预热，P95 从 212 ms 降至 90 ms。\n实验 B：批量计算，P95 为 60 ms。\n未验证冷启动。'))
  const [first,next] = conversation(data).turns
  const preview = previewReplies(first.replies)
  assert.deepEqual(preview.map(r=>r.title),['扫全表','哈希索引','分片索引',undefined])
  assert.deepEqual(preview.map(r=>r.kind),['constraint','constraint','decision','open'])
  assert.ok(preview.every(r=>r.source.id===data.current!.facts[0].id||r.kind==='open'))
  assert.doesNotMatch(JSON.stringify(first),/伪造的结论|cat lib/)
  assert.deepEqual(next.replies.map(r=>r.title),['实验 A','实验 B',undefined])
  assert.match(next.replies[1].text,/60 ms/)
  assert.equal(next.replies[2].kind,'open')
})

test('knowledge centers on scope, invariants and evidence gaps; no conclusions from prompts, plans or commands',()=>{
  const rows = [user(1,'避免不同租户看到彼此的订单'),cmd(2,'npm test -- Order.ts',0,'PASS Redis'),edit(3)]
  const empty = knowledgeMap(map(...rows))
  assert.equal(empty.title,'避免不同租户看到彼此的订单')
  assert.equal(empty.topics[0].insights.length,0)
  const pending = knowledgeMap(map(...rows,message(4,'我计划使用分段加载，将延迟降低到 10 ms。'),
    message(5,'如果换成分片缓存，延迟可能减半。')))
  assert.ok(pending.topics.every(t=>t.insights.every(p=>p.kind==='proposal')))
  const data = map(...rows,message(6,'不同租户必须隔离缓存键，否则会读到其他租户的数据。'),
    message(7,'已按租户隔离缓存。跨租户回放仍未验证。'),message(8,'```sh\nnpm test -- fake\n```'))
  const result = knowledgeMap(data)
  const scope = result.topics.find(t=>t.label==='数据归属与隔离')
  assert.ok(scope?.insights.some(i=>i.kind==='limit'))
  assert.ok(scope?.insights.some(i=>i.kind==='knowledge'))
  const insights = result.topics.flatMap(t=>t.insights)
  assert.ok(insights.some(p=>p.kind==='open'))
  assert.ok(insights.every(p=>p.sources.every(c=>data.current!.facts.some(f=>f.id===c.source.id))))
  assert.doesNotMatch(JSON.stringify(result),/Order.ts|Redis|stream.ts|npm test/)
})

test('recent impact compares only the same measured task, command, directory, metric and normalized unit',()=>{
  const baseline = cmd(1,'./bench --sort',0,'P95: 0.204 s')
  const latest = cmd(3,'./bench --sort',0,'P95: 65 ms')
  const change = progress(baseline,edit(2),latest)
  assert.equal(change.impact?.text,'P95 204 ms → 65 ms')
  assert.notEqual(change.impact?.source.id,change.baseline?.id)
  assert.equal(change.activity?.text,'size：32 → 64')
  assert.ok(change.edit)
  assert.equal(change.state,'有实测')
  assert.equal(progress(baseline,cmd(2,'./bench --read',0,'P95: 35 ms')).baseline,undefined)
  assert.equal(progress(baseline,cmd(2,'./bench --sort',0,'P99: 35 ms')).baseline,undefined)
  const flat = progress(baseline,cmd(2,'./bench --sort',0,'P95: 340 ms'),cmd(3,'./bench --sort',0,'P95: 204 ms'))
  assert.equal(flat.impact?.text,'P95 204 ms（持平）')
  assert.equal(flat.baseline?.id,'test:100')
  const other = item(2,'CommandExecution',{command:['pwsh','-Command','./bench --sort'],cwd:'D:/other',
    exit_code:0,status:'completed',aggregated_output:'P95: 35 ms'})
  assert.equal(progress(baseline,other).baseline,undefined)
  const topic = progress(baseline,user(2,'部署文档服务'),latest)
  assert.equal(topic.baseline,undefined)
  assert.doesNotMatch(topic.impact?.text||'',/204/)
})

test('the headline separates the measured outcome from the latest suite counts for this revision',()=>{
  const checks = [cmd(1,'npm test',0,'121 passed'),edit(2),cmd(3,'npm test',0,'5 passed'),
    cmd(4,'npm test',0,'ℹ pass 7\nℹ fail 0'),cmd(5,'npm run test:e2e',0,'29 passed (1.1m)'),
    message(6,'已改为分段读取，首屏耗时从 8 秒降到 2 秒。')]
  const recent = progress(...checks)
  assert.equal(recent.impact?.text,'首屏耗时从 8 秒降到 2 秒')
  assert.deepEqual(recent.checks?.map(c=>c.text),['测试 · 7 项通过','端到端测试 · 29 项通过'])
  const smoke = progress(...checks,cmd(7,'npm run test:portable'))
  assert.deepEqual(smoke.checks?.map(c=>c.text),['测试 · 7 项通过','端到端测试 · 29 项通过'])
  const rerun = progress(...checks,cmd(8,'npm test',0,'done'))
  assert.deepEqual(rerun.checks?.map(c=>c.text),['端到端测试 · 29 项通过'])
  assert.equal(progress(...checks,edit(7)).checks,undefined)
  const fail = progress(...checks,cmd(7,'npm run test:e2e',1,'test-results/x/test-failed-1.png\nError Context: failure.md\n1 failed\n28 passed'))
  assert.equal(fail.state,'检查未通过')
  assert.equal(fail.impact?.text,'1 failed · 28 passed')
  assert.equal(fail.checks,undefined)
})

test('a new edit, failure or interruption invalidates old checks; only the same check clears a failure',()=>{
  const test = cmd(2,'npm test -- cache',1,'FAIL expected two items')
  const random = cmd(3,'npm test -- sync',0,'12 passed')
  const retry = cmd(4,'npm test -- cache',0,'8 passed')
  const failure = progress(test,random)
  assert.equal(failure.tone,'red')
  assert.match(failure.impact!.text,/expected two/)
  const failedAfterEdit = progress(test,edit(3),cmd(4,'npm test -- sync',0,'12 passed'))
  assert.equal(failedAfterEdit.tone,'amber')
  assert.ok(failedAfterEdit.next)
  const changed = progress(test,random,retry,edit(5))
  assert.equal(changed.state,'改后待验证')
  assert.equal(changed.impact,undefined)
  assert.equal(progress(test,random,retry).state,'同项复验通过')
  assert.equal(progress(retry,row(6,'event_msg',{type:'turn_aborted',turn_id:'t1',reason:'interrupted'})).state,'已中断')
  const data = buildRouteMap(map(...trace('sample')),'对话')
  assert.equal(data.recent?.state,'同项复验通过')
  assert.ok(flattenRoutes(data.roots).some(n=>n.detail?.evidence.some(e=>e.source.id===data.recent?.activity?.source.id)))
})

test('a completed rollout outranks a routine recheck, without treating work in progress as a planned route',()=>{
  const reviewing = '我正在用已安装的版本复查切换效果。'
  const report = message(1,'桌面端已装到本机。切换耗时从 3 秒降到 1 秒。'+reviewing)
  const card = progress(report)
  assert.equal(card.activity?.text,'桌面端已装到本机')
  assert.match(card.impact!.text,/3 秒降到 1 秒/)
  const check = progress(message(1,reviewing))
  assert.equal(check.planned,false)
  assert.match(check.activity!.text,/^正在用/)
  const tree = buildRouteMap(map(user(0,'降低切换时间'),message(1,'先试按需加载。'),message(2,reviewing)),'对话')
  assert.equal(tree.count,1)
})

test('recent work distinguishes actual changes, benefits, conditions and unfinished items; range includes grouped edits',()=>{
  const result = progress(message(1,'已把索引改为分段加载，启动时间从 8 秒降到 2 秒。仍需验证冷启动。'))
  assert.match(result.activity!.text,/分段加载/)
  assert.match(result.impact!.text,/8 秒降到 2 秒/)
  assert.doesNotMatch(result.activity!.text,/降到/)
  assert.match(result.next!.text,/冷启动/)
  assert.notEqual(result.tone,'green')
  const planned = progress(message(1,'如果测试通过，就改用批量计算。'),message(2,'预计延迟从 300 ms 降到 20 ms。'))
  assert.ok(!planned.impact && !planned.previous && planned.tone!=='green')
  const latest = buildRouteMap(map(user(1,'改进搜索'),edit(2),edit(7)),'对话')
  assert.equal(latest.end,latest.recent?.time)
  assert.equal(latest.recent?.state,'改后待验证')
  assert.equal(latest.recent?.edit?.id,'test:200')
})
