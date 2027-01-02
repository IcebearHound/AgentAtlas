import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DirectionMap } from '../core/directions.ts'
import type { TopicEncoder } from '../core/topicEncoder.ts'
import type { RouteReview } from '../core/routeMap.ts'
import { PanelTopics } from '../core/panelTopics.ts'
import { createRouteProjection } from '../core/routeProjection.ts'

type Projection = ReturnType<typeof createRouteProjection>
interface LiveView {
  key: string
  pending: boolean
  scope: string
  skipped: number
  reviewAvailable: boolean
  reviewError?: string
}
export function useProjection(map: DirectionMap | null, title: string, review: RouteReview | undefined,
  model: PanelTopics | TopicEncoder | undefined, view: keyof Projection | undefined, live?: LiveView) {
  const [revision, refresh] = useState(0)
  const [failure, fail] = useState<DirectionMap>()
  const last = useRef<{ live: LiveView; projection: Projection } | undefined>(undefined)
  const prior = live && last.current?.live.key === live.key ? last.current : undefined
  // Rolling the detailed window can leave a gap of just one record. Never
  // replace a complete tree with a tail-only inference during that read.
  const fillingGap = !!(live?.pending && prior && !prior.live.pending)
  const failed = failure === map
  const selected = model instanceof PanelTopics ? view : undefined
  const snapshot = useMemo(() => {
    if (!map || fillingGap) return
    if (!(model instanceof PanelTopics) || failed)
      return { result: createRouteProjection(map, title, review, model instanceof PanelTopics ? undefined : model) }
    if (!selected) return
    return model.project(encoder => {
      const projection = createRouteProjection(map, title, review, encoder)
      // Evaluate the visible getter within collection; keep the others lazy.
      void projection[selected]
      return projection
    })
  }, [map, title, review, model, selected, revision, failed, fillingGap])
  const missing = snapshot && 'missing' in snapshot ? snapshot.missing : undefined
  useEffect(() => {
    if (!map || !missing || !(model instanceof PanelTopics)) return
    let current = true
    void model.fill(missing).then(() => {
      if (current) refresh(n => n + 1)
    }, () => { if (current) fail(map) })
    return () => { current = false }
  }, [model, map, missing])
  // Keep the toolbar and the tree from the same committed frame until
  // history AND any missing topic rows are ready. Never reuse across scopes.
  useLayoutEffect(() => {
    if (!live || !map) last.current = undefined
    else if (snapshot?.result) last.current = { live, projection:snapshot.result }
  }, [live, map, snapshot])
  const retained = fillingGap || missing ? prior : undefined
  return { projection: snapshot?.result ?? retained?.projection, retained: retained?.live, pending: !!missing || fillingGap, failed }
}
