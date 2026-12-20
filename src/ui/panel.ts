import { App } from '@modelcontextprotocol/ext-apps'
import { PACKET_KEY, READ_TOOL, type PanelPacket, type PanelRequest } from '../core/panel.ts'
import type { Response as AtlasResponse } from '../core/types.ts'

declare const ATLAS_VERSION: string

let connection: Promise<App> | undefined
function connect() {
  if (!connection) {
    const app = new App({ name: 'AgentAtlas', version: ATLAS_VERSION }, {}, { autoResize: false, webMcpBridge: false })
    const theme = (value?: string) => {
      if (value !== 'light' && value !== 'dark') return
      document.documentElement.dataset.hostTheme = value
      window.dispatchEvent(new Event('atlas:theme'))
    }
    app.onhostcontextchanged = ctx => theme(ctx.theme)
    connection = app.connect(undefined, { timeout: 12000 }).then(() => {
      theme(app.getHostContext()?.theme)
      return app
    }).catch(async () => {
      await app.close().catch(() => {})
      connection = undefined
      throw new Error('无法连接 Codex，请重新打开 AgentAtlas 标签页。')
    })
  }
  return connection
}

async function call(app: App, request: PanelRequest) {
  const result = await app.callServerTool({ name: READ_TOOL, arguments: { request } }, { timeout: 25000 })
  const packet = result._meta?.[PACKET_KEY] as PanelPacket | undefined
  if (!packet) throw new Error('未收到面板数据，请检查 Codex 中的 agentatlas 服务是否已启用。')
  if ('error' in packet) throw new Error(packet.error)
  return packet
}

export async function readPanel(request: PanelRequest): Promise<AtlasResponse> {
  const app = await connect()
  let packet = await call(app, request)
  if ('data' in packet) return packet.data
  const chunks: ArrayBuffer[] = []
  for (;;) {
    if (!('gzip' in packet)) throw new Error('面板数据不完整，请重新打开记录。')
    chunks.push(Uint8Array.from(atob(packet.gzip), c => c.charCodeAt(0)).buffer)
    if (!packet.next) break
    packet = await call(app, { method: 'continue', cursor: packet.next })
  }
  const stream = new Blob(chunks).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).json()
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
