import type { DirectionMap } from './directions.ts'
import { knowledgeMap, type KnowledgeMap } from './knowledge.ts'
import { buildRouteMap, projectTasks, type RouteMap, type RouteReview } from './routeMap.ts'
import type { SolutionTree } from './solutions.ts'
import type { TopicEncoder } from './topicEncoder.ts'

/** One visible snapshot only. Switching views can reuse the same inference;
 * a new replay position, scope or grouping gets a fresh projection. */
export function createRouteProjection(map: DirectionMap, title: string, review?: RouteReview, encoder?: TopicEncoder) {
  let automatic: ReturnType<typeof projectTasks> | undefined
  let reviewed: RouteMap | undefined
  let tasks: SolutionTree[] | undefined
  let knowledge: KnowledgeMap | undefined
  const infer = () => automatic ??= projectTasks(map, title, encoder)
  // Single-task mode always uses the original methods, never a review's
  // edited prefix. Without a review, both views share the whole tree.
  const full = () => review ? reviewed ??= buildRouteMap(map, title, review, encoder) : infer().routeMap
  return {
    get routeMap() { return full() },
    get automatic() { return infer().routeMap },
    get tasks() { return tasks ??= infer().tasks() },
    get knowledge() { return knowledge ??= knowledgeMap(map, review, encoder, full) },
  }
}
