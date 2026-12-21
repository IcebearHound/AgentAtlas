import test from 'node:test'
import assert from 'node:assert/strict'
import { associate, gap, gaps, linkableChecks, marksFor, milestones, withMark } from '../src/core/frontier.ts'
import { buildAtlas } from '../src/core/tree.ts'
import { demo } from '../src/core/demo.ts'
import { prepareTerm, termError, termMatch } from '../src/core/terms.ts'
import { report } from '../src/core/report.ts'
import { decode, cmd, item, session, message } from './fixtures.ts'

test('editing after a matching check invalidates the previous pass until another check is observed', () => {
  const e = decode(cmd(1,'npm test -- cache.test.ts'),cmd(2,'cat src/cache.ts'),
    item(3,'FileChange',{changes:{'src/cache.ts':{type:'update',unified_diff:'@@ -1 +1 @@\n-cache\n+cache2'}},status:'completed'}),
    cmd(4,'npm test -- cache.test.ts',1),cmd(5,'npm test -- cache.test.ts'))
  const cache = (count: number) => buildAtlas(e.slice(0,count),session()).concepts.find(c=>c.id==='cache')!
  assert.equal(cache(2).level,'checked')
  assert.equal(cache(3).level,'applied')
  assert.equal(gap(cache(3)),'changed')
  assert.equal(gap(cache(4)),'failed')
  assert.ok(gaps([cache(4)]).length)
  assert.equal(gap(cache(5)),undefined)
  assert.deepEqual(milestones(cache(5)).map(m=>m.label),['检查通过','修改','检查失败','检查通过'])
})

test('non-transactional screenshots and earlier checks in a sequence cannot certify unrelated topics',()=>{
  const e=decode(message(1,'Read the UI snapshot'),cmd(2,'pytest tests/cache.py; npm run build'))
  const a=buildAtlas(e,session())
  assert.ok(!a.concepts.some(c=>c.id==='snapshot' || c.id==='cache'))
  assert.equal(a.concepts.find(c=>c.id==='bundling')?.level,'checked')
})

test('ratings, quiz results, notes and identifiers belong to one project AND one conversation', () => {
  const one={...session('s'),scope:'repo1'}, two={...session('s2'),scope:'repo1'}, three={...session('s'),scope:'repo2'}
  const a=withMark({stream:{state:'known'},'project/5/repo1/stream':{state:'unconfirmed',note:'legacy'}},one,'stream',{state:'known',checked:true,note:'private notes'})
  const b=withMark(a,one,'symbol:engine',{state:'partial',note:'implementation'})
  assert.equal(marksFor(b,one).stream.note,'private notes')
  assert.equal(marksFor(b,one)['symbol:engine'].state,'partial')
  assert.deepEqual(marksFor(b,two),{})
  assert.deepEqual(marksFor(b,three),{})
  const c=withMark(b,two,'stream',{state:'partial',note:'another'})
  assert.equal(marksFor(c,one).stream.note,'private notes')
  assert.equal(marksFor(c,two).stream.note,'another')
  assert.equal(marksFor(c,one).stream.state,'known')
  assert.equal(c['project/5/repo1/stream'].note,'legacy')
})

test('exported coverage is grounded, includes trace IDs, and never copies private learning notes',()=>{
  const a=buildAtlas(demo.entries,demo.session)
  const marks={snapshot:{state:'known' as const,note:'do not share'}}
  const text=report(demo,a,marks,false,demo.entries.length-1)
  const payload=report(demo,a,marks,true,demo.entries.length-1)
  assert.doesNotMatch(text+payload,/do not share/)
  assert.match(text,/## 证据缺口/)
  assert.match(text,/P95 -88 ms/)
  const data=JSON.parse(payload)
  for(const c of data.concepts) for(const m of c.milestones) assert.ok(c.evidence.includes(m.event))
})
test('project-specific terms match literal public evidence, not instructions, printed output or another project',()=>{
  const term=prepareTerm('term:1','读视图','Read_View, READ_VIEW，snapshot.id','怎样判定可见性？')
  assert.deepEqual(term.aliases,['read_view','snapshot.id'])
  assert.equal(termError(term,[],[]),'')
  assert.match(termError(term,[term],[]),/同名/)
  const trace=decode(message(1,'请调整读视图','user'),cmd(2,'pwd',0,'read_view'),message(3,'snapshotXid'),
    cmd(4,'cat src/READ_VIEW.rs'),cmd(5,'pytest -k snapshot.id'))
  assert.deepEqual(trace.map(e=>termMatch(term,e)),[false,false,false,true,true])
  const a=buildAtlas(trace,session(),{},[term])
  assert.equal(a.concepts.find(c=>c.id===term.id)?.level,'checked')
  assert.equal(a.concepts.find(c=>c.id===term.id)?.entries.length,2)
  assert.ok(!buildAtlas(trace,session()).concepts.some(c=>c.id===term.id))
})
test('manual evidence links preserve failures and cannot leak a future topic into a prefix',()=>{
  const records=decode(cmd(1,'pytest'),message(2,'核对缓存的一致性'),cmd(3,'touch foo.txt'),cmd(4,'npm test',1),cmd(5,'npm test',0))
  const [first,,edit,bad,pass]=records
  const links=associate({},'cache',records.map(e=>e.id),new Set(records.map(e=>e.id)))
  const prefix=(n:number)=>buildAtlas(records.slice(0,n),session(),{},[],links).concepts.find(c=>c.id==='cache')
  assert.equal(prefix(1),undefined)
  assert.equal(prefix(3)?.level,'mentioned')
  assert.equal(prefix(4)?.level,'failed')
  const c=prefix(5)!
  assert.equal(c.level,'checked')
  assert.deepEqual(c.manualChecks,[bad.id,pass.id])
  assert.deepEqual(linkableChecks(records,c),[pass,bad])
  assert.ok(!c.entries.includes(edit)&&!c.entries.includes(first))
  const removed=associate(links,'cache',[bad.id,pass.id],new Set([bad.id]))
  assert.equal(buildAtlas(records,session(),{},[],removed).concepts.find(c=>c.id==='cache')?.level,'failed')
})
