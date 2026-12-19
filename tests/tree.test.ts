import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAtlas, facts } from '../src/core/tree.ts'
import { demo, demoMarks } from '../src/core/demo.ts'
import { priorities } from '../src/core/concepts.ts'
import { promptFor, report } from '../src/core/report.ts'
import { cmd, decode, message, session, trace } from './fixtures.ts'

test('failure remains visible when an alternative passes, with distinct developer status', () => {
  const entries=decode(...trace('tree'))
  const a=buildAtlas(entries,session())
  const failed=a.nodes.find(n=>n.status==='failed')!
  const passed=a.nodes.find(n=>n.status==='passed')!
  assert.ok(failed && passed)
  assert.equal(passed.link?.relation,'ALTERNATIVE_TO')
  assert.equal(passed.link?.provenance,'inferred')
  assert.equal(passed.link?.from,failed.id)
  assert.ok(facts(passed).added)
  const c=a.concepts.find(c=>c.id==='cache')!
  assert.equal(c.level,'checked')
  assert.ok(priorities(a.concepts,{}).includes(c))
  assert.ok(!priorities(a.concepts,{cache:{state:'known'}}).includes(c))
  assert.equal(c.level,'checked')
  assert.equal(a.byEntry.size,entries.length)
  assert.equal(new Set(a.nodes.flatMap(n=>n.entries)).size,entries.length)
})
test('a repeated failing command then a retry preserves call provenance and allows acyclic correction only', () => {
  const records=decode(message(1,'修复测试','user'),cmd(2,'pytest',1),cmd(3,'pytest',0))
  const [root,fail,retry]=buildAtlas(records,session()).nodes
  assert.equal(retry.link?.parent,fail.id)
  assert.equal(retry.link?.relation,'REVISITS')
  const edited=buildAtlas(records,session(),{
    [fail.id]:{parent:retry.id,relation:'REVISITS'},[retry.id]:{parent:root.id,relation:'CHILD_OF'},
  })
  assert.equal(edited.nodes[1].link?.parent,root.id)
  assert.equal(edited.nodes[2].link?.provenance,'confirmed')
  assert.equal(edited.nodes[2].link?.parent,root.id)
})
test('proposed experiments stay distinct from the next tool activity and unverified plans do not pass', () => {
  const records=decode(cmd(1,'pytest',1),message(2,'备选方案：调整 Redis 缓存，还未执行。'),cmd(3,'cat foo.txt',0))
  const a=buildAtlas(records,session())
  const plan=a.nodes.find(n=>n.status==='proposal')!
  assert.ok(plan)
  assert.equal(facts(plan).actions.length,0)
  assert.equal(a.nodes.at(-1)?.status,'observed')
  assert.ok(plan.concepts.includes('cache'))
  assert.equal(a.concepts.find(c=>c.id==='cache')?.level,'mentioned')
})
test('replay never uses future tests, changes or concepts; report contains only the current prefix', () => {
  const end=demo.entries.findIndex(e=>e.title==='跨快照读取不一致')
  const a=buildAtlas(demo.entries.slice(0,end+1),demo.session)
  const cache=a.nodes.find(n=>n.id==='cache')!
  assert.equal(cache.status,'failed')
  assert.ok(!a.nodes.some(n=>n.id==='isolate'))
  assert.ok(!a.concepts.some(c=>c.id==='mvcc'))
  assert.equal(facts(cache).removed,1)
  const json=report(demo,a,demoMarks,true,end)
  assert.doesNotMatch(json,/38 ms|MVCC|确认 MVCC/)
  assert.equal(JSON.parse(json).records.length,end+1)
  const md=report(demo,a,demoMarks,false,end)
  assert.doesNotMatch(md,/\.\/bench|cache\.get_or_load/)
  assert.match(md,/示例会话/)
  assert.match(promptFor(cache,demo.session.title,true),/对照/)
})
test('the demonstration has grounded links and distinct, non-overlapping event ownership', () => {
  const a=buildAtlas(demo.entries,demo.session)
  assert.equal(a.nodes.length,8)
  assert.equal(a.nodes.filter(n=>n.status==='failed').length,2)
  assert.equal(a.nodes.filter(n=>n.status==='passed').length,2)
  assert.ok(a.nodes.every(n=>!n.link || n.link.provenance==='demo'))
  assert.equal(a.byEntry.size,demo.entries.length)
  for (const c of a.concepts) for (const [id,n] of Object.entries(c.links)) {
    assert.equal(a.concepts.find(d=>d.id===id)?.links[c.id],n)
  }
})
test('turn-wide diffs keep past snapshots available but never sum cumulative hunks as extra edits',()=>{
  const snapshot = (diff:string) => ({method:'turn/diff/updated',params:{turnId:'t',diff}})
  const first='--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+new'
  const second=first+'\n+extra'
  const entries=decode(snapshot(first),snapshot(first),snapshot(second),snapshot(''))
  assert.equal(entries.length,3)
  const at=(n:number)=>facts(buildAtlas(entries.slice(0,n),session()).nodes.at(-1)!)
  assert.equal(at(1).added,1)
  assert.equal(at(2).added,2)
  assert.equal(at(2).removed,1)
  assert.equal(at(2).actions.length,0)
  assert.equal(at(3).changes.length,0)
  const explicit=decode({method:'item/completed',params:{turnId:'t',item:{type:'fileChange',id:'a',
    changes:[{path:'x.ts',kind:'update',diff:first}],status:'completed'}}},snapshot(first))
  assert.equal(explicit.length,1)
  assert.ok(!explicit[0].turnSnapshot)
})
