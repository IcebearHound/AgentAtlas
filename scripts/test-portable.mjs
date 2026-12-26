import { strict as assert } from 'node:assert'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFile, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { unzipSync } from 'fflate'
import { browserChannel } from './browser.ts'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const name = 'AgentAtlas-' + version + '-portable'
const source = process.argv[2] || join('release', name + '.zip')
const bundle = unzipSync(await readFile(source))
const expected = ['Start-AgentAtlas.cmd', 'README.md', 'evidence.md', 'LICENSE.txt', 'examples/cache-visibility.jsonl',
  'dist/THIRD_PARTY_NOTICES.txt', 'dist/AgentAtlas.html', 'dist/worker.cjs', 'dist/server.cjs',
  'dist/web/app.js', 'dist/web/app.css', 'dist/web/index.html', 'dist/web/icon.svg', 'dist/web/topics.bin']
assert.deepEqual(Object.keys(bundle).sort(), expected.map(f => name + '/' + f).sort())
const stage = await mkdtemp(join(tmpdir(), 'agentatlas-portable-'))
const cwd = join(stage, '示例 Application')
const trace = join(cwd, 'examples', 'cache-visibility.jsonl')
const home = join(stage, 'other')
// Capture launcher arguments without opening a browser in the user's desktop.
// The genuine server is run separately from the untouched extracted package.
async function testWindowsLauncher() {
  const dir = join(stage, '启动器 (测试)')
  await mkdir(join(dir, 'dist'), { recursive: true })
  await copyFile(join(cwd, 'Start-AgentAtlas.cmd'), join(dir, 'Start-AgentAtlas.cmd'))
  await writeFile(join(dir, 'dist', 'server.cjs'),
    "require('node:fs').writeFileSync('argv.json', JSON.stringify(process.argv.slice(2)))")
  await mkdir(join(dir, '应用 & 版本'))
  await copyFile(trace, join(dir, '模拟 记录.jsonl'))
  for (const [script, argv] of [
    ['Start-AgentAtlas.cmd', ['--open']],
    ['Start-AgentAtlas.cmd "模拟 记录.jsonl"', ['--trace', join(dir, '模拟 记录.jsonl'), '--open']],
    ['Start-AgentAtlas.cmd "应用 & 版本"', ['--project', join(dir, '应用 & 版本'), '--open']],
  ]) {
    execFileSync('cmd.exe', ['/d', '/c', script],
      { cwd: dir, input: '\r\n', timeout: 10000, windowsHide: true, windowsVerbatimArguments: true })
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'argv.json'), 'utf8')), argv)
  }
  console.log('PASS: Windows launcher with no arguments, a JSONL trace, and a project directory.')
}
let server, browser
try {
  for (const file of expected) {
    const path = resolve(cwd, file)
    assert.ok(path.startsWith(cwd + sep))
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, bundle[name + '/' + file])
  }
  if (process.platform === 'win32') await testWindowsLauncher()
  await mkdir(join(home, 'sessions'), { recursive: true })
  await copyFile(trace, join(home, 'sessions', 'rollout-not-selected.jsonl'))
  server = spawn(process.execPath, ['dist/server.cjs', '--port', '0', '--trace', trace],
    { cwd, windowsHide: true, env: { ...process.env, CODEX_HOME: home } })
  const url = await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('启动便携包超时')), 10000)
    server.stdout.on('data', buf => {
      const match = String(buf).match(/http:\/\/127\.0\.0\.1:\d+\/\?preferred/)
      if (match) { clearTimeout(timer); ok(match[0]) }
    })
    server.once('error', fail)
    server.once('exit', code => { clearTimeout(timer); fail(new Error('服务提前退出：' + code)) })
  })

  browser = await chromium.launch({ channel: browserChannel })
  const page = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(url)
  await expect(page.locator('.project-crumb')).toHaveText('cache-demo')
  await expect(page.locator('.scope-label')).toHaveText('完整对话')
  await expect(page.locator('.branch-option')).toHaveCount(2)
  await page.getByRole('button', {name: '执行树',exact:true}).click()
  await expect(page.locator('.execution-map .viewport')).toBeVisible()
  await expect(page.locator('.track-label')).toContainText('9 条事件')
  await page.getByTestId('switch').click()
  await expect(page.locator('.session-row')).toHaveCount(1)
  await expect(page.getByText('包含归档')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await appendFile(trace, '\n' + JSON.stringify({
    type: 'item.completed', item: { type: 'command_execution', id: 'smoke', command: 'npm run check', exit_code: 0 },
  }) + '\n')
  await expect(page.locator('.track-label')).toContainText('10 条事件', { timeout: 10000 })
  await page.getByRole('button', { name: '探索日志' }).click()
  await page.getByRole('button', { name: '失败复盘' }).click()
  await expect(page.getByRole('dialog')).toContainText('同命令重试')

  await page.context().setOffline(true)
  await page.goto(pathToFileURL(join(cwd, 'dist', 'AgentAtlas.html')).href)
  await expect(page.locator('.solution-winner')).toContainText('按快照隔离缓存')
  await page.getByRole('button', {name: '执行树',exact:true}).click()
  await expect(page.locator('.branch-hit')).toHaveCount(8)
  await page.locator('input[type=file]').setInputFiles(trace)
  await expect(page.locator('.project-crumb')).toHaveText('cache-demo')
  await expect(page.locator('.scope-label')).toHaveText('完整对话')
  await expect(page.locator('.branch-option')).toHaveCount(2)
  await page.getByRole('button', {name: '单任务',exact:true}).click()
  await expect(page.locator('.method-node')).toHaveCount(2)
  await page.getByRole('button', {name: '执行树',exact:true}).click()
  await expect(page.locator('.track-label')).toContainText('10 条事件')
  assert.deepEqual(errors, [])
  console.log('PASS: extracted portable app, single-file scope, live append, failure review, offline page and file import.')
} finally {
  await browser?.close()
  if (server?.pid && server.exitCode == null && server.signalCode == null) {
    const closed = once(server, 'close')
    server.kill()
    await closed
  }
  await rm(stage, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 })
}
