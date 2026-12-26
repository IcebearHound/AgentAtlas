import assert from 'node:assert/strict'
import test from 'node:test'
import { appendFile, mkdir, mkdtemp, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Library } from '../src/host/catalog.ts'
import { inThread } from '../src/host/panel.ts'
import { encode, row } from './fixtures.ts'

test('a warm catalog picks up appended and replaced titles without changing earlier snapshots', async t => {
  const home = await mkdtemp(join(tmpdir(), 'atlas-index-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const folder = join(home, 'sessions')
  await mkdir(folder)
  await writeFile(join(folder, 'rollout-test.jsonl'), encode([row(0, 'session_meta', { id: 't' })]))
  const index = join(home, 'session_index.jsonl')
  const title = (name: string) => encode([{ id: 't', thread_name: name }])
  await writeFile(index, title('原始标题'))
  const library = new Library(home)
  const first = await library.scan()
  assert.deepEqual(await library.scan(), first)
  await appendFile(index, title('更新标题'))
  const updated = await library.scan('refresh-active')
  assert.equal(updated.sessions[0].title, '更新标题')
  const replacement = join(home, 'replacement.jsonl')
  await writeFile(replacement, title('原始标题') + title('替换标题'))
  const { mtime } = await stat(index)
  await utimes(replacement, mtime, mtime)
  await rename(replacement, index)
  assert.equal((await library.scan()).sessions[0].title, '替换标题')
  await appendFile(index, title('排查 password=private-value'))
  assert.equal((await library.scan()).sessions[0].title, '排查 password=〈已隐藏〉')
  assert.equal(first.sessions[0].title, '原始标题')
})

test('bounded directory scans visit all batches and preserve the exact-thread ambiguity check', async t => {
  const home = await mkdtemp(join(tmpdir(), 'atlas-dirs-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const folder = join(home, 'sessions')
  const library = new Library(home)
  assert.equal((await library.scan()).connected, false)
  const put = async (dir: string, id: string) => {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'rollout-test.jsonl'), encode([row(0, 'session_meta', {
      id, cwd: '/project', base_instructions: 'x'.repeat(25000),
    })]))
  }
  await Promise.all(Array.from({ length: 23 }, (_, i) => put(join(folder, '2026', '12', String(i)), 't' + i)))
  const deepest = join(folder, '2026', '12', '24', 'more', 'logs')
  await put(join(deepest, 'ignored'), 't0')
  const first = await library.scan()
  assert.equal(first.sessions.length, 23)
  assert.equal(inThread(first, 't0', true).threadState, 'matched')
  await put(deepest, 't0')
  const second = await library.scan()
  assert.equal(second.sessions.length, 24)
  assert.equal(inThread(second, 't0', true).threadState, 'ambiguous')
})
