import * as vscode from 'vscode'
import { randomBytes } from 'node:crypto'
import { lstat, readFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { Bridge } from './bridge.ts'
import { desktopAction } from './desktopMode.ts'
import type { Request } from '../core/types.ts'

import { Updater } from './updates.ts'

declare const ATLAS_VERSION: string
const updates = new Updater('vsix', ATLAS_VERSION, async (version, data) => {
  const confirm = await vscode.window.showInformationMessage('安装 AgentAtlas ' + version + '？', { modal: true }, '安装')
  if (!confirm) throw Error('已取消安装。')
  const dir = await mkdtemp(join(tmpdir(), 'agentatlas-vsix-'))
  try {
    const file = join(dir, 'AgentAtlas.vsix')
    await writeFile(file, data, { flag: 'wx' })
    await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

const panels = new Map<string, vscode.WebviewPanel>()
let writes: Promise<unknown> = Promise.resolve()
const prefKey = (key: string) => /^(settings|marks|sampleMarks|watch|last|terms|checks|(?:edits|notes|watch|routeReads):.{1,600})$/.test(key)

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.commands.registerCommand('agentatlas.open', () => reveal(context)))
  context.subscriptions.push(vscode.commands.registerCommand('agentatlas.openTrace', async (resource?: vscode.Uri) => {
    const file = resource ?? (await vscode.window.showOpenDialog({ canSelectMany: false, canSelectFolders: false,
      filters: { 'Codex JSONL': ['jsonl', 'ndjson'] }, openLabel: '跟踪 JSONL 会话' }))?.[0]
    if (!file) return
    if (file.scheme !== 'file' || !/\.(jsonl|ndjson)$/i.test(file.fsPath) || !(await lstat(file.fsPath).catch(() => null))?.isFile()) {
      void vscode.window.showErrorMessage('请选择本机已有的 JSONL 或 NDJSON 文件。')
      return
    }
    reveal(context, file.fsPath)
  }))
}

function reveal(context: vscode.ExtensionContext, trace?: string) {
  const key = trace || 'workspace'
  const opened = panels.get(key)
  if (opened) { opened.reveal(); return }
  const local = vscode.workspace.workspaceFolders?.find(f => f.uri.scheme === 'file')
  const bridge = new Bridge(local?.uri.fsPath, undefined, trace)
  const directory = vscode.Uri.joinPath(context.extensionUri, 'dist', 'web')
  const panel = vscode.window.createWebviewPanel('agentatlas.trace', 'AgentAtlas', vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [directory], enableCommandUris: false })
  panels.set(key, panel)
  panel.iconPath = vscode.Uri.joinPath(directory, 'icon.svg')
  const web = panel.webview
  const saved = context.globalState
  const broadcast = (key?: string, value?: string) => {
    for (const other of panels.values()) if (other !== panel) void other.webview.postMessage({ type: 'preference', key, value })
  }
  const listeners = [
    panel.onDidDispose(() => {
      panels.delete(key)
      bridge.dispose()
      for (const d of listeners) d.dispose()
    }),
    web.onDidReceiveMessage(async ({ id, request }) => {
      if (!Number.isSafeInteger(id) || !request || typeof request !== 'object') return
      try {
        let data
        switch (request.method) {
          case 'desktop':
            data = await desktopAction(request.input)
            break
          case 'topics': {
            // VS Code serializes ArrayBuffers directly; no network access in the webview.
            const bytes = await readFile(join(directory.fsPath, 'topics.bin'))
            data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
            break
          }
          case 'updates':
            data = await updates.handle(request.input)
            break
          case 'preferences/read':
            await writes.catch(() => {})
            data = Object.fromEntries(saved.keys().filter(prefKey).map(key => [key, saved.get(key)]))
            break
          case 'preferences/write':
            if (!prefKey(request.key) || typeof request.value !== 'string' || request.value.length > 4_000_000) throw new Error('标注数据超出限制。')
            writes = writes.catch(() => {}).then(() => saved.update(request.key, request.value))
            await writes
            broadcast(request.key, request.value)
            break
          case 'preferences/clear':
            writes = writes.catch(() => {}).then(() => Promise.all(saved.keys().filter(prefKey).map(k => saved.update(k, undefined))))
            await writes
            broadcast()
            break
          case 'caption':
            if (panels.get(key) === panel && typeof request.name === 'string') panel.title = 'AgentAtlas · ' + request.name.slice(0, 40)
            return
          case 'pick': {
            const chosen = await vscode.window.showOpenDialog({ canSelectMany: false, canSelectFolders: false,
              filters: { 'Codex JSONL': ['jsonl', 'ndjson', 'json'] }, openLabel: '在 AgentAtlas 中打开' })
            if (chosen?.[0] && (chosen[0].scheme !== 'file' || !/\.(jsonl|ndjson|json)$/i.test(chosen[0].fsPath))) {
              throw new Error('请选择本地 JSONL 文件。')
            }
            data = chosen?.[0] ? await bridge.attach(chosen[0].fsPath) : null
            break
          }
          case 'save': {
            if (typeof request.name !== 'string' || !/^AgentAtlas-(?:(?:directions|solutions|routes)-)?\d{4}-\d{2}-\d{2}\.(md|json)$/.test(request.name) ||
                typeof request.content !== 'string') throw new Error('导出文件名或内容无效。')
            const suffix = request.name.endsWith('md') ? 'md' : 'json'
            const target = await vscode.window.showSaveDialog({
              defaultUri: vscode.Uri.file(join(homedir(), request.name)),
              filters: { 'AgentAtlas': [suffix] }, saveLabel: '保存探索报告',
            })
            if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(request.content, 'utf8'))
            data = !!target
            break
          }
          case 'copy':
            if (typeof request.text === 'string') await vscode.env.clipboard.writeText(request.text)
            break
          default: data = await bridge.request(request as Request)
        }
        await web.postMessage({ id, data })
      } catch (err) {
        await web.postMessage({ id, error: err instanceof Error && !('code' in err) ? err.message : '操作未完成，请检查本机文件。' })
      }
    }),
  ]
  const resource = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(directory, name))
  const nonce = randomBytes(18).toString('base64')
  web.html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${web.cspSource} data:; font-src data:; style-src ${web.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="stylesheet" href="${resource('app.css')}"><title>AgentAtlas</title></head>
    <body><div id="root"></div><script nonce="${nonce}" src="${resource('app.js')}"></script></body></html>`
}
export function deactivate() { for (const panel of panels.values()) panel.dispose() }
