import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { compile } from './windows-compiler.mjs'

// Match the Windows Desktop profile shape, without opening the developer's database.
const owner = 'a'.repeat(64)
const scope = 'electron-owner-atoms:' + owner
const sibling = 'electron-owner-atoms:' + 'b'.repeat(64)
const key = 'workspace-new-tab-shortcut-orders'
const shortcut = 'local:agentatlas:agentatlas'
const orders = { codex:{ pins:['review'], order:['review','terminal'] }, chatgpt:['new-page'] }
function settings(home, fn) {
  const db = new DatabaseSync(join(home,'.codex-global-state.sqlite'))
  try {
    const get = (id=key,account=scope) =>
      JSON.parse(db.prepare('SELECT value FROM settings WHERE scope=? AND key=?').get(account,id).value)
    const set = (value,id=key,account=scope) =>
      db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?,?)').run(account,id,JSON.stringify(value))
    return fn({db,get,set})
  } finally { db.close() }
}

async function shortcuts(env) {
  const home = env.CODEX_HOME
  const run = (...args) => execFileSync(process.execPath,['scripts/install-codex.mjs',...args],
    { env:{ ...env, AGENTATLAS_SETUP_REPORT:'1' }, encoding:'utf8', windowsHide:true, timeout:60000 })
  assert.match(run(),/请先登录/)
  await assert.rejects(readFile(join(home,'.codex-global-state.sqlite')), { code:'ENOENT' })
  settings(home,({db,set}) => {
    db.exec('CREATE TABLE settings(scope TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(scope,key)) WITHOUT ROWID')
    set(owner,'electron-renderer-content-owner','global')
    set(orders,key,sibling)
    set('unchanged','theme')
  })
  assert.match(run(),/已固定/)
  settings(home,({get}) => assert.deepEqual(get().codex.pins,['side-chat','review','terminal','new-page',shortcut]))
  run('--remove')
  settings(home,({get,set}) => {
    assert.equal(get().codex,null)
    set({ codex:['review'] })
  })
  assert.match(run(),/已固定/)
  settings(home,({get,set}) => {
    assert.deepEqual(get(),{ codex:['review',shortcut] })
    set({ codex:{ unknown:true } })
  })
  assert.match(run(),/无法自动固定/)
  settings(home,({get,set}) => {
    assert.deepEqual(get(),{ codex:{ unknown:true } })
    set(orders)
  })
  for (let i=0;i<2;i++) assert.match(run(),/已固定/)
  settings(home,({get}) => {
    assert.deepEqual(get(),{ ...orders, codex:{ pins:['review',shortcut], order:['review','terminal',shortcut] } })
    assert.deepEqual(get(key,sibling),orders)
  })
  run('--remove')
}

const { version } = JSON.parse(await readFile('package.json','utf8'))
const setup = resolve('release/AgentAtlas-'+version+'-Setup-x64.exe')
const output = resolve('.local/setup-preview')
await mkdir(output,{ recursive:true })
const root = await mkdtemp(join(tmpdir(),'atlas-windows-'))
try {
  const exe = join(root,'check.exe')
  compile(exe,['tests/Windows.cs'],['/target:exe'])
  const env = { ...process.env, CODEX_HOME:join(root,'本机 用户'),
    ATLAS_TEST_NODE: process.execPath, ATLAS_TEST_SCRIPT: resolve('scripts/test-desktop.mjs') }
  for (const key in env) if (/CODEX_(THREAD|TURN)|OPENAI_API_KEY|TOKEN|AUTH/i.test(key)) delete env[key]
  const mode = process.argv[2] || 'all'
  if (mode !== 'preview') {
    await mkdir(env.CODEX_HOME)
    await shortcuts(env)
  }
  execFileSync(exe,[setup,root,output,mode],{cwd:root,env,windowsHide:true,stdio:'inherit',timeout:360000})
  if (mode !== 'preview') settings(env.CODEX_HOME,({get}) => {
    assert.deepEqual(get(),orders)
    assert.deepEqual(get(key,sibling),orders)
    assert.equal(get('theme'),'unchanged')
    console.log('PASS: automatic pin, existing and legacy orders, unsupported profiles, repeat install and unpin')
  })
} finally {
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:400})
}
