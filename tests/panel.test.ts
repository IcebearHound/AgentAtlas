import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gunzipSync } from 'node:zlib'
import { versionOf, type Catalog, type Segment } from '../src/core/types.ts'
import { inThread, PanelReader } from '../src/host/panel.ts'
import { cmd, encode, message, row, session, trace } from './fixtures.ts'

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

test('only explicitly attached descendants enter a thread, including late and nested side chats', async t => {
  const home = await mkdtemp(join(tmpdir(), 'atlas-attached-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await Promise.all(['sessions','archived_sessions'].map(dir => mkdir(join(home,dir))))
  const reader = new PanelReader(home)
  const write = (id:string, meta:object = {}, file = id, archive = false) => writeFile(
    join(home,archive ? 'archived_sessions' : 'sessions','rollout-' + file + '.jsonl'),
    encode([row(0,'session_meta',{ id, cwd:'D:\\projects\\atlas', ...meta, base_instructions:'x'.repeat(25000) }),
      message(1,'问题 ' + id,'user')]))
  const link = { forked_from_id:'main', attached_thread:true, forked_from_ordinal_exclusive:100 }
  await write('main')
  const catalog = async (input: {method:'current'} | {method:'sides';id:string} | {method:'catalog';archives:true}) => {
    const packet = await reader.handle(input,'main')
    assert.ok('data' in packet && packet.data && 'sessions' in packet.data)
    return packet.data
  }
  const root = (await catalog({method:'current'})).preferred!
  const sides = async (id=root) => (await catalog({method:'sides',id})).sessions
  assert.deepEqual(await sides(),[])
  await Promise.all([
    write('side',link), write('nested',{...link, forked_from_id:'side'}),
    write('fork',{forked_from_id:'main'}), write('false',{...link,attached_thread:false}),
    write('string',{...link,attached_thread:'true'}), write('worker',{...link,parent_thread_id:'main'}),
    write('foreign',{...link,cwd:'D:\\other\\atlas'}), write('sibling'),
    write('archived',link,'archived',true), write('copy',link,'copy1'), write('copy',link,'copy2'),
    write('hidden',{...link,forked_from_id:'copy'}),
  ])
  const archive = (await catalog({method:'catalog',archives:true})).sessions.find(s => s.archived)!
  const all = await sides()
  assert.deepEqual(all.map(s=>s.thread).sort(),['nested','side'])
  assert.ok(all.every(s=>s.parentKind === 'side'))
  assert.deepEqual((await sides(all.find(s=>s.thread === 'side')!.id)).map(s=>s.thread),['nested'])
  assert.deepEqual(await sides(all.find(s=>s.thread === 'nested')!.id),[])
  await assert.rejects(sides(archive.id),/活动的本地对话/)
  await assert.rejects(sides('invalid'),/找不到会话/)
  assert.deepEqual((await catalog({method:'current'})).sessions.map(s=>s.thread),['main'])
  await write('main',{},'duplicate-main')
  assert.deepEqual(await sides(),[])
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
