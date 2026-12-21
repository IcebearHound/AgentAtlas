import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDirections, combinedDirections } from '../src/core/directions.ts'
import { indexDirections } from '../src/core/directionFacts.ts'
import { knowledgeMap, knowledgeReport } from '../src/core/knowledge.ts'
import { cmd, decode, message } from './fixtures.ts'

const facts = (...rows: unknown[]) => indexDirections(decode(...rows))
const read = (...rows: unknown[]) => knowledgeMap(buildDirections(facts(...rows), '改进分布式估计论文'))
const request = message(1, [
  '请反复迭代，处理以下质疑：',
  '1. **Theorem 1 的适用条件**：能否去掉独立性假设？',
  '2. **Theorem 2 的双人限制**：能否允许更多参与者？',
  '3. **参数区间过窄**：误差水平为 0.05 时还成立吗？',
].join('\n'), 'user')

test('the request defines the questions, regardless of tool frequency, replies or replay position', () => {
  const rows = [request, cmd(2,'cat style.typ'),cmd(3,'g++ check.cpp'),
    ...Array.from({length:25},(_,i) => cmd(i+4,'python --cache test.py',0,'定理 2 已证明'))]
  const initial = read(...rows)
  assert.equal(initial.title,'改进分布式估计论文')
  assert.deepEqual(initial.topics.map(t => t.label),['Theorem 1 的适用条件','Theorem 2 的双人限制','参数区间过窄'])
  assert.ok(initial.topics.every(t => !t.insights.length && t.question?.id === initial.goal?.id))
  const data = read(...rows,
    message(31,'定理 2 目前只覆盖独立观测。定理 1 的反例仍未确认。'),
    message(32,'多人情形有了新构造：每台机器只需发送两位。回访可能提高多人估计精度。'),
    message(33,'可以直接研究 0.05 下的误差水平。'),
    message(34,'定理 1 和定理 2 已经核对。用 Python 完成了缓存测试。'))
  assert.deepEqual(data.topics.map(t => t.id),initial.topics.map(t => t.id))
  const [a,b,c] = data.topics
  assert.deepEqual(a.insights.map(i => i.kind),['open'])
  assert.deepEqual(b.insights.map(i => i.kind),['knowledge','limit','open'])
  assert.match(b.insights[0].text,/发送两位/)
  assert.deepEqual(c.insights.map(i => i.kind),['proposal'])
  const report = knowledgeReport(data,'完整对话')
  assert.match(report,/去掉独立性假设/)
  assert.match(report,/用户请求 · test:0/)
  assert.doesNotMatch(report,/Python|缓存|style.typ|已经核对|已证明/)
})

test('report headings scope findings, not code or incidental build successes', () => {
  const data = read(request, message(2,'## 定理 2\n已得到三人情形的构造。\n~~~\n## 定理 1\n已得到错误答案。\n~~~\n定理 1 的脚本运行成功。'))
  assert.equal(data.topics[0].insights.length,0)
  assert.match(data.topics[1].insights[0].text,/三人/)
})

test('bullet, inline and natural questions work outside research; actions and examples are not questions', () => {
  for (const prompt of [
    '分析两个问题：\n- 运费为何上涨？\n- 退货率为何下降？',
    '分析两个问题：（1）运费为何上涨？（2）退货率为何下降？',
    '分析两个问题：运费为何上涨？退货率为何下降？',
  ]) {
    const data = read(message(1,prompt,'user'),message(2,'退货率下降的原因是尺码说明更清楚。'))
    assert.deepEqual(data.topics.map(t => t.label),['运费为何上涨','退货率为何下降'])
    assert.equal(data.topics[0].insights.length,0)
    assert.match(data.topics[1].insights[0].text,/尺码/)
  }
  const actions = read(message(1,'修复这个问题：\n1. 运行测试\n2. 提交代码\n~~~\n1. 谁？\n2. 何时？\n~~~','user'))
  assert.ok(!actions.topics.some(t => t.number))
})

test('same question in a side chat has its own evidence and rating key', () => {
  const side = facts(request,message(2,'定理 2 已经得到完整证明。')).map(f => ({...f,id:'side:'+f.id}))
  const data = knowledgeMap(combinedDirections(facts(request), '论文', [{id:'side',title:'讨论',facts:side}]))
  assert.equal(data.topics.length,6)
  assert.equal(new Set(data.topics.map(t => t.id)).size,6)
  assert.equal(data.topics[1].insights.length,0)
  assert.equal(data.topics[4].insights[0].sources[0].source.side,'讨论')
})
