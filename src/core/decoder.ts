import { array, change, command, compact, content, millis, number, obj, parseObject, plan, str, tool, type Fragment, type Obj } from './actions.ts'
import { clean, diagnostic, headline, userText } from './sanitize.ts'
import { brief, type Entry, type Origin, type Result } from './types.ts'

type Lane = 'item' | 'legacy' | 'response'
const countImages = (parts: unknown) => array(parts).filter(c => ['inputimage','image','localimage'].includes(compact(obj(c).type))).length
type Stored = { entry: Entry; lane: Lane; completedAt: number }
const date = (v: unknown) => {
  const t = typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : Date.parse(str(v))
  return Number.isFinite(t) && t >= 0 && t < 8.64e15 ? t : undefined
}
function status(v: unknown, fallback: Result): Result {
  switch (compact(v)) {
    case 'success': case 'completed': case 'succeeded': return 'ok'
    case 'error': case 'failed': case 'failure': return 'error'
    case 'cancelled': case 'canceled': case 'aborted': case 'interrupted': case 'declined': case 'skipped': case 'incomplete': return 'stopped'
    case 'pending': case 'inprogress': case 'running': case 'started': return 'pending'
    default: return fallback
  }
}
function message(role: string, text: string, phase: unknown, media = 0): Fragment | undefined {
  if (role !== 'user' && role !== 'assistant') return
  const images = role === 'user' ? Math.max(media, text.match(/<image\s+name=/gi)?.length || 0) : 0
  const body = role === 'user' ? userText(text) || (images ? '附图' : '') : clean(text, 5000)
  if (!body || role === 'assistant' && /^::browser-complete\{[^\n]*\}$/.test(body)) return
  const kind = role === 'user' ? 'task' : compact(phase) === 'finalanswer' ? 'summary' : 'note'
  return { kind, title: headline(body) || '消息', text: body, result: 'observed', images: images || undefined,
    choice: role === 'user' && text.trim().startsWith('<send_user_message_question_reply>') || undefined }
}
function decodeItem(item: Obj): Fragment | undefined {
  const kind = compact(item.type)
  const text = () => str(item.text) || content(item.content)
  switch (kind) {
    case 'usermessage': return message('user', text(), item.phase, countImages(item.content))
    case 'agentmessage': return message('assistant', text(), item.phase)
    case 'commandexecution': return command(item.command, number(item.exitCode ?? item.exit_code), item.aggregatedOutput ?? item.aggregated_output, item.cwd)
    case 'filechange': return { ...change(item.changes), output: clean(item.stderr || item.stdout) }
    case 'websearch': return { kind: 'search', title: brief('检索 ' + (clean(item.query ?? obj(item.action).query) || '外部资料'), 80) }
    case 'extension':
      if (compact(item.kind) === 'websearch') return decodeItem({ ...item, type: 'webSearch' })
      return
    case 'imageview': return tool('view_image', item)
    case 'plan': case 'todolist': return plan(item.items, text())
    case 'dynamictoolcall': case 'mcptoolcall': case 'collabtoolcall': case 'collabagenttoolcall': {
      const name = str(item.tool ?? item.name)
      const args = typeof item.arguments === 'string' ? parseObject(item.arguments) : obj(item.arguments)
      const part = tool(name || '工具', args)
      const output = clean(obj(item.error).message || content(obj(item.result).content ?? item.contentItems))
      return { ...part, output, result: item.success === false || item.error ? 'error' : undefined }
    }
    case 'error': return { kind: 'tool', title: '执行异常', output: clean(item.message), result: 'error' }
    default: return // Includes all reasoning, context, images and unrecognized extensions.
  }
}
function unpack(value: unknown) {
  const raw = content(value)
  const json = typeof value === 'object' && !Array.isArray(value) ? obj(value)
    : raw.startsWith('{') && raw.length < 1_000_000 ? parseObject(raw) : {}
  const meta = obj(json.metadata)
  const exit = number(meta.exit_code ?? json.exit_code) ?? numberOrAbsent(raw.match(/^(?:Process exited with code|Exit code:)\s*(-?\d+)/im)?.[1])
  const duration = number(meta.duration_seconds ?? json.wall_time_seconds)
  const out = str(json.output) || (typeof value === 'object' ? str(obj(value).output) : '') || raw
  const visible = diagnostic(out.replace(/^(?:Chunk ID:.*\n)?(?:Wall time:.*\n)?(?:Process exited with code.*\n)?(?:Original token count:.*\n)?Output:\s*/i, ''))
  return { ...visible, exit, duration: duration != null ? duration * 1000 : undefined, success: json.success }
}
const numberOrAbsent = (n?: string) => n == null ? undefined : number(Number(n))

/** One instance per bounded byte window. It can consume a live append without rescanning that window. */
export class Decoder {
  invalid = 0
  model?: string
  thread?: string
  cwd?: string
  private events: Stored[] = []
  private paired = new Map<string, Stored>()
  private recent = new Map<string, Stored[]>()
  private turn?: string
  private time?: number
  private start?: number
  private offset = 0
  private origin: Origin = 'rollout'
  private tokens = 0
  private usageRecords = false
  private lastReported?: number
  private sessionId: string
  constructor(sessionId: string) { this.sessionId = sessionId }

  read(line: string, offset: number) {
    if (!line.trim()) return
    try {
      const row = obj(JSON.parse(line))
      this.time = date(row.timestamp)
      this.start = undefined
      this.offset = offset
      this.origin = row.method ? 'app-server' : str(row.type).includes('.') || row.item ? 'exec' : 'rollout'
      const p = row.method ? obj(row.params) : row.payload ? obj(row.payload) : row
      const tag = compact(row.method || row.type)
      const key = tag === 'eventmsg' ? compact(p.type) : tag
      if (p.turnId || p.turn_id) this.turn = clean(p.turnId || p.turn_id, 100) || this.turn
      if (key === 'sessionmeta') {
        this.thread = clean(p.id || p.session_id, 100)
        this.cwd = clean(p.cwd, 512)
        return
      }
      if (key === 'threadstarted') {
        this.thread = clean(p.thread_id || obj(p.thread).id, 100)
        return
      }
      if (key === 'turncontext' || key === 'taskstarted' || key === 'turnstarted') {
        this.turn = clean(p.turn_id || p.turnId || obj(p.turn).id, 100) || String(offset)
        this.model = clean(p.model, 80) || this.model
        return
      }
      if (key === 'tokenusagerecord') {
        this.tokens += number(obj(p.usage).total_tokens) ?? 0
        this.usageRecords = true
        this.model = clean(p.model, 80) || this.model
        return
      }
      if (key === 'tokencount') {
        // Legacy streams only carry aggregate snapshots. Avoid duplicate snapshots
        // and never mix these counters with newer per-response records.
        const info = obj(p.info)
        const total = number(obj(info.total_token_usage).total_tokens)
        if (!this.usageRecords && total != null && total !== this.lastReported) {
          this.tokens += number(obj(info.last_token_usage).total_tokens) ?? 0
          this.lastReported = total
        }
        return
      }
      if (key === 'responseitem') return this.response(p)
      if (key === 'usermessage' || key === 'agentmessage') {
        const fragment = message(key === 'agentmessage' ? 'assistant' : 'user', str(p.message), p.phase, array(p.images).length + array(p.local_images).length)
        if (fragment) this.put(fragment, 'legacy')
        return
      }
      if (key === 'itemstarted' || key === 'itemcompleted' || key === 'itemupdated') {
        const item = obj(p.item)
        const part = decodeItem(item)
        if (!part) return
        this.start = date(p.started_at_ms ?? p.startedAtMs)
        this.time = date(p.completed_at_ms ?? p.completedAtMs) ?? this.time
        const activity = key !== 'itemcompleted'
        const reported = status(item.status, activity ? 'pending' : 'observed')
        const result = reported === 'error' || reported === 'stopped' ? reported : part.result || reported
        const id = str(item.id)
        this.put({ ...part, result, duration: millis(item) }, 'item', id && `i:${this.turn}:${id}`)
        return
      }
      if (key === 'execcommandbegin' || key === 'execcommandend' || key === 'patchapplybegin' || key === 'patchapplyend') {
        const part = key.startsWith('exec') ? command(p.command, number(p.exit_code), p.aggregated_output || p.stdout || p.stderr, p.cwd)
          : { ...change(p.changes), output: clean(p.stderr || p.stdout) }
        const result = part.result || (key.endsWith('begin') ? 'pending' : p.success === false ? 'error' : status(p.status, 'ok'))
        this.put({ ...part, result, duration: millis(p) }, 'legacy', str(p.call_id))
        return
      }
      if (key === 'turnplanupdated') {
        const update = plan(p.plan, p.explanation)
        if (update.text) this.put(update, 'item')
        return
      }
      if (key === 'turndiffupdated' || key === 'turndiff') {
        const raw = p.diff ?? p.unified_diff
        if (typeof raw !== 'string') return
        const diff = clean(raw, 24000)
        const prior = this.events.findLast(r => r.entry.turn === this.turn && (r.entry.diff || r.entry.turnSnapshot))?.entry
        if (!prior ? !!diff : prior.turnSnapshot && prior.diff !== diff) {
          this.put({ ...change(undefined, diff), title: diff ? '回合变更快照' : '回合快照 · 当前无差异',
            turnSnapshot: true, text: diff ? undefined : '最新回合快照没有累计差异。此前的快照仍保留在证据中。' }, 'item')
        }
        return
      }
      if (key === 'error' && p.willRetry === true) {
        this.put({ kind: 'tool', title: '服务异常 · 将自动重试', result: 'error', output: clean(obj(p.error).message || p.message) }, 'item')
        return
      }
      if (['taskcomplete', 'turncomplete', 'turncompleted', 'turnfailed', 'turnaborted', 'error'].includes(key)) {
        const result = key === 'turnaborted' ? 'stopped' : (key === 'error' || key === 'turnfailed') ? 'error' : status(obj(p.turn).status, 'observed')
        const usage = obj(p.usage)
        const tokens = number(usage.total_tokens) || ((number(usage.input_tokens) || 0) + (number(usage.output_tokens) || 0))
        if (tokens && !this.usageRecords && this.lastReported == null) this.tokens = tokens
        const title = result === 'error' ? '回合异常' : result === 'stopped' ? '回合中断' : '回合结束'
        this.put({ kind: 'end', title, result, output: clean(obj(p.error).message || obj(obj(p.turn).error).message || p.message) }, 'item')
      }
    } catch { this.invalid++ }
  }

  private response(p: Obj) {
    const type = compact(p.type)
    if (type === 'message') {
      const role = str(p.role)
      if (role !== 'user' && role !== 'assistant') return
      const visible = array(p.content).filter(c => ['inputtext', 'outputtext', 'text'].includes(compact(obj(c).type)))
        .map(c => str(obj(c).text)).filter(t => role !== 'user' || userText(t)).join('\n')
      const part = message(role, visible, p.phase, countImages(p.content))
      if (part) this.put(part, 'response')
      return
    }
    const id = str(p.call_id)
    if (type === 'functioncall' || type === 'customtoolcall' || type === 'localshellcall') {
      const name = type === 'localshellcall' ? 'local_shell' : str(p.name)
      // Codex Desktop wraps public item events in an opaque "exec" orchestration call.
      // Never evaluate or display its source, or echo a raw wrapper response.
      if (!name || ['exec', 'wait', 'writestdin'].includes(compact(name)) || /reasoning/i.test(name)) return
      const args = type === 'localshellcall' ? obj(p.action) : typeof p.arguments === 'string' ? parseObject(p.arguments) : obj(p.arguments)
      this.put({ ...tool(name, args, str(p.input) || undefined), result: 'pending' }, 'response', id)
    } else if (type === 'functioncalloutput' || type === 'customtoolcalloutput') {
      const old = this.paired.get(id)
      if (!old || old.lane !== 'response') return
      const { exit, duration, output, success, truncated } = unpack(p.output)
      const e = old.entry
      const result = exit != null ? (command(e.command, exit, output).result ?? 'observed')
        : success === false || /^(?:error|failed|apply_patch verification failed)\b/i.test(output) ? 'error'
        : success === true || /^success\b/i.test(output) ? 'ok' : 'observed'
      Object.assign(e, { exit, duration, start: e.start ?? e.time, time: this.time ?? e.time, output, result,
        truncated: e.truncated || truncated })
      old.completedAt = this.offset
    } else if (type === 'websearchcall') {
      const part = decodeItem({ ...p, type: 'webSearch' })
      if (part) this.put(part, 'response')
    }
  }

  private put(part: Fragment, lane: Lane, pair?: string) {
    const e: Entry = {
      id: `${this.sessionId}:${this.offset}`, origin: this.origin, turn: this.turn, time: this.time,
      start: this.start, ...part, result: part.result ?? 'observed',
    }
    if (e.duration == null && e.start != null && e.time != null) e.duration = Math.max(0, e.time - e.start)
    if (e.duration != null && !e.start && e.time) e.start = e.time - e.duration
    if (this.tokens > 0) { e.tokens = this.tokens; this.tokens = 0 }
    const sig = `${e.kind}:${(e.command || e.files?.join('|') || e.text || e.title).slice(0, 500)}`
    const matches = this.recent.get(sig) ?? []
    const paired = pair ? this.paired.get(pair) : undefined
    const old = paired ?? matches.findLast(m => m.lane !== lane && !e.turnSnapshot && !m.entry.turnSnapshot &&
      (e.kind !== 'task' || m.entry.text === e.text) &&
      (!m.entry.cwd || !e.cwd || e.cwd === m.entry.cwd) &&
      (!m.entry.turn || !e.turn || m.entry.turn === e.turn) && (
      (m.entry.result === 'pending' && m.lane === 'response') ||
      (e.time && m.entry.time ? Math.abs(e.time - m.entry.time) < 30000 : this.events.indexOf(m) > this.events.length - 10)
    ))
    if (old) {
      if (old.entry.images || e.images) old.entry.images = e.images = Math.max(old.entry.images || 0, e.images || 0)
      if (old.lane === 'item' && lane !== 'item') {
        old.entry.tokens = (old.entry.tokens || 0) + (e.tokens || 0) || undefined
        return
      }
      const start = e.start ?? old.entry.start ?? (old.entry.result === 'pending' ? old.entry.time : undefined)
      old.entry = { ...e, id: old.entry.id, start, duration: e.duration ?? (start && e.time ? Math.max(0, e.time - start) : undefined),
        tokens: (e.tokens || 0) + (old.entry.tokens || 0) || undefined,
        diff: e.diff || old.entry.diff, command: e.command || old.entry.command, cwd: e.cwd || old.entry.cwd,
        files: e.files?.length ? e.files : old.entry.files }
      old.lane = lane
      old.completedAt = this.offset
      if (pair) this.paired.set(pair, old)
    } else {
      const stored: Stored = { entry: e, lane, completedAt: this.offset }
      this.events.push(stored)
      this.recent.set(sig, [...matches.slice(-2), stored])
      if (pair) this.paired.set(pair, stored)
    }
  }

  entries() {
    // Never surface an interleaved command's output at its start, even in untimed CLI logs.
    const timed = this.events.every(e => e.entry.time != null)
    return [...this.events].sort((a, b) =>
      (timed ? a.entry.time! - b.entry.time! : 0) || a.completedAt - b.completedAt).map(e => e.entry)
  }
}
