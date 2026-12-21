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

// An earlier proposal is quantified in a different turn, then named in a
// release recap. The final prompt reports two distinct unresolved issues.
export function delayedOutcome() {
  const answer = (n:number,text:string) => {
    const row = message(n,text)
    Object.assign(row.payload,{phase:'final_answer'})
    return row
  }
  return [
    message(0,'修复预览窗口','user'),answer(1,'预览窗口：默认使用并排布局，保留左右对比。'),
    message(2,'很多空的商品卡片。按类型合并这些商品卡片','user'),message(3,'我会把分组从“合并商家”改成“合并商品类别”。'),
    message(4,'优化图片上传','user'),message(5,'回放后，16 个商品类别归成 8 组，全部 120 条记录都保留了。'),
    answer(6,'- 图片上传：支持断点续传，刷新保留进度。\n- 智能合并商品卡片：使用离线模型归并商品类别，消除空白商品卡片。\n- 预览窗口：直接在预览窗口高亮重复图片，默认定位第一张。'),
    message(7,'还是有一堆空的商品卡片\n预览窗口还是会重叠','user'),
    message(8,'用户选择：有商品标题，点进去没内容','user'),message(9,'继续','user'),cmd(10,'npm test',0,'43 passed'),
  ]
}
