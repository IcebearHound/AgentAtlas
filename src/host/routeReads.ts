import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { codexHome } from './catalog.ts'

// The Codex frame can have an opaque origin (no localStorage). Store only
// file handles and byte positions in the user's AgentAtlas directory.
const handle = z.string().regex(/^[\w-]{22}$/)
const position = z.int().nonnegative()
const state = z.strictObject({
  through: z.record(handle, position),
  opened: z.record(z.string().regex(/^[\w-]{22}:\d{1,16}\/m\d{1,8}$/), position),
})
const saved = z.record(handle, state)
export const readingRequest = z.discriminatedUnion('action', [
  z.strictObject({ action:z.literal('save'), id:handle, value:state }),
  z.strictObject({ action:z.literal('clear') }),
])
const limit = 4 * 1024 * 1024
export class RouteReadStore {
  private directory = join(codexHome(), 'agentatlas')
  private file = join(this.directory, 'route-reads.json')
  private writing = Promise.resolve()

  private async load(): Promise<z.infer<typeof saved>> {
    try {
      if (!(await lstat(this.directory)).isDirectory()) throw Error()
      const stat = await lstat(this.file)
      if (!stat.isFile() || stat.size > limit) throw Error()
      return saved.parse(JSON.parse(await readFile(this.file, 'utf8')))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw e
    }
  }

  async get(id:string) {
    await this.writing
    return (await this.load())[id] ?? null
  }

  update(request:z.infer<typeof readingRequest>) {
    const next = this.writing.then(async () => {
      await mkdir(this.directory, { recursive:true, mode:0o700 })
      if (!(await lstat(this.directory)).isDirectory()) throw Error()
      const all = request.action === 'clear' ? {} : await this.load()
      if (request.action === 'save') all[request.id] = request.value
      const data = JSON.stringify(all)
      if (data.length > limit) throw Error()
      const temp = this.file + '.' + randomUUID()
      await writeFile(temp, data, { flag:'wx', mode:0o600 })
      try { await rename(temp, this.file) }
      catch (e) { await unlink(temp); throw e }
    })
    this.writing = next.catch(() => {})
    return next
  }
}
