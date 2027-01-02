import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, writeFile, appendFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect } from '@playwright/test'
import { desktopAction, installedApp } from '../src/host/desktopMode.ts'

// Exercise the installed Electron binary without operating the user's Codex window.
const executablePath = process.argv[2]
const output = resolve(process.argv[3] || '.local/setup-preview')
const root = await mkdtemp(join(tmpdir(),'atlas-electron-'))
const home = join(root,'本地 会话')
const profile = '--user-data-dir=' + join(root,'profile')
const args = executablePath ? [profile] : ['dist/desktop.cjs', profile]
const env = { ...process.env, CODEX_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
const sample = new URL('../examples/cache-visibility.jsonl',import.meta.url)
const id = '019c0100-2356-7800-a322-21234567890a'
const file = join(home,'sessions','rollout-example.jsonl')
const report = join(root,'导出.md')
let app
try {
  if (executablePath) assert.equal(await installedApp(process.argv[4]),executablePath)
  await mkdir(join(home,'sessions'),{recursive:true})
  await mkdir(output,{recursive:true})
  await writeFile(file,(await readFile(sample,'utf8')).replace('sample-cache',id))
  await writeFile(join(home,'session_index.jsonl'),JSON.stringify({id,thread_name:'修复快照缓存可见性'})+'\n')
  app = await _electron.launch({executablePath,args,env,timeout:30000})
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>console.error(e.message))
  assert.equal(new URL(page.url()).protocol,'agentatlas:')
  const link = name => page.getByRole('button',{name,exact:true})
  await expect(page.locator('.session-row')).toHaveCount(1)
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined')
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox),true)
  await app.evaluate(({shell,dialog}, {file,report})=>{
    global.urls = []
    shell.openExternal = async url=>{global.urls.push(url)}
    dialog.showOpenDialog = async ()=>({filePaths:[file]})
    dialog.showSaveDialog = async ()=>({filePath:report})
  },{file,report})
  await page.screenshot({path:join(output,'sessions.png'),scale:'css'})
  await page.getByRole('dialog').getByRole('button',{name:'启动 Codex'}).click()
  await link('在 Codex 中打开：修复快照缓存可见性').click()
  await expect.poll(()=>app.evaluate(()=>global.urls)).toEqual(['codex://launch','codex://threads/'+id])
  await page.locator('.session-row').click()
  await expect(page.locator('.branch-option')).toHaveCount(2)
  await expect(page.locator('body')).not.toContainText('主题模型读取失败')
  await page.screenshot({path:join(output,'desktop.png'),scale:'css'})
  await link('导出').click()
  await link('保存 Markdown').click()
  await expect.poll(()=>readFile(report,'utf8').catch(()=>'' )).toContain('缓存')
  await link('执行树').click()
  await expect(page.locator('.track-label')).toContainText('9 条事件')
  await appendFile(file,'\n'+JSON.stringify({type:'item.completed',item:{type:'command_execution',command:'npm test',exit_code:0}})+'\n')
  await expect(page.locator('.track-label')).toContainText('10 条事件',{timeout:10000})
  await page.keyboard.press('Control+o')
  await expect(page.getByTestId('switch')).toContainText('修复缓存可见性')
  await expect(page.locator('.codex-link.jump')).toHaveCount(0)
  const handle = await page.evaluate(async ()=>(await window.agentAtlas.request({method:'catalog'})).data.sessions[0].id)
  const reply = await desktopAction({action:'open',id:handle},home,async options=>{
    const second = spawn(executablePath || (await import('electron')).default,
      [...args,...options],{env,stdio:'ignore',windowsHide:true})
    await once(second,'exit')
  })
  assert.equal(reply.error,undefined)
  await expect(page.getByTestId('switch')).toContainText('修复快照缓存可见性')
  assert.equal(app.windows().length,1)
  await link('偏好设置').click()
  await page.getByRole('switch',{name:'仅插件模式'}).click()
  const closed = app.waitForEvent('close',{timeout:15000})
  await link('仅用插件').click()
  await closed
  app = undefined
  assert.equal(await readFile(join(home,'agentatlas','.desktop-disabled'),'utf8'),'')
  console.log('PASS: Electron window, native I/O, session list, Codex URLs, live append, second launch and plugin-only exit')
} finally {
  await app?.close()
  await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:400})
}
