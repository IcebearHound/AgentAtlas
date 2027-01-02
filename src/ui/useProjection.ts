import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DirectionMap } from '../core/directions.ts'
import type { TopicEncoder } from '../core/topicEncoder.ts'
import type { RouteReview } from '../core/routeMap.ts'
import { PanelTopics } from '../core/panelTopics.ts'
import { createRouteProjection } from '../core/routeProjection.ts'

type Projection = ReturnType<typeof createRouteProjection>
export function useProjection(map: DirectionMap | null, title: string, review: RouteReview | undefined,
  model: PanelTopics | TopicEncoder | undefined, view: keyof Projection | undefined, liveScope?: string) {
  const [revision, refresh] = useState(0)
  const [failure, fail] = useState<DirectionMap>()
  const last = useRef<{ scope: string; projection: Projection } | undefined>(undefined)
  const failed = failure === map
  const selected = model instanceof PanelTopics ? view : undefined
  const snapshot = useMemo(() => {
    if (!map) return
    if (!(model instanceof PanelTopics) || failed)
      return { result: createRouteProjection(map, title, review, model instanceof PanelTopics ? undefined : model) }
    if (!selected) return
    return model.project(encoder => {
      const projection = createRouteProjection(map, title, review, encoder)
      // Evaluate the visible getter within collection; keep the others lazy.
      void projection[selected]
      return projection
    })
  }, [map, title, review, model, selected, revision, failed])
  const missing = snapshot && 'missing' in snapshot ? snapshot.missing : undefined
  useEffect(() => {
    if (!map || !missing || !(model instanceof PanelTopics)) return
    let current = true
    void model.fill(missing).then(() => {
      if (current) refresh(n => n + 1)
    }, () => { if (current) fail(map) })
    return () => { current = false }
  }, [model, map, missing])
  // A live append must not unmount the tree and lose a reader's scroll or
  // open branch. Never carry this snapshot into another thread, scope or replay.
  const keep = selected === 'routeMap' && liveScope && !failed
  useLayoutEffect(() => {
    if (!keep || !liveScope || !map) last.current = undefined
    else if (snapshot?.result) last.current = { scope:liveScope, projection:snapshot.result }
  }, [keep, liveScope, map, snapshot])
  const prior = keep && last.current?.scope === liveScope ? last.current?.projection : undefined
  return { projection: snapshot?.result ?? (missing ? prior : undefined), pending: !!missing, failed }
}
