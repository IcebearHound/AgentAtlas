import { base, brief, isAction, type Branch, type CheckLinks, type Concept, type Entry, type EvidenceLevel, type Marks, type Teaching } from './types.ts'
import { NO_TERMS, termMatch, termTeaching, type ProjectTerm } from './terms.ts'

type Definition = [id: string, label: string, group: string, pattern: RegExp, explanation: string, probe: string]
const dictionary: Definition[] = [
  ['snapshot', '事务快照', '数据库', /事务快照|快照(?:隔离|可见|版本)|(?:transaction|mvcc|txn)[ _.]snapshot\b|\bsnapshot(?:[_.]?id\b|[ _.-](?:isolation|visibility)\b|\.\*)/i,
    '快照定义一次读取能看到的版本。缓存如果只按查询键复用，可能越过这个可见性边界。', '两个事务查询同一个键，为什么不能总是共享第一次的结果？'],
  ['mvcc', 'MVCC', '数据库', /\bmvcc\b|多版本并发/i,
    '多版本并发控制保留同一条记录的多个版本，再根据事务的可见性规则选择版本。', '更新已经提交，为什么一个较早开始的读取仍可能看到旧值？'],
  ['hnsw', 'HNSW 索引', '检索', /\bhnsw|ef[_-]?search|分层小世界/i,
    'HNSW 在多层邻接图上搜索近邻。查询时扩大候选集合，可能提高召回率，也会增加距离计算。', '调大 efSearch 时，除了延迟还要观察哪个指标？'],
  ['vector', '向量检索', '检索', /向量(?:检索|索引|查询|搜索|距离)|\b(?:ANN|KNN|faiss|pgvector)\b|vector[_ -]?(?:search|index|query)/i,
    '向量检索按距离或相似度寻找邻居。近似算法用部分精度换取更少的比较。', '如何选取精确检索基准来衡量一批查询的召回率？'],
  ['cache', '缓存复用', '性能', /缓存|(?:^|[^a-z])(?:cache|caching|memoize|redis|lru)|Cache\b/i,
    '缓存键必须覆盖影响结果的上下文。复用之前先确认数据何时过期、哪些读取可以共享结果。', '这次缓存的键覆盖了哪些条件？遗漏一个条件会怎样？'],
  ['latency', '尾延迟', '性能', /(?:\bp(?:95|99|999)\b|尾延迟|百分位|percentile)/i,
    'P95 是第 95 百分位耗时。比较两次结果时要同时控制样本、预热、输入分布和并发度。', '平均耗时下降能说明 P95 也下降了吗？'],
  ['concurrency', '并发调度', '并发', /并发|线程池|竞争条件|并行|concurren|worker[_ -]?pool|race condition|semaphore/i,
    '并发让任务在重叠的时间内推进。调高并发上限可能减少排队，也可能加剧共享资源争用。', '如果提高并发反而更慢，哪些指标能区分锁竞争和排队？'],
  ['atomic', '原子操作', '并发', /\b(?:atomics?|compare_exchange|CAS)\b|原子(?:操作|更新)|比较并交换/i,
    '原子操作让一次状态更新不可分割，但不会自动保护多个变量之间的约束。', '哪些条件必须在同一个不可分割的操作中检查和更新？'],
  ['lease', '租约机制', '并发', /\blease(?:s|_id)?\b|租约/i,
    '租约把所有权限制在一个时间段内。过期的工作者仍可能继续执行，写入端也需要识别过期请求。', '租约过期后旧工作者恢复运行，如何避免它覆盖新结果？'],
  ['index', '数据库索引', '数据库', /(?:数据库|复合|联合|B 树)索引|CREATE\s+(?:UNIQUE\s+)?INDEX|EXPLAIN (?:ANALYZE|QUERY PLAN)|b\+?[- ]?tree/i,
    '索引通过额外的数据结构降低查找成本，同时增加写入和存储开销。执行计划能说明查询是否实际使用它。', '索引建好了，为什么查询优化器仍可能选择全表扫描？'],
  ['sql', 'SQL 查询', '数据库', /\.sql\b|\bSQL\b|select\s+[\w*., ]{1,80}\s+from\b|SQL 查询/i,
    'SQL 描述要得到的数据，而不是强制指定执行顺序。查询计划和实际扫描行数能帮助定位成本。', '这条查询在连接前后分别会产生多少行？'],
  ['sqlite', 'SQLite', '数据库', /\bsqlite(?:3)?\b|better-sqlite/i,
    'SQLite 将数据库嵌入进程。多个连接可以读取，但并发写入仍需协调事务边界。', '长事务可能怎样影响另一个写入连接？'],
  ['postgres', 'PostgreSQL', '数据库', /\b(?:postgres(?:ql)?|psql)\b/i,
    'PostgreSQL 将事务、可见性和查询计划分开管理。先用执行计划定位最昂贵的操作。', '如何区分实际扫描成本和锁等待时间？'],
  ['async', '异步任务', '并发', /\b(?:async|await|promise|asyncio|tokio)\b|异步任务/i,
    '异步操作把等待交还给调度器。多个任务之间仍要明确依赖、异常传播和取消时机。', '哪个操作必须等待前一步？取消时谁负责释放资源？'],
  ['stream', '流式处理', '数据', /流式|增量读取|readableStream|createReadStream|\bJSONL\b|\bndjson\b|\.jsonl\b/i,
    '流式读取把输入拆成有限大小的片段。字节块不一定与字符或记录的边界重合。', '一行数据被拆在两个块中，怎样保证既不丢失也不重复？'],
  ['http', 'HTTP 接口', '网络', /\b(?:fetch\(|HTTP\/|RESTful|REST API|axios|CORS)|跨域|HTTP 接口/i,
    '请求方法、状态码和响应体共同构成接口契约。网络成功不一定表示业务成功。', '接口返回 200 时还应校验哪些业务条件？'],
  ['rpc', 'JSON-RPC', '网络', /\bjson[ -]?rpc\b|app-server\b|item\/completed/i,
    'JSON-RPC 用请求 ID 对应响应。通知没有响应，消费者需要独立处理重复、缺失和乱序。', '怎样把一次调用的起始事件和完成事件配对？'],
  ['socket', 'WebSocket', '网络', /\bwebsocket(s)?\b|\bwss?:\/\//i,
    'WebSocket 通过持久连接双向传输消息。断线后的状态恢复需要应用协议支持。', '重连后怎样区分丢失的事件和重复的事件？'],
  ['retry', '退避重试', '可靠性', /退避|指数重试|\b(?:backoff|jitter)\b/i,
    '退避让重试间隔逐步增大，随机抖动可以避免客户端在同一时刻再次竞争。', '哪些故障适合有限次重试？哪些操作重试前需要幂等保证？'],
  ['ts', 'TypeScript', '语言', /\b(?:typescript|tsc|tsconfig)\b|\.[cm]?tsx?\b/i,
    'TypeScript 在编译阶段检查类型，运行时的外部输入仍需要校验。', '从 JSON 得到的值经过类型断言后，是否就满足类型约束？'],
  ['js', 'JavaScript', '语言', /\bjavascript\b|\.[mc]?jsx?\b/i,
    'JavaScript 在事件循环中调度任务。同步计算过长会使交互和异步回调都等待。', '这段操作会占用主线程多久？如何观察？'],
  ['python', 'Python', '语言', /(?:\bpython[3]?\b|\.py\b|pyproject\.toml)/i,
    '解释器、虚拟环境和模块路径共同决定导入的实现。复现时要固定解释器和依赖。', '命令行和编辑器是否使用同一个解释器？怎样确认？'],
  ['rust', 'Rust', '语言', /\brust(?:c|up)?\b|\bcargo\s+(?:test|check|build)|\.rs\b/i,
    'Rust 通过所有权和借用规则约束资源的生命周期，共享访问与独占修改需要区分。', '这里需要转移所有权还是只借用数据？'],
  ['cpp', 'C++', '语言', /C\+\+|\.cpp\b|\.hpp\b|std::/i,
    '对象销毁时，指向其内部存储的引用可能失效。资源的拥有者和使用者需要清晰的生命周期。', '这一处引用在对象移动或容器扩容后还有效吗？'],
  ['react', 'React 状态', '前端', /\breact(?:-dom)?\b|use(?:State|Memo|Effect|Callback)\s*[<(]/i,
    '一次渲染读取的是当时的状态快照。异步回调可能捕获旧值，副作用需要配对清理。', '状态在两次异步操作之间变化时，回调读到哪个版本？'],
  ['vue', 'Vue 响应式', '前端', /\bvue(?:3|x)?\b|\.vue\b/i,
    'Vue 通过响应式依赖跟踪触发更新。计算属性和副作用适合不同的场景。', '哪一部分是由状态派生的值，哪一部分需要产生副作用？'],
  ['css', 'CSS 布局', '前端', /\.s?css\b|\b(?:flexbox|CSS Grid|@media)\b|响应式布局/i,
    '布局由容器的可用空间和子元素的固有尺寸共同决定。长内容可能改变最小宽度。', '视口变窄时，哪个元素负责收缩，哪个元素负责滚动？'],
  ['vscode', 'VS Code 扩展', '工具链', /vscode|\.vsix\b|VS Code|WebviewPanel/i,
    '扩展宿主与 Webview 是两个运行环境。两者通过消息通信，权限和生命周期也不同。', '关闭视图后，哪些订阅或工作线程应该一并释放？'],
  ['e2e', '端到端测试', '测试', /\b(?:playwright|cypress|e2e)\b|端到端测试/i,
    '端到端测试从使用者的入口完成真实操作，并断言界面或外部状态的变化。', '这条用例真正验证了用户结果，还是只验证页面能打开？'],
  ['unit', '单元测试', '测试', /\b(?:pytest|jest|vitest|unittest)\b|\bnode --test|单元测试|\.test\.[jt]s|test_\w+\.py/i,
    '单元测试固定输入与依赖，验证一个局部行为。边界值和失败路径通常比单一正常样例更有诊断价值。', '哪一个最小输入可以复现这次失败？'],
  ['bundling', '构建打包', '工具链', /\b(?:vite|esbuild|webpack|rollup|tsup)\b|(?:pnpm|yarn|npm) (?:run )?build/i,
    '构建工具沿依赖图生成可部署产物。开发环境能运行，不保证发布包中包含所有运行时资源。', '打包后如何验证资源路径和外部依赖仍然有效？'],
  ['git', 'Git 差异', '工具链', /\bgit (?:diff|restore|switch|checkout|revert|reset|commit|merge|rebase|add)\b|暂存区/i,
    '工作区、暂存区和提交是三个不同的快照。比较差异时必须先明确是哪两个版本。', '当前比较的是工作区、暂存区还是两个历史提交？'],
  ['container', '容器环境', '工具链', /\b(?:docker|dockerfile|compose\.ya?ml|kubernetes|kubectl)\b/i,
    '容器把应用与运行时依赖封装起来。挂载、网络与外部服务仍然影响复现结果。', '哪些状态属于镜像，哪些在容器重新创建后会丢失？'],
  ['agent', 'Agent 工具调用', '智能体', /(?:tool[_ ]?call|function_call|工具调用|多智能体|multi-agent|agentic)/i,
    '调用请求表示意图；工具完成事件才提供执行结果。一次请求可能失败、取消或没有可见结果。', '什么证据能确认工具真的完成，而不只是被请求？'],
  ['tree', '搜索树', '智能体', /决策树|搜索树|tree search|探索树|\bAIDE\b/i,
    '搜索树用父子关系记录候选方案的演化。时间相邻不是派生关系的充分证据。', '什么记录能区分一次修复和一个独立的备选方案？'],
]
const quizzes: Record<string, [string, string, string, number, string]> = {
  snapshot: ['查询文本相同就一定可复用', '两个快照可见的版本可能不同', '事务不会影响读取结果', 1, '键相同不保证可见版本相同，复用需要保留可见性条件。'],
  hnsw: ['召回率', '行锁数量', '日志长度', 0, '候选集合影响近邻覆盖率。只对比时间会漏掉精度变化。'],
  latency: ['能，平均值代表所有样本', '只要样本足够多就能', '不能，最慢的一部分可能变得更慢', 2, '均值与百分位描述不同特征，要直接对比相同负载下的分位数。'],
  ts: ['能，断言会自动校验输入', '不能，运行时还需要检查数据形状', '能，只要开启 strict', 1, '类型断言在编译后不保留运行时检查。'],
  stream: ['保留末尾不完整记录，与下一块合并', '每块独立解析并忽略错误', '遇到半行就结束读取', 0, '用明确的记录分隔符判断完整性，并保留未消费的字节。'],
  rpc: ['按时间最接近配对', '按命令文本配对', '按回合 ID 和事件项 ID 配对', 2, '多个相同命令可能并发运行；请求或事件项的唯一 ID 才能区分它们。'],
  mvcc: ['因为读取可能使用较早的快照', '因为事务提交一定会失败', '因为更新不会创建版本', 0, '在快照隔离下，读取依据其快照判断版本可见性，而不是总选最新版本。'],
  agent: ['看到调用名称', '拿到匹配 ID 的完成事件及结果', '看到计划里提到工具', 1, '开始、计划、完成是不同的事实。收到完成事件后还要检查退出状态。'],
}

const byId = new Map<string, Teaching>(dictionary.map(([id, label, group, , explanation, probe]) => {
  const q = quizzes[id]
  return [id, { label, group, explanation, probe, quiz: q ? { choices: q.slice(0, 3) as string[], correct: q[3], because: q[4] } : undefined }]
}))

function dynamic(label: string, module: boolean): Teaching {
  return {
    label, group: module ? '项目模块' : '项目术语',
    explanation: module ? `这次探索直接涉及 ${label}。打开下方记录，核对模块的输入、返回值和调用方。` :
      `${label} 来自当前记录中的标识符，具体含义以项目实现为准。可从下方证据查看用法。`,
    probe: `如果替换 ${label}，哪条调用约定最容易被破坏？可以用哪条测试确认？`,
  }
}

const discovered = new WeakMap<Entry, Map<string, Teaching>>()
function extract(e: Entry) {
  if (discovered.has(e)) return discovered.get(e)!
  const found = new Map<string, Teaching>()
  if (e.kind === 'task' || e.kind === 'end') return found
  // A command output can contain unrelated repositories or thousands of diagnostics.
  // Extract only from a public utterance, action, file names or the actual patch.
  const source = e.checkTarget || [e.title, e.text?.slice(0, 1200), e.command?.slice(0, 650), e.files?.join(' '), e.diff?.slice(0, 3200)].join('\n')
  for (const [id, , , pattern] of dictionary) {
    if (pattern.test(source)) found.set(id, byId.get(id)!)
    if (found.size >= 7) break
  }
  const ids = source.matchAll(/(?:from\s+['"]|import\s+['"]|(?:require|import)\(['"]|`)([@a-zA-Z][\w./@-]{2,34})['"`]/g)
  for (const [, name] of ids) {
    if (found.size >= 6) break
    if (/^(?:true|false|null|undefined|class|return|const|command|index|default|setup|main|src|npm|git|node|test|type|import|console)$/i.test(name) ||
      /^[a-z]{3,5}$/.test(name) || dictionary.some(d => d[3].test(name)) || name.includes('..')) continue
    found.set('symbol:' + name.toLowerCase(), dynamic(name, false))
  }
  if (!found.size && e.kind === 'check') {
    found.set('checks', {
      label: '自动化检查', group: '测试',
      explanation: '检查命令只覆盖脚本实际运行的断言和环境。先确认它执行了哪些用例，再判断结果可以支持哪些结论。',
      probe: '这次检查能复现最初的失败吗？还有哪个输入或平台没有被覆盖？',
    })
  }
  if (!found.size) {
    for (const file of e.files?.slice(0, 2) ?? []) {
      const name = brief(base(file), 42)
      if (name.length < 3 || /^(?:readme|package(-lock)?|AGENTS)\.|[.](?:jpe?g|png|pdf|gif|svg|webp|ico|zip|mp[34]|webm|log|txt|md)$/i.test(name)) continue
      found.set('file:' + name.toLowerCase(), dynamic(name, true))
    }
  }
  discovered.set(e, found)
  return found
}

function levelOf(e: Entry): EvidenceLevel {
  if (e.turnSnapshot) return 'applied'
  if (e.kind === 'check' && e.result === 'ok') return 'checked'
  if (e.kind === 'check' && e.result === 'error') return 'failed'
  return isAction(e) && !['pending', 'stopped', 'error'].includes(e.result) ? 'applied' : 'mentioned'
}

export function mapKnowledge(nodes: Branch[], terms: ProjectTerm[] = NO_TERMS, checks: CheckLinks = {}) {
  const all = new Map<string, Concept>()
  const defined = terms.map(t => ({ term: t, teaching: termTeaching(t) }))
  for (const node of nodes) {
    const local = new Map<string, Concept>()
    for (const e of node.entries) {
      const chosen = e.kind === 'check' && (e.result === 'ok' || e.result === 'error') ? checks[e.id] : undefined
      const matches = defined.length || chosen?.length ? new Map(extract(e)) : extract(e)
      for (const { term, teaching } of defined) if (termMatch(term, e)) matches.set(term.id, teaching)
      // A check cannot introduce a future concept or overwrite an automatic link.
      for (const id of chosen || []) {
        const known = all.get(id)
        if (!known || matches.has(id)) continue
        matches.set(id, known)
        ;(known.manualChecks ??= []).push(e.id)
      }
      for (const [id, teaching] of matches) {
        const level = levelOf(e)
        let concept = all.get(id)
        if (!concept) {
          concept = { ...teaching, id, level, entries: [], branches: [], links: {} }
          all.set(id, concept)
        }
        // A later change or rollback needs fresh evidence. Reading or mentioning
        // the topic again does not erase the previous result.
        const changed = level === 'applied' && (e.kind === 'edit' || e.kind === 'revert')
        if (changed || level === 'checked' || level === 'failed' || concept.level === 'mentioned') concept.level = level
        concept.entries.push(e)
        local.set(id, concept)
      }
    }
    for (const c of local.values()) {
      c.branches.push(node.id)
      for (const other of local.keys()) if (c.id !== other) c.links[other] = (c.links[other] || 0) + 1
    }
    node.concepts = [...local.keys()]
  }
  return [...all.values()].sort((a, b) => b.branches.length - a.branches.length || b.entries.length - a.entries.length)
}
export function priorities(concepts: Concept[], marks: Marks) {
  const rank = (c: Concept) => {
    const state = marks[c.id]?.state ?? 'unconfirmed'
    const evidence = c.entries.some(e => e.kind === 'edit' || e.result === 'error') ? 3 : 0
    return ({ learn: 100, partial: 40, unconfirmed: 10, known: 0 })[state] + evidence +
      Math.min(5, c.branches.length) + (c.quiz ? 1 : 0)
  }
  return concepts.filter(c => marks[c.id]?.state !== 'known').sort((a, b) => rank(b) - rank(a))
}
