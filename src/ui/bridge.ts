import type { Catalog, Request, Response } from '../core/types.ts'
import { decodeBase64 } from './base64.ts'
import type { DesktopAPI, DesktopAction, DesktopRequest, DesktopStatus } from '../core/desktop.ts'

import type { UpdateRequest, UpdateStatus, PagePart } from '../core/updates.ts'

declare const ATLAS_PANEL: boolean
type Extra = { method: 'updates'; input: UpdateRequest } | { method: 'save'; name: string; content: string } | { method: 'copy'; text: string } | { method: 'pick' }
  | { method: 'desktop'; input: DesktopAction }
  | { method: 'preferences/read' } | { method: 'preferences/write'; key: string; value: string } | { method: 'preferences/clear' }
  | { method: 'topics' }
declare function acquireVsCodeApi(): { postMessage: (message: unknown) => void }
const api = typeof acquireVsCodeApi !== 'undefined' ? acquireVsCodeApi() : undefined
export const extension = !!api
declare global { interface Window { agentAtlas?: DesktopAPI } }
export const desktop = location.protocol === 'agentatlas:' && !!window.agentAtlas
export const panel = ATLAS_PANEL
export const standalone = !extension && !panel && location.protocol === 'file:'
declare global { interface Window { atlasPrefs?: Map<string, string> } }
const prefs = window.atlasPrefs ??= new Map<string,string>()
export async function loadPreferences() {
  if (!api) return
  const existing = await host<Record<string, string>>({ method: 'preferences/read' })
  for (const [k, v] of Object.entries(existing)) prefs.set(k, v)
}
const storageError = () => window.dispatchEvent(new Event('atlas:storage-error'))
let seq = 0
const pending = new Map<number, (data: unknown, error?: string) => void>()
const changed = (key?: string) => window.dispatchEvent(new CustomEvent('atlas:preference', { detail: key }))
if (api) window.addEventListener('message', ({ data: e }) => {
  if (e?.type === 'preference') {
    if (e.key) prefs.set(e.key, e.value)
    else prefs.clear()
    changed(e.key)
  } else pending.get(e?.id)?.(e.data, e.error)
})
else if (!window.atlasMounted) window.addEventListener('storage', ({ key }) => {
  if (key === null || key.startsWith('agentatlas:')) changed(key?.slice('agentatlas:'.length))
})
async function native<T>(request: DesktopRequest): Promise<T> {
  const result = await window.agentAtlas!.request(request)
  if (result.error) throw Error(result.error)
  return result.data as T
}
export const openCodex = (id?: string) => native<void>({ method: 'codex', id })
export async function desktopMode(input: DesktopAction): Promise<DesktopStatus> {
  if (ATLAS_PANEL) return (await import('./panel.ts')).panelDesktop(input)
  return host<DesktopStatus>({ method: 'desktop', input })
}
async function host<T>(request: Request | Extra) {
  if (desktop && !request.method.startsWith('preferences/')) return native<T>(request as DesktopRequest)
  return new Promise<T>((resolve, reject) => {
    const id = ++seq
    pending.set(id, (data, error) => {
      pending.delete(id)
      if (error) reject(new Error(error))
      else resolve(data as T)
    })
    api!.postMessage({ id, request })
  })
}
export async function request<T extends Response>(args: Request): Promise<T> {
  if (ATLAS_PANEL) return (await import('./panel.ts')).readPanel(args) as Promise<T>
  if (api || desktop) return host<T>(args)
  if (standalone) throw new Error('离线文件版请手动导入 JSONL。')
  const res = await fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agentatlas': 'local' }, body: JSON.stringify(args) })
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error || '请从本机启动器重新打开 AgentAtlas。')
  return json.data
}
export async function updateHost(input: UpdateRequest): Promise<UpdateStatus | PagePart> {
  if (ATLAS_PANEL) return (await import('./panel.ts')).panelUpdate(input)
  if (api || desktop) return host<UpdateStatus>({ method: 'updates', input })
  if (standalone) throw Error('离线版不联网检查。')
  const res = await fetch('/updates', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agentatlas': 'local' },
    body: JSON.stringify(input) })
  if (!res.ok) throw Error('请从本机启动器重新打开 AgentAtlas。')
  return (await res.json()).data
}

export async function currentThread(): Promise<Catalog> {
  if (ATLAS_PANEL) return (await import('./panel.ts')).readPanel({ method: 'current' }) as Promise<Catalog>
  throw new Error('只能在 Codex 面板中定位当前对话。')
}
export async function topicWeights() {
  if (ATLAS_PANEL) {
    const data = document.getElementById('topics')!.textContent!
    const prefix = 'vocab.gz:'
    if (data.startsWith(prefix)) {
      const compressed = decodeBase64(data.slice(prefix.length))
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
      const vocab = new Uint8Array(await new Response(stream).arrayBuffer())
      return { vocab, read: (await import('./panel.ts')).readRows }
    }
  }
  if (panel || standalone) return decodeBase64(document.getElementById('topics')!.textContent!)
  if (api || desktop) return new Uint8Array(await host<ArrayBuffer>({ method: 'topics' }))
  const response = await fetch('/topics.bin')
  if (!response.ok) throw new Error('无法读取主题模型')
  return new Uint8Array(await response.arrayBuffer())
}
export const pick = () => host<string | null>({ method: 'pick' })
export const caption = (name: string) => desktop ? void native({ method: 'caption', name }) :
  api?.postMessage({ id: ++seq, request: { method: 'caption', name } })
export async function save(name: string, content: string) {
  if (ATLAS_PANEL) return (await import('./panel.ts')).download(name, content)
  if (api || desktop) return host<boolean>({ method: 'save', name, content })
  const el = document.createElement('a')
  const url = URL.createObjectURL(new Blob([content], { type: name.endsWith('json') ? 'application/json' : 'text/markdown;charset=utf-8' }))
  el.href = url
  el.download = name
  el.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}
export async function copy(text: string) {
  if (api || desktop) return host<void>({ method: 'copy', text })
  // An opaque frame can support a copy gesture but deny Clipboard API.
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return } catch { /* try the active copy gesture */ }
  }
  const selection = document.getSelection()
  const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined
  const previous = document.activeElement as HTMLElement | null
  const input = document.createElement('textarea')
  input.value = text
  input.readOnly = true
  input.style.cssText = 'position:fixed;left:-10000px;top:0;opacity:0'
  const container = document.querySelector('dialog[open]') || document.body
  container.append(input)
  try {
    input.select()
    if (!document.execCommand('copy')) throw new Error('无法访问剪贴板，请选中文本手动复制。')
  } finally {
    input.remove()
    previous?.focus({ preventScroll:true })
    if (range && selection && range.startContainer.isConnected) {
      selection.removeAllRanges(); selection.addRange(range)
    }
  }
}
export async function draft(value: string, target: 'active' | 'side' | 'new') {
  if (ATLAS_PANEL) return (await import('./panel.ts')).draft(value, target)
  return false
}
export function recall<T>(key: string, fallback: T): T {
  try {
    const raw = api || prefs.has(key) ? prefs.get(key) : localStorage.getItem('agentatlas:' + key)
    return raw == null ? fallback : JSON.parse(raw) ?? fallback
  } catch { return fallback }
}
export function remember(key: string, value: unknown) {
  try {
    const json = JSON.stringify(value)
    if (ATLAS_PANEL && window.atlasReadingStore && key.startsWith('routeReads:')) {
      prefs.set(key, json)
      if (value) void import('./panel.ts').then(p => p.saveReading(key.slice('routeReads:'.length), value)).catch(storageError)
    } else if (api) {
      prefs.set(key, json)
      void host({ method: 'preferences/write', key, value: json }).catch(storageError)
    } else {
      // Some hosts disable site storage. Keep annotations across switches within this tab.
      try { localStorage.setItem('agentatlas:' + key, json); prefs.delete(key) }
      catch { prefs.set(key, json); return false }
    }
    return true
  }
  catch { return false }
}
export function clearMemory() {
  prefs.clear()
  if (ATLAS_PANEL && window.atlasReadingStore)
    void import('./panel.ts').then(p => p.saveReading()).catch(storageError)
  if (api) {
    void host({ method: 'preferences/clear' }).catch(storageError)
  } else {
    try {
      const keys = Object.keys(localStorage).filter(k => k.startsWith('agentatlas:'))
      for (const key of keys) localStorage.removeItem(key)
    } catch { storageError() }
  }
}
