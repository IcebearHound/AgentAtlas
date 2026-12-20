import { strict as assert } from 'node:assert'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { appendFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve, join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium, expect } from '@playwright/test'
import { unzipSync } from 'fflate'
import { browserChannel } from './browser.ts'
import { cmd, encode, trace } from '../tests/fixtures.ts'
import { PANEL_TOOL, PANEL_URI, READ_TOOL, PACKET_KEY } from '../src/core/panel.ts'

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
  assert.ok((await readFile(entry)).equals(await readFile('dist/agentatlas-mcp.cjs')))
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
  assert.equal(tool._meta.ui.resourceUri, PANEL_URI)
  assert.deepEqual(tool._meta['openai/ui'].entrypoints, [{type:'thread'}])
  assert.deepEqual(tool._meta.ui.entrypoints, [{type:'thread'}])
  assert.deepEqual(service.tools[READ_TOOL]._meta.ui.visibility, ['app'])
  assert.equal(service.serverInfo.version, version)
  const call = (tool,args) => rpc('mcpServer/tool/call', {...selector,tool,arguments:args})
  const activation = await call(PANEL_TOOL,{})
  assert.ok(!activation.isError)
  const { contents } = await rpc('mcpServer/resource/read',{...selector,uri:tool._meta.ui.resourceUri})
  assert.equal(contents[0].mimeType,'text/html;profile=mcp-app')
  assert.deepEqual(contents[0]._meta.ui.csp.connectDomains,[])
  assert.ok(contents[0].text.includes('<title>AgentAtlas</title>'))
  console.log('PASS: installed in isolated CODEX_HOME, Codex discovered one AgentAtlas thread entry, invoked {} and loaded its UI.')
  const current = join(logs,'rollout-' + thread.id + '.jsonl')
  await writeFile(join(logs,'rollout-sibling.jsonl'),encode(trace('sibling',cwd)))
  await writeFile(join(home,'session_index.jsonl'),encode([
    {id:'sibling',thread_name:'不要自动打开的同目录会话'}, {id:thread.id,thread_name:'本轮缓存诊断'},
  ]))
  const read = async request => {
    const result = await call(READ_TOOL,{request})
    assert.deepEqual(result.content,[])
    assert.equal(result.structuredContent,undefined)
    assert.ok(!result.isError)
    return result
  }
  const initial = (await read({method:'current'}))._meta[PACKET_KEY].data
  assert.equal(initial.threadState,'pending')
  assert.deepEqual(initial.sessions,[])
  assert.equal((await call(READ_TOOL,{request:{method:'segment',id:'../../config.toml'}})).isError,true)
  // Exercise the real HTML in a narrow sandbox. Only the iframe host is emulated;
  // tools/call requests go through the live Codex API above.
  browser = await chromium.launch({channel:browserChannel})
  const page = await browser.newPage({viewport:{width:410,height:770},locale:'zh-CN',reducedMotion:'reduce'})
  const errors = [], network = []
  let compressed = false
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
  await page.exposeFunction('panelRead',async (tool,args) => {
    assert.equal(tool, READ_TOOL)
    const result = await read(args.request)
    if (result._meta[PACKET_KEY].gzip) compressed = true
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
          hostCapabilities:{serverTools:{}},hostContext:{displayMode:'fullscreen',theme:'light',toolInfo:{tool}}}})
      }else if(method==='ui/notifications/initialized'){
        send({method:'ui/notifications/tool-input',params:{arguments:{}}})
        send({method:'ui/notifications/tool-result',params:activation})
      }else if(method==='tools/call'){
        try { send({id,result:await window.panelRead(params.name,params.arguments)}) }
        catch(e){send({id,error:{code:-32603,message:String(e)}})}
      }else if(id!=null) send({id,error:{code:-32601,message:'Unsupported method'}})
    })
    frame.srcdoc=html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; font-src data:; img-src data:">')
  },{html:contents[0].text,tool,activation})
  const p=page.frameLocator('iframe')
  const action=name=>p.getByRole('button',{name,exact:true})
  const shot=async name=>{if(process.env.ATLAS_PREVIEW) await page.screenshot({animations:'disabled',path:join(process.env.ATLAS_PREVIEW,'panel-'+name+'.png')})}
  try {
    await expect(p.getByText('正在等待本对话的记录')).toBeVisible()
    await expect(p.locator('body')).not.toContainText('不要自动打开的同目录会话')
    const events=trace(thread.id,cwd)
    await writeFile(current, encode(events.slice(0,1)))
    await appendFile(join(logs,'rollout-sibling.jsonl'),encode([cmd(80,'npm test irrelevant')]))
    const matched = (await read({method:'current'}))._meta[PACKET_KEY].data
    assert.equal(matched.threadState,'matched')
    assert.deepEqual(matched.sessions.map(s=>s.thread), [thread.id])
    await expect(p.getByTestId('switch')).toHaveText('本轮缓存诊断',{timeout:15000})
    await expect(p.locator('.thread-match')).toHaveText('本对话')
    await expect(p.getByText('本对话还没有可展示的事件')).toBeVisible()
    await appendFile(current, encode(events.slice(1)))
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
  await expect(action('我的掌握')).toBeVisible()
  await shot('knowledge')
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
  assert.deepEqual(errors,[])
  assert.deepEqual(network,[])
  console.log('PASS: isolated frame, host themes, project matrix, return, review, knowledge, compressed updates and report fallback.')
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
