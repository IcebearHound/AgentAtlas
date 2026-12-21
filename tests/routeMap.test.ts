import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { buildDirections } from '../src/core/directions.ts'
import { indexDirections } from '../src/core/directionFacts.ts'
import { buildRouteMap, filterRoutes, flattenRoutes, inOutcome, routeReport } from '../src/core/routeMap.ts'
import type { Catalog, Entry, Segment } from '../src/core/types.ts'
import { Observer } from '../src/host/service.ts'
import { cmd, decode, encode, message, row, trace } from './fixtures.ts'

const map = (events: Entry[]) => buildDirections(indexDirections(events), '调试记录')

test('technical areas and named refinements stay nested across tasks, without turning missing evidence into methods', () => {
  const table = [
    '| 技术方向 | 编号 | 技术路线 | 基于 | 为什么试 | 实际发现 | 取舍 |',
    '|---|---|---|---|---|---|---|',
    '| 请求合并 | A | 全量缓存 | | 无需拆分 | 缓存失效慢 | 放弃 |',
    '| 请求合并 | B | 分块缓存 | A | 复用热数据 | 实测 7 ms | 采用 |',
    '| 通知下发 | A | 全量缓存 | | 无需排队 | 尚未尝试 | 仅提出 |',
    '| 通知下发 | B | 单独订阅 | A | 减少重复 | | 仅提出 |',
  ].join('\n')
  const book = buildRouteMap(map(decode(
    message(0,'减少请求数','user'), message(1,table), message(2,table),
    message(3,'解决重连时的丢包问题','user'), message(4,'先试断点重传。'),
    message(5,'生成图标','user'), cmd(6,'npm test'),
  )), '调试记录')
  assert.equal(book.count,5)
  assert.equal(book.reviewed,0)
  assert.equal(book.roots.length,2)
  assert.equal(book.missing.length,1)
  const [a,b]=book.roots[0].children
  assert.deepEqual([a.title,b.title],['请求合并','通知下发'])
  assert.equal(a.children[0].children[0].title, '分块缓存')
  assert.equal(b.children[0].children[0].title, '单独订阅')
  const filtered = filterRoutes(book.roots,'热数据','adopted')
  assert.deepEqual(flattenRoutes(filtered).map(n=>n.title), [book.roots[0].title,'请求合并','全量缓存','分块缓存'])
  assert.equal(flattenRoutes(filtered).filter(n=>inOutcome(n, 'adopted')).length,1)
  assert.equal(filterRoutes(book.roots,'热数据','stopped').length,0)
  const text = routeReport(book, '完整对话')
  assert.match(text,/自动归纳/)
  assert.match(text,/全量缓存[\s\S]*\n      - \*\*分块缓存\*\* · 已采用/)
  assert.ok(text.includes('生成图标'))
  assert.ok(!text.includes('npm test'))
})

test('a local review binds only to the corresponding public prefix and appends new attempts without duplicating it',async t=>{
  const root=await mkdtemp(join(tmpdir(),'atlas-review-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const folder=join(root,'agentatlas','routes')
  await mkdir(folder,{recursive:true})
  await mkdir(join(root,'sessions'))
  const thread='thread-for-review'
  const src=join(root,'sessions','rollout-review.jsonl')
  const path=join(folder,thread+'.json')
  const first=encode(trace(thread))
  const through=Buffer.byteLength(first)
  const old=message(22,'最终采用快照隔离缓存，因为可以隔离不同事务。')
  await writeFile(src,first+encode([old,message(23,'先试增量刷新。'),message(24,'降低服务器负载','user'),message(25,'先试批量更新。')]))
  const observer = new Observer(root)
  const { sessions } = await observer.request({method:'catalog'}) as Catalog
  const id=sessions[0].id
  const read=async()=>await observer.request({method:'segment',id}) as Segment
  assert.equal((await read()).review,undefined)
  const detail={state:'adopted',why:'防止脏读',finding:'数据区分事务',decision:'采用快照隔离。',evidence:[{offset:through,excerpt:'可以隔离不同事务'}]}
  const nodes=[{id:'read',title:'读取策略'},{id:'snap',parent:'read',title:'按快照缓存',detail}]
  const doc={format:'agentatlas/routes-1',title:'本地缓存',thread,through,nodes,focus:'snap'}
  await writeFile(path,JSON.stringify(doc))
  const valid=await read()
  assert.equal(valid.reviewError,undefined)
  assert.equal(valid.review!.focus,'review/snap')
  const book=buildRouteMap(map(valid.entries),valid.session.title,valid.review)
  assert.equal(book.reviewed,1)
  assert.deepEqual(flattenRoutes(book.roots).filter(n=>n.detail).map(n=>n.title),['按快照缓存','增量刷新','批量更新'])
  const citation=book.roots[0].children[0].detail!.evidence[0]
  assert.equal(citation.source.id,id+':'+through)
  assert.equal(citation.label,'公开进展')
  assert.equal(citation.text,detail.evidence[0].excerpt)
  const afterCheck = [...valid.entries.filter(e => Number(e.id.split(':').at(-1)) <= through),
    { ...decode(cmd(23,'npm test'))[0], id: id + ':' + (through + 120) }]
  const onlyReviewed = buildRouteMap(map(afterCheck),valid.session.title,valid.review)
  assert.deepEqual(onlyReviewed.missing,[])
  assert.equal(onlyReviewed.count,1)
  assert.equal((await observer.request({method:'segment',id,start:0}) as Segment).review,undefined)
  assert.equal((await observer.request({method:'project',ids:[id]}) as Segment[])[0].review,undefined)
  const manual=await observer.library.attach(src)
  assert.equal((await observer.request({method:'segment',id:manual}) as Segment).review,undefined)
  for (const invalid of [
    {thread:'another-thread'}, {through:through-1}, {focus:'read'}, {nodes:[...nodes,nodes[1]]},
    {nodes:[nodes[1],nodes[0]]}, {nodes:[...nodes,{id:'lonely',title:'无效组'}]},
    {nodes:[nodes[0],{...nodes[1],detail:{...detail,evidence:[{offset:through,excerpt:'没有说过的话'}]}}]},
    {nodes:[nodes[0],{...nodes[1],detail:{...detail,evidence:[{offset:0,excerpt:'DO NOT DISPLAY'},...detail.evidence]}}]},
    {script:'run me'},
  ]) {
    await writeFile(path, JSON.stringify({...doc,...invalid}))
    const page=await read()
    assert.equal(page.review,undefined)
    assert.ok(page.reviewError)
    assert.ok(page.entries.length)
    assert.ok(!JSON.stringify(page).includes('DO NOT DISPLAY'))
  }
  await writeFile(path, JSON.stringify(doc))
  await writeFile(src, first+encode([message(22,'替换后的记录不包含对应原文。'),row(23,'event_msg',{type:'ignored'})]))
  const changed=await read()
  assert.equal(changed.review,undefined)
  assert.ok(changed.reviewError)
})
