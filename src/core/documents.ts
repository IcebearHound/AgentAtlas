import { array, compact, obj, str, type Obj } from './actions.ts'

const itemTypes = new Set(['usermessage','agentmessage','commandexecution','filechange','websearch',
  'imageview','plan','todolist','dynamictoolcall','mcptoolcall','collabtoolcall','collabagenttoolcall','extension'])

function notification(value: unknown, turnId?: string) {
  const row = obj(value)
  const item = row.item ? obj(row.item) : row
  if (row.method || !itemTypes.has(compact(item.type)) || str(row.type).includes('.')) return row
  const pending = ['pending','inprogress','running','started'].includes(compact(item.status))
  return {
    method: pending ? 'item/started' : 'item/completed',
    timestamp: row.timestamp,
    params: { turnId: row.turnId || turnId, item, startedAtMs: item.startedAtMs, completedAtMs: item.completedAtMs },
  }
}

// A JSON snapshot is a document, not a live log. Reuse the same item allowlist
// and decoder as the notification stream; never render the raw thread object.
function* normalize(document: unknown): Generator<Obj> {
  if (Array.isArray(document)) {
    for (const e of document) yield notification(e)
    return
  }
  const root = obj(document)
  const data = obj(root.result || root)
  const thread = obj(data.thread || data)
  const page = array(data.data)
  const turns = array(thread.turns || (Array.isArray(obj(page[0]).items) ? page : undefined))
  if (!turns.length) {
    if (page.length) for (const e of page) yield notification(e)
    else yield notification(root)
    return
  }
  yield { type: 'session_meta', payload: { id: thread.id, cwd: thread.cwd } }
  // Stored pages can be newest-first. Only reorder when all start times are explicit.
  if (turns.every(t => Number.isFinite(obj(t).startedAt))) {
    turns.sort((a,b) => Number(obj(a).startedAt) - Number(obj(b).startedAt))
  }
  for (const [i, raw] of turns.entries()) {
    const turn = obj(raw)
    const turnId = str(turn.id) || 'turn-' + i
    yield { method: 'turn/started', params: { turnId } }
    for (const e of array(turn.items)) yield notification(e, turnId)
    if (['completed','failed','interrupted','aborted','cancelled','canceled'].includes(compact(turn.status))) {
      yield { method: 'turn/completed', timestamp: turn.completedAt,
        params: { turnId, turn: { status: turn.status }, error: turn.error } }
    }
  }
}

export function documentEvents(text: string) {
  try { return normalize(JSON.parse(text)) }
  catch { return undefined } // A .json file can also be newline-delimited.
}
