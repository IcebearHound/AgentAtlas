import { hierarchy, tree } from 'd3-hierarchy'
import { resultLine } from '../core/solutionEvidence.ts'
import { isAdopted, type Solution, type SolutionTree } from '../core/solutions.ts'
import type { Box, Bounds } from './Canvas.tsx'

export interface Vertex {
  id: string
  kind: 'root' | 'route' | 'finding'
  parent?: string
  route?: Solution
  code?: string
  count?: number
  chosen?: boolean
  children?: Vertex[]
}

export function solutionColor(s: Solution) {
  if (isAdopted(s)) return 'green'
  if (s.state === 'discarded' || s.state === 'failed' || s.state === 'reverted') return 'red'
  if (s.state === 'limited' || s.state === 'replaced' || s.state === 'retest') return 'amber'
  return s.state === 'planned' || s.state === 'unselected' ? 'gray' : 'blue'
}

/** A single rooted hierarchy. Alternative approaches are siblings, not a
 * chronological path. A terminal observation is not itself another method. */
export function layout(data: SolutionTree, folded: Set<string>, size: Bounds) {
  const byParent = new Map<string, Solution[]>()
  for (const s of data.routes) {
    const key = s.parent || 'root'
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key)!.push(s)
  }

  const routes = (id: string, prefix?: string): Vertex[] => (byParent.get(id) || []).map((s, i) => {
    const code = (s.key && s.key.length <= 3 ? s.key : undefined) ||
      (prefix ? prefix + '.' + (i + 1) : i < 26 ? String.fromCharCode(65 + i) : String(i + 1))
    const children = routes(s.id, code)
    return { id: s.id, route: s, parent: id, kind: 'route', code, count: children.length,
      chosen: isAdopted(s) || children.some(c => c.chosen), children: folded.has(s.id) ? [] : children }
  })
  const root: Vertex = { id: 'root', kind: 'root', children: routes('root') }
  const structure = hierarchy(root)
  const columns = structure.leaves().length
  const { width, height } = size
  const short = height < 430
  const narrow = width < 530
  const gap = narrow ? 10 : width < 780 ? 18 : 30
  const available = width - (narrow ? 22 : 44)
  const projected = (available - gap * (columns - 1)) / columns
  // A wide row of alternatives used to reduce the entire drawing to a few
  // pixels per character. Use two banks around the same root when all the
  // alternatives are peers. Keep a true hierarchy for refinements.
  const balanced = structure.height === 1 && columns >= 5 && width >= 580 && (projected < 165 || columns > 6)
  const sideways = balanced || width < 580 && columns >= 3 && structure.height === 1
  const rootWidth = sideways ? Math.min(160, Math.max(100, width * .21)) : Math.min(328, Math.max(216, data.task.title.length * 17 + 64))
  const space = balanced ? Math.min(78, width*.066) : 30
  const cardWidth = balanced ? Math.min(290,(available-rootWidth)/2-space) :
    sideways ? Math.max(162, Math.min(310,available-rootWidth-space)) :
    Math.max(narrow ? 136 : 155, Math.min(projected, columns <= 2 ? 246 : 218))
  const thin = cardWidth < 156
  const compact = !sideways && (structure.height >= 3 && short || structure.height >= 2 && (height < 385 || projected < 110) || columns > 5)
  const rows = balanced ? Math.ceil(columns/2) : columns
  const stackGap = 12
  const nodeHeight = compact ? 88 : sideways ? Math.min(130, Math.max(balanced ? 98 : 106, (height-32+stackGap)/rows-stackGap)) :
    short ? 120 : cardWidth < 188 ? 146 : 128
  const rootHeight = sideways ? data.task.title.length>10 ? 126 : 88 : data.task.title.length > 17 ? 84 : 68
  const levels = structure.height
  if (!sideways && !compact) for (const node of structure.leaves()) {
    const { route, count, id, chosen } = node.data
    const room = node.depth < levels || node.depth === 1 && height >= 370 || node.depth === 2 && height >= 606
    if (room && route && !count && (resultLine(route) || route.decision)) {
      node.data.children = [{ id: id + '/finding', kind: 'finding', route, parent: id, chosen }]
    }
  }
  const gapY = short ? 34 : levels >= 2 && height < 530 ? 42 : 58
  const axis = sideways ? nodeHeight + stackGap : cardWidth + gap
  const graph = tree<Vertex>().nodeSize([axis, 1]).separation(() => 1)(hierarchy(root))
  const info = new Map<string, Vertex>()
  const position = new Map(root.children!.map((n,i)=>[n.id,i]))
  const stackY = (i:number) => {
    const count = i<rows ? rows : columns-rows
    return (i%rows-(count-1)/2)*axis
  }
  const rootY = sideways && rows*axis*.92>height && data.focus && position.has(data.focus.id) ?
    stackY(position.get(data.focus.id)!) : 0
  const items: Box[] = graph.descendants().map(n => {
    const { id, kind, route } = n.data
    info.set(id, n.data)
    const color = route ? 'var(--' + solutionColor(route) + ')' : 'var(--primary)'
    if (kind === 'root') return { id, x: 0, y: rootY, w: rootWidth, h: rootHeight, color }
    const h = kind === 'route' ? nodeHeight : 98
    if (sideways) {
      const i=position.get(id)!
      const sign = balanced && i<rows ? -1 : 1
      return {id,color,h,w:cardWidth,x:sign*(rootWidth/2 + space + cardWidth/2),y:stackY(i)}
    }
    const y = rootHeight / 2 + gapY + (n.depth - 1) * (nodeHeight + gapY) + h / 2 - (kind === 'finding' ? gapY * .35 : 0)
    return { id, color, h, w: cardWidth, x:n.x, y }
  })
  return { items, info, sideways, balanced, thin, compact }
}

export function curve(a: Box, b: Box, sideways: boolean) {
  const sign = b.x<a.x ? -1 : 1
  const x = a.x + (sideways ? sign*a.w / 2 : 0), y = a.y + (sideways ? 0 : a.h / 2)
  const endX = b.x - (sideways ? sign*b.w / 2 : 0), endY = b.y - (sideways ? 0 : b.h / 2)
  const dx = (endX - x) * .64, dy = (endY - y) * .64
  const d = sideways ? `M${x},${y} C${x + dx},${y} ${endX - dx},${endY} ${endX},${endY}` :
    `M${x},${y} C${x},${y + dy} ${endX},${endY - dy} ${endX},${endY}`
  return { d, x, y, endX, endY }
}
