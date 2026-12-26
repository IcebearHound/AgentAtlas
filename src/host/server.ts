import { createServer, type ServerResponse } from 'node:http'
import { lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { Bridge } from './bridge.ts'

import { isMainThread } from 'node:worker_threads'
import { hotInstall, Updater } from './updates.ts'

declare const ATLAS_VERSION: string
declare const WEB_FILES: string[]

export function portable(file: string, workspace?: string, home?: string, trace?: string) {
  const bridge = new Bridge(workspace, home, trace, file)
  const [html, js, css, icon, weights] = WEB_FILES
  const files = new Map<string, [string, Buffer]>([
    ['/', ['text/html; charset=utf-8', Buffer.from(html)]],
    ['/app.js', ['text/javascript; charset=utf-8', Buffer.from(js)]],
    ['/app.css', ['text/css; charset=utf-8', Buffer.from(css)]],
    ['/icon.svg', ['image/svg+xml', Buffer.from(icon)]],
    ['/topics.bin', ['application/octet-stream', Buffer.from(weights, 'base64')]],
  ])
  return { instance: randomUUID(), bridge, files, version: ATLAS_VERSION, dispose: () => bridge.dispose() }
}

function options() {
  try {
    return parseArgs({ options: {
      port: { type: 'string' }, project: { type: 'string' }, session: { type: 'string' }, 'codex-home': { type: 'string' },
      trace: { type: 'string' }, demo: { type: 'boolean' }, open: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    } }).values
  } catch {
    console.error('选项或参数无效。使用 --help 查看用法。')
    process.exit(1)
  }
}
if (!isMainThread) require('./worker.ts')
else if (require.main === module) start()

function start() {
  const args = options()
  if (args.help) {
    console.log(`AgentAtlas · 本地 Codex 探索工作台
  用法：node dist/server.cjs [选项]
    --open                自动打开默认浏览器
    --project <目录>       优先打开此项目最近的主会话
    --session <会话 ID>    直接打开本机索引中的对话
    --trace <JSONL 路径>   只跟踪指定文件，不扫描 Codex
    --demo                查看示例
    --codex-home <目录>    指定 Codex 主目录
    --port <0–65535>      默认 47321；0 表示由系统分配`)
    process.exit(0)
  }
  const port = Number(args.port ?? process.env.AGENTATLAS_PORT ?? '47321')
  if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error('端口范围：0–65535'); process.exit(1) }
  const trace = args.trace
  if (trace != null && (!trace || !/\.(jsonl|ndjson)$/i.test(trace) || !lstatSync(trace, { throwIfNoEntry: false })?.isFile())) {
    console.error('请用 --trace 指定已有的 .jsonl 或 .ndjson 文件。')
    process.exit(1)
  }
  const workspace = args.project
  const params = [workspace ? resolve(workspace) : process.cwd(), args['codex-home'], trace && resolve(trace)] as const
  let active = portable(__filename, ...params)
  const updates = new Updater('portable', ATLAS_VERSION, hotInstall(__filename, 'portable', () => active,
    async (bundle: { portable: typeof portable }, file) => {
      const next = bundle.portable(file, ...params)
      try { await next.bridge.request({ method: 'catalog' }); return next }
      catch { next.dispose(); throw Error('新版监听器启动失败，已保留当前版本。') }
    }, next => { active = next }))
  const host = '127.0.0.1'
  let address = ''
  function send(res: ServerResponse, code: number, body?: unknown) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(body ?? null))
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src data:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    if (req.headers.host !== address) return send(res, 403)
    const path = req.url?.split('?')[0] || ''
    const staticFile = active.files.get(path)
    if (req.method === 'GET' && staticFile) {
      const tag = '"' + active.instance + path + '"'
      res.setHeader('Cache-Control', 'private, no-cache')
      res.setHeader('ETag', tag)
      if (req.headers['if-none-match'] === tag) {
        res.writeHead(304)
        return res.end()
      }
      res.setHeader('Content-Length', staticFile[1].length)
      res.writeHead(200, { 'Content-Type': staticFile[0] })
      return res.end(staticFile[1])
    }
    if ((path !== '/api' && path !== '/updates') || req.method !== 'POST') return send(res, 404)
    if (req.headers.origin !== 'http://' + address || req.headers['x-agentatlas'] !== 'local' ||
      req.headers['content-type'] !== 'application/json' || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
      return send(res, 403)
    }
    let raw = ''
    try {
      for await (const chunk of req) {
        if (raw.length + chunk.length > 8192) return send(res, 413)
        raw += chunk
      }
      const input = JSON.parse(raw)
      const result = path === '/updates' ? await updates.handle(input) : await active.bridge.request(input)
      send(res, 200, { data: result })
    } catch (e) { send(res, 400, { error: e instanceof SyntaxError ? '请求格式无效' : (e as Error).message }) }
  })
  server.on('listening', () => {
    const info = server.address()
    if (!info || typeof info === 'string') return
    address = host + ':' + info.port
    const session = args.session
    const url = 'http://' + address + '/' + (args.demo ? '?demo' :
      session ? '?session=' + encodeURIComponent(session) : workspace || trace ? '?preferred' : '')
    console.log(`\n  AgentAtlas   ${url}\n  只读会话 · 按 Ctrl+C 退出\n`)
    if (args.open) {
      const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
      const child = spawn(cmd, [url], { detached: true, windowsHide: true, stdio: 'ignore' })
      child.on('error', () => console.log('请手动打开上述地址'))
      child.unref()
    }
  })
  server.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code === 'EADDRINUSE' && args.port == null) { server.listen(0, host); return }
    console.error('无法启动本地应用：', e.message)
    active.dispose()
    process.exitCode = 1
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    server.close()
    active.dispose()
  })
  server.listen(port, host)
}
