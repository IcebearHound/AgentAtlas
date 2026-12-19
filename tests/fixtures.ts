import type { Session } from '../src/core/types.ts'
import { Decoder } from '../src/core/decoder.ts'

export function session(id='s'): Session {
  return { id, thread: 'thread-' + id, title: '验证项目缓存', cwd: 'D:\\projects\\atlas', project: 'atlas', updated: 0, size: 0, source: 'codex' }
}
export const at = (n: number) => new Date(1700000000000 + n * 1000).toISOString()
export const row = (n: number, type: string, payload: object) => ({ timestamp: at(n), type, payload })
export const item = (n: number, type: string, fields: object, id?: string) => row(n,'event_msg', {
  type: 'item_completed', turn_id:'t1', item: { type, id: id || 'id'+n, ...fields }
})
export const message = (n: number, text: string, role='assistant') => row(n, 'response_item', {
  type: 'message', role, content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text }]
})
export const cmd = (n: number, command: string, exit_code=0, aggregated_output='done') => item(n,'CommandExecution', {
  command: ['pwsh','-Command',command], exit_code, status: exit_code ? 'failed' : 'completed', aggregated_output, duration:{secs:1, nanos:2000000}
})
export function decode(...rows: unknown[]) {
  const reader = new Decoder('test')
  for (const [i, r] of rows.entries()) reader.read(JSON.stringify(r), i * 100)
  return reader.entries()
}
export const trace = (id: string, cwd = 'D:\\projects\\atlas') => [
  row(0, 'session_meta', { id, cwd, base_instructions: 'DO NOT DISPLAY', source: 'desktop' }),
  row(1, 'event_msg', {type:'task_started',turn_id:'t1'}),
  row(1, 'turn_context', {model:'codex-test',turn_id:'t1'}),
  message(1, '修复缓存可见性', 'user'),
  item(1, 'UserMessage', {content:[{type:'text',text:'修复缓存可见性'}]}),
  message(3, '先检查缓存的过期规则。'),
  cmd(4, 'cat src/cache.ts'),
  item(6, 'FileChange', {changes:{'src/cache.ts':{type:'update',unified_diff:'@@ -1 +1 @@\n-const ttl = 30\n+const ttl = 60'}},status:'completed'}),
  cmd(10, 'npm test -- cache.test.ts',1, 'FAIL · expected snapshot 2'),
  message(14, '改用快照隔离缓存。'),
  item(16, 'FileChange', {changes:{'src/cache.ts':{type:'update',unified_diff:'@@ -2 +2 @@\n-return cache.get(key)\n+return cache.get(snapshot.id, key)'}},status:'completed'}),
  cmd(21,'npm test -- cache.test.ts',0,'PASS 2 tests'),
]
export const encode = (rows: unknown[]) => rows.map(row=>JSON.stringify(row)).join('\n') + '\n'
