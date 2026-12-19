import type { Request, Response } from '../core/types.ts'

type Extra = { method: 'save'; name: string; content: string } | { method: 'copy'; text: string } | { method: 'pick' }
  | { method: 'preferences/read' } | { method: 'preferences/write'; key: string; value: string } | { method: 'preferences/clear' }
declare function acquireVsCodeApi(): { postMessage: (message: unknown) => void }
const api = typeof acquireVsCodeApi !== 'undefined' ? acquireVsCodeApi() : undefined
export const extension = !!api
export const standalone = !extension && location.protocol === 'file:'
const prefs = new Map<string,string>()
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
else window.addEventListener('storage', ({ key }) => {
  if (key === null || key.startsWith('agentatlas:')) changed(key?.slice('agentatlas:'.length))
})
async function host<T>(request: Request | Extra) {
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
  if (api) return host<T>(args)
  if (standalone) throw new Error('离线文件版请手动导入 JSONL。')
  const res = await fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agentatlas': 'local' }, body: JSON.stringify(args) })
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error || '请从本机启动器重新打开 AgentAtlas。')
  return json.data
}
export const pick = () => host<string | null>({ method: 'pick' })
export const caption = (name: string) => api?.postMessage({ id: ++seq, request: { method: 'caption', name } })
export async function save(name: string, content: string) {
  if (api) return host<boolean>({ method: 'save', name, content })
  const el = document.createElement('a')
  const url = URL.createObjectURL(new Blob([content], { type: name.endsWith('json') ? 'application/json' : 'text/markdown;charset=utf-8' }))
  el.href = url
  el.download = name
  el.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}
export async function copy(text: string) {
  if (api) return host<void>({ method: 'copy', text })
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  throw new Error('无法访问剪贴板，请选中文本手动复制。')
}
export function recall<T>(key: string, fallback: T): T {
  try {
    const raw = api ? prefs.get(key) : localStorage.getItem('agentatlas:' + key)
    return raw == null ? fallback : JSON.parse(raw) ?? fallback
  } catch { return fallback }
}
export function remember(key: string, value: unknown) {
  try {
    const json = JSON.stringify(value)
    if (api) {
      prefs.set(key, json)
      void host({ method: 'preferences/write', key, value: json }).catch(storageError)
    } else localStorage.setItem('agentatlas:' + key, json)
    return true
  }
  catch { return false }
}
export function clearMemory() {
  if (api) {
    prefs.clear()
    void host({ method: 'preferences/clear' }).catch(storageError)
  } else {
    const keys = Object.keys(localStorage).filter(k => k.startsWith('agentatlas:'))
    for (const key of keys) localStorage.removeItem(key)
  }
}
