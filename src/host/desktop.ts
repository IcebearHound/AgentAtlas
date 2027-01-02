import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, protocol, screen, shell, Tray } from 'electron'
import { unwatchFile, watchFile } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { handle, threadId, type DesktopRequest } from '../core/desktop.ts'
import type { Catalog } from '../core/types.ts'
import { Bridge } from './bridge.ts'
import { disabledFile, desktopAction } from './desktopMode.ts'
import { Updater } from './updates.ts'

declare const ATLAS_VERSION: string
const checking = process.argv.includes('--atlas-check')
const base = 'agentatlas://workbench/'
const assets = new Map([
  ['index.html', 'text/html; charset=utf-8'], ['app.css', 'text/css'], ['app.js', 'text/javascript'],
  ['icon.svg', 'image/svg+xml'],
])
const web = join(__dirname, 'web')
app.setName('AgentAtlas')
app.setAppUserModelId('IcebearHound.AgentAtlas')
protocol.registerSchemesAsPrivileged([{ scheme: 'agentatlas', privileges: { standard: true, secure: true } }])

function locationFor(args: string[]) {
  const page = new URL('index.html', base)
  const id = args.find(s => s.startsWith('--atlas-session='))?.slice('--atlas-session='.length)
  if (id && handle.test(id)) {
    page.searchParams.set('session', id)
    if (args.includes('--atlas-archived')) page.searchParams.set('archives', '1')
  }
  return page.href
}

async function start() {
  if (!checking) {
    const status = await desktopAction({ action: 'status' })
    if (status.error) throw Error(status.error)
    if (!status.enabled) {
      if (process.argv.includes('--atlas-panel')) return app.quit()
      const { response } = await dialog.showMessageBox({ type: 'question', title: 'AgentAtlas',
        message: '正在使用仅插件模式', detail: '重新启用桌面应用后，也可以从插件打开工作台。',
        buttons: ['取消', '启用并打开'], defaultId: 0, cancelId: 0 })
      if (!response) return app.quit()
      if (!(await desktopAction({ action: 'configure', enabled: true })).enabled) throw Error('无法启用桌面应用。')
    }
  }

  // Only these packaged resources have URLs. Session I/O never uses HTTP or file://.
  protocol.handle('agentatlas', async request => {
    const url = new URL(request.url)
    const name = url.pathname.slice(1)
    const mime = assets.get(name)
    if (request.method !== 'GET' || url.host !== 'workbench' || !mime) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(await readFile(join(web, name))), { headers: {
      'Content-Type': mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src data:; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    } })
  })
  Menu.setApplicationMenu(null)
  const area = screen.getPrimaryDisplay().workAreaSize
  const icon = nativeImage.createFromPath(join(__dirname, 'icon.png'))
  const win = new BrowserWindow({
    title: 'AgentAtlas', icon, show: false, backgroundColor: '#f7f8fc',
    width: Math.min(area.width, 1440), height: Math.min(area.height, 940), minWidth: 720, minHeight: 520,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  })
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  contents.session.setPermissionRequestHandler((_web, _permission, callback) => callback(false))
  contents.session.setPermissionCheckHandler(() => false)
  const bridge = new Bridge(undefined, undefined, undefined, join(app.isPackaged ? process.resourcesPath : __dirname, 'worker.cjs'))
  const updates = new Updater('windows', ATLAS_VERSION, async (version, data) => {
    const { filePath } = await dialog.showSaveDialog(win, { title: '保存新版安装器', filters: [{ name: 'Windows 安装器', extensions: ['exe'] }],
      defaultPath: join(app.getPath('downloads'), 'AgentAtlas-' + version + '-Setup-x64.exe') })
    if (!filePath) throw Error('已取消保存。')
    if (!/\.exe$/i.test(filePath)) throw Error('请将安装器保存为 .exe 文件。')
    await writeFile(filePath, data)
    shell.showItemInFolder(filePath)
  })
  let catalogReady = false
  let archives = false
  async function dispatch(input: DesktopRequest) {
    switch (input.method) {
      case 'catalog': {
        const result = await bridge.request(input)
        catalogReady = true
        archives = input.archives === true
        return result
      }
      case 'sides': case 'directions': case 'segment': case 'project': return bridge.request(input)
      case 'topics': return new Uint8Array(await readFile(join(web, 'topics.bin'))).buffer
      case 'updates': return checking ? undefined : updates.handle(input.input)
      case 'desktop':
        if (input.input.action === 'open') throw Error('不支持的操作。')
        return desktopAction(input.input)
      case 'caption':
        win.setTitle('AgentAtlas · ' + input.name.slice(0, 60))
        if (checking) app.exit(catalogReady && !icon.isEmpty() ? 81 : 1)
        return
      case 'copy':
        if (typeof input.text === 'string') clipboard.writeText(input.text)
        return
      case 'pick': {
        const { filePaths } = await dialog.showOpenDialog(win, { title: '导入会话记录', properties: ['openFile'],
          filters: [{ name: 'Codex 记录', extensions: ['jsonl', 'ndjson', 'json'] }] })
        if (!filePaths[0]) return null
        if (!/\.(jsonl|ndjson|json)$/i.test(filePaths[0])) throw Error('请选择 JSONL、NDJSON 或 JSON 文件。')
        return bridge.attach(filePaths[0])
      }
      case 'save': {
        if (!/^AgentAtlas-(?:[a-z]+-)?\d{4}-\d\d-\d\d\.(md|json)$/.test(input.name) || typeof input.content !== 'string')
          throw Error('导出文件名或内容无效。')
        const ext = input.name.endsWith('.md') ? 'md' : 'json'
        const { filePath } = await dialog.showSaveDialog(win, { title: '保存探索报告', defaultPath: join(app.getPath('documents'), input.name),
          filters: [{ name: ext === 'md' ? 'Markdown' : 'JSON', extensions: [ext] }] })
        if (!filePath) return false
        await writeFile(filePath, input.content, 'utf8')
        return true
      }
      case 'codex': {
        let url = 'codex://launch'
        if (input.id !== undefined) {
          const { sessions } = await bridge.request({ method: 'catalog', archives }) as Catalog
          const s = sessions.find(item => item.id === input.id && !item.archived)
          if (!s?.thread || !threadId.test(s.thread) || sessions.filter(item => !item.archived && item.thread === s.thread).length !== 1)
            throw Error('未找到唯一的活动对话，请刷新会话列表。')
          url = 'codex://threads/' + s.thread
        }
        await shell.openExternal(url).catch(() => { throw Error('请安装 Codex 桌面版并启用 codex: 链接。') })
        return
      }
      default: throw Error('不支持的请求。')
    }
  }

  let page = locationFor(process.argv)
  ipcMain.handle('atlas:request', async (event, input) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame || event.senderFrame.url !== page)
      return { error: '无效的工作台来源。' }
    try { return { data: await dispatch(input) } }
    catch (e) { return { error: e instanceof Error && !('code' in e) ? e.message : '操作失败，请检查本机文件和权限。' } }
  })
  const show = () => {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  if (!checking) {
    const tray = new Tray(icon.resize({ width: 32, height: 32 }))
    tray.setToolTip('AgentAtlas')
    tray.on('double-click', show)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开 AgentAtlas', click: show }, { label: '隐藏到托盘', click: () => win.hide() },
      { type: 'separator' }, { label: '退出 AgentAtlas', role: 'quit' },
    ]))
    watchFile(disabledFile(), { interval: 1500 }, info => { if (info.nlink) app.quit() })
    win.on('closed', () => { tray.destroy(); unwatchFile(disabledFile()) })
    app.on('second-instance', (_event, args) => {
      const next = locationFor(args)
      if (next.includes('?session=')) void win.loadURL(page = next)
      show()
    })
  }
  win.on('closed', () => { bridge.dispose(); app.quit() })
  await win.loadURL(page)
  if (!checking) show()
}

if (!checking && !app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(start).catch(error => {
  if (!checking) dialog.showErrorBox('AgentAtlas 无法启动', error.message)
  app.exit(1)
})
