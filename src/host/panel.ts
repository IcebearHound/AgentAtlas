import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { EMPTY_CATALOG, type Catalog, type Response } from '../core/types.ts'
import type { PanelPacket, PanelRequest } from '../core/panel.ts'
import { Observer } from './service.ts'

export function inThread(catalog: Catalog, thread: string | undefined, currentOnly: boolean): Catalog {
  const matches = thread ? catalog.sessions.filter(s => s.thread === thread && !s.archived) : []
  const selected = matches.length === 1 ? matches[0] : undefined
  return {
    ...catalog, preferred: selected?.id,
    threadState: !thread ? 'unlinked' : selected ? 'matched' : matches.length ? 'ambiguous' : 'pending',
    sessions: currentOnly ? (selected ? [selected] : []) : catalog.sessions,
  }
}

// Keep large evidence windows below the transport's single-message limit.
// Only the calling conversation can resume its short-lived transfer.
const PART = 512 * 1024
const LIFETIME = 60_000
const compress = promisify(gzip)
export class PanelReader {
  private observer: Observer
  private pending = new Map<string, { rest: string; thread?: string; expires: number }>()
  constructor(home?: string) { this.observer = new Observer(home) }

  async handle(input: PanelRequest, thread?: string): Promise<PanelPacket> {
    for (const [id, value] of this.pending) if (value.expires < Date.now()) this.pending.delete(id)
    if (input.method === 'continue') {
      const p = this.pending.get(input.cursor)
      if (!p || thread !== p.thread) throw new Error('传输已失效，请重新打开记录。')
      this.pending.delete(input.cursor)
      return this.part(p.rest, thread)
    }
    let data: Response
    if (input.method === 'current' || input.method === 'catalog') {
      const all = input.method === 'current' && !thread ? EMPTY_CATALOG :
        await this.observer.library.scan(input.method === 'catalog' && input.archives === true)
      data = inThread(all, thread, input.method === 'current')
    } else {
      data = await this.observer.request(input)
    }
    const json = JSON.stringify(data)
    if (json.length < 64 * 1024) return { data }
    // Keep the stdio event loop available for other requests during compression.
    const compressed = await compress(json, { level: 3 })
    return this.part(compressed.toString('base64'), thread)
  }

  private part(value: string, thread?: string): PanelPacket {
    if (value.length <= PART) return { gzip: value }
    if (this.pending.size >= 4) this.pending.delete(this.pending.keys().next().value!)
    const next = randomUUID()
    this.pending.set(next, { rest: value.slice(PART), thread, expires: Date.now() + LIFETIME })
    return { gzip: value.slice(0, PART), next }
  }
}
