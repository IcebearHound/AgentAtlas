import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Entry, Segment, Session } from '../core/types.ts'
import { WindowReader, type Bytes } from '../core/segments.ts'
import { clean } from '../core/sanitize.ts'
import type { Citation, RouteNode, RouteReview } from '../core/routeMap.ts'
import { readPart } from './catalog.ts'

const text = (limit: number) => z.string().max(limit).transform(s => clean(s, limit)).refine(Boolean)
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const offset = z.int().nonnegative()
const schema = z.strictObject({
  format: z.literal('agentatlas/routes-1'), thread: z.string(), through: offset,
  title: text(120), subtitle: text(100).optional(), focus: key.optional(),
  nodes: z.array(z.strictObject({
    id: key, parent: key.optional(), title: text(120), caption: text(100).optional(),
    detail: z.strictObject({
      state: z.enum(['adopted', 'replaced', 'discarded', 'limited', 'tried', 'planned', 'unresolved', 'reverted']),
      why: text(800), finding: text(800), decision: text(800),
      code: z.strictObject({ version: text(40), commit: z.string().regex(/^[a-f0-9]{7,40}$/i), file: text(220) }).optional(),
      evidence: z.array(z.strictObject({ offset, excerpt: text(420).refine(s => s.length >= 4) })).min(1).max(8),
    }).optional(),
  })).min(1).max(500),
})
const labels: Partial<Record<Entry['kind'], string>> = {
  note: '公开进展', summary: '公开答复', task: '用户反馈', edit: '开发补丁', check: '检查记录', run: '运行结果',
}

// A review is local data, not a trusted transcript. Resolve every quotation
// against the same public decoder as the evidence view before showing any of it.
async function hydrate(doc: z.infer<typeof schema>, session: Session, read: Bytes): Promise<RouteReview> {
  if (doc.thread !== session.thread || doc.through >= session.size) throw Error()
  const known = new Map<string, { node: RouteNode; depth: number }>()
  const anchors = new Map<number, Entry>()
  const roots: RouteNode[] = []
  for (const item of doc.nodes) {
    const parent = item.parent && known.get(item.parent)
    const depth = parent ? parent.depth + 1 : 1
    if (known.has(item.id) || (item.parent && !parent) || depth > 10) throw Error()
    const node: RouteNode = { id: 'review/' + item.id, title: item.title, caption: item.caption, children: [] }
    if (parent) parent.node.children.push(node)
    else roots.push(node)
    known.set(item.id, { node, depth })
    if (!item.detail) continue
    const evidence: Citation[] = []
    for (const { offset, excerpt } of item.detail.evidence) {
      let e = anchors.get(offset)
      if (!e) {
        if (offset > doc.through || anchors.size >= 128) throw Error()
        const part = await new WindowReader(session.id).get(session, read, { from: offset }, 128 * 1024)
        e = part.entries.find(v => v.id === session.id + ':' + offset)
        if (!e || !labels[e.kind]) throw Error()
        anchors.set(offset, e)
      }
      if (![e.text, e.diff, e.output].some(s => s?.replaceAll('\n', ' · ').includes(excerpt))) throw Error()
      evidence.push({ source: { id: e.id, time: e.time }, text: excerpt, label: labels[e.kind]! })
    }
    node.detail = { ...item.detail, evidence }
  }
  const focus = doc.focus ? known.get(doc.focus)?.node : undefined
  const last = anchors.get(doc.through)
  if (!last || !['summary', 'note'].includes(last.kind) || (doc.focus && !focus?.detail) ||
    [...known.values()].some(({ node }) => !node.detail && !node.children.length)) throw Error()
  return { roots, title: doc.title, subtitle: doc.subtitle, focus: focus?.id, through: doc.through }
}

export async function attachReview(home: string, segment: Segment, read: Bytes) {
  const session = segment.session
  const id = session.thread
  if (session.source !== 'codex' || !id || !/^[a-z0-9][a-z0-9_-]{7,119}$/i.test(id)) return
  try {
    // Only a catalogued thread may address this fixed, local store. Don't
    // follow links, read from the workspace, or evaluate saved visualizations.
    const app = join(home, 'agentatlas')
    const folder = join(app, 'routes')
    const file = join(folder, id + '.json')
    if (!(await lstat(app)).isDirectory() || !(await lstat(folder)).isDirectory()) throw Error()
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > 512 * 1024) throw Error()
    const raw = new TextDecoder().decode(await readPart(file, 0, stat.size))
    segment.review = await hydrate(schema.parse(JSON.parse(raw)), session, read)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return
    segment.reviewError = '本地复盘格式或原文引用不匹配，已改用自动归纳。'
  }
}
