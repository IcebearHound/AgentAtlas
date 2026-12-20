import { useEffect, useMemo, useRef, useState } from 'react'
import { buildDirections } from '../core/directions.ts'
import { indexDirections, type DirectionPage } from '../core/directionFacts.ts'
import type { Entry } from '../core/types.ts'
import type { Source } from './useSource.ts'

interface Archive {
  id: string
  pages: DirectionPage[]
  error?: string
}

// Index only the prefix missing from the detailed window. Never fetch future
// events in replay, and do not rebuild the prefix on every live append.
export function useDirections(source: Source, visible: Entry[], enabled: boolean, replaying: boolean) {
  const { start, session, warnings } = source.segment
  const { earlierDirections } = source
  const [history, setHistory] = useState<Archive>({ id: '', pages: [] })
  const [attempt, setAttempt] = useState(0)
  const cache = useRef<Archive>(history)
  const id = session.id
  useEffect(() => {
    if (cache.current.id !== id) {
      cache.current = { id, pages: [] }
      setHistory(cache.current)
    }
    if (!enabled || !start) return
    let current = true
    const load = async () => {
      const pages = cache.current.pages.filter(p => p.end <= start)
      let offset = pages.at(-1)?.end || 0
      const update = (error?: string) => {
        if (!current) return
        cache.current = { id, pages: [...pages], error }
        setHistory(cache.current)
      }
      update()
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
  }, [enabled, id, start, earlierDirections, attempt])
  const pages = useMemo(() => history.id === id ? history.pages.filter(p => p.end <= start) : [], [history, id, start])
  const end = pages.at(-1)?.end || 0
  const error = history.id === id && start > end ? history.error : undefined
  const pending = start > end && !error
  const progress = start ? Math.floor(100 * end / start) : 100
  const skipped = warnings.invalid + warnings.oversized + pages.reduce((n,p) => n + p.skipped, 0)
  // Don't join disjoint parts into a story while the intervening pages are missing.
  const older = useMemo(() => end === start ? pages.flatMap(p => p.facts) : [], [end, start, pages])
  const map = useMemo(() => enabled ? buildDirections([...older, ...indexDirections(visible)], session.title) : null,
    [enabled, older, visible, session.title])
  const scope = pending ? '还原全程 ' + progress + '%' : error ? '仅当前片段' : replaying ? '截至回放位置' :
    source.browsing ? '截至历史片段' : skipped ? '全程 · 部分记录已略过' : warnings.partial ? '等待末行写入' : '完整对话'
  return { map, scope, progress, pending, skipped, error, retry: () => setAttempt(v => v + 1) }
}
export type Overview = ReturnType<typeof useDirections>
