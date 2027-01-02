import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { newer } from '../src/core/updates.ts'
import { hotInstall, Updater } from '../src/host/updates.ts'

const version = '0.0.10'
const apply = { action: 'apply', version } as const
const program = Buffer.from('// AgentAtlas Codex panel v0.0.10\nmodule.exports={version:"0.0.10"}')
function release(data: Buffer, v = version) {
  return Buffer.from(JSON.stringify({ version: v, assets: [{ name: 'AgentAtlas-' + v + '-codex.cjs',
    size: data.length, digest: 'sha256:' + createHash('sha256').update(data).digest('hex') }] }))
}

test('only strictly newer numeric stable releases qualify', () => {
  assert.ok(newer('0.0.10', '0.0.9'))
  assert.ok(newer('1.0.0', '0.9.9'))
  for (const v of ['0.0.9', '0.0.8', '1.0.0-beta', '1.1', '01.2.0', '../1.0.1']) assert.ok(!newer(v, '0.0.9'))
})

test('Windows downloads only its verified setup and never hot-swaps the running app', async () => {
  const name = 'AgentAtlas-' + version + '-Setup-x64.exe'
  const digest = 'sha256:' + createHash('sha256').update(program).digest('hex')
  let size = 200 * 1024 * 1024
  let saved = false
  const updater = new Updater('windows','0.0.9',async (v,data) => {
    assert.equal(v,version)
    assert.deepEqual(data,program)
    saved = true
  },undefined, async path => {
    if (!path) return Buffer.from(JSON.stringify({ version, assets: [{name,size,digest}] }))
    assert.equal(path,'v'+version+'/'+name)
    return program
  })
  assert.equal((await updater.handle({action:'check'})).latest,version)
  assert.match((await updater.handle(apply)).error!, /完整性/)
  assert.equal(saved,false)
  size = program.length
  await updater.handle({action:'check'})
  assert.equal((await updater.handle(apply)).running,'0.0.9')
  assert.ok(saved)
})

test('automatic checks respect the shared opt-out, manual checks and cooldown; downloads require a matching confirmation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'atlas-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, '.updates-disabled')
  let requests = 0
  const start = () => new Updater('codex', '0.0.9', async () => assert.fail(), file, async path => {
    requests++
    return path ? Buffer.alloc(program.length) : release(program)
  })
  await start().handle({ action: 'configure', enabled: false })
  const service = start()
  assert.equal((await service.handle({ action: 'auto' })).enabled, false)
  assert.ok((await service.handle(apply)).error)
  assert.equal(requests, 0)
  assert.equal((await service.handle({ action: 'check' })).latest, version)
  await service.handle({ action: 'configure', enabled: true })
  await service.handle({ action: 'auto' })
  assert.ok((await service.handle({ action: 'apply', version: '2.0.0' })).error)
  assert.equal(requests, 1)
  assert.match((await service.handle(apply)).error!, /完整性/)
  assert.equal(requests, 2)
})

test('bad runtime leaves the original file and active host intact, retry activates a verified build', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'atlas-swap-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'agentatlas-mcp.cjs')
  const old = '// AgentAtlas Codex panel v0.0.9\n'
  await writeFile(file, old)
  let active = { version: '0.0.9' }
  let bad = true
  const install = hotInstall(file, 'codex', () => active, async (bundle: typeof active) => {
    if (bad) throw Error('probe failed')
    return bundle
  }, next => { active = next })
  const service = new Updater('codex', active.version, install, undefined, async path => {
    if (!path) return release(program)
    assert.equal(path, 'v0.0.10/AgentAtlas-0.0.10-codex.cjs')
    return program
  })
  await service.handle({ action: 'check' })
  assert.match((await service.handle(apply)).error!, /probe/)
  assert.deepEqual(await readdir(dir), ['agentatlas-mcp.cjs'])
  assert.equal(await readFile(file, 'utf8'), old)
  assert.equal(active.version, '0.0.9')
  bad = false
  assert.equal((await service.handle(apply)).running, version)
  assert.equal(active.version, version)
  assert.deepEqual(await readFile(file), program)
})
