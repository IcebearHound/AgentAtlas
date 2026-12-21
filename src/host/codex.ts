import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import type { McpUiResourceMeta } from '@modelcontextprotocol/ext-apps'
import { z } from 'zod'
import { open } from 'node:fs/promises'
import { BUILD_KEY, PACKET_KEY, PANEL_TOOL, PANEL_URI, panelUri, READ_TOOL } from '../core/panel.ts'
import { PROJECT_LIMIT } from '../core/types.ts'
import { PanelReader } from './panel.ts'

declare const ATLAS_VERSION: string
declare const PANEL_HTML: string
declare const PANEL_ICON: string

const icons = [{ src: PANEL_ICON, mimeType: 'image/png', sizes: ['256x256'] }]
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const id = z.string().regex(/^[\w-]{22}$/)
const read = z.strictObject({ request: z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('current') }),
  z.strictObject({ method: z.literal('catalog'), archives: z.boolean().optional() }),
  z.strictObject({ method: z.literal('sides'), id }),
  z.strictObject({ method: z.literal('directions'), id, from: z.int().nonnegative(), until: z.int().positive() }),
  z.strictObject({ method: z.literal('segment'), id, start: z.int().nonnegative().optional(),
    end: z.int().positive().optional(), version: z.string().max(80).optional() }),
  z.strictObject({ method: z.literal('project'), ids: z.array(id).min(1).max(PROJECT_LIMIT) }),
  z.strictObject({ method: z.literal('continue'), cursor: z.uuid() }),
]) })

const entrypoints = [{ type: 'thread' }]
const currentUri = panelUri(ATLAS_VERSION)
// Installation replaces this file atomically. A live stdio process keeps
// its old bundle, so read just the build marker on occasional foreground
// requests. Never reload executable code or restart the host from here.
let installed = ATLAS_VERSION, checked = 0
async function installedVersion() {
  if (Date.now()-checked < 20000) return installed
  checked = Date.now()
  const file = await open(__filename,'r')
  try {
    const header = Buffer.alloc(72)
    await file.read(header,0,header.length,0)
    installed = /^\/\/ AgentAtlas Codex panel v(\d+\.\d+\.\d+)\r?\n/.exec(header.toString())?.[1] || ATLAS_VERSION
    return installed
  } finally { await file.close() }
}
const modes = { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' } satisfies McpUiResourceMeta
const resourceMeta = {
  ui: { ...modes, prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] }, permissions: { clipboardWrite: {} } },
  'openai/ui': modes,
}

serveStdio(() => {
  const server = new McpServer({ name: 'agentatlas', title: 'AgentAtlas', version: ATLAS_VERSION, icons })
  const reader = new PanelReader()
  // Entrypoints are invoked with {}. Do not populate the transcript with local data.
  server.registerTool(PANEL_TOOL, {
    title: 'AgentAtlas', icons, description: '查看主对话与侧聊的技术路线树，追溯最近尝试、结果、转向与最终选择。',
    inputSchema: z.strictObject({}), annotations,
    _meta: {
      ui: { resourceUri: currentUri, visibility: ['app'], entrypoints },
      'openai/ui': { entrypoints },
    },
  }, () => ({ content: [] }))
  server.registerTool(READ_TOOL, {
    title: '读取探索记录', description: '仅供 AgentAtlas 面板读取本机 Codex 记录。',
    inputSchema: read, annotations, _meta: { ui: { visibility: ['app'] } },
  }, async ({ request }, context) => {
    const thread = context.mcpReq._meta?.threadId
    try {
      const packet = await reader.handle(request, typeof thread === 'string' ? thread : undefined)
      const version = await installedVersion().catch(()=>ATLAS_VERSION)
      return { content: [], _meta: { [PACKET_KEY]: packet, [BUILD_KEY]: version } }
    } catch (e) {
      const error = e instanceof Error && !('code' in e) ? e.message : '本机记录读取失败，请刷新会话列表。'
      return { content: [], isError: true, _meta: { [PACKET_KEY]: { error } } }
    }
  })
  // Also serve the unversioned URI requested by a pre-0.0.8 tool manifest.
  for (const uri of [currentUri,PANEL_URI]) {
    registerAppResource(server, uri===currentUri?'AgentAtlas':'AgentAtlas (legacy)', uri, { _meta: resourceMeta }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: PANEL_HTML, _meta: resourceMeta }],
    }))
  }
  return server
})
