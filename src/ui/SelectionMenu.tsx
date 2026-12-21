import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Ellipsis, MessageSquarePlus, MessagesSquare, Plus, X } from 'lucide-react'
import { copy, draft, panel } from './bridge.ts'
import { brief } from '../core/types.ts'

type Action = 'copy' | 'active' | 'side' | 'new'
interface Pick { text: string; x: number; y: number; container: Element; keyboard: boolean; quick?: boolean; top?: number }
const items = [
  { key: 'copy', label: '复制', icon: Copy },
  { key: 'active', label: '添加到对话', icon: Plus },
  { key: 'side', label: '添加到新侧边聊天', icon: MessagesSquare },
  { key: 'new', label: '添加到新对话', icon: MessageSquarePlus },
] as const

function selected(el: Element, x: number, y: number, keyboard: boolean) {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    if (el.type === 'password' || el.selectionStart == null || el.selectionEnd == null) return ''
    return el.value.slice(el.selectionStart, el.selectionEnd)
  }
  const selection = document.getSelection()
  if (selection?.rangeCount && !selection.isCollapsed) {
    const range = selection.getRangeAt(0)
    if (keyboard || Array.from(range.getClientRects()).some(r =>
      x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 2 && y <= r.bottom + 2)) return selection.toString()
  }
  return ''
}
function fragment(el: Element) {
  // Right-click without dragging selects the smallest meaningful block.
  if (el.closest('input,textarea,select')) return ''
  const block = el.closest<HTMLElement>('[data-movable],.branch-option,.route-group,.record summary,.outline-hit,[data-fragment]') ||
    el.closest<HTMLElement>('button,summary,p,li>code,pre,dd,dt,td,th,h1,h2,h3,h4,.stage-why,.stage-result,.map-meta>div,.knowledge-key span,.record-content,.chat-reply,.solution-fact,.stage-branch') ||
    el.closest<HTMLElement>('strong,b,time,small,span,label')
  return block?.innerText.trim() || ''
}

export function SelectionMenu({ notify }: { notify: (message: string) => void }) {
  const [pick, show] = useState<Pick>()
  const [manual, setManual] = useState('')
  const menu = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  useEffect(() => {
    let begin: { x:number; y:number; el:Element } | undefined
    let saved: { x:number; y:number; text:string } | undefined
    let frame = 0
    const hide = () => { show(undefined); setManual('') }
    const inside = (e: Event) => e.target instanceof Element && !!e.target.closest('.selection-menu')
    const down = (e: PointerEvent) => {
      cancelAnimationFrame(frame)
      begin = saved = undefined
      if (inside(e) || !(e.target instanceof Element)) return
      if (e.button === 2) {
        // Webviews are allowed to collapse a selection before contextmenu.
        saved = {x:e.clientX,y:e.clientY,text:selected(e.target,e.clientX,e.clientY,false)}
      } else if (e.button === 0) begin = {x:e.clientX,y:e.clientY,el:e.target}
      hide()
    }
    const up = (e: PointerEvent) => {
      const start = begin
      begin = undefined
      if (!start || busy.current || e.button !== 0 || inside(e) ||
          Math.hypot(e.clientX-start.x,e.clientY-start.y) < 3) return
      frame = requestAnimationFrame(() => {
        if (!start.el.isConnected || document.querySelector('.viewport.grabbing')) return
        const text = selected(start.el,0,0,true)
        if (!text.trim()) return
        const field = start.el.matches('input,textarea')
        const range = document.getSelection()
        const rect = !field && range?.rangeCount ? range.getRangeAt(0).getBoundingClientRect() : undefined
        const top = rect?.top ?? Math.min(e.clientY,start.y)
        const bottom = rect?.bottom ?? Math.max(e.clientY,start.y)
        show({ text, keyboard:false, quick:true, container:start.el.closest('dialog[open]') || document.body,
          top, x:rect ? rect.left + rect.width/2 : e.clientX, y:bottom + 7 })
      })
    }
    const open = (e: MouseEvent | KeyboardEvent) => {
      if (busy.current || !(e.target instanceof Element) || inside(e)) return
      cancelAnimationFrame(frame)
      const keyboard = e instanceof KeyboardEvent
      const range = document.getSelection()
      const box = keyboard && range?.rangeCount && !range.isCollapsed && !e.target.matches('input,textarea') ?
        range.getRangeAt(0).getBoundingClientRect() : e.target.getBoundingClientRect()
      const x = keyboard ? box.left + 12 : e.clientX
      const y = keyboard ? box.bottom : e.clientY
      const snapshot = !keyboard && saved && Math.hypot(x-saved.x,y-saved.y) < 5 && saved.text
      const text = snapshot || selected(e.target, x, y, keyboard) || fragment(e.target)
      saved = undefined
      if (!text.trim()) { hide(); return }
      e.preventDefault()
      e.stopPropagation()
      setManual('')
      show({ text, x, y, keyboard, container: e.target.closest('dialog[open]') || document.body })
    }
    const keys = (e: KeyboardEvent) => {
      if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { open(e); return }
      if (!menu.current) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); hide() }
      if (e.key === 'Tab') hide()
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopImmediatePropagation()
        const buttons = [...menu.current.querySelectorAll('button')]
        const i = buttons.findIndex(b => b === document.activeElement)
        buttons[(i + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length]?.focus()
      }
    }
    // Do not open a node just because a text selection ended over its label.
    const click = (e: MouseEvent) => {
      if (!e.detail || inside(e) || !(e.target instanceof Element) || !e.target.closest('button,summary,a')) return
      const selection = document.getSelection()
      if (selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(e.target)) {
        e.preventDefault(); e.stopPropagation()
      }
    }
    const scroll = (e: Event) => { if (!inside(e) && !busy.current) hide() }
    window.addEventListener('contextmenu', open, true)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('click', click, true)
    window.addEventListener('keydown', keys, true)
    window.addEventListener('resize', hide)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('atlas:dialog', hide)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('contextmenu', open, true)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('click', click, true)
      window.removeEventListener('keydown', keys, true)
      window.removeEventListener('resize', hide)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('atlas:dialog', hide)
    }
  }, [])
  useLayoutEffect(() => {
    const el = menu.current
    if (!el || !pick) return
    const x = pick.quick ? pick.x - el.offsetWidth/2 : pick.x
    const y = pick.top != null && pick.y + el.offsetHeight > window.innerHeight - 6 ?
      pick.top - el.offsetHeight - 7 : pick.y
    el.style.left = Math.max(6, Math.min(x, window.innerWidth - el.offsetWidth - 6)) + 'px'
    el.style.top = Math.max(6, Math.min(y, window.innerHeight - el.offsetHeight - 6)) + 'px'
    if (manual) el.querySelector('textarea')?.select()
    else if (pick.keyboard) el.querySelector('button')?.focus({preventScroll: true})
  }, [pick, manual])
  if (!pick || !pick.container.isConnected) return null
  const mode = panel && document.documentElement.dataset.draftMode
  const act = async (action: Action) => {
    if (busy.current) return
    busy.current = true
    const value = action === 'side' ? '/side ' + pick.text : pick.text
    try {
      if (action === 'copy') {
        await copy(value)
        notify('已复制选中内容')
      } else if (await draft(value, action).catch(() => false)) {
        notify(action === 'side' ? '已填入 /side 草稿，请确认它在输入框开头后发送' :
          action === 'new' ? '已添加到新对话草稿' : '已添加到当前对话，尚未发送')
      } else {
        await copy(value)
        notify(action === 'side' ? '已复制 /side 草稿，请粘贴到 Codex 空白输入框' :
          action === 'new' ? '已复制，请在 Codex 新对话中粘贴' : '已复制，请粘贴到 Codex 对话')
      }
      show(undefined)
    } catch {
      setManual(value)
    } finally { busy.current = false }
  }
  const quick = !manual && pick.quick
  return createPortal(<div ref={menu} role={manual ? 'group' : quick ? 'toolbar' : 'menu'}
    className={'selection-menu' + (quick ? ' quick' : '')} aria-label="选中内容操作"
    onMouseDown={e => { if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault() }}>
    {manual ? <>
      <button aria-label="关闭手动复制" onClick={() => show(undefined)}><X size={14}/>请手动复制到输入框</button>
      <textarea aria-label="待复制的选段" readOnly value={manual}/>
    </> : quick ? <>
      {items.slice(0,3).map(({ key,label,icon:Icon }) => <button key={key} aria-label={label} title={label}
          onClick={() => void act(key)}><Icon size={15}/>{key === 'side' ? '新侧聊' : label}</button>)}
      <button aria-label="更多选段操作" onClick={() => show({...pick,quick:false})}><Ellipsis size={16}/></button>
    </> : <>
      <small title={brief(pick.text, 160)}>{brief(pick.text, 52)}</small>
      {items.map(({ key, label, icon: Icon }) => <button role="menuitem" aria-label={label} key={key} onClick={() => void act(key)}>
        <Icon size={16}/>{label}{key === 'copy' ? <kbd>Ctrl C</kbd> : key === 'side' ? <kbd>/side</kbd> : null}
      </button>)}
      <p>{mode === 'draft' ? '仅准备草稿，不会直接发送' : mode === 'attach' ? '当前对话可附加，其他草稿需粘贴' : '复制草稿后，在 Codex 中粘贴'}</p>
    </>}
  </div>, pick.container)
}
