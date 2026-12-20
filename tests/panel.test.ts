import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gunzipSync } from 'node:zlib'
import { versionOf, type Catalog, type Segment } from '../src/core/types.ts'
import { inThread, PanelReader } from '../src/host/panel.ts'
import { cmd, encode, session, trace } from './fixtures.ts'

test('the panel requires one exact, non-archived host thread, never the project default', () => {
  const target = session('current')
  const sibling = { ...session('newer'), updated: 100 }
  const archived = { ...target, id: 'archive', archived: true }
  const all: Catalog = { sessions: [sibling, archived, target], preferred: sibling.id, connected: true, unavailable: 0 }
  const found = inThread(all, target.thread, true)
  assert.equal(found.threadState, 'matched')
  assert.equal(found.preferred, target.id)
  assert.deepEqual(found.sessions, [target])
  assert.deepEqual(inThread(all, target.thread, false).sessions, all.sessions)
  const conflict = { ...all, sessions: [...all.sessions, { ...target, id: 'copy' }] }
  const missing = { ...all, sessions: [sibling, archived] }
  for (const [catalog, id, state] of [
    [conflict, target.thread, 'ambiguous'], [missing, target.thread, 'pending'],
    [all, undefined, 'unlinked'], [all, 'thread', 'pending'],
  ] as const) {
    assert.deepEqual(inThread(catalog, id, true).sessions, [])
    assert.equal(inThread(catalog, id, true).threadState, state)
    const picker = inThread(catalog, id, false)
    assert.equal(picker.preferred, undefined)
    assert.deepEqual(picker.sessions, catalog.sessions)
  }
  assert.equal(all.preferred, sibling.id)
})

test('large evidence windows round-trip with bounded, single-use, per-thread continuations', async t => {
  const home = await mkdtemp(join(tmpdir(), 'atlas-panel-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const reader = new PanelReader(home)
  const thread = 'host-thread'
  const current = async (id?: string) => {
    const packet = await reader.handle({ method: 'current' }, id)
    assert.ok('data' in packet && packet.data && 'sessions' in packet.data)
    return packet.data
  }
  assert.equal((await current(thread)).threadState, 'pending')
  await mkdir(join(home, 'sessions'))
  const large = Array.from({ length: 210 }, (_, i) =>
    cmd(30 + i, 'node verify.js ' + i, 0, 'record ' + i + ': ' + randomBytes(2600).toString('base64')))
  await writeFile(join(home, 'sessions', 'rollout-test.jsonl'), encode([...trace(thread), ...large]))
  assert.equal((await current()).threadState, 'unlinked')
  const { preferred } = await current(thread)
  assert.ok(preferred)
  const get = { method: 'segment' as const, id: preferred }
  const first = await reader.handle(get, thread)
  assert.ok('gzip' in first && first.next)
  assert.equal(first.gzip.length, 512 * 1024)
  const request = { method: 'continue' as const, cursor: first.next }
  await assert.rejects(reader.handle(request, 'another-thread'), /传输已失效/)
  const parts = [Buffer.from(first.gzip, 'base64')]
  let next: string | undefined = first.next
  while (next) {
    const chunk = await reader.handle({ method: 'continue', cursor: next }, thread)
    assert.ok('gzip' in chunk && chunk.gzip.length <= 512 * 1024)
    parts.push(Buffer.from(chunk.gzip, 'base64'))
    next = chunk.next
  }
  const segment: Segment = JSON.parse(gunzipSync(Buffer.concat(parts)).toString('utf8'))
  assert.equal(segment.session.thread, thread)
  assert.equal(segment.entries.filter(e => e.command?.startsWith('node verify.js ')).length, large.length)
  assert.ok(segment.entries.at(-1)?.output?.startsWith('record 209: '))
  await assert.rejects(reader.handle(request, thread), /传输已失效/)
  assert.deepEqual(await reader.handle({ ...get, version: versionOf(segment.session) }, thread), { data: null })
})
