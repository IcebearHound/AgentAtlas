import { useEffect, useMemo, useRef, useState } from 'react'
import type { DirectionPage } from '../core/directionFacts.ts'
import type { AttachedFacts } from '../core/directions.ts'
import { versionOf, type Catalog, type Session } from '../core/types.ts'
import { request } from './bridge.ts'
import type { Source } from './useSource.ts'

interface Indexed { session: Session; pages: DirectionPage[] }
interface Snapshot { root: string; sessions: Session[]; loaded: Indexed[]; error?: string; pending?: boolean }
const empty: Snapshot = { root: '', sessions: [], loaded: [] }
const noStreams: (AttachedFacts & { skipped: number })[] = []

// Keep a separate prefix cache per attached conversation. Only public
// direction pages are read; raw records are fetched on explicit inspection.
export function useSideChats(source: Source, active: boolean) {
  const { session } = source.segment
  const { earlierDirections } = source
  const enabled = active && session.source === 'codex' && !session.archived
  const id = session.id
  const [choice, choose] = useState({root: '', value: 'all'})
  const [state, set] = useState<Snapshot>(empty)
  const [attempt, again] = useState(0)
  const last = useRef(empty)
  const retried = useRef(0)
  const filter = choice.root === id ? choice.value : 'all'
  const watch = source.live && source.watch

  useEffect(() => {
    if (last.current.root !== id) { last.current = empty; set(empty) }
    if (!enabled) return
    let stopped = false, timer = 0
    const update = (data: Snapshot) => {
      if (!stopped) { last.current = data; set(data) }
    }
    const sync = async (background = false) => {
      try {
        if (background && (document.hidden || document.querySelector('dialog[open], .selection-menu'))) return
        // A paused view has one fixed set of threads and byte limits, even
        // when the reader switches tabs or changes the scope selector.
        const frozen = !watch && last.current.root === id && retried.current === attempt
        retried.current = attempt
        const {sessions} = frozen ? last.current : await request<Catalog>({method:'sides', id})
        if (stopped) return
        const previous = last.current
        const same = previous.root === id && previous.sessions.length === sessions.length &&
          sessions.every((s,i) => s.id === previous.sessions[i].id && s.title === previous.sessions[i].title &&
            versionOf(s) === versionOf(previous.sessions[i]))
        const targets = sessions.filter(s => filter === 'all' || filter === s.id)
        const before = previous.loaded.filter(v => targets.some(s => s.id === v.session.id))
        if (same && !previous.error && !previous.pending && before.length === targets.length &&
            before.every(v => targets.some(s => s.id === v.session.id && versionOf(s) === versionOf(v.session)))) return
        // Keep other streams cached but never project them into this scope.
        const loaded = previous.loaded.filter(v => sessions.some(s => s.id === v.session.id) &&
          !targets.some(s => s.id === v.session.id))
        // Refresh an existing scope in one commit. Publishing the old pages
        // as "syncing" first would reflow the banner and infer the tree twice.
        if (targets.length && !background) update({ root:id, sessions, loaded:[...loaded, ...before], pending:true })
        let failed = 0
        for (const s of targets) {
          if (stopped) return
          const cached = before.find(v => v.session.id === s.id)
          if (cached && versionOf(cached.session) === versionOf(s)) {
            loaded.push({session:s, pages:cached.pages})
            continue
          }
          // A live tail can end inside a line, so refresh its last window.
          const pages = cached && s.size > cached.session.size ? cached.pages.slice(0,-1) : []
          try {
            let from = pages.at(-1)?.end ?? 0
            while (from < s.size) {
              const page = await earlierDirections(s, from, s.size)
              if (stopped) return
              if (page.from !== from || page.end <= from || page.end > s.size) throw Error()
              pages.push(page)
              from = page.end
            }
            loaded.push({session:s, pages})
          } catch { failed++ }
        }
        update({ root:id, sessions, loaded, error: failed ? failed + ' 个侧聊未能读取' : undefined })
      } catch {
        update({ ...last.current, root:id, error:'未能同步侧边会话' })
      } finally {
        if (!stopped && watch) timer = window.setTimeout(() => void sync(true), 4500)
      }
    }
    void sync()
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [enabled, id, watch, filter, attempt, earlierDirections])

  const snap = state.root === id && enabled ? state : empty
  const scope = enabled ? filter : 'main'
  const onlySide = !['all','main'].includes(scope)
  const missing = onlySide && snap.root === id && !snap.sessions.some(s=>s.id===scope)
  const streams = useMemo(() => {
    if (!snap.loaded.length || scope === 'main') return noStreams
    const titles = new Set<string>(), repeated = new Set<string>()
    for (const s of snap.sessions) {
      if (titles.has(s.title)) repeated.add(s.title)
      titles.add(s.title)
    }
    return snap.loaded.filter(v => scope === 'all' || v.session.id === scope).map(({session,pages}) => ({
      id:session.id, title:repeated.has(session.title) ? (snap.sessions.findIndex(s => s.id === session.id)+1) + ' · ' + session.title : session.title,
      facts:pages.flatMap(p => p.facts), skipped:pages.reduce((sum,p) => sum + p.skipped,0)
    }))
  }, [snap.loaded, snap.sessions, scope])
  // Do not silently widen a selected side-only scope when a file is removed,
  // archived or becomes ambiguous during a refresh.
  return { sessions:snap.sessions, ready: !enabled || snap.root === id, error:snap.error, pending:snap.pending, streams, scope, filter, onlySide, missing,
    change:(value:string) => choose({root:id,value}), retry:() => again(n => n+1) }
}
