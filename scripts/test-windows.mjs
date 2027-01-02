import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { compile } from './windows-compiler.mjs'

const { version } = JSON.parse(await readFile('package.json','utf8'))
const setup = resolve('release/AgentAtlas-'+version+'-Setup-x64.exe')
const output = resolve('.local/setup-preview')
await mkdir(output,{ recursive:true })
const root = await mkdtemp(join(tmpdir(),'atlas-windows-'))
try {
  const exe = join(root,'check.exe')
  compile(exe,['tests/Windows.cs'],['/target:exe'])
  const env = { ...process.env, CODEX_HOME:join(root,'本机 用户') }
  for (const key in env) if (/CODEX_(THREAD|TURN)|OPENAI_API_KEY|TOKEN|AUTH/i.test(key)) delete env[key]
  execFileSync(exe,[setup,root,output,process.argv[2] || 'all'],{cwd:root,env,windowsHide:true,stdio:'inherit',timeout:180000})
} finally {
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:400})
}
