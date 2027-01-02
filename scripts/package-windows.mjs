import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { compile } from './windows-compiler.mjs'

if (process.platform !== 'win32') throw Error('请在 Windows x64 上构建安装包。')
const { version } = JSON.parse(await readFile('package.json','utf8'))
const stage = 'dist/windows'
const cache = '.local/setup-cache'
for (const dir of [stage, cache, 'release']) await mkdir(dir,{recursive:true})

// Pin the redistributable, not the developer's own node.exe. The other Node
// distributions (npm, headers etc.) are not part of the desktop application.
const release = 'v24.24.0'
const runtime = 'node-'+release+'-win-x64'
const file = join(cache,runtime+'.zip')
if (!existsSync(file)) {
  execFileSync(join(process.env.SystemRoot,'System32/curl.exe'), ['-fLsS','--proto','=https','--max-time','240',
    '--retry','2','-o', file+'.part','https://nodejs.org/dist/'+release+'/'+runtime+'.zip'], { windowsHide:true, stdio:'inherit' })
}
const download = existsSync(file) ? file : file+'.part'
const archive = await readFile(download)
const sha = data => createHash('sha256').update(data).digest('hex')
if (sha(archive) !== '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc')
  throw Error('Node.js 发行包与官方 SHASUMS256.txt 不符，请检查 '+download)
if (file !== download) await rename(download,file)
const node = unzipSync(archive,{filter: e => [runtime+'/node.exe',runtime+'/LICENSE'].includes(e.name)})

// ICO with a single PNG entry, using the same mark as the extension and MCP panel.
const png = await readFile('assets/icon.png')
const ico = Buffer.from([0,0,1,0,1,0, png.readUInt32BE(16)%256,png.readUInt32BE(20)%256,0,0,1,0,32,0,0,0,0,0,22,0,0,0])
ico.writeUInt32LE(png.length,14)
await writeFile(stage+'/app.ico',Buffer.concat([ico,png]))
const sources = ['Program','Install','Elevation','Window','Routes'].map(f=>'installer/'+f+'.cs')
const options = ['/target:winexe','/win32icon:'+stage+'/app.ico','/win32manifest:installer/app.manifest',
  '/resource:installer/Window.xaml,Window.xaml','/resource:installer/art/atlas.png,atlas.png',
  '/resource:installer/art/retreat.png,retreat.png','/resource:scripts/install-codex.mjs,install-codex.mjs']
const info = stage+'/Build.cs'
const build = async (size, digest) => writeFile(info, [
  '[assembly:System.Reflection.AssemblyVersion("'+version+'.0")]',
  '[assembly:System.Reflection.AssemblyInformationalVersion("'+version+'")]',
  '[assembly:System.Reflection.AssemblyProduct("AgentAtlas")]',
  '[assembly:System.Reflection.AssemblyCompany("IcebearHound")]',
  'internal static class Build { public const string Version="'+version+'", NodeVersion="'+release.slice(1)+'", Digest="'+digest+'"; public static readonly long Size='+size+'; }',
].join('\n'))

// The installed executable only needs the tray host and removal UI, not another copy of the payload.
await build(0,'')
compile(stage+'/AgentAtlas.exe',[...sources,info],options)
const files = {
  'AgentAtlas.exe':await readFile(stage+'/AgentAtlas.exe'),
  'node.exe':node[runtime+'/node.exe'],
  'NODE-LICENSE.txt':node[runtime+'/LICENSE'],
  'agentatlas-mcp.cjs':await readFile('dist/agentatlas-mcp.cjs'),
}
for (const f of ['server.cjs','AgentAtlas.html','THIRD_PARTY_NOTICES.txt','LICENSE.txt'])
  files[f] = await readFile(f === 'LICENSE.txt' ? f : 'dist/'+f)
const payload = zipSync(files,{level:6})
await writeFile(stage+'/payload.zip',payload)
await build(Object.entries(files).reduce((n,[f,data])=>n+(f==='agentatlas-mcp.cjs'?0:data.length),0),sha(payload))
const exe = 'release/AgentAtlas-'+version+'-Setup-x64.exe'
compile(exe,[...sources,info],[...options,'/define:SETUP','/resource:'+stage+'/payload.zip,payload'])
console.log('Windows x64: '+exe)
