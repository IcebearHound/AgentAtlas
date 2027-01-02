import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import type { McpUiResourceMeta } from '@modelcontextprotocol/ext-apps'
import { z } from 'zod'
import { join, dirname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { UPDATE_KEY, UPDATE_TOOL, stable } from '../core/updates.ts'
import { Updater, installedVersion, hotInstall } from './updates.ts'
import { BUILD_KEY, PACKET_KEY, PANEL_TOOL, PANEL_URI, panelUri, READ_TOOL, READING_KEY, READING_TOOL, ROW_LIMIT } from '../core/panel.ts'
import { ROW_BYTES } from '../core/topicEncoder.ts'
import { PROJECT_LIMIT } from '../core/types.ts'
import { PanelReader } from './panel.ts'
import { readingRequest, RouteReadStore } from './routeReads.ts'
import { DESKTOP_KEY, DESKTOP_TOOL, handle } from '../core/desktop.ts'
import { desktopAction } from './desktopMode.ts'

declare const ATLAS_VERSION: string
declare const PANEL_HTML: string
declare const PANEL_ICON: string
declare const PANEL_TOPICS: string

const icons = [{ src: PANEL_ICON, mimeType: 'image/png', sizes: ['256x256'] }]
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const id = z.string().regex(/^[\w-]{22}$/)
const read = z.strictObject({ request: z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('current') }),
  z.strictObject({ method: z.literal('topicRows'), version: z.string().regex(stable),
    indices: z.array(z.int().nonnegative()).min(1).max(ROW_LIMIT) }),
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
// Older hot-update hosts call codexPanel() with no argument and cannot
// dispatch topicRows. Give those hosts the original self-contained page.
export function codexPanel(onDemand = false) {
  // esbuild replaces each occurrence with the full model; embed it only once.
  const topicData = PANEL_TOPICS
  const model = Buffer.from(topicData, 'base64')
  const start = 8 + model.readUInt32LE(4)
  const count = (model.length - start) / ROW_BYTES
  if (!Number.isInteger(count) || count < 1) throw Error('主题模型格式错误。')
  const html = PANEL_HTML.replace('__ATLAS_TOPIC_DATA__', onDemand ?
    'vocab.gz:' + gzipSync(model.subarray(0, start)).toString('base64') : topicData)
  let encoded: string | undefined
  return {
    reader: new PanelReader(), html, version: ATLAS_VERSION,
    topicRows(version: string, indices: number[]) {
      if (version !== ATLAS_VERSION || indices.some(i => i >= count)) throw Error('请重新打开面板以加载匹配的主题模型。')
      const rows = Buffer.alloc(indices.length * ROW_BYTES)
      indices.forEach((i,k) => model.copy(rows, k * ROW_BYTES, start + i * ROW_BYTES, start + (i+1) * ROW_BYTES))
      return { rows: rows.toString('base64') }
    },
    page(part: number) {
      encoded ??= gzipSync(html, { level: 2 }).toString('base64')
      const size = 512 * 1024
      return { chunk: encoded.slice(part * size, (part + 1) * size), more: (part + 1) * size < encoded.length }
    },
  }
}

const modes = { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' } satisfies McpUiResourceMeta
const resourceMeta = {
  ui: { ...modes, prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] }, permissions: { clipboardWrite: {} } },
  'openai/ui': modes,
}

if (require.main === module) serveStdio(() => {
  const server = new McpServer({ name: 'agentatlas', title: 'AgentAtlas', version: ATLAS_VERSION, icons })
  let active = codexPanel(true)
  const reading = new RouteReadStore()
  let installed = ATLAS_VERSION, checked = 0
  const updates = new Updater('codex', ATLAS_VERSION, hotInstall(__filename, 'codex', () => active,
    async (bundle: { codexPanel: typeof codexPanel }) => {
      const next = bundle.codexPanel(true)
      if (!next.html.includes('<title>AgentAtlas</title>') || !next.page(0).chunk) throw Error('新版面板资源不完整。')
      return next
    }, next => { active = next; installed = next.version }), join(dirname(__filename), '.updates-disabled'))
  server.registerTool(DESKTOP_TOOL, {
    title: 'AgentAtlas 桌面应用', description: '仅供面板打开 Windows 工作台或切换仅插件模式。',
    annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: false },
    _meta: { ui: { visibility: ['app'] } },
    inputSchema: z.strictObject({ request: z.discriminatedUnion('action', [
      z.strictObject({ action: z.literal('status') }),
      z.strictObject({ action: z.literal('configure'), enabled: z.boolean() }),
      z.strictObject({ action: z.literal('open'), id: z.string().regex(handle).optional(), archived: z.boolean().optional() }),
    ]) }),
  }, async ({ request }) => ({ content: [], _meta: { [DESKTOP_KEY]: await desktopAction(request) } }))
  server.registerTool(UPDATE_TOOL, {
    title: 'AgentAtlas 版本更新', description: '仅供面板检查 GitHub 正式版、管理自动检查和应用用户确认的更新。',
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
    _meta: { ui: { visibility: ['app'] } },
    inputSchema: z.strictObject({ request: z.discriminatedUnion('action', [
      z.strictObject({ action: z.enum(['status', 'check', 'auto']) }),
      z.strictObject({ action: z.literal('configure'), enabled: z.boolean() }),
      z.strictObject({ action: z.literal('apply'), version: z.string().regex(stable) }),
      z.strictObject({ action: z.literal('page'), version: z.string().regex(stable), part: z.int().min(0).max(99) }),
    ]) }),
  }, async ({ request }) => {
    const result = request.action === 'page' ?
      request.version === active.version ? active.page(request.part) : { error: '面板版本已变化，请重试。' } :
      await updates.handle(request)
    return { content: [], _meta: { [UPDATE_KEY]: result } }
  })
  // Entrypoints are invoked with {}. Do not populate the transcript with local data.
  server.registerTool(PANEL_TOOL, {
    title: 'AgentAtlas', icons, description: '查看主对话与侧聊的技术路线树，追溯最近尝试、结果、转向与最终选择。',
    inputSchema: z.strictObject({}), annotations,
    _meta: {
      ui: { resourceUri: currentUri, visibility: ['app'], entrypoints },
      'openai/ui': { entrypoints },
    },
  }, () => ({ content: [] }))
  server.registerTool(READING_TOOL, {
    title: '路线阅读位置', description: '仅供面板在本机保存或清除路线已读位置。',
    annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: z.strictObject({ request:readingRequest }), _meta: { ui: { visibility: ['app'] } },
  }, async ({ request }) => {
    try {
      await reading.update(request)
      return { content: [] }
    } catch { return { content: [], isError: true } }
  })
  server.registerTool(READ_TOOL, {
    title: '读取探索记录', description: '仅供 AgentAtlas 面板读取本机 Codex 记录。',
    inputSchema: read, annotations, _meta: { ui: { visibility: ['app'] } },
  }, async ({ request }, context) => {
    const thread = context.mcpReq._meta?.threadId
    try {
      const packet = request.method === 'topicRows' ? active.topicRows(request.version,request.indices) :
        await active.reader.handle(request, typeof thread === 'string' ? thread : undefined)
      if (Date.now() - checked > 20000) {
        checked = Date.now()
        installed = await installedVersion(__filename, 'codex').catch(() => active.version)
      }
      const opening = request.method === 'segment' && !request.version && request.start == null && request.end == null
      const reads = opening ? await reading.get(request.id).catch(() => undefined) : undefined
      return { content: [], _meta: { [PACKET_KEY]: packet, [BUILD_KEY]: installed, [READING_KEY]: reads } }
    } catch (e) {
      const error = e instanceof Error && !('code' in e) ? e.message : '本机记录读取失败，请刷新会话列表。'
      return { content: [], isError: true, _meta: { [PACKET_KEY]: { error } } }
    }
  })
  // Also serve the unversioned URI requested by a pre-0.0.8 tool manifest.
  for (const uri of [currentUri,PANEL_URI]) {
    registerAppResource(server, uri===currentUri?'AgentAtlas':'AgentAtlas (legacy)', uri, { _meta: resourceMeta }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: active.html, _meta: resourceMeta }],
    }))
  }
  return server
})
