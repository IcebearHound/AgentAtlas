import { lstat } from 'node:fs/promises'
import { Library, codexHome, readPart } from './catalog.ts'
import { attachReview } from './routeReview.ts'
import { WindowReader, type Position } from '../core/segments.ts'
import { readDirectionPage } from '../core/directionFacts.ts'
import { attachedChats } from '../core/families.ts'
import { PROJECT_LIMIT, PROJECT_WINDOW, projectHandle, versionOf, type Request, type Response, type Segment } from '../core/types.ts'

/** Only accepts handles returned by the catalog. No client-supplied filesystem paths. */
export class Observer {
  library: Library
  private cache?: { key: string; reader: WindowReader; version: string }
  private home: string
  constructor(root = codexHome(), workspace?: string, trace?: string) {
    this.home = root
    this.library = new Library(root, workspace, trace)
  }

  async request(input: Request): Promise<Response> {
    switch (input?.method) {
      case 'catalog': return this.library.scan(input.archives === true)
      case 'sides': {
        const { latest } = await this.locate(input.id)
        if (latest.source !== 'codex' || latest.archived) throw Error('仅活动的本地对话可以读取侧边会话。')
        const all = await this.library.scan('refresh-active')
        const root = all.sessions.find(s => s.id === input.id)
        if (root?.thread !== latest.thread || root?.scope !== latest.scope) throw Error('对话索引已变化，请重新打开。')
        return { connected: all.connected, unavailable: all.unavailable, sessions: attachedChats(all.sessions, input.id) }
      }
      case 'directions': {
        const { latest, read } = await this.locate(input.id)
        return readDirectionPage(latest, read, input.from, input.until)
      }
      case 'segment':
        if (input.end != null && (!Number.isSafeInteger(input.end) || input.end <= 0)) throw new Error('无效的历史位置')
        if (input.start != null && (!Number.isSafeInteger(input.start) || input.start < 0 || input.end != null)) throw new Error('无效的起始位置')
        return this.segment(input.id, input.start != null ? { from: input.start } : input.end, input.version)
      case 'project': {
        if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > PROJECT_LIMIT) throw new Error('无效的项目范围')
        const scopes = new Set(input.ids.map(id => this.library.map.get(id)?.session).flatMap(s => s ? [projectHandle(s)] : []))
        if (scopes.size > 1) throw new Error('项目对照仅限同一个工作目录下的对话。')
        const pages = []
        for (const id of input.ids) {
          pages.push(await this.segment(id, undefined, undefined, PROJECT_WINDOW).catch(() => null))
        }
        return pages
      }
      default: throw new Error('不支持的请求')
    }
  }

  private async locate(id: string) {
    const item = this.library.map.get(id)
    if (!item) throw new Error('找不到会话，请刷新会话列表。')
    const { path, identity, session } = item
    const info = await lstat(path).catch(() => null)
    if (!info || !info.isFile() || [info.dev, info.ino, info.birthtimeMs].join(':') !== identity) {
      throw new Error('会话文件已移动或归档，请刷新会话列表。')
    }
    const latest = { ...session, updated: Math.floor(info.mtimeMs), size: info.size }
    return { latest, identity, read: (at: number, n: number) => readPart(path, at, n) }
  }

  private async segment(id: string, position?: Position, version?: string, budget?: number): Promise<Segment | null> {
    const { latest, identity, read } = await this.locate(id)
    const stamp = versionOf(latest)
    if (stamp === version && position == null) return null
    const key = id + ':' + identity
    const reusable = this.cache?.key === key && position == null && !budget && version === this.cache.version
    const reader = reusable ? this.cache!.reader : new WindowReader(id)
    const data = await reader.get(latest, read, position, budget)
    if (position == null && !budget) {
      await attachReview(this.home, data, read)
      this.cache = { key, reader, version: stamp }
    }
    return data
  }
}
