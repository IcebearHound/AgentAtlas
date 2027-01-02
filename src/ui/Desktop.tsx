import { useEffect, useState } from 'react'
import { ArrowUpRight, LoaderCircle, Monitor, PanelsTopLeft } from 'lucide-react'
import { desktop, desktopMode, extension, openCodex, panel } from './bridge.ts'
import { threadId, type DesktopStatus } from '../core/desktop.ts'
import type { Session } from '../core/types.ts'

export const canJump = (s: Session) => desktop && s.source === 'codex' && !s.archived && !!s.thread && threadId.test(s.thread)
export function CodexButton({ session, error }: { session?: Session; error: (message: string) => void }) {
  const [busy, wait] = useState(false)
  const label = session ? '在 Codex 中打开' : '启动 Codex'
  const Icon = busy ? LoaderCircle : session ? ArrowUpRight : PanelsTopLeft
  return <button className={'action codex-link' + (session ? ' jump' : '')} disabled={busy} title={label}
    aria-label={session ? label + '：' + session.title : label}
    onClick={async () => {
      wait(true)
      try { await openCodex(session?.id) }
      catch (e) { error((e as Error).message) }
      finally { wait(false) }
    }}><Icon className={busy ? 'spin' : ''}/><span>{session ? '在 Codex 中打开' : label}</span></button>
}

// Recheck when returning from another host: the opt-out lives outside webview storage.
export function useDesktop() {
  const [state, set] = useState<DesktopStatus>()
  const [busy, wait] = useState(false)
  useEffect(() => {
    if (!desktop && !extension && !panel) return
    let active = true
    const refresh = () => { if (!document.hidden) void desktopMode({ action: 'status' })
      .then(value => { if (active) set(value) }).catch(() => {}) }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => { active = false; document.removeEventListener('visibilitychange', refresh) }
  }, [])
  const run = async (input: Parameters<typeof desktopMode>[0]) => {
    wait(true)
    try {
      const status = await desktopMode(input)
      set(status)
      if (status.error) throw Error(status.error)
    } finally { wait(false) }
  }
  return { state, busy, run }
}
export type DesktopControl = ReturnType<typeof useDesktop>

export function AppButton({ control, session, error }: { control: DesktopControl; session?: Session; error: (s: string) => void }) {
  if (!control.state?.supported || !control.state.enabled || desktop) return null
  const target = session?.source === 'codex' ? session : undefined
  return <button className="action open-desktop" aria-label="打开 AgentAtlas App" disabled={control.busy}
    title={target ? '在 AgentAtlas App 中查看此会话' : '打开 AgentAtlas App'}
    onClick={() => void control.run({ action: 'open', id: target?.id, archived: target?.archived }).catch(e => error(e.message))}>
    {control.busy ? <LoaderCircle className="spin"/> : <Monitor/>}<span>打开 App</span>
  </button>
}

export function DesktopPreference({ control }: { control: DesktopControl }) {
  const [confirm, ask] = useState(false)
  const [error, fail] = useState('')
  const { state, busy, run } = control
  if (!state?.supported) return null
  const change = (enabled: boolean) => {
    fail('')
    void run({ action: 'configure', enabled }).then(() => ask(false)).catch(e => fail(e.message))
  }
  return <div>
    <label className="setting"><Monitor size={17}/><span className="grow">仅插件模式
      <small>{state.enabled ? '开启后关闭桌面应用，保留插件和本地数据。' : '桌面应用已禁用。关闭此选项可恢复使用。'}</small></span>
      <input type="checkbox" role="switch" aria-label="仅插件模式" disabled={busy}
        checked={!state.enabled} onChange={e => e.target.checked ? ask(true) : change(true)} />
    </label>
    {confirm && state.enabled && <div className="setting row">
      <span className="grow">关闭 AgentAtlas App？</span>
      <button className="btn" onClick={() => ask(false)}>取消</button>
      <button className="btn primary" disabled={busy} onClick={() => change(false)}>仅用插件</button>
    </div>}
    {error && <small role="alert">{error}</small>}
  </div>
}
