import { App } from '@modelcontextprotocol/ext-apps'
import { BUILD_KEY, PACKET_KEY, READ_TOOL, READING_KEY, READING_TOOL, type PanelPacket, type PanelRequest, type TopicRequest } from '../core/panel.ts'
import type { Response as AtlasResponse } from '../core/types.ts'
import { decodeBase64 } from './base64.ts'
import { DESKTOP_KEY, DESKTOP_TOOL, type DesktopAction, type DesktopStatus } from '../core/desktop.ts'

declare const ATLAS_VERSION: string

import { UPDATE_KEY, UPDATE_TOOL, type UpdateRequest, type UpdateStatus, type PagePart } from '../core/updates.ts'

declare global { interface Window { atlasConnection?: Promise<App>; atlasReadingStore?: boolean } }
export function connect() {
  if (!window.atlasConnection) {
    const app = new App({ name: 'AgentAtlas', version: ATLAS_VERSION }, {}, { autoResize: false, webMcpBridge: false })
    const theme = (value?: string) => {
      if (value !== 'light' && value !== 'dark') return
      document.documentElement.dataset.hostTheme = value
      window.dispatchEvent(new Event('atlas:theme'))
    }
    app.onhostcontextchanged = ctx => theme(ctx.theme)
    window.atlasConnection = app.connect(undefined, { timeout: 12000 }).then(() => {
      theme(app.getHostContext()?.theme)
      const caps = app.getHostCapabilities()
      document.documentElement.dataset.draftMode = caps?.experimental?.['openai/message'] && caps.message?.text ? 'draft' :
        caps?.updateModelContext?.text ? 'attach' : 'copy'
      return app
    }).catch(async () => {
      await app.close().catch(() => {})
      window.atlasConnection = undefined
      throw new Error('无法连接 Codex，请重新打开 AgentAtlas 标签页。')
    })
  }
  return window.atlasConnection
}

async function call(app: App, request: PanelRequest | TopicRequest) {
  const result = await app.callServerTool({ name: READ_TOOL, arguments: { request } }, { timeout: 25000 })
  const packet = result._meta?.[PACKET_KEY] as PanelPacket | undefined
  const build = result._meta?.[BUILD_KEY]
  if (typeof build==='string' && /^\d+\.\d+\.\d+$/.test(build) && document.documentElement.dataset.installed!==build) {
    document.documentElement.dataset.installed = build
    window.dispatchEvent(new Event('atlas:build'))
  }
  if (!packet) throw new Error('未收到面板数据，请检查 Codex 中的 agentatlas 服务是否已启用。')
  if ('error' in packet) throw new Error(packet.error)
  if (request.method === 'segment' && result._meta?.[READING_KEY] !== undefined) {
    window.atlasReadingStore = true
    window.atlasPrefs!.set('routeReads:' + request.id, JSON.stringify(result._meta[READING_KEY]))
  }
  return packet
}

export async function saveReading(id?:string, value?:unknown) {
  const request = id ? { action:'save', id, value } : { action:'clear' }
  const result = await (await connect()).callServerTool({ name:READING_TOOL, arguments:{ request } })
  if (result.isError) throw Error('未能保存阅读位置。')
}

export async function readRows(indices: number[]) {
  const response = await call(await connect(), { method: 'topicRows', version: ATLAS_VERSION, indices })
  if (!('rows' in response)) throw Error('主题模型未返回权重。')
  return decodeBase64(response.rows)
}

export async function readPanel(request: PanelRequest): Promise<AtlasResponse> {
  const app = await connect()
  let packet = await call(app, request)
  if ('data' in packet) return packet.data
  const chunks: ArrayBuffer[] = []
  for (;;) {
    if (!('gzip' in packet)) throw new Error('面板数据不完整，请重新打开记录。')
    chunks.push(decodeBase64(packet.gzip).buffer)
    if (!packet.next) break
    packet = await call(app, { method: 'continue', cursor: packet.next })
  }
  const stream = new Blob(chunks).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).json()
}

export async function panelDesktop(request: DesktopAction) {
  const app = await connect()
  const result = await app.callServerTool({ name: DESKTOP_TOOL, arguments: { request } }, { timeout: 15000 })
  const status = result._meta?.[DESKTOP_KEY] as DesktopStatus | undefined
  if (!status || result.isError) throw Error('请重启 agentatlas MCP 服务，再打开面板。')
  return status
}

export async function panelUpdate(request: UpdateRequest) {
  const app = await connect()
  const result = await app.callServerTool({ name: UPDATE_TOOL, arguments: { request } }, { timeout: 95000 })
  const status = result._meta?.[UPDATE_KEY] as UpdateStatus | PagePart | undefined
  if (!status || result.isError) throw Error('请检查 Codex 的 agentatlas 服务是否已升级。')
  return status
}

export async function download(name: string, content: string) {
  const app = await connect()
  if (!app.getHostCapabilities()?.downloadFile) return false
  const mimeType = name.endsWith('.json') ? 'application/json' : 'text/markdown'
  const result = await app.downloadFile({ contents: [
    { type: 'resource', resource: { uri: 'file:///' + name, mimeType, text: content } },
  ] })
  return !result.isError
}

// Plain ui/message sends immediately. Require the advertised draft extension;
// "new" is a separate conversation, never a side chat.
export async function draft(text: string, target: 'active' | 'side' | 'new') {
  const app = await connect()
  const caps = app.getHostCapabilities()
  const fragment = { type: 'text' as const, text, _meta: { 'openai/title': 'AgentAtlas 选段' } }
  if (caps?.experimental?.['openai/message'] && caps.message?.text) {
    const params = {
      role: 'user' as const,
      content: [target === 'side' ? { type: 'text' as const, text } : fragment],
      _meta: { 'openai/message': { target: target === 'new' ? 'new' : 'active', send: false } },
    }
    const result = await app.sendMessage(params, { timeout: 8000 })
    if (result.isError) throw new Error('面板未接受草稿')
    return true
  }
  if (target === 'active' && caps?.updateModelContext?.text) {
    // Preserve only the host's active attachments. Never replay removed ones.
    const context = app.getHostContext()?.['openai/modelContext'] as Parameters<App['updateModelContext']>[0] | undefined
    await app.updateModelContext({
      content: [...(context?.content || []), fragment], structuredContent: context?.structuredContent,
    }, { timeout: 8000 })
    return true
  }
  return false
}
