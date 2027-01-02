import { execFile, spawn } from 'node:child_process'
import { lstat, mkdir, unlink, writeFile } from 'node:fs/promises'
import { join, win32 } from 'node:path'
import { promisify } from 'node:util'
import { handle, type DesktopAction, type DesktopStatus } from '../core/desktop.ts'
import { codexHome } from './catalog.ts'

// The installer, Electron and both plug-ins share one opt-out per CODEX_HOME.
// Never persist a command or accept an executable path from an app iframe.
export function disabledFile(home = codexHome()) {
  return join(home, 'agentatlas', '.desktop-disabled')
}

export async function installedApp(key = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\IcebearHound.AgentAtlas') {
  const shell = join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const { stdout } = await promisify(execFile)(shell, ['-NoProfile', '-NonInteractive', '-Command', [
    '$ErrorActionPreference="Stop"',
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    '$r=Get-ItemProperty -LiteralPath ("HKCU:\\"+$env:ATLAS_APP_KEY)',
    '$dir=$r.InstallLocation',
    'if ($r.Publisher -ne "IcebearHound" -or $r.AtlasId -notmatch "^[a-f0-9]{32}$" -or $dir -notmatch "^[a-z]:\\\\") { exit 1 }',
    'if ([IO.File]::ReadAllText((Join-Path $dir ".agentatlas-desktop")) -ne $r.AtlasId) { exit 1 }',
    '$exe=Join-Path $dir "AgentAtlas.exe"',
    'if (!(Test-Path -LiteralPath (Join-Path $dir "resources\\app.asar")) -or [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductName -ne "AgentAtlas") { exit 1 }',
    '[Console]::Write($exe)',
  ].join('; ')], { windowsHide: true, timeout: 10000, env: { ...process.env, ATLAS_APP_KEY: key } })
  if (!win32.isAbsolute(stdout) || win32.basename(stdout) !== 'AgentAtlas.exe') throw Error()
  return stdout
}

async function launch(args: string[]) {
  const exe = await installedApp()
  await new Promise<void>((resolve, reject) => {
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.NODE_OPTIONS
    const child = spawn(exe, args, { cwd: win32.dirname(exe), detached: true, stdio: 'ignore', env })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

export async function desktopAction(input: DesktopAction, home = codexHome(), start = launch): Promise<DesktopStatus> {
  const supported = process.platform === 'win32'
  const state: DesktopStatus = { supported, enabled: false }
  if (!supported) return state
  const path = disabledFile(home)
  try {
    const info = await lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e })
    state.enabled = !info
    if (input.action === 'configure') {
      if (typeof input.enabled !== 'boolean') throw Error()
      if (state.enabled !== input.enabled) {
        const dir = join(home, 'agentatlas')
        await mkdir(dir, { recursive: true })
        if (!(await lstat(dir)).isDirectory()) throw Error()
        if (info) {
          if (!info.isFile() || info.size !== 0) throw Error()
          await unlink(path)
        } else await writeFile(path, '', { flag: 'wx' })
        state.enabled = input.enabled
      }
    } else if (input.action === 'open') {
      if (!state.enabled) return { ...state, error: '仅插件模式已开启。请先在偏好设置中关闭。' }
      if (input.id != null && !handle.test(input.id)) return { ...state, error: '无效的会话。' }
      const args = ['--atlas-panel']
      if (input.id) args.push('--atlas-session=' + input.id)
      if (input.archived) args.push('--atlas-archived')
      await start(args)
    }
    return state
  } catch {
    return { ...state, error: input.action === 'open' ? '未能打开桌面应用，请用 Windows 安装器安装或修复 AgentAtlas。' : '无法访问本地应用偏好，请检查文件权限。' }
  }
}
