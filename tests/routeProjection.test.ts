import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { indexDirections } from '../src/core/directionFacts.ts'
import { buildDirections } from '../src/core/directions.ts'
import { knowledgeMap } from '../src/core/knowledge.ts'
import { buildRouteMap, taskTrees, type RouteReview } from '../src/core/routeMap.ts'
import { createRouteProjection } from '../src/core/routeProjection.ts'
import { mergeTopics } from '../src/core/semanticTopics.ts'
import { TopicEncoder } from '../src/core/topicEncoder.ts'
import { PanelTopics } from '../src/core/panelTopics.ts'
import { decode, delayedOutcome, message } from './fixtures.ts'

const book = (...rows:unknown[]) => buildDirections(indexDirections(decode(...rows)), '项目开发')
class CountingEncoder extends TopicEncoder {
  calls = 0
  override embed(text:string) { this.calls++; return super.embed(text) }
}
const weights = readFileSync('assets/topics.bin')

test('the panel requests only missing public vector rows and produces the full model projection',async () => {
  const start = 8 + weights.readUInt32LE(4)
  const requested = new Set<number>()
  const sparse = new PanelTopics(weights.subarray(0,start),async ids => {
    assert.deepEqual([...new Set(ids)].sort((a,b)=>a-b),ids)
    assert.ok(ids.every(i=>!requested.has(i)))
    ids.forEach(i=>requested.add(i))
    return Buffer.concat(ids.map(i=>weights.subarray(start+68*i,start+68*(i+1))))
  })
  const source = book(...delayedOutcome())
  const run = (encoder:TopicEncoder) => {
    const plan = createRouteProjection(source,'项目开发',undefined,encoder)
    return [plan.routeMap,plan.tasks,plan.knowledge,encoder.embed('cacheVisibility 搜索面板')]
  }
  let attempt = sparse.project(run)
  assert.ok(attempt.missing && !attempt.result)
  while (attempt.missing) {
    await sparse.fill(attempt.missing)
    attempt = sparse.project(run)
  }
  assert.deepEqual(attempt.result,run(new TopicEncoder(weights)))
  assert.ok(requested.size > 0 && requested.size < 1000)
  assert.deepEqual(sparse.project(run).result,attempt.result)
  const broken = new PanelTopics(weights.subarray(0,start),async () => new Uint8Array(1))
  await assert.rejects(broken.fill([1]),/数据不完整/)
})

test('shared-noun comparisons reuse embeddings within a projection, not across snapshots', () => {
  const model = new CountingEncoder(weights)
  const names = ['图像裁剪','图片缩放','消息推送','资料备份','查询检索','日志清理',
    '商品排序','数据导出','权限验证','服务监测','资源过滤','异常追踪']
  const roots = names.map((name,i)=>({
    id:'task/'+i,taskId:'s:'+i,title:'缓存'+name,
    children:[{id:'child/'+i,title:name,detail:{state:'adopted' as const,evidence:[]},children:[]}],
  }))
  const groups = mergeTopics(roots,model)
  assert.equal(groups.flatMap(g=>g.children).length,names.length)
  const calls = model.calls
  assert.ok(calls > names.length && calls <= names.length*4)
  assert.deepEqual(mergeTopics(roots,model),groups)
  assert.equal(model.calls,2*calls)
})

test('one visible snapshot infers topics only once, regardless of which view opens first', () => {
  const source = book(...delayedOutcome())
  for (const first of ['tasks','routeMap','knowledge'] as const) {
    const model = new CountingEncoder(weights)
    const projection = createRouteProjection(source,'项目开发',undefined,model)
    assert.equal(model.calls,0)
    assert.ok(projection[first])
    const calls = model.calls
    assert.ok(calls > 0)
    const {routeMap,tasks,knowledge} = projection
    assert.equal(model.calls,calls)
    assert.equal(projection.tasks,tasks)
    assert.equal(projection.knowledge,knowledge)
    assert.equal(projection.routeMap,routeMap)
    assert.deepEqual(routeMap,buildRouteMap(source,'项目开发',undefined,model))
    assert.deepEqual(tasks,taskTrees(source,model))
    assert.deepEqual(knowledge,knowledgeMap(source,undefined,model))
    const before = createRouteProjection(book(...delayedOutcome().slice(0,4)),'项目开发',undefined,model)
    const card = before.routeMap.readings.find(r=>r.title.includes('商品卡片'))!
    assert.equal(card.result,undefined)
    assert.equal(card.boundary,undefined)
  }
})

test('single-task view keeps the original methods when the full tree uses a review', () => {
  const source = book(...delayedOutcome())
  const review: RouteReview = { through:100, title:'已复盘', roots:[{
    id:'review/0',title:'窗口初版',children:[],detail:{state:'confirmed',evidence:[
      {source:source.goals[0].facts[0],label:'公开回复',text:'默认使用并排布局'},
    ]},
  }] }
  for (const model of [undefined,new TopicEncoder(weights)]) {
    const projection = createRouteProjection(source,'项目开发',review,model)
    assert.deepEqual(projection.tasks,taskTrees(source,model))
    assert.deepEqual(projection.routeMap,buildRouteMap(source,'项目开发',review,model))
    assert.deepEqual(projection.knowledge,knowledgeMap(source,review,model))
    assert.equal(projection.routeMap.reviewed,1)
  }
})

test('explicit questions are excluded from the projection of remaining goals', () => {
  const source = book(message(0,'分析两个问题：运费为何上涨？退货率为何下降？','user'),
    message(1,'采用长途货运。实测运费上涨 20%。'),...delayedOutcome())
  const model = new TopicEncoder(weights)
  const projection = createRouteProjection(source,'项目开发',undefined,model)
  assert.ok(projection.routeMap.roots.length)
  assert.deepEqual(projection.knowledge.topics.slice(0,2).map(t=>t.number),[1,2])
  assert.deepEqual(projection.knowledge,knowledgeMap(source,undefined,model))
})
