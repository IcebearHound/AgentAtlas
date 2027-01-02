import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createPackage } from '@electron/asar'
import { Data, Resource, NtExecutable, NtExecutableResource } from 'resedit'
import electron from 'electron'
import { unzipSync, zipSync } from 'fflate'
import { compile } from './windows-compiler.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('请在 Windows x64 上构建安装包。')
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
const maintenance = 'AgentAtlas-Maintenance.exe'
const binaries = ['chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll','dxcompiler.dll',
  'electron_wer.dll','ffmpeg.dll','icudtl.dat','LICENSES.chromium.html','resources.pak','snapshot_blob.bin',
  'v8_context_snapshot.bin','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll',
  'locales/en-US.pak','locales/zh-CN.pak','locales/zh-TW.pak']
const desktop = ['AgentAtlas.exe',maintenance,'resources/app.asar','resources/worker.cjs',
  'ELECTRON-LICENSE.txt','THIRD_PARTY_NOTICES.txt','LICENSE.txt',...binaries]
const build = async (size, digest) => writeFile(info, [
  '[assembly:System.Reflection.AssemblyVersion("'+version+'.0")]',
  '[assembly:System.Reflection.AssemblyInformationalVersion("'+version+'")]',
  '[assembly:System.Reflection.AssemblyProduct("AgentAtlas")]',
  '[assembly:System.Reflection.AssemblyCompany("IcebearHound")]',
  'internal static class Build { public const string Version="'+version+'", NodeVersion="'+release.slice(1)+'", Digest="'+digest+'"; public static readonly long Size='+size+';',
  'public static readonly string[] Desktop = { '+desktop.map(x=>JSON.stringify(x)).join(', ')+' }; }',
].join('\n'))

// The native installer remains the maintenance entry. Shortcuts target Electron itself.
await build(0,'')
compile(stage+'/'+maintenance,[...sources,info],options)
const app = await mkdtemp(stage+'/app-')
try {
  await mkdir(join(app,'web'))
  await writeFile(join(app,'package.json'),JSON.stringify({ name:'agentatlas', productName:'AgentAtlas', version, main:'desktop.cjs' }))
  for (const f of ['desktop.cjs','preload.cjs','icon.png','web/index.html','web/app.js','web/app.css','web/icon.svg','web/topics.bin'])
    await copyFile(join('dist',f),join(app,f))
  await createPackage(app,stage+'/app.asar')
} finally { await rm(app,{recursive:true,force:true}) }

async function brandedApp() {
  const exe = NtExecutable.from(await readFile(electron), { ignoreCert:true })
  const res = NtExecutableResource.from(exe)
  const group = Resource.IconGroupEntry.fromEntries(res.entries)[0]
  const icons = Data.IconFile.from(await readFile(stage+'/app.ico')).icons
  Resource.IconGroupEntry.replaceIconsForResource(res.entries,group.id,group.lang,icons.map(i=>i.data))
  const vi = Resource.VersionInfo.fromEntries(res.entries)[0]
  vi.setFileVersion(version)
  vi.setProductVersion(version)
  vi.setStringValues({ lang:1033, codepage:1200 },{ FileDescription:'AgentAtlas',ProductName:'AgentAtlas',
    CompanyName:'IcebearHound',OriginalFilename:'AgentAtlas.exe',InternalName:'AgentAtlas' })
  vi.outputToResourceEntries(res.entries)
  res.outputResource(exe)
  return new Uint8Array(exe.generate())
}
const files = {
  'AgentAtlas.exe':await brandedApp(),
  [maintenance]:await readFile(stage+'/'+maintenance),
  'resources/app.asar':await readFile(stage+'/app.asar'),
  'resources/worker.cjs':await readFile('dist/worker.cjs'),
  'ELECTRON-LICENSE.txt':await readFile(join(dirname(electron),'LICENSE')),
  'THIRD_PARTY_NOTICES.txt':await readFile('dist/THIRD_PARTY_NOTICES.txt'),
  'LICENSE.txt':await readFile('LICENSE.txt'),
  'node.exe':node[runtime+'/node.exe'],
  'NODE-LICENSE.txt':node[runtime+'/LICENSE'],
  'agentatlas-mcp.cjs':await readFile('dist/agentatlas-mcp.cjs'),
}
for (const f of binaries) files[f] = await readFile(join(dirname(electron),f))
const payload = zipSync(files,{level:6})
await writeFile(stage+'/payload.zip',payload)
await build(desktop.reduce((n,f)=>n+files[f].length,0),sha(payload))
const exe = 'release/AgentAtlas-'+version+'-Setup-x64.exe'
compile(exe,[...sources,info],[...options,'/define:SETUP','/resource:'+stage+'/payload.zip,payload'])
console.log('Windows x64: '+exe)
