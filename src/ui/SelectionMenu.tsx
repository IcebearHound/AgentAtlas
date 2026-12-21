import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, MessageSquarePlus, MessagesSquare, Plus, X } from 'lucide-react'
import { copy, draft, panel } from './bridge.ts'
import { brief } from '../core/types.ts'

type Action = 'copy' | 'active' | 'side' | 'new'
interface Pick { text: string; x: number; y: number; container: Element; keyboard: boolean }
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
  // A right click on a single node works without a text drag (also for touch).
  const block = el.closest<HTMLElement>('[data-movable],.branch-option,.route-group,.record summary,.outline-hit,[data-fragment]')
  return block?.innerText.trim() || ''
}

export function SelectionMenu({ notify }: { notify: (message: string) => void }) {
  const [pick, show] = useState<Pick>()
  const [manual, setManual] = useState('')
  const menu = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  useEffect(() => {
    const hide = () => { show(undefined); setManual('') }
    const inside = (e: Event) => e.target instanceof Element && !!e.target.closest('.selection-menu')
    const down = (e: PointerEvent) => { if (!inside(e)) hide() }
    const open = (e: MouseEvent | KeyboardEvent) => {
      if (busy.current || !(e.target instanceof Element) || inside(e)) return
      const keyboard = e instanceof KeyboardEvent
      const box = e.target.getBoundingClientRect()
      const x = keyboard ? box.left + 12 : e.clientX
      const y = keyboard ? box.bottom : e.clientY
      const text = selected(e.target, x, y, keyboard)
      if (!text.trim()) { hide(); return }
      e.preventDefault()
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
    const scroll = (e: Event) => { if (!inside(e)) hide() }
    window.addEventListener('contextmenu', open, true)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('click', click, true)
    window.addEventListener('keydown', keys, true)
    window.addEventListener('resize', hide)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('atlas:dialog', hide)
    return () => {
      window.removeEventListener('contextmenu', open, true)
      window.removeEventListener('pointerdown', down, true)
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
    el.style.left = Math.max(6, Math.min(pick.x, window.innerWidth - el.offsetWidth - 6)) + 'px'
    el.style.top = Math.max(6, Math.min(pick.y, window.innerHeight - el.offsetHeight - 6)) + 'px'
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
      } else if (await draft(value, action)) {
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
  return createPortal(<div ref={menu} role={manual ? 'group' : 'menu'} className="selection-menu" aria-label="选中内容操作"
    onMouseDown={e => { if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault() }}>
    {manual ? <>
      <button aria-label="关闭手动复制" onClick={() => show(undefined)}><X size={14}/>请手动复制到输入框</button>
      <textarea aria-label="待复制的选段" readOnly value={manual}/>
    </> : <>
      <small title={brief(pick.text, 160)}>{brief(pick.text, 52)}</small>
      {items.map(({ key, label, icon: Icon }) => <button role="menuitem" aria-label={label} key={key} onClick={() => void act(key)}>
        <Icon size={16}/>{label}{key === 'copy' ? <kbd>Ctrl C</kbd> : key === 'side' ? <kbd>/side</kbd> : null}
      </button>)}
      <p>{mode === 'draft' ? '仅准备草稿，不会直接发送' : mode === 'attach' ? '当前对话可附加，其他草稿需粘贴' : '复制草稿后，在 Codex 中粘贴'}</p>
    </>}
  </div>, pick.container)
}
