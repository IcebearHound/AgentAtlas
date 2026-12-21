import { brief } from './types.ts'
import type { Reference, Statement, Verdict, Work } from './directionFacts.ts'
import type { Direction } from './directions.ts'
import { readingLines, type Reading } from './topicReadings.ts'
import { safe } from './report.ts'
import { pickedOption, promiseCue, prose, sentences } from './directionText.ts'
import { enrichSolutions, resultLine, suiteCheck, whyLine, type EvidenceLine } from './solutionEvidence.ts'
import { emptyField, isMethod } from './solutionText.ts'
import { attempt, clean, compared, comparisons, conditional, decisionCue, discardName, findingCue, motive, observed, problem, proposed,
  publicLines, rationale, resolution, stateLabel, whyCue, type Attempt, type Comparison, type State } from './solutionText.ts'
export { stateLabel, type State }

export type Basis = 'agent' | 'user' | 'record' | 'inferred' | 'example'
export interface Proof { text: string; source: Reference; basis: Basis }
export interface Solution {
  id: string
  key?: string
  area?: string
  title: string
  parent?: string
  origin: Proof
  why?: Proof
  finding?: Proof
  context?: EvidenceLine
  effect?: EvidenceLine
  decision?: Proof
  state: State
  evidence: Proof[]
}
export interface SolutionTree {
  latest?: boolean
  readings?: Reading[]
  task: Direction
  routes: Solution[]
  adopted: Solution[]
  focus?: Solution
}
export const basisLabel: Record<Basis, string> = { agent: 'Agent 说明', user: '用户反馈', record: '执行证据', inferred: '据记录推断', example: '示例' }
export const isAdopted = (s: Solution) => s.state === 'adopted' || s.state === 'confirmed'
export const isStopped = (s: Solution) => ['discarded','reverted','limited','replaced','unselected'].includes(s.state)
export const decisionLabel = (s: Solution) => isAdopted(s) ? '采用依据' : s.state === 'limited' ? '保留范围' :
  s.state === 'discarded' ? '放弃依据' : s.state === 'replaced' ? '转向依据' : s.state === 'reverted' ? '回退依据' :
    s.state === 'selected' ? '选择依据' : '取舍'
export function adoptedPath(tree: SolutionTree, s: Solution) {
  const path = [s.title]
  let parent = s.parent
  while (parent) {
    const node = tree.routes.find(n => n.id === parent)
    if (!node) break
    path.unshift(node.title)
    parent = node.parent
  }
  return path.join(' → ')
}
export function outcome(s: Solution) {
  return s.decision?.text || (s.state === 'planned' ? '未记录实际尝试' : '未记录最终取舍')
}

function proof(source: Reference, text: string, basis: Basis = 'agent'): Proof {
  return { source, basis, text: brief(text, 260) }
}
function remember(s: Solution, point?: Proof) {
  if (!point || s.evidence.some(p => p.source.id === point.source.id && p.text === point.text)) return
  if (s.evidence.length >= 32) s.evidence.splice(16, 1)
  s.evidence.push(point)
}
function resolve(s: Solution, state: State, reason: Proof) {
  remember(s, s.decision)
  s.state = state
  s.decision = reason
}
function found(s: Solution, p: Proof, replace = true) {
  if (s.finding && !replace) { remember(s, p); return }
  remember(s, s.finding)
  s.finding = p
  if (s.state === 'planned' && !proposed.test(p.text)) s.state = 'tried'
}
function why(s: Solution, p: Proof) {
  if (s.why && s.why.basis !== 'inferred') remember(s, p)
  else s.why = p
}
function precedent(s: Solution | undefined) {
  if (s?.finding && (s.state === 'failed' || problem.test(s.finding.text) || isStopped(s))) return s.finding
  if (s?.decision && isStopped(s)) return s.decision
}
const normalize = (s: string) => clean(s).toLowerCase().replace(/^(?:(?:方案|路线|路径|option|route|approach)\s*)/i,'').replace(/\s+/g, '')
function lookup(routes: Solution[], raw: string) {
  const name = normalize(raw)
  if (!name) return
  return routes.findLast(s => normalize(s.title) === name || (s.key && normalize(s.key) === name))
}
function match(routes: Solution[], raw: string) {
  const original = lookup(routes, raw)
  if (original) return original
  const name = normalize(raw)
  const refinement = routes.findLast(s => {
    if (!s.parent) return false
    const parent = routes.find(p => p.id === s.parent)
    const change = normalize(s.title).replace(/^(?:增加|加入|引入|添加|支持|带上|新增|改用)/,'')
    return parent && change.length > 1 && name.includes(change) && name.includes(normalize(parent.title))
  })
  if (refinement) return refinement
  return routes.findLast(s => {
    const title = normalize(s.title)
    return title.length >= 3 && name.length >= 3 && (name.endsWith(title) || title.endsWith(name))
  })
}
function attach(routes: Solution[], child: Solution, parent?: Solution) {
  if (!parent) return
  // A malformed table must not make the entire drawing unreachable.
  let p: Solution | undefined = parent
  for (let depth = 0; p; depth++) {
    if (p === child || depth >= 24) return
    const id: string | undefined = p.parent
    p = id ? routes.find(r => r.id === id) : undefined
  }
  child.parent = parent.id
}
function create(routes: Solution[], title: string, origin: Proof, state: State, key?: string) {
  const node: Solution = { id: origin.source.id + '/m' + routes.length, key, title: brief(title, 92), state, origin, evidence: [] }
  routes.push(node)
  return node
}

function compare(routes: Solution[], s: Statement, rows: Comparison[]) {
  const group = rows.map(row => {
    const parts = row.title.match(/^(?:(?:方案|路线|选项|option|approach)\s*)?([A-Z]\d*|\d+|[一二三四五六七八九十])\s*[:：、.·–—-]\s*(.+)$/i)
    const key = row.key || parts?.[1]
    const title = parts?.[2] || row.title
    const area = row.area && brief(row.area, 90)
    const inArea = area ? routes.filter(r => r.area === area) : routes
    const node = lookup(inArea, title) || create(routes, title, proof(s, row.title), 'planned', key)
    if (area) node.area = area
    if (key) node.key = key
    if (row.why) node.why = proof(s, row.why)
    if (row.finding) found(node, proof(s, row.finding))
    const decision = [row.decision, row.reason].filter(Boolean).join('：')
    if (decision) {
      const state = resolution(row.decision || '', true) || resolution(row.reason || '')
      resolve(node, state || node.state, proof(s, decision))
    }
    return node
  })
  for (const [i, row] of rows.entries()) if (row.parent) {
    const inArea = row.area ? routes.filter(r => r.area === group[i].area) : routes
    attach(routes, group[i], lookup(inArea, row.parent))
  }
  const taken = group.filter(isAdopted)
  return taken.length === 1 ? taken[0] : group.length === 1 ? group[0] : undefined
}

function assess(node: Solution, fact: Verdict, failed: Map<string, Proof>) {
  if (fact.type === 'end') return
  const exampleIssue = node.origin.basis === 'example' && fact.result === 'error'
  const point = exampleIssue ? proof(fact, [fact.label, fact.metrics].filter(Boolean).join(' · '), 'example') :
    proof(fact, fact.detail || fact.label, 'record')
  if (exampleIssue && fact.detail) remember(node, proof(fact, fact.detail, 'record'))
  // A project-wide gate can fail in unrelated code. Keep it in execution
  // evidence instead of turning a named approach into a failed experiment.
  if (fact.type === 'check' && node.origin.basis === 'agent' && suiteCheck(fact)) {
    remember(node, point)
    return
  }
  if (fact.type === 'revert') {
    if (fact.result === 'ok') resolve(node, 'reverted', proof(fact, '已执行回退：' + fact.label, 'record'))
    else remember(node, point)
    return
  }
  if (fact.type === 'measurement') {
    if (fact.metrics) found(node, point, node.state !== 'failed')
    return
  }
  if (!['ok','error'].includes(fact.result)) return
  const key = node.id + '/' + (fact.key || fact.id)
  if (fact.result === 'error') failed.set(key, point)
  else if (fact.key) failed.delete(key)
  const outstanding = [...failed.keys()].some(k => k.startsWith(node.id + '/'))
  const show = !node.finding || !isStopped(node) && !isAdopted(node) && (!outstanding || fact.result === 'error') &&
    (fact.result === 'error' || !!fact.metrics || node.state === 'failed' || !node.finding.text.match(observed))
  if (fact.detail || fact.result === 'error') found(node, point, show)
  else remember(node, point)
  if (!node.decision && !isStopped(node) && node.state !== 'patch') node.state = outstanding ? 'failed' : 'passed'
}

function changed(routes: Solution[], current: Solution | undefined, work: Work) {
  if (!work.edits) return current
  const changes = work.changes.map(c => proof(c, c.text, 'record'))
  const delta = changes[0]
  let node = current
  const revise = current?.state === 'failed' && current.origin.basis === 'record' && delta && !current.evidence.some(p => p.text === delta.text)
  const rollback = current?.state === 'reverted'
  // A code-only trace may expose an exact before/after delta but no stated
  // intention. A filename or command alone is never a technical alternative.
  if ((!current && !routes.length || revise || rollback) && delta) {
    const origin = delta
    node = create(routes, origin.text, origin, work.changes[0].confirmed ? 'tried' : 'patch')
    if (revise) attach(routes, node, current)
    const trigger = precedent(current)
    if (trigger) node.why = { ...trigger, basis: 'inferred' }
  }
  if (!node || isStopped(node)) return current
  for (const change of changes) remember(node, change)
  for (const c of (work.definitions || []).slice(0, 3)) remember(node, proof(c, c.text, 'record'))
  if (['passed','failed'].includes(node.state)) node.state = 'retest'
  // An edit somewhere in the task is not proof that this particular
  // proposal was tried. A named observation can still advance it later.
  if (node.state === 'planned' && work.written && changes.some(c=>c.text.includes(node.title))) node.state = 'tried'
  return node
}

function examples(routes: Solution[], s: Statement) {
  const ex = s.example!
  const parent = routes.find(r => r.key === ex.parent)
  if (ex.decision && parent) {
    resolve(parent, 'adopted', proof(s, ex.decision, 'example'))
    return parent
  }
  const node = create(routes, ex.title, proof(s, ex.hypothesis || ex.title, 'example'), s.type === 'plan' ? 'planned' : 'tried', ex.key)
  if (ex.reason) node.why = proof(s, ex.reason, 'example')
  attach(routes, node, parent)
  return node
}

const stripWhy = (s: string) => s.replace(/^(?:是?因为|由于|所以|因此|because )\s*/i, '')
const alone = /^(?:(?:因此|所以|决定|最终|已经|已)?(?:放弃|排除|不采用|采用|选用|淘汰|回退|选定)(?:了|该方案|此方案|这个方案|这条路线)?|(?:it was )?(?:discarded|rejected|adopted|chosen|selected))$/i
const focusKey = /^(?:方案|路线|选项|方向|option|approach|route)\s*([A-Z]\d*|\d+|[一二三四五六七八九十])(?=[， ,：:的]|$)/i
const success = /(?:已经?注册到|已经?(?:落地|部署到|集成到|上线|切换到)|已在.{1,25}生效|成功(?:接入|部署到|上线)|\b(?:shipped|now in production|deployed to)\b)/i

/** Reconstruct a single problem's alternatives. Only Agent statements, exact
 * edits and authored examples can start branches. A new request, tool call,
 * elapsed time or a successful check never creates or selects a solution. */
export function buildSolutions(task: Direction): SolutionTree {
  const routes: Solution[] = []
  const failures = new Map<string, Proof>()
  let current: Solution | undefined, correction: Proof | undefined, intent: Proof | undefined
  let comparing = false
  let peers: Solution[] = []
  const structured = new Set<Solution>()

  function choose(node: Solution, line: string, s: Statement, user = false) {
    peers = []
    if (!user && /最终|最后|finally|ultimately|settled on/i.test(line)) {
      for (const other of routes) if (other !== node && isAdopted(other) && other.area === node.area && other.parent === node.parent && !line.includes(other.title)) {
        resolve(other, 'replaced', proof(s, '后续决定：' + line, 'inferred'))
      }
    }
    resolve(node, user ? 'selected' : 'adopted', proof(s, line, user ? 'user' : 'agent'))
    current = node
    comparing = false
  }

  function begin(a: Attempt, line: string, s: Statement) {
    peers = []
    const prior = current
    // Suffix matching is useful in recaps, never for a newly tried variant:
    // e.g. "shared cache" and "cache" must be allowed to compete.
    const candidates = a.area ? routes.filter(r => r.area === a.area || !r.area) : routes
    const existing = (a.key && lookup(candidates, a.key)) || (a.kind === 'choose' ? match(candidates, a.title) : lookup(candidates, a.title))
    const parent = a.base && !/^(?:此|这个|它|其|原方案|上述方案)$/.test(a.base) ? lookup(routes, a.base) : prior
    if (a.kind === 'choose' && !existing && /^(?:方案|路线|选项|option|approach)?\s*(?:[A-Z]\d*|\d+|[一二三四五六七八九十])$/i.test(a.title)) return
    const plan = a.kind === 'offer' || a.kind === 'describe' || s.type === 'plan' || !!a.future || promiseCue.test(line) ||
      a.kind === 'implement' && !a.implemented && /默认/.test(line) && /我(?:们)?(?:会|将|计划)/.test(s.text) ||
      /^(?:(?:这次|所以|因此|于是|接下来|现在|同时|并)?我(?:们)?(?:还|也|接下来)?(?:会|将|打算|计划|准备)|(?:we|i)(?: will|['’]ll))/i.test(line)
    const node = existing || create(routes, a.title, proof(s, line), plan ? 'planned' : 'tried', a.key)
    node.area ??= a.area
    if (a.issue && !node.why) node.context = {label:'问题',proof:proof(s,a.issue)}
    if (!plan && !a.key) {
      comparing = false
      if (node.state === 'planned') node.state = 'tried'
    }
    if (a.kind === 'refine') {
      attach(routes, node, parent)
      node.area ??= parent?.area
    }
    if (a.key) { node.key = a.key; comparing = true }
    if (a.alternative && a.kind === 'choose' && !plan) {
      const alternative = clean(a.alternative.split(/[，,]/)[0])
      if (isMethod(alternative) && alternative !== a.title) {
        const alt = lookup(routes, alternative) || create(routes, alternative, proof(s, line), 'unselected')
        if (!isStopped(alt)) resolve(alt, 'unselected', proof(s, line))
        else alt.decision ??= proof(s, line)
      }
    }
    if (prior && prior !== node && (a.kind === 'switch' || a.kind === 'refine' || correction)) {
      const trigger = correction || precedent(prior)
      if (trigger && !node.why) node.why = { ...trigger, basis: 'inferred' }
      if (a.kind !== 'refine' && !isStopped(prior) && prior.state !== 'planned' && !comparing) {
        resolve(prior, 'replaced', correction || (trigger && { ...trigger, basis: 'inferred' }) || proof(s, line, 'inferred'))
      }
    }
    correction = undefined
    if (intent) { why(node, intent); intent = undefined }
    const priorMethod = line.match(/(?:将|把).{1,20}?从([^，,。]{2,30}?)(?:改成|改为|换成|替换为|转换为|切换为)/)?.[1]
    if (priorMethod && !node.why) node.context = {label:'原做法',proof:proof(s,clean(priorMethod))}
    if (a.kind === 'choose' && !plan) choose(node, line, s)
    if (a.implemented && !plan && !isStopped(node) && !isAdopted(node)) resolve(node, 'confirmed', proof(s, line))
    for (const title of a.parts || []) {
      if (!isMethod(title) || routes.some(r => r.parent === node.id && r.title === title)) continue
      const part = create(routes, title, proof(s, line), plan ? 'planned' : 'tried')
      attach(routes, part, node)
    }
    current = node
    if (a.tail) explain(a.tail, s)
  }

  function explain(line: string, s: Statement, addressed = false) {
    if (!line || conditional.test(line)) return
    const whyStatement = line.match(whyCue)?.[1]
    const finding = line.match(findingCue)?.[1]
    const decision = line.match(decisionCue)?.[1]
    if (emptyField(whyStatement || finding || decision || line)) return
    const reason = whyStatement || (motive.test(line) ? stripWhy(line) : '')
    const node = current
    if (!node) {
      if (reason || problem.test(line)) intent = proof(s, reason || line, reason ? 'agent' : 'inferred')
      return
    }
    if (!addressed && node.area && node.origin.source.id === s.id && node.origin.text.startsWith(node.area + '：') &&
        !node.origin.text.includes(line) && !line.includes(node.title) && !line.includes(node.area) &&
        !s.text.split(/\n\s*\n/).some(block => {
          const lines = publicLines(block)
          return lines.includes(node.origin.text) && lines.includes(line)
        })) return
    if (finding && !proposed.test(finding)) {
      found(node, proof(s, finding)); return
    }
    const whyDecided = line.match(rationale)
    if (whyDecided) {
      const point = proof(s, whyDecided[2])
      if (/放弃|淘汰|弃用|排除|rejected|dropped/i.test(whyDecided[1])) resolve(node, 'discarded', point)
      else choose(node, point.text, s)
      return
    }
    if (/^(?:现有.{1,16}就能|可以沿用|可以复用|可复用|不需要|实现简单|成本低|无需|兼容现有)/.test(line)) {
      why(node, proof(s, line.split(/[：:]/)[0]))
      return
    }
    if (!decision && !reason && /^[^，,:：\s]{2,15}[：:]/.test(line) && !/^(?:P\d+|[a-z_]+@?\d*|基准|根因|原因|限制)/i.test(line)) return
    const value = decision || line
    const state = resolution(value, !!decision)
    if (reason && !decision && !state) {
      if (node.decision && node.decision.source.id === s.id && !whyStatement) {
        if (!node.why && node.origin.source.id === s.id && isAdopted(node))
          node.context = {label:'采用理由',proof:proof(s,reason)}
        node.decision = proof(s, node.decision.text + '：' + reason)
      } else if (problem.test(reason) && /^(?:因为|由于|because )/i.test(line)) found(node, proof(s, reason))
      else if (addressed || whyStatement || node.origin.source.id === s.id || /^(?:因为|由于|为了|目的是|because|to )/i.test(line))
        why(node, proof(s, reason))
      return
    }
    if (state === 'limited' && !addressed && !decision && /^[^，,:：]{3,32}(?:只|仅)(?:用|作|保留|限)/.test(value) &&
        !value.includes(node.title) && !/^(?:它|该|这|现|我们?|最后|最终|改为|后[来续])/.test(value)) return
    if (state && state !== 'planned') {
      let outcome = value
      if (alone.test(value) && node.finding && node.finding.source.id === s.id) outcome = node.finding.text + '，' + value
      if (state === 'adopted') choose(node, outcome, s)
      else resolve(node, state, proof(s, outcome))
      return
    }
    if (decision) { resolve(node, state || node.state, proof(s, decision)); return }
    if (proposed.test(line)) { remember(node, proof(s, line)); return }
    if (success.test(line) && !isStopped(node) && !comparing && !structured.has(node) && !isAdopted(node)) {
      resolve(node, 'confirmed', proof(s, line))
      return
    }
    if (/(?:我(?:们)?(?:会|将|打算)|也会|还会|将会).{0,24}(?:实测|复测|验证|检查)|仍按|仍然?(?:可以|能|会|可)/.test(line)) return
    if (observed.test(line) || /^(?:但|结果|发现|实际|并用.{1,30}验证了|已经用.{1,30}验证了|however |but )/i.test(line) ||
      problem.test(line) && (!/失败/.test(line) || /(?:^|[， ])失败|(?:测试|校验|编译|构建|尝试|实验|重连|验证|部署|安装|检查|请求|运行|连接|结果|操作)失败|失败(?:了|率|原因|在|$)/.test(line))) {
      const p = proof(s, line)
      const near = addressed || node.origin.source.id === s.id || line.includes(node.title) ||
        /^(?:(?:已|经|重新|再次)?实测|能正常|可以正常|结果|发现|实际|因为|由于|基准|检查|验证|延迟|耗时|召回率|优化后|found |tested )/i.test(line) ||
        /^(?:但|然而|however |but )/i.test(line) && publicLines(s.text)[0] === line
      if ((!isStopped(node) && !structured.has(node) || addressed && !node.finding) && near)
        found(node, p, !node.finding || problem.test(line) || /\d/.test(line) || node.finding.basis === 'record')
      else remember(node, p)
    }
  }

  for (const s of task.facts) {
    if (s.type === 'work') {
      if (!comparing) current = changed(routes, current, s)
      continue
    }
    if (!('text' in s)) {
      if (current && !comparing) assess(current, s, failures)
      continue
    }
    if (s.type === 'request') { if (!s.refinement) correction = proof(s, prose(s.text), 'user'); continue }
    if (s.type === 'choice') {
      const answer = s.text.replace(/^用户选择：/, '').replace(/（推荐）$/, '')
      const selected = lookup(routes, pickedOption(s.text) || answer)
      if (selected) choose(selected, answer, s, true)
      else if (current && !comparing && /^(?:看到了|已确认|已经|已打开|可以了|成功了|works|confirmed)/i.test(answer)) {
        const p = proof(s, answer, 'user')
        if (current.state === 'confirmed') found(current, p)
        else remember(current, p)
      }
      continue
    }
    if (s.example) { current = examples(routes, s); continue }
    intent = undefined
    const rows = comparisons(s.text)
    if (rows.length) {
      current = compare(routes, s, rows)
      for (const node of routes) if ([node.origin,node.finding,node.decision].some(p => p?.source.id === s.id)) structured.add(node)
      correction = intent = undefined
      comparing = !current
    }
    const lines = publicLines(s.text)
    const promises = promiseCue.test(s.text) ? sentences(s.text).filter(t=>promiseCue.test(t)) : []
    if (s.type === 'plan' && !lines.some(l => /^(?:方案|路线|备选|approach|option|尝试|改用|试用|引入|使用|采用|实现|try |use |implement )/i.test(l))) continue
    for (const [i, line] of lines.entries()) {
      if (motive.test(line) && /^避免/.test(line) && current?.origin.source.id === s.id &&
          i > 0 && /(?:我会|我将|我打算|我准备)/.test(lines[i-1]) && current.origin.text !== lines[i-1] &&
          !lines[i-1].includes(current.title)) continue
      const group = compared(line)
      if (group && group.names.every(isMethod)) {
        peers = group.names.map(title => {
          const node = lookup(routes,title) || create(routes,title,proof(s,line),group.planned || s.type==='plan' ? 'planned':'tried')
          if (intent) why(node,intent)
          return node
        })
        comparing = true
        current = intent = undefined
        continue
      }
      const clarified = line.match(/^(?:你(?:指|要|说)的是|你的意思是|you mean)\s*([^，,]+)/i)?.[1]
      if (correction && clarified) { correction = proof(s, clarified); continue }
      const key = pickedOption(line)
      const chosen = key && lookup(routes, key)
      if (chosen && !conditional.test(line) && !proposed.test(line)) { choose(chosen, line, s); continue }
      const discarded = line.match(discardName)?.[1]
      if (discarded && !rationale.test(line) && !/^(?:该|这|它|此|之前|原来|作为|原方案|其他|这条|了|it\b|this\b|that\b)/i.test(discarded)) {
        const title = clean(discarded)
        if (!isMethod(title)) continue
        const node = match(routes,title) || create(routes,title,proof(s,line),'discarded')
        resolve(node,'discarded',proof(s,line))
        current = node
        continue
      }
      const ref = line.match(focusKey)?.[1]
      if (ref && lookup(routes, ref) && !line.match(/^[^，,]+[：:]/)) current = lookup(routes, ref)
      let a = attempt(line)
      if (!a && (comparing && peers.length || (observed.test(line) || problem.test(line)) && routes.length > 1)) {
        // Attribute a multi-method sentence clause by clause. Only a declared
        // pair has a "former" and "latter"; a check with no subject is not
        // evidence for the last item in a comparison.
        const pair = comparing && peers.length === 2
        const subjects = comparing && peers.length ? peers : routes
        const addressed = (text:string) => {
          if (pair && /^(?:前者|the former\b)/i.test(text)) return peers[0]
          if (pair && /^(?:后者|the latter\b)/i.test(text)) return peers[1]
          const lower = text.toLowerCase().replace(/^(?:再次|重新|这次|经过)?(?:(?:回放|复测|验证|实测|测试)(?:后)?(?:确认|发现|结果(?:是)?|显示)?|结果显示|发现|确认|observed|measured|verified)[：:\s]*/i,'')
          const matches = subjects.filter(n => (n.title.length > 1 || comparing) && lower.startsWith(n.title.toLowerCase()))
          return matches.length === 1 ? matches[0] : undefined
        }
        if (addressed(line)) {
          const prior = current
          let point = ''
          for (const clause of line.split(/[，,]\s*/)) {
            const next = addressed(clause)
            if (next && point) { explain(point,s,true); point='' }
            if (next) current = next
            point += (point ? '，' : '') + clause
          }
          explain(point,s,true)
          if (!comparing && prior && isAdopted(prior) && current && !isAdopted(current)) current = prior
          continue
        }
      }
      const previous = lines[i - 1]
      const following = lines[i + 1]
      if (a?.kind === 'switch' && previous && !intent &&
          (problem.test(previous) || /占用高|开销大|太贵|偏慢|很慢|过重|未达标|丢包|不稳定|只有|偏高/.test(previous))) {
        const trigger = proof(s,stripWhy(previous))
        if (current && !isStopped(current) && !structured.has(current)) found(current,trigger)
        intent = trigger
      }
      if (a?.kind === 'implement' && previous && !intent && (problem.test(previous) || /慢|延迟|缺少|耗时|瓶颈|解析错误|问题根源|丢了|不清楚|漏读|误(?:判|当成|识别|合并)/.test(previous)) &&
          !/仍按|仍然?(?:可以|能|会|可)|尚未尝试/.test(previous)) {
        intent = proof(s, /^这/.test(previous) && i > 1 ? lines[i-2] + '。' + previous : previous, 'inferred')
      }
      // An explicitly staged strategy (“先…，打开后再…，监听时…”) has
      // components. A mere sequence of later tool calls does not.
      const stages = line.match(/^(?:所以|因此|于是)?我(?:们)?(?:会|将|已经)?(先[^，,]{3,38})[，,](.{1,14}?(?:后再|时再|时只|时按|后按).{2,56})$/)
      if (stages && !/(?:检查|查看|验证|测试|命令|确认|脚本|运行|跑一遍)/.test(stages[1])) {
        const parts = stages[2].split(/[,，]/).filter(x => x.length > 2 && x.length <= 42)
        a = { kind: 'implement', title: stages[1], parts }
        if (previous && /^(?:所以|因此|于是)/.test(line)) {
          intent = proof(s, i > 1 && /^这/.test(previous) ? lines[i-2] + '。' + previous : previous)
        }
      }
      if (!a && current?.origin.source.id === s.id && /^(?:它|这一层|这个方案|该方法)(?:会|还会|可以|能|将)(?:按|把|区分|使用|保留|只|先|基于|通过)/.test(line)) {
        a = { kind: 'refine', title: line.replace(/^(?:它|这一层|这个方案|该方法)(?:会|还会|可以|能|将)/, '').split(/[，,]/)[0] }
      }
      if (!a && previous && /^(?:所以|因此|于是)/.test(line) && !correction) {
        const tactic = line.match(/^(?:所以|因此|于是)(?:我们?)?(?:会|将|决定)?((?:先.{2,35}?[，,].{0,8}再|通过|采用|用|引入|把.{1,16}改成|将.{1,16}改为).{2,48})/)
        if (tactic) {
          a = { title: clean(tactic[1].split(/[,，](?:监听|同时|之后)/)[0]), kind: 'implement' }
          const context = i > 1 && /^这/.test(previous) ? lines[i-2] + '。' + previous : previous
          intent = proof(s, context)
        }
      }
      if (!a && following && motive.test(following)) {
        const technique = line.match(/^(?:我们?)(?:会|将|已经)?(?:使用|用|引入了?)([^，,。]{2,35}?)(?:检查|验证|来处理|来实现)?$/)?.[1]
        if (technique) a = { title: clean(technique), kind: 'implement' }
      }
      if (!a && previous && /(?:慢|延迟|开销|限制|过大|不足|性能|瓶颈|浪费|耗时|不支持|成本|失败|受阻|缺少|冲突|太高)/.test(previous)) {
        const fix = line.match(/^(?:所以|于是|因此)?(?:我(?:们)?(?:会|已)?)?(?:加了|新增了|增加了|补了|实现了|改成了|改用|引入)([^，,]{2,42})/)?.[1]
        if (fix) { a = { title: clean(fix), kind: 'implement' }; intent = proof(s, previous, 'inferred') }
      }
      if (a && isMethod(a.title)) {
        if (/^(?:再|然后|之后|并|接着|最后|then )/i.test(line) && promises.some(t => t.includes(line))) a.future = true
        if (a.implemented && a.area && line.startsWith(a.area) && s.type !== 'answer' && line.includes('：') && !/已|加了|现在|引入|采用/.test(line)) {
          a.implemented = false
          if (/我(?:们)?(?:会|将|准备|决定)/.test(s.text)) a.future = true
        }
        if (rows.length && !a.key && ['describe','implement','offer'].includes(a.kind) && !correction) continue
        if (a.kind === 'describe') {
          const entry = sentences(s.text).find(l => /\b\w+\s*入口/.test(l))
          const api = entry?.match(/(\b\w+\s*入口)/)?.[1]
          if (api) a.title += ' · ' + api
          const advantage = line.match(/[^，,]*?(?:可以沿用|可以复用|无需|不必)[^，,]+/)?.[0]
          if (entry && api) intent = proof(s, entry.slice(entry.indexOf(api)))
          else if (advantage) intent = proof(s, advantage)
        }
        begin(a, line, s)
        continue
      }
      if (motive.test(line) && (i === 0 || /^(?:为了|为使|to )/i.test(line)) && attempt(lines[i + 1] || '')) {
        if (current && problem.test(line) && attempt(lines[i + 1])?.kind === 'switch') found(current, proof(s, stripWhy(line)))
        intent = proof(s, stripWhy(line))
        continue
      }
      if (current && current.origin.source.id === s.id && /^(?:重点是|目的是|要点是|为的是|是为了|in order to |so (?:that )?(?:we|i) can )/i.test(line)) {
        why(current,proof(s,line))
        continue
      }
      if (correction) continue
      explain(line, s)
    }
    if (comparing) {
      current = routes.findLast(n => isAdopted(n) || n.state === 'selected')
      comparing = !current
    }
  }
  // A list of newly declared helpers, unlike an actual before/after delta,
  // belongs to the execution evidence and cannot stand in for a strategy.
  enrichSolutions(task, routes)
  const adopted = routes.filter(isAdopted)
  const focus = adopted.at(-1) || routes.findLast(s => s.state === 'selected') || routes.findLast(s => !isStopped(s) && s.state !== 'planned') || routes.at(-1)
  return { task, routes, adopted, focus }
}

export function solutionReport(tree: SolutionTree, scope: string) {
  const out = ['# 技术路线树 · ' + safe(tree.task.title), '', safe(scope), '',
    tree.adopted.length ? '采用：' + tree.adopted.map(n => safe(adoptedPath(tree,n))).join('、') : '未记录最终采用方案。', '']
  for (const r of tree.readings || []) {
    out.push('## 任务小结'+(r.side?' · 侧聊：'+safe(r.side):''),'')
    for (const p of readingLines(r)) out.push('- '+p.label+'：'+safe(p.text)+'（'+safe(p.source.id)+'）')
    out.push('')
  }
  if (tree.readings?.length) out.push('## 方案与取舍','')
  function visit(parent?: string, indent = '') {
    for (const s of tree.routes.filter(n => n.parent === parent)) {
      out.push(indent + '- **' + safe(s.title) + '** · ' + stateLabel[s.state])
      const item = (label: string, p?: Proof) => {
        if (p) out.push(indent + '  - ' + label + '：' + safe(p.text) + '（' + basisLabel[p.basis] + ' · ' + safe(p.source.id) + '）')
      }
      const why = whyLine(s), found = resultLine(s)
      if (why) item(why.label, why.proof)
      if (found) item(found.label, found.proof)
      if (s.decision?.text !== found?.proof.text) item(decisionLabel(s), s.decision)
      if (!s.decision && !found) item('尝试依据', s.origin)
      visit(s.id, indent + '  ')
    }
  }
  visit()
  return out.join('\n')
}
