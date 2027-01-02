import { spawnSync } from 'node:child_process'
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const win = process.platform === 'win32'
// Only the Windows installer offers to pin the panel. Standalone ZIP
// registration must not start changing desktop preferences on its own.
const desktopSetup = win && process.env.AGENTATLAS_SETUP_REPORT === '1'
let bin = process.env.AGENTATLAS_CODEX || (win ? 'codex.exe' : 'codex')
const home = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'))
const dir = join(home, 'agentatlas')
const target = join(dir, 'agentatlas-mcp.cjs')
const source = new URL('../dist/agentatlas-mcp.cjs', import.meta.url)
const marker = /^\/\/ AgentAtlas Codex panel v([\d.]+)\r?\n/
const service = 'agentatlas'

// Explorer launched by a double click doesn't inherit the desktop client's CLI path.
function bundledCli() {
  if (!win || !process.env.SystemRoot || process.env.AGENTATLAS_CODEX) return
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const result = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 })
  if (result.error?.code === 'ETIMEDOUT') throw new Error('查找桌面版 Codex 超时。请重试或指定 AGENTATLAS_CODEX。')
  const location = result.stdout?.trim()
  if (result.status === 0 && location) return join(location, 'app', 'resources', 'codex.exe')
}

function codex(verb, ...args) {
  const run = () => spawnSync(bin, ['mcp', verb, service, ...args], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
    env: { ...process.env, CODEX_HOME: home },
  })
  let result = run()
  if (result.error?.code === 'ENOENT') {
    const installed = bundledCli()
    if (installed && installed !== bin) { bin = installed; result = run() }
  }
  if (result.error?.code === 'ENOENT') throw new Error('找不到 Codex CLI。请将 AGENTATLAS_CODEX 设为 codex 可执行文件的绝对路径。')
  if (verb === 'get' && result.status === 1 && /No MCP server named 'agentatlas' found/i.test(result.stderr)) return null
  if (result.status !== 0) throw new Error('Codex MCP ' + verb + ' 失败。请检查 CLI、配置和工作区策略。')
  return result.stdout
}

function registration() {
  const raw = codex('get', '--json')
  if (raw == null) return null
  const entry = JSON.parse(raw)
  const t = entry.transport
  if (t?.type !== 'stdio' || t.args?.length !== 1 || t.args[0] !== target || t.command !== process.execPath ||
    t.env?.CODEX_HOME !== home)
    throw new Error('已有不同的 agentatlas 注册，未改动。请先核对 codex mcp get agentatlas。')
  return entry
}

async function existing(path) {
  return lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e })
}
async function replace(content) {
  const temp = join(dir, 'install-' + randomUUID() + '.tmp')
  await writeFile(temp, content, { flag: 'wx', mode: 0o600 })
  try { await rename(temp, target) }
  catch (e) { await unlink(temp); throw e }
}

// Codex Desktop 26.1218: a registered thread tool and a user-pinned
// shortcut are separate. Touch only this owner's local Codex mode.
const shortcut = 'local:agentatlas:agentatlas'
const ordersKey = 'workspace-new-tab-shortcut-orders'
const defaults = ['side-chat', 'review', 'terminal', 'new-page']
const list = v => Array.isArray(v) && v.every(id => typeof id === 'string')
const record = v => v && typeof v === 'object' && !Array.isArray(v)

function editShortcut(db, remove) {
  const columns = db.prepare("PRAGMA table_info('settings')").all()
  if (columns.length !== 3 || columns.some((c,i) =>
    c.name !== ['scope','key','value'][i] || c.type !== 'TEXT' || c.pk !== [1,2,0][i]) ||
    db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND tbl_name='settings'").get())
    return 'unsupported'
  const read = db.prepare('SELECT value FROM settings WHERE scope=? AND key=?')
  const get = (scope, key) => {
    const row = read.get(scope, key)
    return row && JSON.parse(row.value)
  }
  const owner = get('global', 'electron-renderer-content-owner')
  if (typeof owner !== 'string' || !/^[a-f0-9]{64}$/.test(owner)) return 'profile'
  const scope = 'electron-owner-atoms:' + owner
  if (!db.prepare('SELECT 1 FROM settings WHERE scope=? LIMIT 1').get(scope)) return 'profile'
  const stored = get(scope, ordersKey)
  if (stored !== undefined && !record(stored)) return 'unsupported'
  const orders = stored ?? {}
  const local = orders.codex
  const legacy = local === undefined ? get(scope,'workspace-new-tab-shortcuts') : null
  if (legacy != null && !list(legacy)) return 'unsupported'
  if (local != null && !list(local) && !(record(local) && list(local.pins) && list(local.order))) return 'unsupported'
  const pins = Array.isArray(local) ? local : local?.pins ?? legacy ?? defaults
  const inOrder = (local?.order ?? pins).includes(shortcut)
  if (remove ? !pins.includes(shortcut) && !inOrder : pins.includes(shortcut) && inOrder) return 'ok'
  const change = ids => remove ? ids.filter(id => id !== shortcut) : ids.includes(shortcut) ? ids : [...ids,shortcut]
  if (Array.isArray(local)) orders.codex = change(local)
  else {
    const order = change(local?.order ?? pins)
    const next = change(pins)
    orders.codex = { ...local, order, pins: next }
    // Return to automatic ranking when the installer-supplied defaults are
    // still intact. Never reset changes made in Customize after installation.
    if (remove && Object.keys(orders.codex).length === 2 && [order,next].every(ids =>
      ids.length === defaults.length && ids.every((id,i) => id === defaults[i])) && !get(scope,'workspace-new-tab-shortcuts'))
      orders.codex = null
  }
  db.prepare('INSERT INTO settings(scope,key,value) VALUES(?,?,?) ON CONFLICT(scope,key) DO UPDATE SET value=excluded.value')
    .run(scope,ordersKey,JSON.stringify(orders))
  const checked = get(scope,ordersKey).codex
  if ((Array.isArray(checked) ? checked : checked?.pins ?? []).includes(shortcut) === remove) throw Error('Shortcut readback failed')
  return 'ok'
}

async function syncShortcut(remove) {
  const file = join(home, '.codex-global-state.sqlite')
  let db
  try {
    const info = await existing(file)
    if (!info) return 'profile'
    if (!info.isFile() || info.nlink !== 1 || (await lstat(home)).isSymbolicLink()) return 'unsupported'
    for (const ext of ['-wal','-shm','-journal']) {
      const sidecar = await existing(file+ext)
      if (sidecar && (!sidecar.isFile() || sidecar.nlink !== 1)) return 'unsupported'
    }
    // A live renderer persists its in-memory copy, overwriting external edits.
    // Check the specific profile, not whether a process happens to be named Codex.
    const shell = join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    const probe = spawnSync(shell,['-NoProfile','-NonInteractive','-Command',
      "try { [IO.File]::Open($env:ATLAS_PREF,'Open','Read','None').Dispose() } catch { exit 1 }"],
    { env: { ...process.env, ATLAS_PREF:file }, windowsHide:true, timeout:10000 })
    if (probe.status !== 0) return 'busy'
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(file)
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000; BEGIN IMMEDIATE')
    const status = editShortcut(db,remove)
    db.exec(status === 'ok' ? 'COMMIT' : 'ROLLBACK')
    return status
  } catch {
    return 'unsupported'
  } finally {
    db?.close()
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 1 || args[0] !== '--remove')) throw new Error('用法：node scripts/install-codex.mjs [--remove]')
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (!args.length && (major < 22 || major === 22 && minor < 16)) throw new Error('请先安装 Node.js 22.16 或更高版本。')
  const entry = registration()
  if ((await existing(dir))?.isSymbolicLink()) throw new Error('安装目录不能是符号链接。')
  const info = await existing(target)
  if (info && !info.isFile()) throw new Error('目标不是常规文件，未改动。')
  const previous = info && await readFile(target, 'utf8')
  if (info && !marker.test(previous)) throw new Error('目标文件不属于 AgentAtlas，未改动。')
  if (args[0] === '--remove') {
    if (entry) codex('remove')
    if (registration()) throw new Error('服务仍在配置中，已保留程序文件。')
    if (info) await unlink(target)
    if (desktopSetup && entry) await syncShortcut(true)
    console.log('已移除 AgentAtlas 对话入口。Codex 会话和本地笔记不受影响。')
    return
  }
  if (entry && !entry.enabled) throw new Error('AgentAtlas 已被停用，请先在 Codex 设置中确认是否启用。')
  const content = await readFile(source, 'utf8').catch(() => { throw new Error('缺少面板文件。请解压完整安装包，或在源码目录运行 npm run build。') })
  const version = marker.exec(content)?.[1]
  if (!version) throw new Error('面板文件格式不正确。')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (content !== previous) await replace(content)
  try {
    if (!entry) codex('add', '--env', 'CODEX_HOME=' + home, '--', process.execPath, target)
    if (!registration()?.enabled) throw new Error('未能确认注册，请检查 Codex 中的 MCP 设置。')
  } catch (e) {
    if (previous && content !== previous) await replace(previous)
    if (!previous && !entry) {
      // A CLI error can occur after the settings write. Only roll back a confirmed orphan.
      let missing = false
      try { missing = registration() === null } catch { /* leave an uncertain registration usable */ }
      if (missing && await readFile(target, 'utf8') === content) await unlink(target)
    }
    throw e
  }
  if (desktopSetup) {
    const status = await syncShortcut(false)
    console.log({
      ok: '已固定 Codex 面板。\n在对话右侧点「＋ → AgentAtlas」。',
      busy: '面板已注册。请完全退出 Codex，\n重新运行安装器以固定入口。',
      profile: '面板已注册。请先登录 Codex 桌面版，\n完全退出后重新安装以固定入口。',
      unsupported: '面板已注册，但无法自动固定。\n请在「＋ → 自定义」中添加 AgentAtlas。',
    }[status])
    return
  }
  console.log('AgentAtlas ' + version + ' 已安装。入口：对话 → 新建标签页 → 自定义 → AgentAtlas。')
  if (entry) console.log('请关闭旧面板 → 在 Codex 设置中重启 agentatlas MCP → 重新打开。确认面板顶部显示 v' + version + '。')
  else console.log('若暂未显示，请在 Codex 的 MCP 设置中重启 agentatlas，或保存工作后重启客户端。')
}
main().catch(e => { console.error(e.message); process.exitCode = 1 })
