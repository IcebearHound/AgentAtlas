import test from 'node:test'
import assert from 'node:assert/strict'
import { Decoder } from '../src/core/decoder.ts'
import { redact } from '../src/core/sanitize.ts'
import { command, filesIn } from '../src/core/actions.ts'
import { at, cmd, decode, item, message, row, trace } from './fixtures.ts'

test('rollout uses visible structured actions, filters private lanes and deduplicates repeated messages', () => {
  const entries = decode(
    message(0,'# AGENTS.md instructions\nsecret_developer_material','user'),
    message(0,'<environment_context>secret_environment</environment_context>','user'),
    message(0,'secret_system','developer'),
    row(0,'response_item',{type:'reasoning', summary:['secret_reasoning'], encrypted_content:'secret_encrypted'}),
    item(0,'Reasoning',{summary_text:'secret_raw',raw_content:'secret_raw'}),
    row(0,'world_state',{state:'secret_state'}),
    row(0,'response_item',{type:'custom_tool_call',name:'exec',id:'temp',call_id:'z',input:'secret_wrapper'}),
    row(0,'response_item',{type:'custom_tool_call_output',call_id:'z',output:'secret_wrapper_output'}),
    ...trace('s'),
  )
  assert.deepEqual(entries.map(e=>e.kind), ['task','note','read','edit','check','note','edit','check'])
  assert.doesNotMatch(JSON.stringify(entries), /secret_|DO NOT DISPLAY/)
  assert.match(entries[3].diff!,/^\+const ttl = 60/m)
  assert.deepEqual(entries[3].files,['src/cache.ts'])
  assert.equal(entries[4].exit,1)
  assert.equal(entries[4].duration,1002)
  assert.equal(entries[7].result,'ok')
})

test('Codex CLI JSON stream joins start/completion, agent text, changed paths and turn budget', () => {
  const entries = decode(
    {type:'thread.started',thread_id:'abc1'},
    {type:'turn.started'},
    {type:'item.started',item:{type:'command_execution',id:'1',command:'bash -lc ls',status:'in_progress'}},
    {type:'item.completed',item:{type:'command_execution',id:'1',command:'bash -lc ls',exit_code:0,aggregated_output:'example',status:'completed'}},
    {type:'item.completed',item:{type:'reasoning',id:'2',text:'NO'}},
    {type:'item.completed',item:{type:'file_change',id:'3',changes:[{kind:'update',path:'main.py'}],status:'completed'}},
    {type:'item.completed',item:{type:'agent_message',id:'4',text:'done'}},
    {type:'turn.completed',usage:{input_tokens:12,cached_input_tokens:8,output_tokens:5}},
  )
  assert.equal(entries.length,4)
  assert.equal(entries[0].origin,'exec')
  assert.equal(entries[0].output,'example')
  assert.equal(entries[1].files![0],'main.py')
  assert.equal(entries[1].diff,'')
  assert.equal(entries[3].tokens,17)
  assert.ok(!entries[0].time)
})
test('App Server notification stream recognizes v2 interactive items and ignores deltas and reasoning', () => {
  const call = (method:string,params:object) => ({method,params})
  const entries = decode(
    call('turn/started',{turn:{id:'t1'}}),
    call('item/completed',{item:{type:'userMessage',id:'start',content:[{type:'text',text:'修复超时'}]}}),
    call('item/started',{item:{id:'c', type:'commandExecution', command:'pytest -q',status:'inProgress'}}),
    call('item/commandExecution/outputDelta',{delta:'untrusted'}),
    call('item/reasoning/textDelta',{delta:'never read'}),
    call('item/completed',{item:{id:'c',type:'commandExecution',status:'failed',command:'pytest -q',exitCode:2,durationMs:16,aggregatedOutput:'2 failed'}}),
    call('item/completed',{item:{id:'x',type:'fileChange',status:'completed',changes:[{kind:{type:'update'},path:'foo.py',diff:'-a\n+b'}]}}),
    call('item/completed',{item:{id:'n',type:'agentMessage',phase:'final_answer',text:'已定位超时原因。'}}),
    call('turn/completed',{turn:{status:'completed'}}),
  )
  assert.deepEqual(entries.map(e=>e.kind),['task','check','edit','summary','end'])
  assert.equal(entries[1].result,'error')
  assert.equal(entries[1].duration,16)
  assert.equal(entries[1].output,'2 failed')
  assert.equal(entries[1].origin,'app-server')
  assert.match(entries[2].diff!,/\+b/)
})
test('legacy responses pair by call_id and preserve pending, exit and duration evidence', () => {
  const entries = decode(
    row(1,'response_item',{type:'function_call', name:'exec_command',call_id:'a',arguments:JSON.stringify({cmd:'npm test'})}),
    row(2,'response_item',{type:'custom_tool_call', name:'apply_patch',call_id:'b',input:'*** Begin Patch\n*** Update File: index.ts\n---\n+const a = true\n*** End Patch'}),
    row(3,'response_item',{type:'function_call_output',call_id:'a',output:JSON.stringify({output:'FAIL',metadata:{exit_code:1,duration_seconds:.2}})}),
    row(4,'response_item',{type:'custom_tool_call_output',call_id:'b',output:'Success. Updated 1 file'}),
    row(5,'response_item',{type:'function_call',name:'shell',call_id:'c',arguments:'{"command":["bash","-lc","cargo test"]}'}),
  )
  assert.deepEqual(entries.map(e=>e.kind),['check','edit','check'])
  assert.deepEqual(entries.map(e=>e.result),['error','ok','pending'])
  assert.equal(entries[0].time,Date.parse(at(3)))
  assert.equal(entries[0].duration,200)
  assert.deepEqual(entries[1].files,['index.ts'])
})
test('command classification is anchored; empty grep is not a failed test', () => {
  assert.equal(command('echo "npm test"',0).kind,'run')
  assert.equal(command('rg --files foo',1,'').result,'observed')
  assert.equal(command('rg --files foo',2,'not found').result,'error')
  assert.equal(command(['powershell','-Command','git restore -- src/a.ts']).kind,'revert')
  assert.equal(command(['bash','-lc','npm run build']).kind,'check')
  assert.equal(command('git diff --check').kind,'check')
  assert.equal(command('cd api && pytest').kind,'check')
  assert.equal(command('npm test; echo unrelated',0).kind,'run')
  assert.equal(command('npm test || true',0).kind,'run')
  assert.equal(command('bash -lc "pytest -q"',0).kind,'check')
  assert.equal(command("$env:BROWSER_CHANNEL='chrome'; npm run verify",1).kind,'check')
  assert.equal(command('npm run build; npm run test:extension',0).checkTarget,'npm run test:extension')
  assert.equal(command('npm test && npm run check',1).kind,'run')
  assert.equal(command('echo "npm test; npm run check"',0).kind,'run')
  assert.equal(command('git checkout -- src/服务.ts').kind,'revert')
  assert.equal(command('npm test & echo done',0).kind,'run')
  assert.equal(command('pytest-export --summary',0).kind,'run')
  assert.equal(command(['python','-c','npm test'],0).kind,'run')
  assert.equal(command('npx tsx --test tests/cli.test.ts',0).kind,'check')
  assert.equal(command('node --experimental-strip-types --test tests/example.test.ts > results.log; Get-Content results.log',0).kind,'run')
  assert.equal(command('python -m pytest; echo done',0).kind,'run')
  assert.equal(command('node --test tests/example.test.ts',0).kind,'check')
  assert.equal(command('npm run test:e2e').kind,'check')
})
test('public script titles do not expose wrapper code or structured question metadata', () => {
  const records=decode(
    item(2,'McpToolCall',{tool:'js',arguments:{title:'检查搜索栏',code:'privateBody()'}}),
    item(3,'DynamicToolCall',{tool:'js',arguments:{code:'privateBody()'}}),
    message(4,'<send_user_message_question_reply>\nnot valid\n</send_user_message_question_reply>','user'))
  assert.deepEqual(records.map(e=>e.title),['检查搜索栏','运行脚本'])
  assert.doesNotMatch(JSON.stringify(records), /privateBody|not valid/)
})
test('command paths keep Unicode, absolute prefixes, and quoted directory names',()=>{
  assert.deepEqual(filesIn('cat "D:\\源码 目录\\缓存.ts" /tmp/API/新規.py app/事务.rs:15'),['D:\\源码 目录\\缓存.ts','/tmp/API/新規.py','app/事务.rs'])
  assert.deepEqual(filesIn("rg --glob '*.ts' snapshot src/cache.ts,src/ui.ts"),['src/cache.ts','src/ui.ts'])
})
test('failure excerpts retain final diagnostics without revealing cut secrets',()=>{
  const e=command('pytest',1,'START\n'+ 'x'.repeat(5000)+'\npassword='+'z'.repeat(8000)+'\n'+'y'.repeat(3000)+'\nFAILED api/test_db.py')
  assert.equal(e.truncated,true)
  assert.match(e.output!,/^START/)
  assert.match(e.output!,/FAILED api\/test_db.py$/)
  assert.doesNotMatch(e.output!,/zzz/)
  assert.ok(e.output!.length<=6000)
})
test('duplicates on different lanes fold without erasing identical real attempts', () => {
  const events=decode(message(1,'检查一下'),item(2,'AgentMessage',{content:[{type:'Text',text:'检查一下'}]}),
    cmd(4,'npm test',1),cmd(5,'npm test',1),cmd(6,'npm test',0))
  assert.equal(events.length,4)
  assert.deepEqual(events.map(e=>e.result),['observed','error','error','ok'])
})
test('redaction runs before truncation and covers tokens, headers, URL auth, keys and local account paths', () => {
  const body = [
    'Authorization: Bearer veryprivate',
    'password=my-password',
    '"api_key": "abc123"',
    'https://alice:mypass@example.org/',
    'C:\\Users\\example_person\\Files',
    '-----BEGIN PRIVATE KEY-----\nHIDDEN\n-----END PRIVATE KEY-----',
    'OPENAI_API_KEY=sk-' + 'S'.repeat(25),
    'ghp_' + 'f'.repeat(27),
  ].join('\n')
  assert.doesNotMatch(redact(body),/veryprivate|my-password|abc123|mypass|example_person|HIDDEN|SSSS|ffff/)
  const entries=decode(cmd(1, 'echo password=not-shared',0,body))
  assert.doesNotMatch(JSON.stringify(entries),/not-shared|veryprivate|HIDDEN|SSSS|ffff/)
})
test('a malformed record does not prevent later events from appearing', () => {
  const d=new Decoder('s')
  d.read('{bad}',0)
  d.read(JSON.stringify(message(5,'ok')),10)
  assert.equal(d.invalid,1)
  assert.equal(d.entries()[0].title,'ok')
})
test('the same CLI item ID in two different turns does not overwrite history', () => {
  const events=decode({type:'turn.started'},
    {type:'item.completed',item:{type:'command_execution',id:'command_1',command:'npm test',exit_code:1}},
    {type:'turn.started'},
    {type:'item.completed',item:{type:'command_execution',id:'command_1',command:'npm test',exit_code:0}})
  assert.deepEqual(events.map(e=>e.result),['error','ok'])
})
test('untimed parallel jobs replay in completion order and keep their original IDs', () => {
  const start = { type:'command_execution', id:'job', command:'pytest' }
  const events=decode({type:'item.started',item:start},
    {type:'item.completed',item:{type:'agent_message',id:'note',text:'正在等待检查'}},
    {type:'item.completed',item:{...start,exit_code:1,aggregated_output:'FAIL'}})
  assert.deepEqual(events.map(e=>e.kind),['note','check'])
  assert.equal(events[1].output,'FAIL')
  assert.equal(events[1].id,'test:0')
})
test('legacy token snapshots are counted only once and modern usage takes precedence',()=>{
  const count = row(1,'event_msg',{type:'token_count',info:{total_token_usage:{total_tokens:1200},last_token_usage:{total_tokens:150}}})
  const usage = row(1,'token_usage_record',{usage:{total_tokens:125}})
  const old=decode(count,cmd(2,'pwd'),count,cmd(4,'ls'))
  assert.deepEqual(old.map(e=>e.tokens),[150,undefined])
  assert.equal(decode(usage,count,cmd(2,'npm test'))[0].tokens,125)
})
test('an explicit failed or cancelled item cannot pass just because a shell reported zero',()=>{
  const entries=decode(item(1,'CommandExecution',{command:'pytest',status:'failed',exit_code:0}),
    item(3,'CommandExecution',{command:'pytest',status:'cancelled',exit_code:0}))
  assert.deepEqual(entries.map(e=>e.result),['error','stopped'])
})
test('structured plan progress and retryable errors retain context without inventing a turn end',()=>{
  const records=decode(
    {method:'turn/plan/updated',params:{plan:[{step:'核对缓存',status:'pending'}]}},
    {method:'turn/plan/updated',params:{explanation:'已有复现用例',plan:[
      {step:'核对缓存',status:'completed'},{step:'运行回归',status:'inProgress'}]}},
    {method:'error',params:{error:{message:'request interrupted'},willRetry:true}},
    {type:'item.completed',item:{type:'todo_list',items:[{text:'运行回归',completed:true}]}},
    {method:'turn/completed',params:{turn:{status:'failed',error:{message:'quota reached'}}}})
  assert.deepEqual(records.map(e=>e.kind),['plan','note','tool','note','end'])
  assert.match(records[1].text!,/已有复现用例\n已完成 · 核对缓存\n进行中 · 运行回归/)
  assert.equal(records[2].result,'error')
  assert.equal(records[3].text,'已完成 · 运行回归')
  assert.equal(records[4].output,'quota reached')
})
