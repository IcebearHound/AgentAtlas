import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { indexDirections } from '../src/core/directionFacts.ts'
import { buildDirections } from '../src/core/directions.ts'
import { executionFor } from '../src/core/execution.ts'
import { cmd, decode, item, message, trace } from './fixtures.ts'

function execute(...rows: unknown[]) {
  const map = buildDirections(indexDirections(decode(...rows)), '记录')
  return executionFor(map.current!)
}

test('goal canvas separates a change from a failed check and its actual follow-up', () => {
  const result = execute(...trace('convert'))
  assert.equal(result.goal.title,'修复缓存可见性')
  assert.equal(result.files,1)
  assert.equal(result.checks,2)
  const [attempt, follow] = result.stages
  assert.equal(attempt.title,'先检查缓存的过期规则')
  assert.equal(attempt.status,'failed')
  assert.match(attempt.summary,/expected snapshot 2/)
  assert.deepEqual(attempt.highlights.map(p=>p.kind),['改动','核验'])
  assert.equal(follow.title,'快照隔离缓存')
  assert.equal(follow.status,'passed')
  assert.equal(follow.label,'同项复验通过')
  assert.deepEqual(follow.highlights.map(p=>p.text),['cache.get 增加参数 snapshot.id','同项复验通过 · PASS 2'])
  const prefix = execute(...trace('convert').slice(0,9))
  assert.equal(prefix.stages.length,1)
  assert.equal(prefix.stages[0].status,'failed')
  assert.equal(prefix.stages[0].id,attempt.id)
  assert.doesNotMatch(JSON.stringify(prefix.stages), /快照隔离缓存|PASS 2/)
})

test('tool count does not create phases, hide a failed check or determine an adoption', () => {
  const rows = [message(0,'排查高峰期数据丢失','user'),message(1,'先试缓存预热。'),
    ...Array.from({length:64},(_,i)=>cmd(i+2,'cat input'+i+'.ts')),
    cmd(68,'npm test -- cache',1,'FAIL corrupt'), cmd(69,'npm test -- unrelated',0,'7 passed')]
  const state = execute(...rows)
  assert.equal(state.stages.length,1)
  assert.equal(state.operations,66)
  assert.equal(state.stages[0].status,'failed')
  assert.match(state.stages[0].summary,/corrupt/)
  assert.ok(!state.stages.some(s=>/npm|cat |采用/.test(s.title)))
  const done = execute(...rows,cmd(70,'npm test -- cache',0,'8 passed'))
  assert.equal(done.stages[0].label,'同项复验通过')
  const edited = execute(...rows,cmd(70,'npm test -- cache',0,'8 passed'),
    item(71,'FileChange',{changes:{'x.ts':{type:'update',unified_diff:'@@\n-x = 1\n+x = 2'}},status:'completed'}))
  assert.notEqual(edited.stages.at(-1)?.status,'passed')
})

test('fixes and same-suite retests belong to the same public milestone',()=>{
  const step = execute(message(1,'避免缓存穿透','user'),message(2,'先试请求合并。'),
    cmd(3,'npm test -- lock',1,'FAIL duplicate'),
    item(4,'FileChange',{changes:{'guard.ts':{type:'update',unified_diff:'@@\n-const max = 20\n+const max = 8'}},status:'completed'}),
    cmd(5,'npm test -- lock',0,'7 passed'))
  assert.equal(step.stages.length,1)
  assert.equal(step.stages[0].label,'同项复验通过')
  assert.equal(step.checks,2)
  assert.ok(step.stages[0].evidence.some(e=>e.text.includes('duplicate')))
})

test('a request-only goal and a later clarification remain separate from executed work', () => {
  const pending = execute(message(1,'重构数据同步','user'))
  assert.equal(pending.stages.length,0)
  const result = execute(message(1,'重构数据同步','user'),message(2,'先试长轮询。'),cmd(3,'cat lib/sync.ts'),
    message(4,'我是说需要离线同步','user'),message(5,'改用离线队列。'),cmd(6,'npm test -- sync'))
  assert.equal(result.goal.title,'重构数据同步')
  assert.equal(result.stages[0].title,'长轮询')
  assert.equal(result.stages.at(-1)?.title,'离线队列')
  assert.equal(result.stages.at(-1)?.status,'passed')
})

test('a nudge is never a stage; name the actual fix rather than a vague plan or later test totals',()=>{
  const prompt = [message(1,'修复导入数据不完整的问题','user'),message(2,'继续','user')]
  assert.equal(execute(...prompt).stages.length,0)
  const flow = execute(...prompt,cmd(3,'cat src/load.ts'),
    message(4,'发现一个漏项：分页结果漏掉末行。我会修复这个问题。'),cmd(5,'npm test -- import'),
    message(6,'已修复分页漏行的问题。18 项单元测试已通过。'))
  assert.deepEqual(flow.stages.map(s=>s.title),['分页结果漏掉末行','修复分页漏行'])
})

test('stage titles stay on the goal, not a hypothetical, declaration name or unrelated success',()=>{
  const flow = execute(message(1,'降低首屏延迟','user'),message(2,'先试分批下载。'),cmd(3,'npm test -- start',1,'FAIL stale data'),
    message(4,'我会改用按需读取。如果丢失内容，就改用强制刷新。'),
    item(5,'FileChange',{changes:{'index.ts':{type:'update',unified_diff:'@@\n-function old(){}\n+function theHelper(){}'}},status:'completed'}),
    cmd(6,'npm test -- unrelated',0,'12 passed'))
  const stage = flow.stages.at(-1)!
  assert.equal(stage.title,'按需读取')
  assert.doesNotMatch(stage.summary,/theHelper/)
  assert.notEqual(stage.status,'passed')
  assert.match(stage.summary,/失败项/)
  assert.match(stage.label,/未通过/)
})
