import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile, appendFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_RECORDS, WindowReader } from '../src/core/segments.ts'
import { projectKey, versionOf, WINDOW_SIZE, type Catalog, type Segment } from '../src/core/types.ts'
import { Observer } from '../src/host/service.ts'
import { cmd, encode, message, row, session, trace } from './fixtures.ts'

test('aligned history windows cover every line exactly once across UTF-8 boundaries', async () => {
  const lines = Array.from({length:48},(_,i)=>cmd(i+1, 'echo 检查'+i))
  const bytes=Buffer.from(encode(lines))
  const reader=new WindowReader('s')
  const current={...session(),size:bytes.length}
  const events=[]
  let end=bytes.length
  while (end>0) {
    const page=await reader.get(current,async(at,n)=>bytes.subarray(at,at+n),end,2231)
    assert.equal(page.warnings.invalid+page.warnings.oversized,0)
    assert.ok(page.start<end)
    assert.equal(page.end,end)
    events.unshift(...page.entries)
    end=page.start
  }
  assert.deepEqual(events.map(e=>e.command),lines.map((_,i)=>'echo 检查'+i))
  assert.equal(new Set(events.map(e=>e.id)).size,lines.length)
})
test('a partial append is buffered, reassembled and decoded only once',async()=>{
  const initial=encode([message(1,'任务','user'),cmd(3,'npm test',1)])
  const last=Buffer.from(encode([cmd(5,'npm test',0,'修复😀通过')]))
  const split=last.indexOf('😀')+2
  let buffer=Buffer.concat([Buffer.from(initial),last.subarray(0,split)])
  const reads:number[]=[]
  const read = async(at:number,n:number)=>{reads.push(n);return buffer.subarray(at,at+n)}
  const reader=new WindowReader('s')
  const first=await reader.get({...session(),size:buffer.length},read)
  assert.equal(first.entries.length,2)
  assert.equal(first.warnings.partial,true)
  assert.equal(first.partialFrom,Buffer.byteLength(initial))
  buffer=Buffer.concat([buffer,last.subarray(split)])
  const second=await reader.get({...session(),size:buffer.length},read)
  assert.equal(second.entries.length,3)
  assert.equal(second.entries.at(-1)!.output,'修复😀通过')
  assert.equal(second.warnings.partial,false)
  assert.equal(second.partialFrom,undefined)
  assert.equal(reads[1],last.length+1)
})
test('forward paging starts at a complete UTF-8 record and each adjacent page is disjoint',async()=>{
  const rows=Array.from({length:93},(_,i)=>cmd(i+1,'echo 日志😊'+i))
  const bytes=Buffer.from(encode(rows).trimEnd())
  const read=async(at:number,n:number)=>bytes.subarray(at,at+n)
  const s={...session(),size:bytes.length}, reader=new WindowReader('s')
  const offset=bytes.indexOf('😊42')+2
  const middle=await reader.get(s,read,{from:offset},2611)
  assert.equal(middle.entries[0].command,'echo 日志😊42')
  assert.equal(middle.start,Buffer.byteLength(encode(rows.slice(0,42))))
  const prior=await reader.get(s,read,middle.start,2611)
  assert.equal(prior.entries.at(-1)?.command,'echo 日志😊41')
  const found=[]
  let from=0
  while(from<bytes.length) {
    const page=await reader.get(s,read,{from},2611)
    assert.equal(page.start,from)
    assert.ok(page.end>page.start)
    assert.deepEqual(page.warnings,{invalid:0,oversized:0,partial:false})
    found.push(...page.entries)
    from=page.end
  }
  assert.deepEqual(found.map(e=>e.command),rows.map((_,i)=>'echo 日志😊'+i))
  await assert.rejects(reader.get(s,read,{from:bytes.length}),/位置已失效/)
})
test('random access near a multi-GB file end stays bounded and preserves exact offsets',async()=>{
  const record=Buffer.from(encode([cmd(1,'npm test'),cmd(2,'npm run check'),cmd(3,'npm run verify')]))
  const start=record.length*4_000_000
  assert.ok(start>2**31)
  let count=0
  const source=async(at:number,n:number)=>{
    count+=n
    const part=Buffer.alloc(n)
    if(n) {
      const first=at%record.length
      part.fill(Buffer.concat([record.subarray(first),record.subarray(0,first)]))
    }
    return part
  }
  const page=await new WindowReader('v').get({...session(),size:start+record.length},source,{from:start+9})
  assert.equal(page.start,start)
  assert.equal(page.entries[0].id,'v:'+start)
  assert.deepEqual(page.entries.map(e=>e.command),['npm test','npm run check','npm run verify'])
  assert.ok(count<4*1024*1024)
})
test('an un-terminated final JSON object, BOM, malformed lines and a later truncate are tolerated',async()=>{
  let data=Buffer.from('\uFEFF'+encode([cmd(1,'ls')])+'invalid\n'+JSON.stringify(message(2,'补充')))
  const read = async(at:number,n:number)=>data.subarray(at,at+n)
  const reader=new WindowReader('s')
  const a=await reader.get({...session(),size:data.length},read)
  assert.equal(a.entries.length,2)
  assert.equal(a.warnings.invalid,1)
  data=Buffer.from(encode([cmd(5,'pwd')]))
  const b=await reader.get({...session(),size:data.length},read)
  assert.deepEqual(b.entries.map(e=>e.command),['pwd'])
})
test('virtual multi-GB trace reads only a bounded tail and uses full byte offsets', async () => {
  const size=3_155_684_026
  const tail=Buffer.from(encode([cmd(1,'ls'),cmd(2,'npm test')]))
  let count=0
  const segment=await new WindowReader('s').get({...session(),size},async(_,n)=>{
    count+=n
    const chunk=Buffer.alloc(n,65)
    chunk[n-tail.length-1]=10
    tail.copy(chunk,n-tail.length)
    return chunk
  })
  assert.equal(count,WINDOW_SIZE+1)
  assert.equal(segment.entries.length,2)
  assert.equal(segment.start,size-tail.length)
  assert.equal(segment.entries[0].id,'s:'+(size-tail.length))
})
test('catalog indexes only supported files and resolves projects, archives and updated titles',async t=>{
  const root=await mkdtemp(join(tmpdir(),'atlas-fixture-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const parent=join(root,'sessions','2026','10','15')
  const archives=join(root,'archived_sessions')
  await mkdir(parent,{recursive:true})
  await mkdir(archives)
  const file=join(parent,'rollout-latest.jsonl')
  await writeFile(file,encode(trace('current','\\\\?\\D:\\Projects\\Atlas')))
  await writeFile(join(parent,'other.jsonl'),encode(trace('other')))
  await writeFile(join(parent,'rollout-invalid.jsonl'),'{}')
  await writeFile(join(archives,'rollout-old.jsonl'),encode(trace('old')))
  await writeFile(join(root,'session_index.jsonl'),encode([{id:'current',thread_name:'最早标题'},{id:'current',thread_name:'缓存测试'}]))
  const observer=new Observer(root,'d:/projects/atlas/')
  const summary=await observer.request({method:'catalog'}) as Catalog
  assert.equal(summary.sessions.length,1)
  assert.equal(summary.unavailable,1)
  assert.equal(summary.sessions[0].title,'缓存测试')
  assert.equal(summary.sessions[0].project,'Atlas')
  assert.equal(summary.sessions[0].id,summary.preferred)
  assert.equal((await observer.request({method:'catalog',archives:true}) as Catalog).sessions.length,2)
  const first=await observer.request({method:'segment',id:summary.preferred!}) as Segment
  assert.equal(first.session.model,'codex-test')
  assert.equal(first.entries.length,8)
  const version=versionOf(first.session)
  assert.equal(await observer.request({method:'segment',id:summary.preferred!,version}),null)
  const more=encode([cmd(36,'git status')])
  await appendFile(file,more)
  const changed=await observer.request({method:'segment',id:summary.preferred!,version}) as Segment
  assert.equal(changed.entries.at(-1)!.command,'git status')
  assert.equal(changed.entries.length,9)
  assert.equal(await readFile(file,'utf8'),encode(trace('current','\\\\?\\D:\\Projects\\Atlas'))+more)
  await assert.rejects(observer.request({method:'segment',id:'../anything'}))
  await assert.rejects(observer.request({method:'segment',id:summary.preferred!,end:-100}))
  await assert.rejects(observer.request({method:'project',ids:Array(20).fill(summary.preferred)}))
})
test('paths preserve POSIX case and normalize Windows separators and canonical prefixes',()=>{
  assert.equal(projectKey('D:\\Project\\A'),projectKey('d:/project/a/'))
  assert.equal(projectKey('\\\\?\\D:\\Project\\A\\'),projectKey('D:/project/A'))
  assert.notEqual(projectKey('/workspace/A'),projectKey('/workspace/a'))
})
test('catalog recognizes nested metadata after instructions but never treats instruction text as lineage',async t=>{
  const root=await mkdtemp(join(tmpdir(),'atlas-lineage-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const folder=join(root,'sessions')
  await mkdir(folder)
  const base={cwd:'/atlas',base_instructions:'"parent_thread_id": "untrusted"'}
  const records=[{...base,id:'p'},{...base,id:'f',forked_from_id:'p'},
    {...base,id:'c',source:{subagent:{thread_spawn:{parent_thread_id:'p',agent_role:'reviewer'}}}}]
  for(const data of records) await writeFile(join(folder,'rollout-'+data.id+'.jsonl'),encode([row(0,'session_meta',data)]))
  const cat=await new Observer(root,'/atlas').request({method:'catalog'}) as Catalog
  assert.equal(cat.sessions.find(s=>s.thread==='p')?.parentThread,undefined)
  assert.equal(cat.sessions.find(s=>s.thread==='f')?.parentKind,'fork')
  assert.equal(cat.sessions.find(s=>s.thread==='c')?.agentRole,'reviewer')
  assert.equal(cat.sessions.find(s=>s.thread==='c')?.parentThread,'p')
  assert.equal(cat.preferred,cat.sessions.find(s=>s.thread==='p')?.id)
})
test('redacted account names do not collapse two different projects with a common suffix',async t=>{
  const root=await mkdtemp(join(tmpdir(),'atlas-identity-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'sessions'))
  for(const name of ['first','second']) await writeFile(join(root,'sessions','rollout-'+name+'.jsonl'),encode(trace(name,'/home/'+name+'/app')))
  const observer=new Observer(root,'/home/first/app')
  const cat=await observer.request({method:'catalog'}) as Catalog
  const [one,two]=cat.sessions
  assert.equal(one.cwd,two.cwd)
  assert.notEqual(one.scope,two.scope)
  await assert.rejects(observer.request({method:'project',ids:[one.id,two.id]}),/同一个工作目录/)
  assert.equal(cat.preferred,cat.sessions.find(s=>s.thread==='first')?.id)
})
test('oversized snapshots and private-only records never create visible nodes in a segment',async()=>{
  const raw = Buffer.from(encode([row(0,'world_state',{state:'a'.repeat(4*1024*1024)}),cmd(1,'ls')]))
  const result=await new WindowReader('s').get({...session(),size:raw.length},async(at,n)=>raw.subarray(at,at+n))
  assert.equal(result.entries.length,1)
  assert.equal(result.warnings.oversized,1)
})
test('dense CLI records are paged by record count, not dropped', async () => {
  const line='{"type":"item.completed","item":{"type":"agent_message","text":"a"}}\n'
  const raw=Buffer.from(line.repeat(MAX_RECORDS+2))
  const read=async(at:number,n:number)=>raw.subarray(at,at+n)
  const reader=new WindowReader('s')
  const s={...session(),size:raw.length}
  const page=await reader.get(s,read)
  assert.equal(page.entries.length,MAX_RECORDS)
  const older=await reader.get(s,read,page.start)
  assert.equal(older.entries.length,2)
  assert.equal(older.start,0)
  const first=await reader.get(s,read,{from:0})
  assert.equal(first.entries.length,MAX_RECORDS)
  assert.equal(first.start,0)
  const last=await reader.get(s,read,{from:first.end})
  assert.deepEqual(last.entries.map(e=>e.id),page.entries.slice(-2).map(e=>e.id))
})
test('explicit trace mode watches a JSONL file without scanning the Codex directory', async t => {
  const folder=await mkdtemp(join(tmpdir(),'atlas-stream-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  const path=join(folder,'events.jsonl')
  await writeFile(path,encode([{type:'item.started',item:{type:'command_execution',id:'op',command:'pytest'}}]))
  const observer=new Observer(join(folder,'missing'),undefined,path)
  const cat=await observer.request({method:'catalog'}) as Catalog
  assert.equal(cat.sessions.length,1)
  assert.equal(cat.sessions[0].source,'trace')
  const id=cat.preferred!
  await assert.rejects(observer.request({method:'segment',id,start:0,end:10}),/无效的起始位置/)
  await assert.rejects(observer.request({method:'segment',id,start:-1}),/无效的起始位置/)
  const positioned=await observer.request({method:'segment',id,start:9}) as Segment
  assert.equal(positioned.start,0)
  assert.equal(positioned.entries.length,1)
  const first=await observer.request({method:'segment',id}) as Segment
  assert.equal(first.entries[0].result,'pending')
  await appendFile(path,encode([{type:'item.completed',item:{type:'command_execution',id:'op',command:'pytest',exit_code:0}}]))
  const second=await observer.request({method:'segment',id,version:versionOf(first.session)}) as Segment
  assert.equal(second.entries.length,1)
  assert.equal(second.entries[0].id,first.entries[0].id)
  assert.equal(second.entries[0].result,'ok')
})
test('single JSON thread snapshots and pages reuse event allowlists and restore timed turn order',async()=>{
  const turns=[
    {id:'b',startedAt:200,status:'completed',items:[
      {id:'cmd',type:'commandExecution',command:'npm test',exitCode:0},
      {id:'reason',type:'reasoning',summary:['NEVER EXPORT THIS']},
    ]},
    {id:'a',startedAt:100,status:'completed',items:[
      {id:'user',type:'userMessage',content:[{type:'text',text:'检查读视图'}]},
      {id:'cmd',type:'commandExecution',command:'npm test',exitCode:1,aggregatedOutput:'FAILED'},
    ]},
  ]
  const read=async(doc: unknown)=>{
    const data=Buffer.from(JSON.stringify(doc,null,2))
    return new WindowReader('j').get({...session(),size:data.length,source:'import',document:true},async(off,n)=>data.subarray(off,off+n))
  }
  const first=await read({id:1,result:{thread:{id:'thread-1',cwd:'/work/cache',turns}}})
  assert.equal(first.session.project,'cache')
  assert.equal(first.session.thread,'thread-1')
  assert.equal(first.session.title,'检查读视图')
  assert.equal(first.warnings.invalid,0)
  assert.deepEqual(first.entries.map(e=>e.kind),['task','check','end','check','end'])
  assert.deepEqual(first.entries.filter(e=>e.kind==='check').map(e=>e.exit),[1,0])
  assert.doesNotMatch(JSON.stringify(first),/NEVER EXPORT/)
  const paged=await read({result:{data:turns,nextCursor:'opaque'}})
  assert.deepEqual(paged.entries.map(e=>e.kind),first.entries.map(e=>e.kind))
  const events=await read([{type:'item.completed',item:{type:'agent_message',text:'可见消息'}}])
  assert.equal(events.entries[0].origin,'exec')
})
