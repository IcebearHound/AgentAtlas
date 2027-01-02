import { flattenRoutes, type RouteMap } from './routeMap.ts'

// Offsets are exclusive at the first open, inclusive for individual reads.
// No titles, excerpts or copies of the tree belong in the reading history.
export interface RouteReads {
  through: Record<string, number>
  opened: Record<string, number>
}

export function unreadRoutes(map: RouteMap, reads: RouteReads) {
  const unread = new Map<string, number>()
  for (const node of flattenRoutes(map.roots)) {
    if (!node.detail) continue
    // Automatic method IDs are <file>:<byte>/m<ordinal>. The file handle
    // itself can contain a colon (a trace opened from the command line).
    const match = /^(.+):(\d+)\/m\d+$/.exec(node.id)
    if (!match) continue
    const stream = match[1]
    let offset = Number(match[2])
    const stage = map.stages.find(s => s.id === node.id)
    const sources = [node.event, stage?.result?.source, stage?.followUp?.source,
      ...node.detail.evidence.map(e => e.source)]
    for (const ref of sources) {
      if (!ref?.id.startsWith(stream + ':')) continue
      const value = Number(ref.id.slice(stream.length + 1))
      if (Number.isSafeInteger(value)) offset = Math.max(offset, value)
    }
    if (offset >= (reads.through[stream] ?? 0) && offset > (reads.opened[node.id] ?? -1))
      unread.set(node.id, offset)
  }
  return unread
}
