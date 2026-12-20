import type { Entry, Segment } from './types.ts'

// A labelled, deterministic teaching fixture. Never merge it with discovered Codex data.
const start = Date.parse('2026-07-12T06:20:00Z')
const at = (seconds: number) => start + seconds * 1000
const entries: Entry[] = []
let key = 'root'
function branch(id: string, parent: string | undefined, sec: number, title: string, hypothesis: string,
  reason?: string, relation?: 'CHILD_OF' | 'ALTERNATIVE_TO' | 'REVISITS', plan = false) {
  key = id
  entries.push({ id: 'sample-' + entries.length, time: at(sec), title, kind: !parent ? 'task' : plan ? 'plan' : 'note',
    result: 'observed', text: hypothesis, origin: 'demo', example: { key, parent, reason, hypothesis, relation } })
}
function event(sec: number, kind: Entry['kind'], title: string, data: Partial<Entry>) {
  entries.push({ id: 'sample-' + entries.length, time: at(sec), kind, title, example: { key }, origin: 'demo', result: 'ok', ...data })
}
const file = 'src/vector/vector_lookup.cpp'
const test = 'tests/vector/snapshot_test.cpp'
branch('root', undefined, 0, '优化向量检索延迟', '将向量检索的 P95 延迟降至 50 ms 以下，保持事务快照一致性，召回率不低于 95%。')
branch('index', 'root', 8, '分析 HNSW 索引', '先定位向量检索的耗时，确认近邻搜索阶段是否是主要瓶颈。', '从索引搜索入手，建立延迟和召回率基线。')
event(22, 'read', '读取索引搜索逻辑', { files: ['src/vector/hnsw_index.cpp'], command: 'rg -n "ef_search" src/vector/hnsw_index.cpp', output: '84:  auto candidates = graph.search(query, ef_search);\n126: config.ef_search = 96;', duration: 340 })
event(45, 'run', '采集基线指标', { command: './bench vector-search --samples 10000 --warmup 500', output: 'P95: 126 ms   Recall@10: 97.8%\nlookup_vector_id: 83 ms   HNSW: 23 ms', exit: 0, duration: 19200 })
branch('tune', 'index', 52, '降低搜索宽度', '降低 HNSW 的 efSearch，观察减少候选集合对延迟和召回率的影响。', '基线显示搜索只占部分耗时。先测试小范围参数修改的收益。')
event(65, 'edit', '调整 efSearch 参数', { files: ['src/vector/hnsw_index.cpp'], diff: '*** Update File: src/vector/hnsw_index.cpp\n@@ -126,3 +126,3 @@\n-  config.ef_search = 96;\n+  config.ef_search = 48;\n   return graph.search(query, config);', duration: 740 })
event(91, 'check', '召回率未达到阈值', { command: './bench vector-search --ef-search 48 --recall-min 0.95', output: 'FAIL  Recall@10: 91.2% < 95.0%\nP95: 112 ms · 10,000 queries\n延迟仍超出目标，召回率下降 6.6 个百分点。', duration: 22300, result: 'error', exit: 1 })
event(96, 'revert', '恢复原始搜索参数', { command: 'git restore -- src/vector/hnsw_index.cpp', files: ['src/vector/hnsw_index.cpp'], exit: 0, duration: 210 })
branch('cache', 'root', 103, '复用向量 ID', '同一个键被频繁解析，尝试用查询缓存复用向量 ID，减少重复读取。', '调整搜索宽度损失召回率，转向基线中占比最高的 ID 解析阶段。', 'ALTERNATIVE_TO')
event(115, 'read', '检查 ID 解析路径', { command: 'rg -n "resolve_id" src/vector/vector_lookup.cpp', files: [file], output: '57: return resolve_id(txn, key);\n116: auto id = resolve_id(txn, key);', duration: 480 })
event(130, 'edit', '引入共享缓存', { files: [file], diff: '*** Update File: src/vector/vector_lookup.cpp\n@@ -57,2 +57,4 @@\n-  return resolve_id(txn, key);\n+  return cache.get_or_load(key, [&] {\n+    return resolve_id(txn, key);\n+  });\n }', duration: 1400 })
event(151, 'check', '跨快照读取不一致', { files: [test], command: './tests --filter Snapshot.Visibility', output: 'FAIL Snapshot.Visibility\nexpected: vector_id=204\nactual:   vector_id=187\n同一查询键命中了旧事务快照的结果。', exit: 1, result: 'error', duration: 6800 })
branch('isolate', 'cache', 161, '按快照隔离缓存', '将事务快照 ID 纳入缓存键，只在同一快照内复用向量 ID，避免跨版本读取过期数据。', '共享缓存未通过可见性测试。保留复用机制，改用快照和查询键的组合标识。')
event(175, 'read', '确认 MVCC 可见性规则', { command: 'rg "snapshot_id" src/txn/mvcc.h', files: ['src/txn/mvcc.h'], output: 'uint64_t snapshot_id() const;\n// Stable for the lifetime of this read view.', duration: 270 })
event(192, 'edit', '更新缓存键', { files: [file], diff: '*** Update File: src/vector/vector_lookup.cpp\n@@ -57,4 +57,5 @@\n-  return cache.get_or_load(key, [&] {\n+  CacheKey scoped{txn.snapshot_id(), key};\n+  return cache.get_or_load(scoped, [&] {\n     return resolve_id(txn, key);\n   });\n }', duration: 1110 })
event(217, 'check', '快照隔离测试通过', { files: [test], command: './tests --filter Snapshot.*', output: 'PASS  Snapshot.Visibility\nPASS  Snapshot.RepeatedRead\nPASS  Snapshot.ConcurrentWrite\n3 passed · 0 failed', exit: 0, duration: 4270 })
event(236, 'check', '检索基准达标', { command: './bench vector-search --samples 10000 --warmup 500 --p95-max 50', output: 'PASS  P95: 38 ms (基线 126 ms)\nRecall@10: 97.8% · 10,000 queries\nCache hits: 82.4%', exit: 0, duration: 16540 })
branch('verify', 'isolate', 244, '验证事务一致性', '并发写入时重复读取同一个键，检查快照在整个事务内是否仍然稳定。', '小规模检查通过后，对并发写入场景补充回归测试。')
entries.at(-1)!.example!.decision = '采用按快照隔离的缓存：延迟和召回率都达标，且通过了跨快照可见性检查。'
event(271, 'edit', '补充并发回归测试', { files: [test], diff: '*** Update File: tests/vector/snapshot_test.cpp\n@@ -104,0 +104,6 @@\n+TEST(Snapshot, StableRead) {\n+  auto txn = begin_snapshot();\n+  auto first = lookup(txn, key);\n+  update_in_other_txn(key);\n+  EXPECT_EQ(first, lookup(txn, key));\n+}', duration: 820 })
event(303, 'check', '事务回归测试通过', { command: './tests --filter Snapshot.* --repeat 100', output: 'PASS  400 assertions · 100 iterations\n0 snapshot mismatches', files: [test], exit: 0, duration: 25000 })
branch('parallel', 'root', 313, '分析并发调度', '检查工作线程的排队时间，判断高负载下尾延迟是否仍受线程池限制。', '已有方案达到当前负载目标，另行观察高并发场景。', 'ALTERNATIVE_TO')
event(331, 'read', '读取任务调度配置', { command: 'rg "worker_pool" src/scheduler/pool.cpp', files: ['src/scheduler/pool.cpp'], output: 'auto worker_pool = Pool::fixed(8);', duration: 260 })
event(354, 'run', '观察队列等待时间', { command: './bench queue --concurrency 64', output: 'Queue wait P95: 19 ms\nActive workers: 8 / 8', exit: 0, duration: 20700 })
branch('limit', 'parallel', 372, '限制并发深度', '备选实验：比较并发上限 8、16 和 32 时的尾延迟与吞吐量，保持相同的数据和预热次数。', '排队时间值得进一步观察，这个实验只被提出，尚未执行。', 'CHILD_OF', true)

export const demo: Segment = {
  session: { id: 'demo', title: '优化向量检索延迟', project: 'SeekDB', cwd: '示例工作区 / SeekDB', size: 0,
    updated: entries.at(-1)!.time!, source: 'demo' },
  entries, start: 0, end: 0, warnings: { invalid: 0, oversized: 0, partial: false },
}
export const demoMarks = {
  mvcc: { state: 'known' }, cache: { state: 'known' }, hnsw: { state: 'partial' },
  vector: { state: 'known' }, snapshot: { state: 'partial' },
} as const
