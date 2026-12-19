import { projectHandle, type Session } from './types.ts'
export interface ThreadRow { session: Session; depth: number; parent?: Session; direct: number }

/** Thread lineage is observed metadata, never the inferred solution hierarchy. */
export function threadFamilies(sessions: Session[]) {
  const byThread = new Map(sessions.filter(s => s.thread).map(s => [s.thread, s]))
  const parent = new Map<string, Session>()
  const children = new Map<string, Session[]>()
  for (const s of sessions) {
    const upstream = s.parentThread ? byThread.get(s.parentThread) : undefined
    if (!upstream || projectHandle(upstream) !== projectHandle(s)) continue
    // A malformed file may refer to itself or to one of its descendants.
    let ancestor: Session | undefined = upstream
    while (ancestor && ancestor.id !== s.id) ancestor = parent.get(ancestor.id)
    if (ancestor) continue
    parent.set(s.id, upstream)
    const branch = children.get(upstream.id) ?? []
    branch.push(s)
    children.set(upstream.id, branch)
  }
  const groups: ThreadRow[][] = []
  for (const root of sessions.filter(s => !parent.has(s.id))) {
    const group: ThreadRow[] = []
    const queue = [{ session: root, depth: 0 }]
    while (queue.length) {
      const item = queue.pop()!
      const nested = children.get(item.session.id) ?? []
      group.push({ ...item, direct: nested.length, parent: parent.get(item.session.id) })
      for (const child of [...nested].reverse()) queue.push({ session: child, depth: item.depth + 1 })
    }
    groups.push(group)
  }
  return groups.sort((a, b) => Math.max(...b.map(i => i.session.updated)) - Math.max(...a.map(i => i.session.updated)))
}
