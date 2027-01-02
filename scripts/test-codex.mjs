import { strict as assert } from 'node:assert'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { gunzipSync } from 'node:zlib'
import { appendFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve, join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium, expect } from '@playwright/test'
import { unzipSync } from 'fflate'
import { browserChannel } from './browser.ts'
import { cmd, encode, message, row, trace } from '../tests/fixtures.ts'
import { UPDATE_TOOL, UPDATE_KEY } from '../src/core/updates.ts'
import { PANEL_TOOL, PANEL_URI, panelUri, READ_TOOL, READING_TOOL, PACKET_KEY, BUILD_KEY } from '../src/core/panel.ts'
import { DESKTOP_TOOL, DESKTOP_KEY } from '../src/core/desktop.ts'

// A real local Codex app-server with an empty profile. No account, chat messages,
// user history, hooks, or inference requests are needed to exercise an entrypoint.
const bin = process.env.AGENTATLAS_CODEX || (process.platform === 'win32' ? 'codex.exe' : 'codex')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const root = await mkdtemp(join(tmpdir(), 'atlas-codex-'))
const home = join(root, '用户 配置'), cwd = join(root, '项目 A')
const logs = join(home, 'sessions')
const env = { ...process.env, CODEX_HOME: home }
for (const key in env) if (/CODEX_(THREAD|TURN)|OPENAI_API_KEY|TOKEN|AUTH/i.test(key)) delete env[key]
const options = { cwd, env, windowsHide: true }
const entry = join(home, 'agentatlas', 'agentatlas-mcp.cjs')
let installer = resolve('scripts/install-codex.mjs')
let server, browser, seq = 0
const waiting = new Map()
function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++seq
    const timeout = setTimeout(() => { waiting.delete(id); reject(new Error('Timeout: ' + method)) }, 25000)
    waiting.set(id, r => { clearTimeout(timeout); r.error ? reject(new Error(r.error.message)) : resolve(r.result) })
    server.stdin.write(JSON.stringify({ id, method, params }) + '\n')
  })
}

try {
  await Promise.all([mkdir(logs, { recursive: true }), mkdir(cwd)])
  if (process.argv[2]) {
    const files = unzipSync(await readFile(process.argv[2]))
    const dir = 'AgentAtlas-' + version + '-codex/'
    const wanted = ['README.md','LICENSE.txt','Install-Codex.cmd','scripts/install-codex.mjs','dist/agentatlas-mcp.cjs']
    assert.deepEqual(Object.keys(files).sort(), wanted.map(f => dir + f).sort())
    for (const name of wanted) {
      const dest = join(root,'kit',name)
      await mkdir(resolve(dest,'..'), { recursive: true })
      await writeFile(dest, files[dir + name])
    }
    installer = join(root,'kit','scripts','install-codex.mjs')
  }
  const run = args => execFileSync(process.execPath, [installer, ...args], { ...options, encoding: 'utf8', timeout: 35000 })
  await writeFile(join(home,'config.toml'), 'project_root_markers = [".git"]\n')
  if (process.argv[2] && process.platform === 'win32') {
    execFileSync(process.env.ComSpec, ['/d','/c','Install-Codex.cmd'],
      { ...options, cwd:dirname(dirname(installer)), input:'\r\n', timeout:45000 })
  } else run([])
  run([])
  const config = await readFile(join(home,'config.toml'), 'utf8')
  assert.match(config, /project_root_markers/)
  assert.equal((config.match(/\[mcp_servers\.agentatlas\]/g)||[]).length, 1)
  const installed = await readFile(entry)
  assert.ok(installed.equals(await readFile('dist/agentatlas-mcp.cjs')))
  assert.ok(installed.length < 10 * 1024 * 1024, 'Check for duplicate embedded model data: ' + installed.length)
  server = spawn(bin, ['app-server', '--stdio'], options)
  server.stderr.resume()
  createInterface({input:server.stdout}).on('line', line => {
    const r = JSON.parse(line)
    if (r.method || r.id == null) return
    waiting.get(r.id)?.(r)
    waiting.delete(r.id)
  })
  await rpc('initialize', {clientInfo:{name:'agentatlas_check',title:'AgentAtlas',version}, capabilities:{experimentalApi:true}})
  server.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n')
  const { thread } = await rpc('thread/start', {ephemeral:true,cwd})
  const selector = {threadId:thread.id,server:'agentatlas'}
  const info = await rpc('mcpServerStatus/list', {serverName:selector.server,threadId:selector.threadId,detail:'full'})
  const service = info.data.find(s => s.name === selector.server)
  assert.ok(service && !service.toolsError, service?.toolsError || 'No local agentatlas service')
  const tool = service.tools[PANEL_TOOL]
  assert.equal(tool.title, 'AgentAtlas')
  assert.equal(tool.annotations.readOnlyHint,true)
  assert.equal(tool._meta.ui.resourceUri, panelUri(version))
  assert.ok(tool._meta.ui.resourceUri.includes(version))
  assert.deepEqual(tool._meta['openai/ui'].entrypoints, [{type:'thread'}])
  assert.deepEqual(tool._meta.ui.entrypoints, [{type:'thread'}])
  assert.deepEqual(service.tools[READ_TOOL]._meta.ui.visibility, ['app'])
  assert.deepEqual(service.tools[READING_TOOL]._meta.ui.visibility, ['app'])
  assert.equal(service.tools[READING_TOOL].annotations.readOnlyHint, false)
  assert.equal(service.serverInfo.version, version)
  const call = (tool,args) => rpc('mcpServer/tool/call', {...selector,tool,arguments:args})
  assert.deepEqual(service.tools[DESKTOP_TOOL]._meta.ui.visibility, ['app'])
  assert.equal(service.tools[DESKTOP_TOOL].annotations.readOnlyHint,false)
  const desktop = async request => (await call(DESKTOP_TOOL,{request}))._meta[DESKTOP_KEY]
  if (process.platform === 'win32') {
    assert.equal((await desktop({action:'configure',enabled:false})).enabled,false)
    assert.match((await desktop({action:'open'})).error,/仅插件/)
    assert.equal((await call(DESKTOP_TOOL,{request:{action:'open',id:'../../agentatlas'}})).isError,true)
    assert.equal((await desktop({action:'configure',enabled:true})).enabled,true)
  }
  assert.deepEqual(service.tools[UPDATE_TOOL]._meta.ui.visibility, ['app'])
  assert.equal(service.tools[UPDATE_TOOL].annotations.readOnlyHint, false)
  const update = async request => (await call(UPDATE_TOOL, {request}))._meta[UPDATE_KEY]
  assert.equal((await update({action:'configure',enabled:false})).enabled,false)
  assert.equal((await update({action:'auto'})).checked,undefined)
  assert.equal((await update({action:'status'})).running,version)
  assert.ok((await update({action:'apply',version:'99.0.0'})).error)
  const activation = await call(PANEL_TOOL,{})
  assert.ok(!activation.isError)
  const { contents } = await rpc('mcpServer/resource/read',{...selector,uri:tool._meta.ui.resourceUri})
  assert.equal(contents[0].mimeType,'text/html;profile=mcp-app')
  assert.deepEqual(contents[0]._meta.ui.csp.connectDomains,[])
  assert.ok(contents[0].text.includes('<title>AgentAtlas</title>'))
  const model = await readFile('assets/topics.bin')
  const start = 8 + model.readUInt32LE(4)
  const size = Buffer.byteLength(contents[0].text)
  assert.ok(size < 1.5 * 1024 * 1024, 'Panel startup payload grew: ' + size)
  assert.doesNotMatch(contents[0].text, /data:font\//)
  const vocab = contents[0].text.match(/id="topics"[^>]*>vocab\.gz:([^<]+)</)?.[1]
  assert.ok(vocab)
  assert.deepEqual(gunzipSync(Buffer.from(vocab, 'base64')), model.subarray(0,start))
  const rows = async (indices, build = version) => call(READ_TOOL,{ request:{method:'topicRows', version:build, indices} })
  const batch = await rows([50,2])
  assert.deepEqual(batch.content,[])
  assert.deepEqual(Buffer.from(batch._meta[PACKET_KEY].rows,'base64'),Buffer.concat([50,2].map(
    i => model.subarray(start+68*i,start+68*(i+1)))))
  for (const invalid of [[],[-1],[.5],[1000000],Array(4097).fill(0)]) assert.ok((await rows(invalid)).isError)
  assert.ok((await rows([0],'99.0.0')).isError)
  // A pre-optimization host can't dispatch row requests after an in-place
  // upgrade. Its no-argument factory still returns all model bytes inline.
  const previousHost = (await import('node:module')).createRequire(import.meta.url)(entry).codexPanel()
  assert.ok(previousHost.html.includes(model.toString('base64')))
  const legacy = await rpc('mcpServer/resource/read',{...selector,uri:PANEL_URI})
  assert.equal(legacy.contents[0].uri,PANEL_URI)
  assert.ok(legacy.contents[0].text===contents[0].text)
  console.log('PASS: installed in isolated CODEX_HOME, Codex discovered one AgentAtlas thread entry, invoked {} and loaded its UI.')
  const current = join(logs,'rollout-' + thread.id + '.jsonl')
  await writeFile(join(logs,'rollout-sibling.jsonl'),encode(trace('sibling',cwd)))
  await writeFile(join(home,'session_index.jsonl'),encode([
    {id:'sibling',thread_name:'不要自动打开的同目录会话'}, {id:thread.id,thread_name:'本轮缓存诊断'},
  ]))
  const read = async request => {
    const result = await call(READ_TOOL,{request})
    assert.deepEqual(result.content,[])
    assert.equal(result._meta[BUILD_KEY],version)
    assert.equal(result.structuredContent,undefined)
    assert.ok(!result.isError)
    return result
  }
  const initial = (await read({method:'current'}))._meta[PACKET_KEY].data
  assert.equal(initial.threadState,'pending')
  assert.deepEqual(initial.sessions,[])
  assert.equal((await call(READ_TOOL,{request:{method:'segment',id:'../../config.toml'}})).isError,true)
  assert.equal((await call(READ_TOOL,{request:{method:'sides',id:'../../config.toml'}})).isError,true)
  assert.equal((await call(READ_TOOL,{request:{method:'directions',id:'../../config.toml',from:0,until:1}})).isError,true)
  // Exercise the real HTML in a narrow sandbox. Only the iframe host is emulated;
  // tools/call requests go through the live Codex API above.
  browser = await chromium.launch({channel:browserChannel})
  const page = await browser.newPage({viewport:{width:410,height:770},locale:'zh-CN',reducedMotion:'reduce'})
  const errors = [], network = []
  let compressed = false, rowBytes = 0
  page.on('pageerror',e=>errors.push(e.message))
  // Give Chrome a real origin for the parent of an opaque-origin srcdoc frame.
  // Fulfil the one host document in memory; no request may leave this test.
  const host = 'https://codex-panel.test/'
  await page.route('**/*',route=>{
    const r = route.request()
    if (r.url() === host && r.isNavigationRequest() && r.frame() === page.mainFrame()) {
      return route.fulfill({contentType:'text/html',body:'<style>*{margin:0;border:0}iframe{width:100vw;height:100vh;display:block}</style><iframe sandbox="allow-scripts"></iframe>'})
    }
    network.push(r.url())
    return route.abort()
  })
  // Emulate an older UI still open after an upgrade, then the refreshed
  // version. The actual server's build marker is checked by read() above.
  let updatedBuild = '99.0.0'
  const readingWrites = []
  let launch
  await page.exposeFunction('panelRead',async (tool,args) => {
    if (tool === DESKTOP_TOOL) {
      if (args.request.action === 'open') {
        launch = args.request
        return { content: [], _meta: { [DESKTOP_KEY]: { supported:true,enabled:true } } }
      }
      return call(tool,args)
    }
    if (tool === UPDATE_TOOL) return call(tool,args)
    if (tool === READING_TOOL) {
      const result = await call(tool,args)
      readingWrites.push(result.isError ? 'error' : args.request.action)
      return result
    }
    assert.equal(tool, READ_TOOL)
    const result = await read(args.request)
    if (args.request.method === 'topicRows') {
      const keys = args.request.indices
      assert.deepEqual(keys, [...new Set(keys)].sort((a,b)=>a-b))
      rowBytes += result._meta[PACKET_KEY].rows.length
    }
    if (result._meta[PACKET_KEY].gzip) compressed = true
    if (updatedBuild) result._meta[BUILD_KEY]=updatedBuild
    return result
  })
  await page.goto(host)
  await page.evaluate(({ html, tool, activation })=>{
    const frame = document.querySelector('iframe')
    window.addEventListener('message',async ({data,source})=>{
      if(source!==frame.contentWindow || data?.jsonrpc!=='2.0')return
      const send = msg => source.postMessage({jsonrpc:'2.0',...msg},'*')
      const {method,params,id} = data
      if(method==='ui/initialize'){
        send({id,result:{protocolVersion:params.protocolVersion,hostInfo:{name:'panel-test',version:'1'},
          hostCapabilities:{serverTools:{},message:{text:{}},experimental:{'openai/message':{}}},
          hostContext:{displayMode:'fullscreen',theme:'light',toolInfo:{tool}}}})
      }else if(method==='ui/message'){
        ;(window.drafts ||= []).push(params)
        send({id,result:{}})
      }else if(method==='ui/notifications/initialized'){
        send({method:'ui/notifications/tool-input',params:{arguments:{}}})
        send({method:'ui/notifications/tool-result',params:activation})
      }else if(method==='tools/call'){
        try { send({id,result:await window.panelRead(params.name,params.arguments)}) }
        catch(e){send({id,error:{code:-32603,message:String(e)}})}
      }else if(id!=null) send({id,error:{code:-32601,message:'Unsupported method'}})
    })
    frame.srcdoc=html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; font-src \'none\'; img-src data:">')
  },{html:contents[0].text,tool,activation})
  const p=page.frameLocator('iframe')
  const action=name=>p.getByRole('button',{name,exact:true})
  const shot=async name=>{
    if(!process.env.ATLAS_PREVIEW) return
    await p.locator('body').evaluate(async()=>{ await document.fonts.ready; await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))) })
    await page.screenshot({animations:'disabled',path:join(process.env.ATLAS_PREVIEW,'panel-'+name+'.png')})
  }
  try {
    await expect(p.getByText('正在等待本对话的记录')).toBeVisible()
    assert.equal(rowBytes,0)
    await expect(p.locator('.build-notice')).toContainText('本机已安装 '+updatedBuild)
    await action('查看设置').click()
    await expect(action('版本与更新')).toHaveAttribute('aria-expanded','true')
    await action('关闭弹窗').click()
    updatedBuild = undefined
    await expect(p.locator('body')).not.toContainText('不要自动打开的同目录会话')
    const events=trace(thread.id,cwd)
    await writeFile(current, encode(events.slice(0,1)))
    await appendFile(join(logs,'rollout-sibling.jsonl'),encode([cmd(80,'npm test irrelevant')]))
    const matched = (await read({method:'current'}))._meta[PACKET_KEY].data
    assert.equal(matched.threadState,'matched')
    assert.deepEqual(matched.sessions.map(s=>s.thread), [thread.id])
    const sideFile = join(logs,'rollout-side.jsonl')
    await writeFile(sideFile,encode([row(0,'session_meta',{id:'attached',cwd,
      forked_from_id:thread.id,attached_thread:true,forked_from_ordinal_exclusive:1})]))
    const children = (await read({method:'sides',id:matched.preferred}))._meta[PACKET_KEY].data
    assert.deepEqual(children.sessions.map(s=>[s.thread,s.parentKind]),[['attached','side']])
    await rm(sideFile)
    await expect(p.getByTestId('switch')).toHaveText('本轮缓存诊断',{timeout:15000})
    if (process.platform === 'win32') {
      await action('打开 AgentAtlas App').click()
      await expect.poll(()=>launch?.id).toBe(matched.preferred)
      await action('偏好设置').click()
      await p.getByRole('switch',{name:'仅插件模式'}).click()
      await action('仅用插件').click()
      await expect(action('打开 AgentAtlas App')).toHaveCount(0)
      assert.equal((await desktop({action:'status'})).enabled,false)
      await p.getByRole('switch',{name:'仅插件模式'}).click()
      await expect(action('打开 AgentAtlas App')).toHaveCount(1)
      await page.keyboard.press('Escape')
    }
    await expect(p.locator('.thread-match')).toHaveText('本对话')
    await expect(p.locator('.panel-build')).toHaveText('v'+version)
    await expect(p.locator('.build-notice')).toHaveCount(0)
    await expect(p.getByText('本对话还没有可展示的事件')).toBeVisible()
    await appendFile(current, encode(events.slice(1,5)))
    await expect(p.locator('.route-wait')).toContainText('修复缓存可见性',{timeout:8000})
    await expect(p.locator('.branch-option')).toHaveCount(0)
    const pane = await p.locator('.branch-scroll').elementHandle()
    await appendFile(current, encode(events.slice(5)))
    await expect(action('路线树')).toHaveAttribute('aria-current','page')
    await expect(p.locator('.branch-option strong')).toHaveText(['ttl：30 → 60','快照隔离缓存'],{timeout:10000})
    assert.ok(await pane.evaluate(el=>el.isConnected))
    await expect(p.locator('.route-unread')).toHaveText('未读 2')
    await p.locator('.branch-option').first().click()
    await expect(p.locator('.route-unread')).toHaveText('未读 1')
    // Recreate the opaque frame: neither localStorage nor the old JS heap
    // can carry the read position into the new panel.
    const file = join(home,'agentatlas','route-reads.json')
    await expect.poll(()=>readingWrites,{timeout:15000}).toEqual(['save','save'])
    assert.equal(Object.keys(JSON.parse(await readFile(file,'utf8'))[matched.preferred].opened).length,1)
    assert.doesNotMatch(await readFile(file,'utf8'),/缓存|ttl|npm test/)
    await page.evaluate(()=>{ const frame=document.querySelector('iframe'); frame.srcdoc=frame.srcdoc })
    await expect(p.locator('.route-unread')).toHaveText('未读 1',{timeout:15000})
    await expect(p.locator('.route-knot[data-unread] .branch-option strong')).toHaveText(['快照隔离缓存'])
    assert.ok(rowBytes > 0 && rowBytes < 64*1024)
    await expect(p.locator('body')).not.toContainText('主题模型读取失败')
    console.log('PASS: panel HTML %d bytes; first matching trace requested %d bytes of base64 rows.',size,rowBytes)
    await shot('start')
    const menu = label => p.getByRole('menuitem',{name:label,exact:true})
    const option = p.locator('.branch-option').last()
    for (const label of ['添加到对话','添加到新侧边聊天','添加到新对话']) {
      await option.click({button:'right'})
      await menu(label).click()
    }
    await expect.poll(()=>page.evaluate(()=>window.drafts?.length)).toBe(3)
    const drafts = await page.evaluate(()=>window.drafts)
    assert.deepEqual(drafts.map(d=>d._meta['openai/message']), [
      {target:'active',send:false}, {target:'active',send:false}, {target:'new',send:false},
    ])
    assert.match(drafts[1].content[0].text,/^\/side 快照隔离缓存/)
    assert.ok(drafts.every(d=>d.role==='user' && !JSON.stringify(d).includes('npm test')))
    await action('单任务').click()
    await expect(p.locator('.method-node strong')).toHaveText(['ttl：30 → 60','快照隔离缓存'],{timeout:10000})
    await expect(p.locator('.solution-open')).toContainText('尚无最终采用')
    await action('查看全程路线树').click()
    await action('对话概览').click()
    await expect(p.locator('.route-goal')).toHaveCount(1,{timeout:10000})
    await expect(p.locator('.option-head h4')).toHaveText(['先检查缓存的过期规则','改用快照隔离缓存'])
    await expect(p.locator('.goal-top')).not.toContainText('npm test')
    await expect(p.locator('.route-option').first()).toContainText('expected snapshot 2')
    await expect(p.locator('.route-option').last()).toContainText('增加参数 snapshot.id')
    await shot('directions')
    await action('收起全部').click()
    await expect(p.locator('.fork-title')).toHaveText(['先检查缓存的过期规则','改用快照隔离缓存'])
    await action('执行树').click()
    await expect(p.locator('.exec-root')).toContainText('修复缓存可见性')
    await expect(p.locator('.execution-field .viewport')).toBeVisible()
    await expect(p.locator('.exec-result').last()).toContainText('同项复验通过')
    await action('操作明细').click()
    await expect(p.locator('.map-wrap .viewport')).toBeVisible()
    await action('切换到大纲').click()
    await expect(p.locator('.outline-row')).toHaveCount(4,{timeout:10000})
    console.log('PASS: waits for the host thread even with a newer sibling; no unrelated fallback or model-visible evidence.')
  } catch(e){
    console.error(errors, (await p.locator('body').innerText({timeout:1000})).slice(0,350))
    throw e
  }
  await shot('tree')
  const theme = async value => {
    await page.evaluate(theme => document.querySelector('iframe').contentWindow.postMessage({
      jsonrpc:'2.0',method:'ui/notifications/host-context-changed',params:{theme},
    },'*'), value)
    await expect(p.locator('html')).toHaveAttribute('data-theme',value)
    await expect(p.locator('.outline-row.chosen strong')).toHaveCSS('color',
      value === 'dark' ? 'rgb(235, 237, 248)' : 'rgb(24, 28, 43)')
  }
  await theme('dark')
  await shot('dark')
  await theme('light')
  await action('知识边界').click()
  await expect(p.locator('.knowledge-goals')).toContainText('修复缓存可见性')
  await expect(p.locator('.knowledge-scope')).toContainText('仅此对话')
  await action('技术细节').click()
  await expect(action('我的掌握')).toBeVisible()
  await shot('knowledge')
  await action('返回上一步').click()
  await expect(p.locator('.knowledge-goals')).toBeVisible()
  await action('对话树').click()
  await expect(p.locator('.chat-question').last()).toContainText('修复缓存可见性')
  await expect(p.locator('.chat-responses').last()).toContainText('快照隔离缓存')
  await shot('messages')
  await action('探索日志').click()
  await action('失败复盘').click()
  await expect(p.getByRole('dialog')).toContainText('同命令重试')
  await shot('review')
  await action('关闭弹窗').click()
  await action('切换项目与会话').click()
  await p.locator('.project-list').getByText('项目 A',{exact:true}).click()
  await p.getByText('查看项目总览',{exact:true}).click()
  await expect(p.locator('.project-row')).toHaveCount(2)
  await action('知识对照').click()
  await expect(p.locator('.project-overview')).toContainText('本轮缓存诊断')
  await shot('project')
  await action('返回对话').click()
  await action('切换项目与会话').click()
  await p.getByText('不要自动打开的同目录会话',{exact:true}).click()
  await expect(p.getByTestId('switch')).toHaveText('不要自动打开的同目录会话')
  await action('回到本对话').click()
  await expect(p.getByTestId('switch')).toHaveText('本轮缓存诊断')
  await appendFile(current,encode([
    ...Array.from({length:26},(_,i)=>cmd(26+i,'node verify.js '+i,0,'test output '.repeat(270))),
    cmd(55,'npm run check',0,'All 26 checks passed'),
  ]))
  await action('探索日志').click()
  await p.getByPlaceholder('搜索命令、文件和输出').fill('npm run check')
  await expect(p.locator('.log-item')).toHaveCount(1,{timeout:10000})
  await p.locator('.log-toggle').click()
  await expect(p.locator('.log-detail')).toContainText('All 26 checks passed')
  assert.equal(compressed,true)
  await action('导出').click()
  await action('导出 Markdown').click()
  await expect(p.getByLabel('报告内容')).toHaveValue(/本轮缓存诊断/)
  await action('关闭弹窗').click()
  // Outgrow the detailed window, including when the oldest goal is not in it.
  await appendFile(current,encode([
    message(56,'缓存已经按事务快照隔离，跨版本读取检查通过。'),
    ...Array.from({length:5000},(_,i)=>row(57+i,'event_msg',{type:'ignored'})),
    message(5060,'把向量查询的 P95 延迟降到 50 ms 以内。','user'),
    message(5061,'先试降低搜索宽度。'),
    cmd(5062,'./bench --sample 5000',0,'P95: 78 ms  Recall@10: 91.2%'),
    message(5063,'召回率只有 91.2%，不满足 95% 的要求，已排除。改用批量读取向量 ID。'),
    cmd(5064,'./bench --sample 5000',0,'P95: 38 ms  Recall@10: 97.8%'),
    message(5065,'实测 P95 从 126 ms 降到 38 ms，召回率保持在 97.8%。'),
    message(5066,'增加并发回归测试。','user'),
    message(5067,'我加了快照一致性检查。'),
    message(5068,'我补了队列压力测试。'),
    message(5069,'并发写入下的 400 项断言已全部通过。'),
    cmd(5070,'npm test -- regress',0,'400 assertions · 0 failed'),
    message(5071,'高峰期查询仍会超时。我要验证线程池是否是瓶颈。','user'),
    message(5072,'我会固定并发数，对比队列等待时间和实际查询耗时。'),
  ]))
  await action('路线树').click()
  await action('对话概览').click()
  await expect(p.locator('.route-goal')).toHaveCount(4,{timeout:15000})
  await expect(p.locator('.focus-scope')).toHaveText('完整对话')
  await expect(p.locator('.route-focus')).toContainText('高峰期查询仍会超时')
  await expect(p.locator('.route-focus')).toContainText('对比队列等待时间')
  await expect(p.locator('.goal-top').first()).toContainText('修复缓存可见性')
  await expect(p.locator('.goal-top').nth(1)).toContainText('已排除')
  await expect(p.locator('.goal-top').nth(1)).toContainText('38 ms')
  await expect(p.locator('.goal-stages')).toContainText('快照一致性检查')
  await expect(p.locator('.route-board')).not.toContainText('npm test')
  await action('偏好设置').click()
  await expect(p.getByRole('dialog')).toContainText('AgentAtlas ' + version)
  await expect(action('版本与更新')).toContainText('仅手动检查')
  await shot('preferences')
  await action('版本与更新').click()
  await expect(p.getByRole('switch',{ name:'自动检查更新' })).not.toBeChecked()
  await shot('settings')
  await action('关闭弹窗').click()
  await page.setViewportSize({width:660,height:970})
  await shot('routes')
  await action('搜索当前会话').click()
  await p.getByPlaceholder('搜索目标、方案、取舍或结果').fill('批量读取')
  await expect(p.locator('.route-goal')).toHaveCount(1)
  await action('关闭方向搜索').click()
  await action('导出').click()
  const notes = p.getByRole('textbox',{name:'方向摘要'})
  await expect(notes).toHaveValue(/修复缓存可见性[\s\S]+不满足 95%[\s\S]+验证线程池/)
  await expect(notes).not.toHaveValue(/npm test|verify\.js|ignored/)
  await action('关闭弹窗').click()
  await p.locator('.goal-top').first().click()
  await p.locator('.route-request').first().click()
  await expect(p.locator('.record[open] .original')).toHaveText('修复缓存可见性')
  await action('路线树').click()
  await action('对话概览').click()
  await expect(p.locator('.focus-scope')).toHaveText('截至历史片段')
  await expect(p.locator('.route-board')).not.toContainText('线程池')
  await action('回到全程').click()
  await expect(p.locator('.route-goal')).toHaveCount(4)
  await expect(p.locator('.focus-scope')).toHaveText('完整对话')
  console.log('PASS: live direction map, full history across 5,000 records, pivots, search, focused export and cross-window evidence.')
  await action('路线树').click()
  await expect(action('查看全程路线树')).toHaveAttribute('aria-pressed','true')
  await expect(p.locator('.branch-option strong')).toContainText(['ttl：30 → 60','快照隔离缓存','降低搜索宽度','批量读取向量 ID'])
  await expect(p.locator('.branch-option strong')).toContainText(['快照一致性检查','队列压力测试','固定并发数','对比队列等待时间和实际查询耗时'])
  await expect(p.locator('.route-omitted')).toHaveCount(0)
  await shot('full-tree')
  await action('单任务').click()
  // The inspected first problem remains selected over an evidence round-trip.
  await expect(p.locator('.solution-root')).toContainText('修复缓存可见性')
  await action('最新任务').click()
  const board = await p.locator('.solution-board').elementHandle()
  await appendFile(current,encode([
    message(5100,'让协作文档在 300 ms 内收到更新','user'),
    message(5101,'先试短轮询，因为可以复用现有接口。'),
    message(5102,'实测 P95 为 2.1 秒，放弃。'),
    message(5103,'改用 WebSocket，因为可以双向通信。'),
    message(5104,'发现旧代理不支持协议升级，放弃。'),
    message(5105,'改用服务端推送，因为只需单向通知。'),
    message(5106,'实测 P95 为 160 ms，但重连时丢失消息。'),
    message(5107,'在服务端推送基础上增加断线续传，为了补齐重连期间的消息。'),
    message(5108,'实测 P95 为 180 ms，重连后零丢失。最终采用带断线续传的服务端推送，因为延迟达标且没有漏消息。'),
  ]))
  await expect(p.locator('.task-menu option')).toHaveCount(5,{timeout:15000})
  assert.ok(await board.evaluate(el=>el.isConnected))
  await expect(p.locator('.solution-winner')).toContainText('服务端推送 → 增加断线续传')
  await expect(p.locator('.method-node strong')).toHaveText(['短轮询','WebSocket','服务端推送','增加断线续传'])
  await expect(p.locator('.solution-root')).toHaveCount(1)
  await expect(p.locator('.solution-edges g.winner path')).toHaveCount(2)
  await expect(p.locator('.solution-inspector')).toContainText('延迟达标且没有漏消息')
  await shot('decisions')
  await action('路线：WebSocket').click()
  await expect(p.locator('.solution-inspector')).toContainText('旧代理不支持协议升级')
  await expect(p.locator('.solution-inspector')).toContainText('可以双向通信')
  await p.locator('.task-menu select').selectOption({index:1})
  await expect(p.locator('.method-node')).toHaveCount(2)
  await expect(p.locator('.solution-board')).not.toContainText('WebSocket')
  await expect(p.locator('.solution-winner')).toHaveCount(0)
  await p.locator('.task-menu select').selectOption({index:0})
  await expect(p.locator('.method-node').first()).toContainText('ttl')
  await p.locator('.solution-root').click()
  await expect(p.locator('.record[open] .original')).toHaveText('修复缓存可见性')
  console.log('PASS: one problem, three alternatives, one refinement, reasons and final choice, including inspected evidence across windows.')
  // A valid local review complements (rather than replacing) the later tasks.
  const prefix=trace(thread.id,cwd)
  const through=Buffer.byteLength(encode(prefix.slice(0,9)))
  const folder=join(home,'agentatlas','routes')
  await mkdir(folder)
  await writeFile(join(folder,thread.id+'.json'),JSON.stringify({
    format:'agentatlas/routes-1',thread:thread.id,through,title:'缓存方案复盘',
    nodes:[{id:'key',title:'缓存键设计'},{id:'snapshot',parent:'key',title:'按快照隔离',detail:{
      state:'tried',why:'避免读到旧值',finding:'同一检查重试通过',decision:'未记录最终决定',
      evidence:[{offset:through,excerpt:'改用快照隔离缓存'}],
    }}],
  }))
  await action('路线树').click()
  await action('查看全程路线树').click()
  await expect(p.locator('.route-overview')).not.toContainText('本地复盘')
  await action('回到全程').click()
  await expect(p.locator('.route-totals')).toContainText('本地复盘 1',{timeout:15000})
  await expect(p.locator('.branch-option strong')).toContainText(['按快照隔离','短轮询','增加断线续传'])
  await action('按快照隔离 · 已尝试').click()
  await expect(p.locator('.route-source')).toContainText('引文已匹配')
  await p.locator('.route-citations button').first().click()
  await expect(p.locator('.record[open] .original')).toContainText('改用快照隔离缓存')
  await action('返回全程路线树').click()
  await expect(action('按快照隔离 · 已尝试')).toHaveAttribute('aria-pressed','true',{timeout:15000})
  console.log('PASS: exact local review, later automatic routes, historical isolation and return to selected evidence.')
  assert.deepEqual(errors,[])
  assert.deepEqual(network,[])
  console.log('PASS: isolated frame, host themes, project matrix, return, review, knowledge, compressed updates and report fallback.')
  const invalid = await call(READING_TOOL,{ request:{action:'save',id:'../../config.toml',value:{through:{},opened:{}}} })
  assert.ok(invalid.isError)
  const cleared = await call(READING_TOOL,{request:{action:'clear'}})
  assert.ok(!cleared.isError)
  assert.deepEqual(JSON.parse(await readFile(join(home,'agentatlas','route-reads.json'),'utf8')), {})
  run(['--remove'])
  assert.doesNotMatch(await readFile(join(home,'config.toml'),'utf8'), /mcp_servers\.agentatlas/)
  assert.ok((await readFile(current,'utf8')).includes('npm run check'))
  const conflict = '[mcp_servers.agentatlas]\ncommand = "some-other-tool"\n'
  await writeFile(join(home,'config.toml'),conflict)
  for (const args of [[],['--remove']]) {
    assert.throws(()=>execFileSync(process.execPath,[installer,...args],{...options,stdio:'pipe',timeout:35000}),
      e=>e.status===1 && e.stderr.toString().includes('已有不同的 agentatlas 注册'))
    assert.equal(await readFile(join(home,'config.toml'),'utf8'),conflict)
  }
  console.log('PASS: reversible registration, synthetic logs and other registrations preserved.')
} finally {
  await browser?.close()
  if (server?.pid && server.exitCode == null) {
    const close=once(server,'close')
    server.stdin.end()
    const stop=setTimeout(()=>{if (server.exitCode==null) server.kill()},3200)
    await close
    clearTimeout(stop)
  }
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:400})
}
