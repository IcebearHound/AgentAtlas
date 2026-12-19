import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAtlas } from '../src/core/tree.ts'
import { baseline, compareMetrics, failureExcerpt, nextAttempt, numberLabel, repetitions } from '../src/core/insights.ts'
import { threadFamilies } from '../src/core/families.ts'
import { demo } from '../src/core/demo.ts'
import { cmd, decode, message, session, trace } from './fixtures.ts'

test('a numerical comparison retains units, the measured command and both references', () => {
  const {nodes}=buildAtlas(demo.entries,demo.session)
  const picked=nodes.find(n=>n.id==='isolate')!
  const observation=baseline(nodes,picked)!
  assert.equal(observation.node.id,'index')
  assert.equal(observation.pairs[0].change,-88)
  assert.equal(observation.pairs[1].change,0)
  assert.equal(numberLabel(observation.pairs[1].change,'%',true),'0 个百分点')
  assert.match(observation.pairs[0].right.event.command!,/--p95-max/)
  assert.equal(baseline(nodes,nodes[0]),undefined)
  assert.equal(baseline(nodes,nodes.find(n=>n.id==='parallel')!),undefined)
})
test('P95 in seconds converts to ms, percent and fraction units cannot silently mix',()=>{
  const nodes=buildAtlas(decode(cmd(2,'./bench',0,'P95: 0.25 s   Recall@1: 0.9'),
    message(3,'换成另一个样本'),cmd(5,'./bench',0,'P95: 100 ms   Recall@1: 94%')),session()).nodes
  const values=compareMetrics(nodes[1],nodes[2])
  assert.equal(values.length,1)
  assert.equal(values[0].change,-150)
})
test('same check after a recorded edit is identified without merging attempts',()=>{
  const nodes=buildAtlas(decode(...trace('trial')),session()).nodes
  const last=nodes.at(-1)!
  const retry=repetitions(nodes,last)!
  assert.equal(retry.count,2)
  assert.equal(retry.changed,true)
  assert.equal(retry.prior.result,'error')
  assert.equal(retry.current.result,'ok')
  assert.ok(failureExcerpt(retry.prior).startsWith('FAIL'))
  assert.equal(repetitions(nodes,nodes[0]),undefined)
})
test('thread ancestry uses actual identifiers, confines projects, preserves singletons and breaks cycles',()=>{
  const a=session('a'), b={...session('b'),parentThread:a.thread}, c={...session('c'),parentThread:b.thread}
  const d={...session('d'),parentThread:b.thread,cwd:'D:\\another'}
  const tree=threadFamilies([d,c,b,a])
  const main=tree.find(g=>g.length===3)!
  assert.deepEqual(main.map(t=>t.depth),[0,1,2])
  assert.equal(main[1].parent?.id,'a')
  assert.equal(tree.length,2)
  const bad=threadFamilies([{...a,parentThread:b.thread},b])
  assert.equal(bad.flat().length,2)
})

test('a failed attempt leads to the next identical command, never to a future result or a fabricated resolution',()=>{
  const e=decode(cmd(1,'pytest test_cache.py',1,'fail'.repeat(2000)),cmd(2,'touch src/cache.ts'),
    cmd(3,'pytest test_cache.py -k smoke'),cmd(4,'pytest test_cache.py',1),cmd(5,'pytest test_cache.py'))
  assert.equal(nextAttempt(e.slice(0,2),e[0]),undefined)
  assert.equal(nextAttempt(e.slice(0,3),e[0])?.match,'file')
  assert.equal(nextAttempt(e,e[0])?.match,'command')
  assert.deepEqual(nextAttempt(e,e[0])?.changes,[e[1]])
  assert.equal(nextAttempt(e,e[0])?.next,e[3])
  assert.equal(nextAttempt(e,e[3])?.next,e[4])
  assert.equal(nextAttempt(e,e[2]),undefined)
  const redacted=decode(cmd(1,'curl --token test1',1),cmd(2,'curl --token test2'))
  assert.equal(nextAttempt(redacted,redacted[0]),undefined)
})
test('identical checks in different working directories are not treated as retries',()=>{
  const run=(cwd:string,exitCode:number)=>({method:'item/completed',params:{item:{
    type:'commandExecution',cwd,command:'pytest tests/data.py',exitCode}}})
  const e=decode(run('/repo/client',1),run('/repo/server',0))
  assert.equal(e[1].cwd,'/repo/server')
  assert.equal(nextAttempt(e,e[0]),undefined)
  const {nodes}=buildAtlas(e,session())
  assert.notEqual(nodes.at(-1)?.link?.relation,'REVISITS')
  assert.equal(repetitions(nodes,nodes.at(-1)!),undefined)
})
