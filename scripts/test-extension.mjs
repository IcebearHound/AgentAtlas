import { spawn, execFileSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'

// Launch a throwaway extension test profile. No installation or user settings changes.
const exe = process.env.VSCODE_EXECUTABLE || (process.platform === 'win32'
  ? join(dirname(execFileSync('where.exe',['code.cmd'],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/)[0]),'..','Code.exe') : '')
if (!exe || !existsSync(exe)) throw new Error('请将 VSCODE_EXECUTABLE 设为 VS Code 主程序路径。')
const root = await mkdtemp(join(tmpdir(),'agentatlas-code-'))
const home = join(root, 'codex')
const project = join(root, 'AtlasFixture')
const user = join(root,'profile')
const release = process.argv[2]
const extension = release ? join(root,'unpacked') : process.cwd()
try {
  if (release) {
    const zip = unzipSync(await readFile(release))
    for (const [name, data] of Object.entries(zip)) {
      if (!name.startsWith('extension/') || name.endsWith('/')) continue
      const target = resolve(extension, name.slice('extension/'.length))
      if (!target.startsWith(extension + (process.platform === 'win32' ? '\\' : '/'))) throw new Error('Invalid extension path')
      await mkdir(dirname(target),{recursive:true})
      await writeFile(target,data)
    }
  }
  await Promise.all([mkdir(join(home,'sessions'),{recursive:true}),mkdir(join(user,'User'),{recursive:true}),mkdir(project)])
  await writeFile(join(user,'User','settings.json'), JSON.stringify({
    'telemetry.telemetryLevel':'off','security.workspace.trust.enabled':false,'workbench.startupEditor':'none',
    'window.restoreWindows':'none','extensions.autoCheckUpdates':false,'extensions.autoUpdate':false,'update.mode':'none',
    'chat.disableAIFeatures':true
  }))
  await writeFile(join(home,'sessions','rollout-native.jsonl'),[
    { type:'session_meta',payload:{cwd:project,id:'atlas-test-1'} },
    { type:'event_msg', payload:{type:'user_message',message:'验证扩展渲染'} },
    { type:'item.completed', item:{type:'command_execution',command:'npm test',exit_code:0} },
  ].map(v=>JSON.stringify(v)).join('\n')+'\n')
  const args = [
    '--disable-extensions','--disable-telemetry','--no-first-run','--skip-welcome','--skip-release-notes',
    '--disable-workspace-trust','--disable-updates','--disable-gpu',
    '--extensions-dir='+join(root,'extensions'),'--user-data-dir='+user,
    '--extensionDevelopmentPath='+extension,'--extensionTestsPath='+resolve('tests/vscode.cjs'),project,
  ]
  const env = { ...process.env, CODEX_HOME:home }
  delete env.ELECTRON_RUN_AS_NODE
  const p = spawn(exe,args,{env,stdio:['ignore','pipe','pipe'],windowsHide:true})
  let logs = ''
  p.stdout.on('data',chunk=>{logs+=chunk})
  p.stderr.on('data',chunk=>{logs+=chunk})
  const timeout = setTimeout(()=>{p.kill();console.error('VS Code test timeout')},90000)
  const code = await new Promise((ok, fail) => { p.once('error',fail); p.once('close',ok) })
  clearTimeout(timeout)
  if (code || !existsSync(join(home,'verified'))) {
    console.error(logs.slice(-3400))
    throw new Error('原生扩展未能验证通过。')
  }
  console.log('PASS: VS Code loaded the extension, recognized the local project and a separate JSONL trace, rendered both webviews, reused their tabs and closed them.')
} finally {
  await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:500}).catch(()=>console.warn('临时测试配置仍被占用：',root))
}
