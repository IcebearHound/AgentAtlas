import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Compass, Download, Map, Palette, RefreshCw, Settings2, ShieldCheck, Trash2 } from 'lucide-react'
import { interval, newer, type UpdateRequest, type UpdateStatus } from '../core/updates.ts'
import { clearMemory, desktop, extension, panel, standalone, updateHost } from './bridge.ts'
import { DesktopPreference, type DesktopControl } from './Desktop.tsx'
import { activatePage, type Resume } from './hot.ts'
import { ConfirmRemoval, Dialog, Disclosure } from './shared.tsx'

declare const ATLAS_VERSION: string
export type Settings = { theme: 'light' | 'dark' | 'system'; mini: boolean; auto?: boolean }

export function useUpdates(settings: Settings, resume: Resume) {
  const [state, set] = useState<UpdateStatus>({ running: ATLAS_VERSION, enabled: true })
  const [action, wait] = useState<UpdateRequest['action']>()
  const [installed, finish] = useState(false)
  const working = useRef(false)
  const enabled = panel ? state.enabled : settings.auto !== false
  const pending = newer(state.running, ATLAS_VERSION) ? state.running :
    state.latest && newer(state.latest, ATLAS_VERSION) ? state.latest : undefined
  const run = async (request: UpdateRequest) => {
    if (working.current || standalone) return
    working.current = true
    const applying = request.action === 'apply'
    wait(request.action)
    try {
      const result = await updateHost(request)
      if (!('running' in result)) throw Error('请重新打开 AgentAtlas。')
      set(result)
      if (applying && !result.error) {
        if (extension || desktop) finish(true)
        else await activatePage(result.running, resume)
      }
    } catch (e) {
      set(old => ({ ...old, error: e instanceof Error ? e.message : '更新服务暂不可用，请稍后重试。' }))
    } finally { working.current = false; wait(undefined) }
  }
  useEffect(() => {
    if (standalone || !enabled) return
    const check = () => { if (!document.hidden) void run({ action: 'auto' }) }
    const first = window.setTimeout(check, 3000)
    const timer = window.setInterval(check, interval + 5000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(first); clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [enabled])
  return { state, action, run, installed, enabled, pending }
}

type Props = {
  control: DesktopControl
  close: () => void; settings: Settings; change: (s: Settings) => void; connected: boolean
  trace: boolean; count: number; reset: () => void; guide: () => void; updates: ReturnType<typeof useUpdates>; showUpdates: boolean
}
export function Preferences({ control, close, settings, change, connected, trace, count, reset, guide, updates, showUpdates }: Props) {
  const { state, action, run, installed, enabled, pending } = updates
  const [section, expand] = useState<'updates' | 'data' | 'confirm' | undefined>(showUpdates || pending || installed ? 'updates' : undefined)
  const applying = action === 'apply'
  const busy = applying ? (desktop ? '正在下载并校验安装器…' : '正在校验并更新…') : action === 'configure' ? '正在保存…' : action === 'status' ? '正在读取…' : action ? '正在检查…' : ''
  useEffect(() => { if (panel) void run({ action: 'status' }) }, [])
  if (section === 'confirm') return <ConfirmRemoval title="清除本地标注并重置偏好？" action="确认清除"
    cancel={() => expand('data')} confirm={() => { clearMemory(); reset(); close() }}>
    将重置偏好，并清除这里所有项目的路线已读记录、自评、笔记、术语和关系标注。此操作无法撤销。会话和复盘文件会保留。
  </ConfirmRemoval>
  const status = busy || (installed ? (desktop ? '已保存，请退出应用后运行安装器。' : '安装完成，请按 VS Code 提示重载窗口。') :
    state.error ? (pending ? 'v' + pending + ' · ' : '') + state.error :
    pending ? (pending === state.running ? '新版已就绪' : '发现正式版') + ' v' + pending :
    state.checked ? '已是最新版本 · ' + new Date(state.checked).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' 检查' :
    'GitHub Releases · 正式版')
  const source = panel ? 'Codex 对话面板' : standalone ? '仅此浏览器' : trace ? '独立事件流' : connected ? count + ' 个本地会话' : '未连接本地会话'
  const summary = busy || (installed ? (desktop ? '安装器已保存' : '等待重载') : state.error ? '更新遇到问题' : pending ? '新版 v' + pending : !enabled ? '仅手动检查' : '')
  return <Dialog title="偏好设置" icon={Settings2} close={applying ? () => {} : close} className="preferences">
    <fieldset disabled={applying}>
      <label className="setting"><Palette size={17}/><span className="grow">界面主题</span>
        <select aria-label="界面主题" value={settings.theme} onChange={e => change({ ...settings, theme: e.target.value as Settings['theme'] })}>
          <option value="light">浅色</option><option value="dark">深色</option><option value="system">{panel ? '跟随 Codex' : '跟随系统'}</option>
        </select>
      </label>
      <label className="setting"><Map size={17}/><span className="grow">画布小地图<small>在宽屏执行树上显示位置概览</small></span>
        <input type="checkbox" role="switch" aria-label="画布小地图" checked={settings.mini} onChange={e => change({ ...settings, mini: e.target.checked })} />
      </label>
      <DesktopPreference control={control}/>
      <button className="setting tour-link" onClick={guide}><Compass size={17}/>使用导览<kbd aria-hidden="true">F1</kbd><ChevronRight size={16}/></button>
      {!standalone && <Disclosure title="版本与更新" icon={RefreshCw} open={section === 'updates'}
        toggle={() => expand(section === 'updates' ? undefined : 'updates')}
        summary={<>AgentAtlas {ATLAS_VERSION}{section !== 'updates' && summary &&
          <span role="status" className={state.error && !busy ? 'update-error' : 'update-info'}>{summary}</span>}</>}>
        <div className="setting-details">
          <div className="release-status">
            <small role="status" className={state.error && !busy ? 'update-error' : ''}>{status}</small>
            {!installed && (pending ?
              <button disabled={!!busy} className="btn primary" onClick={() => run({ action: 'apply', version: pending })}>
                <Download/>{desktop ? '下载安装器' : extension ? '安装新版' : pending === state.running ? '切换新版' : '原地更新'}</button> :
              <button disabled={!!busy} className="btn" onClick={() => run({ action: 'check' })}><RefreshCw className={busy ? 'spin' : ''}/>检查更新</button>)}
          </div>
          {pending && state.error && !busy && <button className="text-button" onClick={() => run({ action: 'check' })}>重新检查更新</button>}
          <label className="setting"><span className="grow">自动检查更新<small>启动后及每 6 小时检查一次，确认后才下载。</small></span>
            <input type="checkbox" role="switch" aria-label="自动检查更新" disabled={!!busy} checked={enabled}
              onChange={e => panel ? run({ action: 'configure', enabled: e.target.checked }) : change({ ...settings, auto: e.target.checked })}/>
          </label>
        </div>
      </Disclosure>}
      <Disclosure title="本地数据" icon={ShieldCheck} summary={source} open={section === 'data'} toggle={() => expand(section === 'data' ? undefined : 'data')}>
        <div className="setting-details">
          <p>{panel ? '按对话 ID 匹配本机记录。检查更新不会上传会话。' : standalone ? '导入的记录只在浏览器内解析。' : trace ?
            '只跟踪指定的 JSONL 文件，不扫描会话目录。' : '只读加载本机记录，不上传会话。'}偏好和标注保存在本机。</p>
          <button data-initial className="text-button clear-data" onClick={() => expand('confirm')}><Trash2 size={14}/>清除本地标注</button>
        </div>
      </Disclosure>
    </fieldset>
    {standalone && <small className="offline-version">AgentAtlas {ATLAS_VERSION} · 离线文件版 · 不联网检查更新</small>}
  </Dialog>
}

const steps = [
  ['选择一条对话', panel ? '看到绿色「本对话」，就已匹配当前对话。点左上角标题切换会话，点定位图标回来。' :
    '点左上角的会话名打开示例，或把 JSONL 拖进工作台。下面用一次缓存故障演示怎样读图。'],
  ['沿着路线找转折', '在路线树里点方案，看为什么尝试、遇到了什么问题。这个示例中，复用向量 ID 后，查询读到了旧快照里的 187，而不是预期的 204。'],
  ['点开依据，核对结果', '点路线中的依据跳到执行树，核对命令、补丁和复测。把快照 ID 加入缓存键后，三项检查都通过了。'],
  ['把复盘带走', '在知识边界看还有什么没验证。用 Ctrl + K 查找关键字，再点右上角「导出」保存复盘。分享前记得检查项目和代码内容。'],
]
export function Guide({ close, sample }: { close: () => void; sample: () => void }) {
  const [i, go] = useState(0)
  const last = i === steps.length - 1
  return <Dialog title="使用导览" icon={Compass} close={close} className="atlas-guide" footer={<>
    <button className="text-button" onClick={close}>{last ? '完成' : '跳过'}</button>
    <button className="btn" disabled={!i} onClick={() => go(i-1)}><ChevronLeft/>上一步</button>
    <button className="btn primary" onClick={() => last ? sample() : go(i+1)}>{last ? '打开示例会话' : '下一步'}<ArrowRight/></button>
  </>}>
    <div className="tour-visual" aria-hidden="true">
      <svg viewBox="0 0 300 150" fill="none">
        <path d="M47 36V112Q47 124 59 124H78M47 67Q47 79 59 79H78" stroke="var(--lavender)" strokeWidth="2"/>
        {['缓存可见性','复用向量 ID','按快照隔离缓存'].map((title,j) => {
          const x = j ? 70 : 16, y = 12 + 45*j
          const tone = ['var(--primary)','var(--red)','var(--green)'][j]
          return <g key={title} transform={'translate('+x+' '+y+')'} opacity={i===j || last ? 1 : .72}>
            <rect width="210" height="36" rx="9" fill="var(--paper)" stroke={i===j ? tone : 'var(--line)'} strokeWidth="1.5"/>
            <circle cx="16" cy="18" r="4" fill={tone}/><text x="28" y="23" fill="var(--ink)">{title}</text>
            <text x="195" y="23" textAnchor="end" fill={tone}>{['示例','失败','通过'][j]}</text>
          </g>
        })}
      </svg>
    </div>
    <div className="tour-progress" aria-label={'第 ' + (i+1) + ' 步，共 4 步'}>{steps.map(([title], n) =>
      <button key={title} aria-current={n===i ? 'step' : undefined} aria-label={title} onClick={() => go(n)}/>)}</div>
    <section aria-live="polite"><h2>{steps[i][0]}{last && <Check size={18}/>}</h2><p>{steps[i][1]}</p></section>
  </Dialog>
}
