import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, copyFile, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { zipSync, unzipSync } from 'fflate'

const pkg = JSON.parse(await readFile('package.json','utf8'))
const name = 'AgentAtlas-' + pkg.version
const stage = await mkdtemp(join(tmpdir(),'agentatlas-package-'))
const web = ['app.js','app.css','icon.svg','topics.bin'].map(f=>'dist/web/'+f)
const docs = ['LICENSE.txt','dist/THIRD_PARTY_NOTICES.txt']
const extFiles = ['assets/icon.png','dist/worker.cjs','dist/extension.cjs',...web,...docs]
const zipFiles = ['Start-AgentAtlas.cmd','dist/worker.cjs','dist/server.cjs','dist/AgentAtlas.html','dist/web/index.html',
  ...web, ...docs, 'examples/cache-visibility.jsonl']
const panelFiles = ['Install-Codex.cmd','scripts/install-codex.mjs','dist/agentatlas-mcp.cjs','LICENSE.txt']
const release = resolve('release')
async function archive(kind, paths, extras) {
  const dir = name + '-' + kind
  const files = {}
  for (const f of paths) files[dir+'/'+f] = await readFile(f)
  for (const [dest, source] of Object.entries(extras)) files[dir+'/'+dest] = await readFile(source)
  const zipped = zipSync(files,{level:9})
  const unzipped = unzipSync(zipped)
  if (!Object.keys(files).every(key=>files[key].equals(unzipped[key]))) throw new Error(dir + ' 解压校验失败。')
  await writeFile(join(release,dir+'.zip'),zipped)
  console.log(dir + '.zip · ' + Math.round(zipped.byteLength / 1024) + ' KiB')
}
await mkdir(release,{recursive:true})
try {
  for (const file of extFiles) {
    await mkdir(dirname(join(stage,file)),{recursive:true})
    await copyFile(file,join(stage,file))
  }
  const manifest = { ...pkg, files: [...extFiles, 'README.md','evidence.md'] }
  for (const key of ['private','dependencies','devDependencies','scripts']) delete manifest[key]
  await writeFile(join(stage,'package.json'),JSON.stringify(manifest,null,2))
  await copyFile('docs/quickstart.md',join(stage,'README.md'))
  await copyFile('docs/evidence.md',join(stage,'evidence.md'))
  const vsix = join(release,name+'.vsix')
  execFileSync(process.execPath,[resolve('node_modules/@vscode/vsce/vsce'),'package','--out',vsix,'--no-dependencies',
    '--no-rewrite-relative-links'],{cwd:stage,stdio:'inherit',windowsHide:true})
  const contents = unzipSync(await readFile(vsix))
  const included = new Set([...extFiles,'package.json','readme.md','evidence.md'].map(f=>'extension/'+f))
  const actual = Object.keys(contents).filter(k=>k.startsWith('extension/') && !k.endsWith('/'))
  if (actual.some(f=>!included.has(f)) || actual.length !== included.size) throw new Error('扩展包内容与清单不符：'+actual.join(','))
  await archive('portable', zipFiles, { 'README.md': 'docs/quickstart.md', 'evidence.md': 'docs/evidence.md' })
  await archive('codex', panelFiles, { 'README.md': 'docs/codex.md' })
  await copyFile('dist/AgentAtlas.html', join(release, name + '.html'))
  for (const [kind, file] of [['codex','agentatlas-mcp'], ['portable','server']]) {
    await copyFile('dist/' + file + '.cjs', join(release, name + '-' + kind + '.cjs'))
  }
  const packages = ['-codex.cjs', '-portable.cjs', '.vsix']
  if (process.platform === 'win32') {
    await import('./package-windows.mjs')
    packages.push('-Setup-x64.exe')
  }
  const assets = await Promise.all(packages.map(async suffix => {
    const file = name + suffix
    const data = await readFile(join(release, file))
    return { name: file, size: data.length, digest: 'sha256:' + createHash('sha256').update(data).digest('hex') }
  }))
  await writeFile(join(release, 'agentatlas-latest.json'), JSON.stringify({ version: pkg.version, assets }, null, 2))
  console.log('Offline: ' + name + '.html')
} finally {
  await rm(stage,{recursive:true,force:true})
}
