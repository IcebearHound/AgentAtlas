import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { combinedDirections } from '../core/directions.ts'
import { useSideChats } from './useSideChats.ts'
import { indexDirections, type DirectionFact, type DirectionPage } from '../core/directionFacts.ts'
import { nudge, prose } from '../core/directionText.ts'
import type { Entry } from '../core/types.ts'
import type { Source } from './useSource.ts'

interface Archive {
  id: string
  pages: DirectionPage[]
  error?: string
}
const noFacts: DirectionFact[] = []

// Token usage, snapshots and partial writes can advance the file without
// changing a single public fact. Compare only the compact index, newest
// first; a normal append exits at the length check.
function sameFacts(a: DirectionFact[], b: DirectionFact[]) {
  if (a.length !== b.length) return false
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] !== b[i] && (a[i].id !== b[i].id || JSON.stringify(a[i]) !== JSON.stringify(b[i]))) return false
  }
  return true
}

// Index only the prefix missing from the detailed window. Never fetch future
// events in replay, and do not rebuild the prefix on every live append.
export function useDirections(source: Source, visible: Entry[], enabled: boolean, replaying: boolean) {
  const { start, session, warnings } = source.segment
  const { earlierDirections } = source
  const sides = useSideChats(source, enabled && !source.browsing && !replaying)
  const [history, setHistory] = useState<Archive>({ id: '', pages: [] })
  const [attempt, setAttempt] = useState(0)
  const cache = useRef<Archive>(history)
  const id = session.id
  useEffect(() => {
    if (cache.current.id !== id) {
      cache.current = { id, pages: [] }
      setHistory(cache.current)
    }
    if (!enabled || !start || sides.onlySide) return
    let current = true
    const load = async () => {
      const pages = cache.current.pages.filter(p => p.end <= start)
      let offset = pages.at(-1)?.end || 0
      const update = (error?: string) => {
        if (!current) return
        cache.current = { id, pages: [...pages], error }
        setHistory(cache.current)
      }
      if (cache.current.error || pages.length !== cache.current.pages.length) update()
      try {
        while (current && offset < start) {
          const part = await earlierDirections(session, offset, start)
          if (!current) return
          if (part.from !== offset || part.end <= offset || part.end > start) throw new Error('读取位置不连续。')
          offset = part.end
          pages.push(part)
          update()
          if (offset < start) await new Promise(resolve => window.setTimeout(resolve, 0))
        }
      } catch (e) {
        update(e instanceof Error ? e.message : '未能读取早期方向。')
      }
    }
    void load()
    return () => { current = false }
  }, [enabled, id, start, earlierDirections, attempt, sides.onlySide])
  const pages = useMemo(() => history.id === id ? history.pages.filter(p => p.end <= start) : [], [history, id, start])
  const end = pages.at(-1)?.end || 0
  const error = !sides.onlySide && history.id === id && start > end ? history.error : undefined
  const pending = !sides.onlySide && start > end && !error || !!sides.pending && sides.onlySide && !sides.streams.length
  const progress = start ? Math.floor(100 * end / start) : 100
  const mainSkipped = warnings.invalid + warnings.oversized + pages.reduce((n,p) => n + p.skipped, 0)
  const skipped = (sides.onlySide ? 0 : mainSkipped) + sides.streams.reduce((n,s) => n + s.skipped, 0)
  // Don't join disjoint parts into a story while the intervening pages are missing.
  const older = useMemo(() => end === start && start > 0 && !sides.onlySide ? pages.flatMap(p => p.facts) : noFacts, [end, start, pages, sides.onlySide])
  const tail = useMemo(() => {
    if (!enabled || sides.onlySide) return noFacts
    const facts = indexDirections(visible)
    if (!pending) return facts
    // While the prefix is loading, only show tasks with their actual
    // request in this window. Do not promote "continue" or orphaned work.
    const first = facts.findIndex(f => {
      const request = f.type === 'request' && prose(f.text)
      return request && !nudge(request)
    })
    return first < 0 ? noFacts : facts.slice(first)
  }, [visible, enabled, sides.onlySide, pending])
  const last = useRef(noFacts)
  const live = enabled && source.live && !replaying && !sides.onlySide
  const main = useMemo(() => {
    const facts = [...older, ...tail]
    return live && !pending && sameFacts(last.current, facts) ? last.current : facts
  }, [live, pending, older, tail])
  useLayoutEffect(() => { last.current = live && !pending ? main : noFacts }, [live, pending, main])
  const map = useMemo(() => enabled ? combinedDirections(main,
    session.title, sides.streams, sides.onlySide) : null, [enabled, main, session.title, sides.streams, sides.onlySide])
  const scope = sides.missing ? '所选侧聊不可用' : pending ? '还原全程 ' + progress + '%' : error ? '仅当前片段' : replaying ? '截至回放位置' :
    source.browsing ? '截至历史片段' : skipped ? '全程 · 部分记录已略过' : !sides.onlySide && warnings.partial ? '等待末行写入' :
      sides.onlySide ? '侧聊 · ' + (sides.streams[0]?.title || '等待读取') :
        sides.streams.length ? '主对话和 ' + sides.streams.length + ' 个侧聊' : '完整对话'
  return { map, scope, progress, pending, skipped, error, sides, mainReady: end === start && !error && !mainSkipped && !sides.onlySide,
    retry: () => setAttempt(v => v + 1) }
}
export type Overview = ReturnType<typeof useDirections>
