import { useCallback, useEffect, useRef, useState } from 'react'
import { demo } from '../core/demo.ts'
import { TopicEncoder } from '../core/topicEncoder.ts'
import { PanelTopics } from '../core/panelTopics.ts'
import { clean } from '../core/sanitize.ts'
import { WindowReader, type Position } from '../core/segments.ts'
import { readDirectionPage, type DirectionPage, type Statement } from '../core/directionFacts.ts'
import { EMPTY_CATALOG, brief, projectHandle, versionOf, type Catalog, type Segment, type Session } from '../core/types.ts'
import { currentThread, desktop, extension, panel, pick, recall, remember, request, standalone, topicWeights } from './bridge.ts'

// Share only the local weights. A failed read can be retried on the next open.
type Model = TopicEncoder | PanelTopics
let model: Promise<Model | undefined> | undefined
function loadModel() {
  return model ??= topicWeights().then(data => data instanceof Uint8Array
    ? new TopicEncoder(data) : new PanelTopics(data.vocab, data.read)).catch(() => {
    model = undefined
    return undefined
  })
}

const errorMessage = (error: unknown) => error instanceof Error ? error.message : '读取失败，请重试。'
export function useSource(recover: boolean) {
  const [resume] = useState(window.atlasResume)
  const [catalog, setCatalog] = useState<Catalog>(EMPTY_CATALOG)
  const [segment, setSegment] = useState<Segment>(demo)
  const [topicModel, setModel] = useState<Model>()
  const [position, setPosition] = useState<Position>()
  const [imports, setImports] = useState<Session[]>(resume?.imports || [])
  const [watch, setWatch] = useState(true)
  const [loading, setLoading] = useState(!standalone && !recover)
  const [waiting, setWaiting] = useState(panel && !recover)
  const [error, setError] = useState('')
  const [archives, setArchives] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [pickFirst, showPicker] = useState(false)
  const generation = useRef(0)
  const scanSeq = useRef(0)
  const files = useRef(resume?.files || new Map<string, File>())
  const current = useRef(segment)
  const refresh = useCallback(async (archive: boolean) => {
    if (standalone) return EMPTY_CATALOG
    const seq = ++scanSeq.current
    setArchives(archive)
    setScanning(true)
    try {
      const cat = await request<Catalog>({ method: 'catalog', archives: archive })
      if (seq === scanSeq.current) setCatalog(cat)
      return cat
    } catch (e) { setError(errorMessage(e)); return EMPTY_CATALOG }
    finally { if (seq === scanSeq.current) setScanning(false) }
  }, [])
  const activate = useCallback((data: Segment, history?: Position, selected = true) => {
    setWaiting(false)
    if (selected && current.current.session.id !== data.session.id) {
      setWatch(recall('watch:' + data.session.id, true))
    }
    setSegment(data)
    current.current = data
    setPosition(history)
    setError('')
    if (selected && !panel && (data.session.source === 'codex' || data.session.source === 'demo')) remember('last', data.session.id)
    if (data.session.source === 'import') setImports(a => [data.session, ...a.filter(s => s.id !== data.session.id)])
  }, [])
  const open = useCallback(async (session: Session, position?: Position) => {
    const seq = ++generation.current
    setLoading(true)
    setError('')
    try {
      const file = files.current.get(session.id)
      const sample = session.source === 'demo'
      const data = sample ? demo : file ? new WindowReader(session.id).get(session,
        async (at, n) => new Uint8Array(await file.slice(at, at + n).arrayBuffer()), position)
        : request<Segment>({ method: 'segment', id: session.id,
          start: typeof position === 'object' ? position.from : undefined, end: typeof position === 'number' ? position : undefined })
      const [result, encoder] = await Promise.all([data, sample ? undefined : loadModel()])
      if (seq !== generation.current) return false
      if (result.session.source === 'import' && !result.entries.length && !result.start && position == null)
        throw new Error('没有识别到公开事件。请选择 Codex rollout、CLI 事件流，或带有完整事件的 App Server 记录。')
      setModel(encoder)
      activate(result, position)
      return true
    } catch (e) {
      if (seq === generation.current) setError(errorMessage(e))
      return false
    } finally { if (seq === generation.current) setLoading(false) }
  }, [activate])
  // A panel belongs to a specific host thread. Never guess from recency or localStorage.
  const matchThread = useCallback(async (mode: 'boot' | 'poll' | 'return' = 'return') => {
    const seq = ++generation.current
    const scan = ++scanSeq.current
    if (mode !== 'poll') setLoading(true)
    setError('')
    try {
      const cat = await currentThread()
      if (seq !== generation.current || scan !== scanSeq.current) return false
      const target = cat.sessions.find(s => s.id === cat.preferred)
      if (!target && mode === 'return') {
        setError('暂时无法匹配本对话。请从会话列表选择本地记录。')
        return false
      }
      setCatalog(cat)
      setArchives(false)
      if (target) return await open(target)
    } catch (e) {
      if (seq === generation.current) setError(errorMessage(e))
    } finally {
      if (seq === generation.current) setLoading(false)
    }
    return false
  }, [open])

  useEffect(() => {
    if (standalone || recover) return
    if (resume) {
      delete window.atlasResume
      if (resume.session) {
        const target = resume.session
        void refresh(resume.archives).then(() => open(target, resume.position)).then(ok => {
          if (!ok) setWaiting(false)
        })
        return
      }
    }
    if (panel) { void matchThread('boot'); return }
    const initial = generation.current
    const query = new URLSearchParams(location.search)
    refresh(desktop && query.has('archives')).then(cat => {
      if (initial !== generation.current) return
      const last = recall<string>('last', '')
      const desired = query.get('session')
      const preferred = cat.sessions.find(s => s.id === cat.preferred)
      const saved = cat.sessions.find(s => s.id === last)
      const target = desired ? cat.sessions.find(s => s.id === desired || (!desktop && s.thread === desired)) :
        preferred?.source === 'trace' || query.has('preferred') || (extension && (!saved || !preferred || projectHandle(saved) !== projectHandle(preferred))) ? preferred :
          saved || (last === 'demo' ? undefined : preferred)
      if (target && !query.has('demo')) void open(target)
      else {
        setLoading(false)
        if (!target && (desired || query.has('preferred'))) setError('本机索引中未找到目标，请点左上角选择其他项目或会话。')
        else if (!target && !query.has('demo') && last !== 'demo' && cat.sessions.length) showPicker(true)
      }
    })
  }, [open, refresh, recover, matchThread])
  useEffect(() => {
    if (!waiting || loading || !['pending', 'matched'].includes(catalog.threadState || '')) return
    let active = false
    const retry = async () => {
      if (active || document.hidden || document.querySelector('dialog[open], .project-overview')) return
      active = true
      try { await matchThread('poll') } finally { active = false }
    }
    const timer = window.setInterval(retry, error ? 5000 : 1500)
    document.addEventListener('visibilitychange', retry)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', retry) }
  }, [waiting, loading, error, catalog, matchThread])
  const importFile = async (file?: File) => {
    if (file) {
      if (!/\.(jsonl|ndjson|json)$/i.test(file.name)) { setError('只支持 .jsonl、.ndjson 或 .json 文件。'); return false }
      const filename = clean(file.name, 256)
      // File names, sizes and mtimes can be identical in two different folders.
      // A browser import has no trusted path; do not resurrect another file's notes.
      const id = 'import:' + crypto.getRandomValues(new Uint32Array(4)).join('-')
      files.current.set(id, file)
      const session: Session = { id, source: 'import', document: /\.json$/i.test(file.name), title: brief(filename, 100), size: file.size, project: '手动导入', cwd: '手动导入', updated: file.lastModified }
      const ok = await open(session)
      if (!ok) files.current.delete(id)
      return ok
    }
    try {
      const handle = await pick()
      if (handle) return open({ id: handle, source: 'import', title: '', size: 0, project: '', cwd: '', updated: 0 })
    } catch (e) { setError(errorMessage(e)) }
    return false
  }
  const browsing = position != null
  const readPrompt = useCallback(async (prompt: Statement, side?: Session) => {
    const {session,entries} = current.current
    const id = (side || session).id
    let found = entries.find(e => e.id === prompt.id)
    if (!found) {
      const from = Number(prompt.id.slice(id.length + 1))
      if (!prompt.id.startsWith(id + ':') || !Number.isSafeInteger(from) || from < 0 || from >= (side?.size ?? current.current.start)) throw Error()
      const file = files.current.get(id)
      const part = file ? await new WindowReader(id).get(session,async (at,n) =>
        new Uint8Array(await file.slice(at,at+n).arrayBuffer()),{from}) : await request<Segment>({method:'segment',id,start:from})
      found = part.entries.find(e => e.id === prompt.id)
    }
    if (current.current.session.id !== session.id || found?.kind !== 'task' || !found.text?.startsWith(prompt.text)) throw Error()
    return found.choice ? found.text.replace(/^用户选择：/,'') : found.text
  }, [])
  const earlierDirections = useCallback((s: Session, from: number, until: number) => {
    const file = files.current.get(s.id)
    if (file) return readDirectionPage(s, async (at, n) => new Uint8Array(await file.slice(at, at + n).arrayBuffer()), from, until)
    return request<DirectionPage>({ method: 'directions', id: s.id, from, until })
  }, [])
  const live = ['codex','trace'].includes(segment.session.source) && !segment.session.archived && !browsing
  const busy = useRef(false)
  const pollError = useRef('')
  const tick = useCallback(async (accept: () => boolean) => {
    if (busy.current) return
    const seq = generation.current
    const session = current.current.session
    if (session.source !== 'codex' && session.source !== 'trace') return
    busy.current = true
    try {
      const result = await request<Segment | null>({ method: 'segment', id: session.id, version: versionOf(session) })
      if (seq === generation.current && accept()) {
        if (result) activate(result, undefined, false)
        else if (pollError.current) {
          const message = pollError.current
          setError(old => old === message ? '' : old)
        }
        pollError.current = ''
      }
    } catch (e) {
      if (seq === generation.current && accept()) {
        pollError.current = errorMessage(e) + ' · 正在重试'
        setError(pollError.current)
      }
    } finally { busy.current = false }
  }, [activate])
  const follow = useCallback((value: boolean) => { setWatch(value); remember('watch:' + current.current.session.id, value) }, [])
  return { segment, catalog, topicModel, live, watch, follow, tick, loading, pickFirst, showPicker, error, setError, archives, scanning, refresh, open, imports, importFile, waiting, matchThread, earlierDirections, readPrompt,
    resume: { session: waiting ? undefined : segment.session, position, archives, imports, files: files.current },
    browsing, fromStart: typeof position === 'object',
    older: segment.start > 0 ? () => open(segment.session, segment.start) : undefined,
    newer: segment.end < segment.session.size ? () => open(segment.session, { from: segment.end }) : undefined,
    seek: (percent: number) => open(segment.session, percent >= 100 ? undefined : { from: Math.floor(segment.session.size * percent / 100) }) }
}
export type Source = ReturnType<typeof useSource>
