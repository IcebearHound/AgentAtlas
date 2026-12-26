import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PE, type ReactNode } from 'react'
import { Crosshair, Hand, LocateFixed, Maximize, Minus, MousePointer2, Plus, RotateCcw } from 'lucide-react'

export interface Point { x: number; y: number }
export interface Box extends Point { id: string; w: number; h: number; color: string }
export interface Bounds { width: number; height: number }
type Camera = Point & { z: number }
export type ViewMemory = Map<string, { manual: Camera | null; offsets: Record<string, Point> }>
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export function useBounds() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Bounds>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setSize({ width, height })
    })
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return { ref, size }
}

function bounds(boxes: Box[]) {
  if (!boxes.length) return { x: 0, y: 0, width: 1, height: 1 }
  let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity
  for (const item of boxes) {
    x = Math.min(x, item.x - item.w / 2); y = Math.min(y, item.y - item.h / 2)
    r = Math.max(r, item.x + item.w / 2); b = Math.max(b, item.y + item.h / 2)
  }
  return { x, y, width: Math.max(1, r - x), height: Math.max(1, b - y) }
}
interface CanvasProps {
  size: Bounds; items: Box[]; focus?: string; identity: string
  children: (items: Box[], compact: boolean, visible: (item: Box) => boolean) => ReactNode
  minimap?: boolean; top?: number; bottom?: number; className?: string; onCanvasClick?: () => void
  gutter?: number; fitAll?: boolean; initialMin?: number; compactBelow?: number
  memory?: ViewMemory
}
// Camera motion only changes the wrapper transform, unless a node crosses
// the overscan boundary or the renderer switches level of detail.
const allVisible = () => true
const Scene = memo(function Scene({ items, compact, visible, children }: {
  items: Box[]; compact: boolean; visible: (item: Box) => boolean; children: CanvasProps['children']
}) {
  return children(items, compact, visible)
}, (a, b) => a.items === b.items && a.children === b.children && a.compact === b.compact &&
  (a.visible === b.visible || a.items.every(item => a.visible(item) === b.visible(item))))

export function Canvas({ size, items, focus, identity, children, minimap = true, top = 52, bottom = 65, gutter = 62, fitAll = false, initialMin, compactBelow = 0, className = '', onCanvasClick, memory }: CanvasProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const [manual, setManual] = useState<Camera | null>(null)
  const [mouse, setMouse] = useState<'pan' | 'select'>('select')
  const [offsets, move] = useState<Record<string, Point>>({})
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ start: Point; original: Point; id?: string; moved: boolean; camera: Camera } | null>(null)
  const itemsWithOffset = useMemo(() => items.map(b => ({ ...b, x: b.x + (offsets[b.id]?.x || 0), y: b.y + (offsets[b.id]?.y || 0) })), [items, offsets])
  const rect = useMemo(() => bounds(itemsWithOffset), [itemsWithOffset])
  const { width, height } = size
  const fit = (initial: boolean) => {
    const min = initial && !fitAll ? initialMin ?? (width < 600 ? .72 : .81) : 0.0001
    const z = clamp(Math.min((width - gutter) / rect.width, (height - top - bottom) / rect.height), min, 1.16)
    const target = initial && (rect.width * z > width - gutter || rect.height * z > height - top - bottom) ? itemsWithOffset.find(b => b.id === focus) : undefined
    const centered = (start: number, length: number, available: number, point?: number) => {
      const margin = available / z / 2
      return point == null || length <= margin * 2 ? start + length / 2 : clamp(point, start + margin, start + length - margin)
    }
    const x = centered(rect.x, rect.width, width - gutter, target?.x)
    const y = centered(rect.y, rect.height, height - top - bottom, target?.y)
    return { x: width / 2 - x * z, y: (height + top - bottom) / 2 - y * z, z }
  }
  const cam = manual || fit(true)
  const camera = useRef(cam)
  useLayoutEffect(() => { camera.current = cam }, [cam])
  // Several wheel events can arrive before React commits the next frame.
  const navigate = (next: Camera) => {
    camera.current = next
    setManual(next)
  }
  const keys = useRef(new Map<number, Point>())
  const pinch = useRef<{ center: Point; span: number; camera: Camera } | null>(null)
  const space = useRef(false)
  const zoom = (target: number, center: Point = { x: width / 2, y: height / 2 }, old = camera.current, previous = center) => {
    const z = clamp(target, .0001, 2.25)
    navigate({ z, x: center.x - (previous.x - old.x) * z / old.z, y: center.y - (previous.y - old.y) * z / old.z })
  }
  const recenter = (id?: string) => {
    const target = itemsWithOffset.find(item => item.id === id)
    if (target) {
      const z = Math.max(camera.current.z, .9)
      setManual({ x: width / 2 - z * target.x, y: height / 2 - z * target.y, z })
    }
  }
  const snapshot = useRef({ manual, offsets })
  useLayoutEffect(() => {
    const previous = memory?.get(identity)
    setManual(previous?.manual ?? null)
    move(old => previous?.offsets ?? (Object.keys(old).length ? {} : old))
    return () => {
      if (!memory) return
      memory.delete(identity)
      memory.set(identity, snapshot.current)
      if (memory.size > 50) memory.delete(memory.keys().next().value!)
    }
  }, [identity, memory])
  useLayoutEffect(() => { snapshot.current = { manual, offsets } }, [manual, offsets])
  useLayoutEffect(() => {
    if (!manual || !focus) return
    const t = itemsWithOffset.find(b => b.id === focus)
    if (!t) return
    const { x, y, z } = camera.current
    if (x + (t.x - t.w / 2) * z < 0 || x + (t.x + t.w / 2) * z > width ||
      y + (t.y - t.h / 2) * z < 0 || y + (t.y + t.h / 2) * z > height) recenter(focus)
  }, [focus, width, height])
  useEffect(() => {
    const el = viewport.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (!e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > 1)) {
        const c = camera.current
        navigate({ ...c, x: c.x - (e.shiftKey ? e.deltaY : e.deltaX), y: c.y - (e.shiftKey ? 0 : e.deltaY) })
      } else {
        const box = el.getBoundingClientRect()
        const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
        zoom(camera.current.z * Math.exp(-delta * (e.ctrlKey ? .009 : .0016)), { x: e.clientX - box.left, y: e.clientY - box.top })
      }
    }
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space' && e.target === document.body && !document.querySelector('dialog[open]')) {
        space.current = e.type === 'keydown'
        el.classList.toggle('holding', space.current)
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key); window.addEventListener('keyup', key)
    return () => {
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key); window.removeEventListener('keyup', key)
    }
  }, [])
  const xy = (e: PE): Point => {
    const rect = viewport.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const begin = (e: PE<HTMLDivElement>) => {
    if (e.button > 1) return
    if (mouse === 'select' && !space.current && e.button === 0 && e.pointerType !== 'touch') {
      // Hit-test the glyph line, not a list of tags. Badges, legends and
      // direct text in buttons are selectable; padding and icons still drag.
      const range = document.createRange()
      for (const child of (e.target as Element).childNodes) {
        if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim()) continue
        range.selectNodeContents(child)
        if (Array.from(range.getClientRects()).some(r => e.clientX >= r.left-2 && e.clientX <= r.right+2 &&
            e.clientY >= r.top-2 && e.clientY <= r.bottom+2)) {
          suppress.current = false
          return
        }
      }
    }
    const point = xy(e)
    keys.current.set(e.pointerId, point)
    if (keys.current.size === 2) {
      const [a, b] = Array.from(keys.current.values())
      pinch.current = { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, span: Math.max(1, distance(a, b)), camera: cam }
      drag.current = null
      suppress.current = true
      return
    }
    const id = mouse === 'select' && !space.current && e.button !== 1 ? (e.target as Element).closest<HTMLElement>('[data-movable]')?.dataset.movable : undefined
    drag.current = { start: point, camera: cam, id, original: id ? offsets[id] || { x: 0, y: 0 } : cam, moved: false }
    suppress.current = false
  }
  const moving = (e: PE<HTMLDivElement>) => {
    if (!keys.current.has(e.pointerId)) return
    const point = xy(e)
    keys.current.set(e.pointerId, point)
    const p = pinch.current
    if (p && keys.current.size === 2) {
      const [a, b] = Array.from(keys.current.values())
      zoom(p.camera.z * distance(a, b) / p.span, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, p.camera, p.center)
      return
    }
    const d = drag.current
    if (!d || (!d.moved && distance(point, d.start) < 4)) return
    if (!d.moved) {
      d.moved = true
      setDragging(true)
      setManual(d.camera)
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    const scale = d.id ? d.camera.z : 1
    const offset = { x: d.original.x + (point.x - d.start.x) / scale, y: d.original.y + (point.y - d.start.y) / scale }
    if (d.id) { const id = d.id; move(old => ({ ...old, [id]: offset })) }
    else navigate({ ...offset, z: d.camera.z })
  }
  const suppress = useRef(false)
  const end = (e: PE) => {
    keys.current.delete(e.pointerId)
    if (pinch.current) pinch.current = null
    if (drag.current?.moved) suppress.current = true
    drag.current = null
    setDragging(false)
  }
  const visible = items.length < 120 ? allVisible : (item: Box) => {
    const x = item.x * cam.z + cam.x, y = item.y * cam.z + cam.y
    return x + item.w * cam.z > -125 && x - item.w * cam.z < width + 125 &&
      y + item.h * cam.z > -125 && y - item.h * cam.z < height + 125
  }
  const mw = 136, mh = 82
  const ms = Math.min((mw - 20) / rect.width, (mh - 18) / rect.height)
  const mx = mw / 2 - (rect.x + rect.width / 2) * ms, my = mh / 2 - (rect.y + rect.height / 2) * ms
  const miniItems = useMemo(() => {
    if (!minimap || itemsWithOffset.length <= 2) return null
    const stride = Math.ceil(itemsWithOffset.length / 350)
    return itemsWithOffset.filter((b,i) => b.id === focus || i % stride === 0).map(b =>
      <rect key={b.id} x={mx + (b.x - b.w / 2) * ms} y={my + (b.y - b.h / 2) * ms} rx="1.6"
        width={Math.max(2, b.w * ms)} height={Math.max(2, b.h * ms)} fill={b.id === focus ? 'var(--primary)' : b.color} />)
  }, [itemsWithOffset, focus, minimap, mx, my, ms])
  const nearCorner = (right: boolean, top: boolean) => itemsWithOffset.some(b => {
    const x = b.x * cam.z + cam.x, y = b.y * cam.z + cam.y
    const halfW = b.w * cam.z / 2, halfH = b.h * cam.z / 2
    return (right ? x + halfW > width - 168 && x - halfW < width : x - halfW < 330 && x + halfW > 0) &&
      (top ? y - halfH < (right ? 155 : 100) && y + halfH > 55 : y + halfH > height - (right ? 107 : 68) && y - halfH < height)
  })
  const moveMini = miniItems && nearCorner(true, false) && !nearCorner(true, true)
  const moveTools = width > 680 && nearCorner(false, false) && !nearCorner(false, true)
  const reset = () => { move({}); setManual(null) }
  // Inherited custom properties would invalidate styles on every descendant.
  const dot = clamp(cam.z * 20, 12, 40) + 'px'
  const style = { backgroundSize: dot + ' ' + dot, backgroundPosition: cam.x + 'px ' + cam.y + 'px' }
  return <>
    <div ref={viewport} style={style} className={`viewport ${className} ${dragging ? 'grabbing' : mouse}`}
      onPointerDown={begin} onPointerMove={moving} onPointerUp={end} onPointerCancel={end}
      onPointerLeave={e => { if (!drag.current?.moved) end(e) }}
      onClickCapture={e => {
        if (suppress.current) { e.stopPropagation(); suppress.current = false }
        else if (!(e.target as Element).closest('button,[data-edge]')) onCanvasClick?.()
      }}
      onDoubleClick={e => { if (!(e.target as Element).closest('button,[data-edge]')) setManual(fit(false)) }}>
      <div className="world" style={{ transform: `translate3d(${cam.x}px,${cam.y}px,0) scale(${cam.z})` }}>
        {width > 0 && <Scene items={itemsWithOffset} compact={cam.z < compactBelow} visible={visible}>{children}</Scene>}
      </div>
    </div>
    <div className={'canvas-toolbar floating' + (moveTools ? ' move-up' : '')} role="toolbar" aria-label="画布工具">
      <button className={mouse === 'select' ? 'icon on' : 'icon'} title="选择 / 移动节点" aria-label="选择节点" onClick={() => setMouse('select')}><MousePointer2 /></button>
      <button className={mouse === 'pan' ? 'icon on' : 'icon'} title="平移画布（按住空格拖动）" aria-label="平移画布" onClick={() => setMouse('pan')}><Hand /></button>
      <i />
      <button className="icon" aria-label="缩小" title="缩小" onClick={() => zoom(cam.z / 1.18)}><Minus /></button>
      <button className="zoom-label" title="还原至 100%" onClick={() => zoom(1)}>{cam.z < .01 ? '<1' : Math.round(cam.z * 100)}%</button>
      <button className="icon" aria-label="放大" title="放大" onClick={() => zoom(cam.z * 1.18)}><Plus /></button>
      <i />
      <button className="icon" aria-label="适应画布" title="适应画布" onClick={() => setManual(fit(false))}><Maximize /></button>
      {focus && <button className="icon" aria-label="定位选中项" title="定位选中项" onClick={() => recenter(focus)}><LocateFixed /></button>}
      {Object.keys(offsets).length > 0 && <button className="icon" aria-label="重置布局" title="重置布局" onClick={reset}><RotateCcw /></button>}
    </div>
    {miniItems && <button className={'minimap floating' + (moveMini ? ' move-up' : '')} title="点击小地图定位" aria-label="小地图"
      onClick={e => {
        const b = e.currentTarget.getBoundingClientRect()
        if (!e.detail) return reset()
        setManual({ z: cam.z, x: width / 2 - ((e.clientX - b.left) * mw / b.width - mx) * cam.z / ms,
          y: height / 2 - ((e.clientY - b.top) * mh / b.height - my) * cam.z / ms })
      }}>
      <svg viewBox={`0 0 ${mw} ${mh}`} width={mw} height={mh}>
        <rect x={mx - cam.x / cam.z * ms} y={my - cam.y / cam.z * ms} width={width / cam.z * ms} height={height / cam.z * ms}
          rx="3" fill="var(--tint)" stroke="var(--lavender)" />
        {miniItems}
      </svg><Crosshair size={12} />
    </button>}
  </>
}
