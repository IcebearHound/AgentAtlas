import { mapKnowledge } from './concepts.ts'
import { commandKey } from './insights.ts'
import type { ProjectTerm } from './terms.ts'
import { base, brief, isAction, type Atlas, type Branch, type CheckLinks, type Entry, type Link, type LinkEdits, type NodeStatus, type Session } from './types.ts'

export function outcome(events: Entry[]): NodeStatus {
  if (events.some(e => e.result === 'error')) return 'failed'
  if (events.some(e => e.result === 'stopped')) return 'stopped'
  if (events.some(e => e.result === 'pending')) return 'active'
  if (events.some(e => e.kind === 'check' && e.result === 'ok')) return 'passed'
  if (events.some(e => e.kind === 'plan' || e.kind === 'note' && isProposal(e.text || e.title)) && !events.some(isAction)) return 'proposal'
  return 'observed'
}
const alternate = /(?:另一(?:条|个|种)|换一种|改用|改为|替代方案|换成|转向|切换到|(?:^|\s)(?:alternative|instead|switch(?:ing)? to|try a different)\b)/i
const revisit = /(?:回到|重新(?:检查|尝试|评估|访问)|回退|再试|重试|(?:^|\s)(?:revisit|retry|revert|roll back)\b)/i
const isProposal = (s: string) => /(?:备选(?:方案|实验|路径)|尚未尝试|仅为建议|可以考虑|另一种(?:方案|思路|选择)|建议尝试|alternative (?:approach|solution)|could (?:try|consider)|not (?:yet )?tested)/i.test(s)
const overlap = (node: Branch, e: Entry) => e.files?.length && node.entries.some(entry =>
  (!entry.cwd || !e.cwd || entry.cwd === e.cwd) && entry.files?.some(f => e.files?.includes(f)))
function attemptTitle(entries: Entry[]) {
  if (entries.length && entries.every(e => e.turnSnapshot || e.kind === 'end')) return entries.findLast(e => e.turnSnapshot)?.title || entries[0].title
  const note = entries.find(e => e.kind === 'note')
  const edits = [...new Set(entries.filter(e => e.kind === 'edit').flatMap(e => e.files ?? []))]
  const check = entries.findLast(e => e.kind === 'check')
  const action = entries.find(e => e.result === 'error') || entries.find(isAction)
  if (!edits.length && action?.result === 'error' && isAction(action)) return action.title
  if (note && note.title.length <= 26) return note.title
  if (edits.length > 1) {
    const folders = new Set(edits.map(path => path.split(/[\\/]/).at(-2)).filter(Boolean))
    if (edits.every(f => /\.s?css$/.test(f))) return `调整样式 · ${edits.length} 个文件`
    if (edits.every(f => /(?:[./_]test[s.\/_]|\.spec\.)/i.test(f))) return `更新测试 · ${edits.length} 个文件`
    if (folders.size === 1) return `更新 ${[...folders][0]} · ${edits.length} 个文件`
    return `修改 ${brief(base(edits[0]), 24)} 等 ${edits.length} 项`
  }
  if (edits.length) return '修改 ' + brief(base(edits[0]), 40)
  if (check) return check.title
  if (action?.kind === 'read' && entries.every(e => ['note','read'].includes(e.kind))) {
    const files = [...new Set(entries.flatMap(e => e.files ?? []))]
    if (files.length > 1 && files.every(f => /\.(png|jpg|jpeg|webp|gif)$/i.test(f))) return `检查 ${files.length} 张图像`
  }
  if (note) {
    const clause = note.title.split(/[，：。；,;:]/).map(s => s.trim()).find(s => s.length >= 7 && s.length <= 27)
    if (clause) return clause
  }
  return (note || action || entries[0])?.title || '探索记录'
}
function alphabet(i: number) {
  let s = ''
  do { s = String.fromCharCode(65 + i % 26) + s; i = Math.floor(i / 26) - 1 } while (i >= 0)
  return s
}

function infer(entries: Entry[], session: Session): Branch[] {
  const nodes: Branch[] = []
  const create = (e: Entry | null, link?: Link): Branch => {
    const isRoot = !link
    const node: Branch = {
      id: isRoot ? session.id + ':root' : e!.id, session: session.id, isRoot, label: '',
      title: isRoot ? session.title : '', hypothesis: '', entries: e ? [e] : [], link, status: 'observed', concepts: [],
    }
    nodes.push(node)
    return node
  }
  const first = entries[0]?.kind === 'task' ? entries[0] : undefined
  const root = create(first || null)
  if (first && (/^Codex · /.test(session.title) || session.source !== 'codex')) root.title = first.title
  let task = root, current = root
  let previous: Entry | undefined
  for (const e of entries) {
    if (e === first) { previous = e; continue }
    if (e.kind === 'task' && !e.choice) {
      task = create(e, { parent: root.id, relation: 'CHILD_OF', provenance: 'record', reason: '同一会话中的后续用户请求，独立保留本轮记录。' })
      current = task
      previous = e
      continue
    }
    if (e.choice || e.kind === 'end' || e.kind === 'summary') {
      current.entries.push(e)
      previous = e
      continue
    }
    const actions = current === task ? [] : current.entries.filter(isAction)
    const last = actions.at(-1)
    const note = e.kind === 'note' || e.kind === 'plan'
    const alt = note && alternate.test(e.text ?? e.title)
    const again = e.kind === 'revert' || (note && revisit.test(e.text ?? e.title))
    const priorFailure = last?.result === 'error' || last?.result === 'stopped'
    const afterCheck = last?.kind === 'check' && e.kind !== 'check'
    const intoEdit = e.kind === 'edit' && !!last && !actions.some(x => x.kind === 'edit')
    const untested = current !== task && !actions.length && current.entries.some(item =>
      item.kind === 'plan' || (item.kind === 'note' && isProposal(item.text || item.title)))
    const split = current === task || previous?.kind === 'end' || alt || again || priorFailure || afterCheck || untested ||
      (note && actions.length) || intoEdit || actions.length >= 6 || current.entries.length >= 12
    if (!split) {
      current.entries.push(e)
      previous = e
      continue
    }
    const link: Link = { parent: task.id, relation: 'CHILD_OF', provenance: 'inferred', reason: '按同一任务下的操作顺序分组；记录未提供明确的方案父节点。' }
    if (current !== task && previous?.kind !== 'end') {
      if (alt) {
        link.relation = 'ALTERNATIVE_TO'
        link.from = current.id
        link.reason = '公开消息提及切换方案。与上一尝试并列，替代关系由措辞推断。'
      } else if (again || (priorFailure && commandKey(e) && commandKey(e) === commandKey(last!))) {
        const key = commandKey(e)
        const match = nodes.slice(nodes.indexOf(task) + 1).findLast(n => overlap(n, e) || key && n.entries.some(v => commandKey(v) === key))
        link.parent = match?.id ?? current.id
        link.relation = 'REVISITS'
        link.reason = e.kind === 'revert' ? '记录了回退命令；历史操作仍然保留。' :
          '出现重试措辞或相同命令再次执行，按已知文件或命令关联前一次尝试。'
      } else if (priorFailure || intoEdit || (afterCheck && e.kind === 'edit') || (e.kind === 'edit' && overlap(current, e))) {
        link.parent = current.id
        link.reason = priorFailure ? '前一组操作未成功，后续动作可能是修复。失败记录仍可单独查看。' :
          '本次修改紧随前一组操作，按时间和涉及文件推断为后续迭代。'
      } else if (note && actions.length) {
        link.reason = 'Codex 发出新的公开进度说明。按阶段另起一组，不代表创建了独立实验。'
      } else if (actions.length >= 6) {
        link.reason = '连续操作较多，按每组六次工具操作分段，仅表示时间顺序。'
      }
    }
    current = create(e, link)
    previous = e
  }
  return nodes
}

function authored(entries: Entry[], session: Session) {
  const all = new Map<string, Branch>()
  for (const e of entries) {
    if (!e.example) continue
    const { key, parent, relation, reason, hypothesis } = e.example
    if (!all.has(key)) all.set(key, {
      id: key, label: '', title: e.title, hypothesis: hypothesis || e.text || '', session: session.id,
      status: 'observed', entries: [], concepts: [], isRoot: !parent,
      link: parent ? { parent, relation: relation || 'CHILD_OF', reason: reason || '', provenance: 'demo' } : undefined,
    })
    all.get(key)!.entries.push(e)
  }
  return [...all.values()]
}

/** A tree of evidence groups, not a reconstruction of private reasoning. */
export function buildAtlas(entries: Entry[], session: Session, edits: LinkEdits = {}, terms?: ProjectTerm[], checks?: CheckLinks): Atlas {
  const nodes = session.source === 'demo' ? authored(entries, session) : infer(entries, session)
  const byEntry = new Map<string, Branch>()
  const byId = new Map<string, Branch>()
  const counts = new Map<string, number>()
  for (const [index, node] of nodes.entries()) {
    const own = node.entries
    if (!node.title) node.title = attemptTitle(own)
    if (!node.hypothesis) node.hypothesis = own.find(e => ['task', 'note', 'plan'].includes(e.kind))?.text || ''
    node.status = outcome(own)
    const starts = own.map(e => e.start ?? e.time).filter((n): n is number => n != null)
    node.started = starts.length ? Math.min(...starts) : undefined
    node.finished = own.findLast(e => e.time != null)?.time
    // Permit only earlier parents: a hand-edited link can never introduce a cycle.
    const edit = edits[node.id]
    if (edit && node.link && byId.has(edit.parent) && ['CHILD_OF', 'ALTERNATIVE_TO', 'REVISITS'].includes(edit.relation)) {
      node.link = { ...edit, reason: '你已核对并确认这条关系。', provenance: 'confirmed' }
    }
    if (node.link) {
      const parent = byId.get(node.link.parent)!
      const count = counts.get(parent.id) ?? 0
      counts.set(parent.id, count + 1)
      node.label = parent.isRoot ? alphabet(count) : parent.label.length > 6 ? '#' + index :
        parent.label + (/\d$/.test(parent.label) ? '.' : '') + (count + 1)
    } else node.label = 'ROOT'
    byId.set(node.id, node)
    for (const e of own) byEntry.set(e.id, node)
  }
  const concepts = mapKnowledge(nodes, terms, checks)
  return { nodes, concepts, byEntry }
}

/** Aggregates repeat previous hunks. Prefer per-action patches, otherwise show
 * the last aggregate available in the selected node as of the replay cursor. */
export function visiblePatches(entries: Entry[]) {
  const individual = entries.filter(e => e.diff && !e.turnSnapshot)
  if (individual.length) return individual
  const last = entries.findLast(e => e.turnSnapshot)
  return last?.diff ? [last] : []
}

export function facts(node: Branch) {
  const actions = node.entries.filter(isAction)
  const changes = visiblePatches(node.entries)
  const files = [...new Set([...actions, ...changes].flatMap(e => e.files || []))]
  const lines = changes.flatMap(e => e.diff!.split('\n'))
  const added = lines.filter(l => l.startsWith('+') && !l.startsWith('+++')).length
  const removed = lines.filter(l => l.startsWith('-') && !l.startsWith('---')).length
  const check = actions.findLast(e => e.kind === 'check')
  const failure = node.entries.find(e => e.result === 'error')
  const tokens = node.entries.reduce((a, e) => a + (e.tokens ?? 0), 0)
  return { actions, files, changes, added, removed, check, failure, tokens }
}
