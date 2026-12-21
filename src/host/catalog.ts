import { readdir, open, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { clean, userText } from '../core/sanitize.ts'
import { obj, parseObject, str } from '../core/actions.ts'
import { base, brief, projectKey, type Catalog, type Session } from '../core/types.ts'

export const codexHome = () => process.env.CODEX_HOME || join(homedir(), '.codex')
export const ID = (value: string) => createHash('sha1').update(value).digest('base64url').slice(0, 22)
export type Located = { path: string; session: Session; key: string; identity: string }
async function findSessions(dir: string, depth = 0): Promise<string[]> {
  if (depth > 5) return []
  const files: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) files.push(...await findSessions(path, depth + 1).catch(() => []))
    else if (entry.isFile() && /^rollout-.*\.jsonl$/i.test(entry.name)) files.push(path)
  }
  return files
}
export async function readPart(path: string, offset: number, length: number) {
  const file = await open(path, 'r')
  try {
    const buf = Buffer.alloc(length)
    let read = 0
    while (read < length) {
      const { bytesRead } = await file.read(buf, read, length - read, offset + read)
      if (!bytesRead) break
      read += bytesRead
    }
    return buf.subarray(0, read)
  } finally { await file.close() }
}
async function titles(root: string) {
  const path = join(root, 'session_index.jsonl')
  const size = (await stat(path)).size
  const buf = await readPart(path, Math.max(0, size - 8 * 1024 * 1024), Math.min(8 * 1024 * 1024, size))
  const map = new Map<string, string>()
  for (const line of buf.toString('utf8').split('\n')) {
    const { id, thread_name } = parseObject(line)
    if (str(id) && str(thread_name)) map.set(str(id), brief(userText(str(thread_name)), 140))
  }
  return map
}
// Session metadata usually precedes a very large base_instructions string. Read only its prefix.
function field(prefix: string, key: string) {
  const value = new RegExp('"' + key + '"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")').exec(prefix)?.[1]
  if (!value) return ''
  try { return str(JSON.parse(value)) } catch { return '' }
}
async function locate(path: string, archived: boolean, names: Map<string, string>, prev?: Located): Promise<Located> {
  const { size, mtimeMs, dev, ino, birthtimeMs } = await stat(path)
  const identity = [dev, ino, birthtimeMs].join(':')
  const updated = Math.floor(mtimeMs)
  if (prev && prev.identity === identity && (prev.session.size < size || prev.session.size === size && prev.session.updated === updated)) {
    return { ...prev, session: { ...prev.session, updated, size, title: names.get(prev.session.thread || '') || prev.session.title } }
  }
  const head = (await readPart(path, 0, Math.min(size, 16384))).toString('utf8').split('\n')[0]
  if (!/"type"\s*:\s*"session_meta"/.test(head)) throw new Error('Invalid session header')
  const payload = obj(parseObject(head).payload)
  const thread = str(payload.id) || field(head, 'id') || field(head, 'session_id')
  if (!thread) throw new Error('Missing session ID')
  const cwd = (str(payload.cwd) || field(head, 'cwd')).replace(/^\\\\\?\\/, '')
  const key = projectKey(cwd) || 'unknown:' + thread
  // A complete header may store lineage after base_instructions or in the nested source.
  // For a truncated header only trust fields preceding the (potentially large) instructions.
  const spawn = obj(obj(obj(payload.source).subagent).thread_spawn)
  const prefix = head.split('"base_instructions"')[0]
  const meta = (key: string) => Object.keys(payload).length
    ? str(payload[key]) || str(spawn[key]) : field(prefix, key)
  const parent = meta('parent_thread_id')
  const parentThread = clean(parent || meta('forked_from_id'), 120) || undefined
  const attached = Object.keys(payload).length ? payload.attached_thread === true :
    /"attached_thread"\s*:\s*true\s*[,}]/.test(prefix)
  const parentKind = parentThread ? (parent ? 'spawn' : attached ? 'side' : 'fork') : undefined
  const agent = clean(meta('agent_nickname') || base(meta('agent_path')), 60) || undefined
  const agentRole = clean(meta('agent_role'), 60) || undefined
  const title = names.get(thread) || clean(payload.title) ||
    (parentThread ? `${agent || (parent ? '子会话' : attached ? '侧边会话' : '派生对话')} · ${names.get(parentThread) || thread.slice(-8)}` : 'Codex · ' + thread.slice(-8))
  return { path, key, identity, session: { id: ID(path), scope: ID(key), thread: clean(thread, 120), cwd: clean(cwd, 512),
    title, project: clean(base(cwd), 80) || '未指定项目', size, updated, archived, source: 'codex', parentThread, parentKind, agent, agentRole } }
}

export class Library {
  private root: string
  private workspace?: string
  private trace?: string
  private imports = new Map<string, Located>()
  map = new Map<string, Located>()
  constructor(root = codexHome(), workspace?: string, trace?: string) {
    this.root = root; this.workspace = workspace; this.trace = trace
  }

  /** The path can only originate in the native Open dialog, never in a webview message. */
  async attach(path: string) {
    const { dev, ino, birthtimeMs, size, mtimeMs } = await stat(path)
    const id = 'import:' + ID(path + ':' + birthtimeMs)
    const data: Located = { path, key: id, identity: [dev, ino, birthtimeMs].join(':'), session: {
      id, source: 'import', document: /\.json$/i.test(path), title: clean(base(path)), project: '手动导入', cwd: '手动导入', size, updated: Math.floor(mtimeMs),
    } }
    this.imports.set(id, data)
    this.map.set(id, data)
    return id
  }

  async scan(archives: boolean | 'refresh-active' = false): Promise<Catalog> {
    if (this.trace) {
      const id = await this.attach(this.trace)
      const source = this.map.get(id)!
      source.session = { ...source.session, source: 'trace', project: '独立事件流', cwd: '指定的 JSONL 文件' }
      return { preferred: id, connected: true, sessions: [source.session], unavailable: 0 }
    }
    let connected = true
    const [paths, past, names] = await Promise.all([
      findSessions(join(this.root, 'sessions')).catch(() => { connected = false; return [] as string[] }),
      archives === true ? findSessions(join(this.root, 'archived_sessions')).catch(() => [] as string[]) : [],
      titles(this.root).catch(() => new Map<string, string>()),
    ])
    const old = new Map([...this.map.values()].map(v => [v.path, v]))
    const list: Located[] = []
    let unavailable = 0
    const all = [...paths, ...past]
    let next = 0
    const scan = async () => {
      while (next < all.length) {
        const i = next++, path = all[i]
        try { list.push(await locate(path, i >= paths.length, names, old.get(path))) }
        catch { unavailable++ }
      }
    }
    await Promise.all(Array.from({ length: 10 }, scan))
    list.sort((a, b) => b.session.updated - a.session.updated)
    // A background side-chat poll should neither rescan archives nor invalidate
    // handles held by an open picker. Archived entries are not in its response.
    const nextMap = new Map(list.map(v => [v.session.id, v]))
    if (archives === 'refresh-active') for (const [id,item] of this.map) {
      if (item.session.archived) nextMap.set(id,item)
    }
    this.map = nextMap
    for (const [id, entry] of this.imports) this.map.set(id, entry)
    const current = this.workspace ? projectKey(this.workspace) : undefined
    const preferred = list.find(v => !v.session.archived && v.key === current && !v.session.parentThread)?.session.id
    return { connected, preferred, sessions: list.map(v => v.session), unavailable, archiveCount: past.length }
  }
}
