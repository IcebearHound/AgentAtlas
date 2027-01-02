import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compile } from './windows-compiler.mjs'

// Opt-in only: Windows will ask for real administrator consent once.
if (process.platform !== 'win32' || process.argv[2] !== '--confirm-uac')
  throw Error('请先构建 Windows 安装器，再从普通用户会话运行 node scripts/test-windows-uac.mjs --confirm-uac。')
const root = await mkdtemp(join(tmpdir(),'atlas-uac-'))
try {
  const exe = join(root,'AgentAtlas-UAC-Test.exe')
  const sources = ['Program','Install','Elevation','Window','Routes'].map(f=>'installer/'+f+'.cs')
  compile(exe,[...sources,'dist/windows/Build.cs','tests/WindowsUac.cs'],[
    '/target:exe','/main:Atlas.Installation','/define:SETUP','/win32icon:dist/windows/app.ico',
    '/win32manifest:installer/app.manifest','/resource:dist/windows/payload.zip,payload'])
  execFileSync(exe,['--confirm-uac'],{ cwd:root,env:{ ...process.env,CODEX_HOME:root },windowsHide:true,stdio:'inherit' })
} finally {
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:400})
}
