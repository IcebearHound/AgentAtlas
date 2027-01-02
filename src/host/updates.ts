import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, open, rename, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { interval, newer, stable, type UpdateRequest, type UpdateStatus } from '../core/updates.ts'

const repository = 'https://github.com/IcebearHound/AgentAtlas/releases/'
const limit = 32 * 1024 * 1024
const windowsLimit = 320 * 1024 * 1024
type Kind = 'codex' | 'portable' | 'vsix' | 'windows'
type Asset = { name: string; size: number; digest: string }
type Release = { version: string; assets: Asset[] }
type Feed = (asset?: string) => Promise<Buffer>

// Public release files avoid GitHub's shared unauthenticated API quota.
// Only the fixed repository and its asset CDN, with no credentials or session data.
async function github(asset?: string) {
  const setup = asset?.endsWith('-Setup-x64.exe')
  const signal = AbortSignal.timeout(setup ? 300000 : asset ? 75000 : 15000)
  const options = { signal, redirect: 'manual' as const }
  try {
    let response = await fetch(repository + (asset ? 'download/' + asset : 'latest/download/agentatlas-latest.json'), options)
    if (!asset && response.status === 302) {
      const url = response.headers.get('location') || ''
      if (!url.startsWith(repository + 'download/v') || !url.endsWith('/agentatlas-latest.json') ||
        !stable.test(url.slice((repository + 'download/v').length, -'/agentatlas-latest.json'.length))) throw Error()
      response = await fetch(url, options)
    }
    if (response.status === 302) {
      const cdn = new URL(response.headers.get('location') || '')
      if (cdn.origin !== 'https://release-assets.githubusercontent.com') throw Error()
      response = await fetch(cdn, options)
    }
    if (!response.ok || !response.body) throw Error()
    const chunks = []
    let size = 0
    const reader = response.body.getReader()
    for (;;) {
      const { value: chunk, done } = await reader.read()
      if (done) break
      size += chunk.byteLength
      if (size > (setup ? windowsLimit : asset ? limit : 64 * 1024)) { await reader.cancel(); throw Error() }
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  } catch {
    throw Error('无法连接 GitHub 或请求受限，请稍后重试。')
  }
}

export async function installedVersion(file: string, kind: Kind) {
  const handle = await open(file, 'r')
  try {
    const header = Buffer.alloc(80)
    await handle.read(header, 0, header.length, 0)
    const prefix = kind === 'codex' ? '// AgentAtlas Codex panel v' : '// AgentAtlas Portable v'
    const line = header.toString().split(/\r?\n/)[0]
    const version = line.slice(prefix.length)
    if (line.startsWith(prefix) && stable.test(version)) return version
    throw Error('安装文件标识异常，未覆盖。')
  } finally { await handle.close() }
}

type Runtime = { version: string; dispose?: () => void }
type Installer = (version: string, data: Buffer) => Promise<void>

// Prepare and probe a complete self-contained runtime beside the current one.
// The transport keeps serving the old runtime until the atomic rename succeeds.
export function hotInstall<T extends Runtime, M>(file: string, kind: 'codex' | 'portable', active: () => T,
  prepare: (module: M, path: string) => Promise<T>,
  activate: (next: T) => void): Installer {
  return async (version, data) => {
    const dir = dirname(file)
    const stage = join(dir, '.atlas-' + randomUUID() + '.cjs')
    const load = createRequire(file)
    if ((await lstat(dir)).isSymbolicLink()) throw Error('不支持在符号链接目录中更新。')
    const handle = await open(stage, 'wx', 0o600)
    let next: T | undefined
    try {
      try { await handle.writeFile(data); await handle.sync() } finally { await handle.close() }
      if (await installedVersion(stage, kind) !== version) throw Error('更新包与版本不符。')
      next = await prepare(load(stage), stage)
      if (next.version !== version) throw Error('更新包接口不兼容。')
      if (!(await lstat(file)).isFile() || ![active().version, version].includes(await installedVersion(file, kind)))
        throw Error('安装文件已变化，请重新打开后再试。')
      await rename(stage, file)
    } catch (e) {
      next?.dispose?.()
      await unlink(stage).catch(() => {})
      throw e
    } finally { delete load.cache[stage] }
    const old = active()
    activate(next)
    old.dispose?.()
  }
}

export class Updater {
  private selected?: Asset
  private checking?: Promise<void>
  private attempted = 0
  private applying = false
  private state: UpdateStatus
  constructor(private kind: Kind, running: string, private install: Installer,
    private disabledFile?: string, private feed: Feed = github) {
    this.state = { running, enabled: true }
  }

  private async check() {
    this.attempted = Date.now()
    const release: Release = JSON.parse((await this.feed()).toString())
    const latest = release.version
    if (typeof latest !== 'string' || !stable.test(latest) || !Array.isArray(release.assets))
      throw Error('未找到有效的正式版。')
    const name = 'AgentAtlas-' + latest + (this.kind === 'windows' ? '-Setup-x64.exe' : this.kind === 'vsix' ? '.vsix' : '-' + this.kind + '.cjs')
    const max = this.kind === 'windows' ? windowsLimit : limit
    const asset = release.assets.find(a => a.name === name)
    if (newer(latest, this.state.running) && (!asset ||
      !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > max || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)))
      throw Error('新版缺少可校验的更新包，请稍后重试。')
    this.selected = asset
    this.state = { running: this.state.running, enabled: this.state.enabled, latest, checked: Date.now() }
  }

  async handle(req: UpdateRequest): Promise<UpdateStatus> {
    try {
      if (this.disabledFile) {
        const path = this.disabledFile
        if (req.action === 'configure' && typeof req.enabled === 'boolean') {
          if (req.enabled) {
            const info = await lstat(path).catch((e) => { if (e.code !== 'ENOENT') throw e })
            if (info?.isFile() && info.size === 0) await unlink(path)
          } else if (!existsSync(path)) await writeFile(path, '', { flag: 'wx', mode: 0o600 })
        }
        this.state.enabled = !existsSync(path)
      }
      if (req.action === 'status' || req.action === 'configure') return this.state
      if (this.applying) throw Error('正在更新，请稍候。')
      if (req.action === 'check' || req.action === 'auto') {
        if (req.action === 'auto' && (!this.state.enabled || Date.now() - this.attempted < interval)) return this.state
        this.checking ??= this.check().finally(() => { this.checking = undefined })
        await this.checking
      } else if (req.action === 'apply') {
        if (req.version === this.state.running) return this.state
        const asset = this.selected
        if (this.checking || !asset || req.version !== this.state.latest || !newer(req.version, this.state.running))
          throw Error('请重新检查更新并确认版本。')
        this.applying = true
        try {
          const data = await this.feed('v' + req.version + '/' + asset.name)
          if (data.length !== asset.size || 'sha256:' + createHash('sha256').update(data).digest('hex') !== asset.digest)
            throw Error('更新包完整性校验失败，已保留当前版本。')
          await this.install(req.version, data)
          if (this.kind === 'codex' || this.kind === 'portable') this.state = { ...this.state, running: req.version, error: undefined }
        } finally { this.applying = false }
      } else throw Error('无效的更新操作。')
      return this.state
    } catch (e) {
      const error = e instanceof Error && !('code' in e) && !(e instanceof SyntaxError) ? e.message : '更新未完成，请检查安装目录权限或重新安装。'
      if (req.action === 'auto' || req.action === 'check') this.state = { ...this.state, error }
      return { ...this.state, error }
    }
  }
}
