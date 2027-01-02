import { Decoder } from './decoder.ts'
import { documentEvents } from './documents.ts'
import { brief, type Segment, type Session, WINDOW_SIZE } from './types.ts'
import { clean } from './sanitize.ts'

export type Bytes = (offset: number, length: number) => Promise<Uint8Array>
/** A numeric end reads backward. An explicit start reads forward, including the
 * record containing that byte, even if the selected byte is part of a UTF-8 character. */
export type Position = number | { from: number }
const MAX_LINE = 3 * 1024 * 1024
export const MAX_RECORDS = 4800
const text = new TextDecoder()

async function floorRecord(read: Bytes, offset: number) {
  if (!offset || (await read(offset - 1, 1))[0] === 10) return offset
  const first = Math.max(0, offset - MAX_LINE - 1)
  const previous = await read(first, offset - first)
  const lf = previous.lastIndexOf(10)
  // No delimiter within the line budget: this record would be skipped anyway.
  return lf === -1 && first > 0 ? offset : first + lf + 1
}

function forwardEnd(bytes: Uint8Array, cursor: number, atEOF: boolean) {
  let next = cursor
  for (let count = 0; count < MAX_RECORDS && next < bytes.length; count++) {
    const lf = bytes.indexOf(10, next)
    if (lf < 0) return atEOF || next === cursor ? bytes.length : next
    next = lf + 1
  }
  return next
}

/** Keep one bounded window in memory, aligned to complete newline-delimited records. */
export class WindowReader {
  private decoder: Decoder
  private start = 0
  private consumed = 0
  private previousSize = 0
  private records = 0
  private oversized = 0
  private unterminated = false
  private sessionId: string
  constructor(id: string) { this.sessionId = id; this.decoder = new Decoder(id) }

  async get(session: Session, read: Bytes, position?: Position, budget = WINDOW_SIZE): Promise<Segment> {
    const offset = typeof position === 'object' ? position.from : undefined
    if (offset != null && (!Number.isSafeInteger(offset) || offset < 0 || offset >= session.size)) throw new Error('文件位置已失效，请回到最新片段。')
    const aligned = offset != null ? await floorRecord(read, offset) : undefined
    const limit = aligned != null ? aligned + budget : typeof position === 'number' ? position : session.size
    let end = Math.min(limit, session.size)
    const append = this.previousSize > 0 && position == null && session.size > this.previousSize &&
      !this.unterminated && end - this.start <= budget * 1.5
    const begin = append ? this.consumed : aligned ?? Math.max(0, end - budget)
    if (!append) {
      this.decoder = new Decoder(this.sessionId)
      this.oversized = 0
      this.records = 0
      this.start = begin
    }
    // Peek behind the requested boundary to avoid discarding a complete first line.
    const from = begin > 0 ? begin - 1 : 0
    let bytes = await read(from, end - from)
    if (bytes.byteLength !== end - from) throw new Error('读取期间文件发生变化，请刷新后重试。')
    let cursor = begin - from
    if (aligned != null) {
      const stop = forwardEnd(bytes, cursor, end === session.size)
      bytes = bytes.subarray(0, stop)
      end = from + stop
    }
    if (session.document && begin > 0 && end === session.size) {
      const prefix = text.decode(await read(0, 256))
      if (/^\s*(?:\[|\{\s*\n)/.test(prefix) || !bytes.includes(10))
        throw new Error('单个 JSON 快照上限为 16 MiB。请导入更小的分页结果，或使用 JSONL。')
    }
    if (session.document && !append && !begin && end === session.size) {
      const document = documentEvents(text.decode(bytes))
      if (document) {
        const encoder = new TextEncoder()
        for (const record of document) {
          if (++this.records > MAX_RECORDS) throw new Error('JSON 快照超过 4,800 条记录。请分批导入，或改用逐行事件日志。')
          const line = JSON.stringify(record)
          if (line.length > MAX_LINE / 3 && encoder.encode(line).length > MAX_LINE) this.oversized++
          else this.decoder.read(line, this.records)
        }
        cursor = bytes.length
      }
    }
    if (!append && begin > 0 && bytes[0] !== 10) {
      const i = bytes.indexOf(10, 1)
      if (i === -1 || i + 1 === bytes.length) {
        cursor = bytes.length
        this.oversized++
      } else {
        cursor = i + 1
        this.start = from + cursor
      }
    }
    // Dense CLI files can contain tens of thousands of tiny records within one byte window.
    // Cap the UI working set by record count as well, leaving every earlier record reachable.
    let scan = bytes.length - (bytes.at(-1) === 10 ? 2 : 1)
    let remaining = MAX_RECORDS - this.records
    while (aligned == null && scan >= cursor) {
      if (remaining-- <= 0) {
        if (append) {
          this.previousSize = 0
          return this.get(session, read, position, budget)
        }
        cursor = scan + 2
        this.start = from + cursor
        break
      }
      scan = bytes.lastIndexOf(10, scan) - 1
    }
    this.unterminated = false
    let partial = false
    while (cursor < bytes.length) {
      const lf = bytes.indexOf(10, cursor)
      const next = lf < 0 ? bytes.length : lf
      const line = bytes.subarray(cursor, next)
      if (line.length > MAX_LINE) {
        this.oversized++
      } else {
        const prefix = text.decode(line.subarray(0, 240))
        // Ignore large snapshots & encrypted payloads without decoding the whole record.
        if (!/^\s*\{[^{}]*"type"\s*:\s*"(world_state|compacted)"\s*,/.test(prefix)) {
          const raw = text.decode(line)
          if (lf < 0 && raw.trim()) {
            try { JSON.parse(raw); this.unterminated = true }
            catch { partial = true; break }
          }
          this.decoder.read(raw, from + cursor)
        }
      }
      this.records++
      cursor = next + 1
    }
    this.consumed = from + Math.min(cursor, bytes.length)
    this.previousSize = position == null ? session.size : 0
    const decoder = this.decoder
    const entries = decoder.entries()
    let resolved = { ...session, model: decoder.model || session.model }
    if (session.source === 'import' || session.source === 'trace') {
      const cwd = decoder.cwd || session.cwd
      const title = entries[0]?.kind === 'task' ? entries[0].title : undefined
      resolved = { ...resolved, thread: decoder.thread ?? session.thread, cwd,
        project: decoder.cwd ? clean(cwd.split(/[\\/]/).pop(), 80) || session.project : session.project,
        title: title ? brief(title, 96) : session.title }
    }
    return { session: resolved, entries, start: this.start, end, partialFrom: partial ? this.consumed : undefined,
      warnings: { invalid: decoder.invalid, oversized: this.oversized, partial } }
  }
}
