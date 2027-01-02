import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { PANEL_URI } from '../src/core/panel.ts'

for (const kind of ['codex', 'portable']) test(kind + ': verified runtime and UI switch without restarting the transport', async ({ page }) => {
  const root = await mkdtemp(join(tmpdir(), 'atlas-upgrade-'))
  const panel = kind === 'codex'
  const { version } = JSON.parse(await readFile('package.json', 'utf8'))
  const name = 'AgentAtlas-' + version + '-' + kind + '.cjs'
  const entry = join(root, panel ? 'agentatlas-mcp.cjs' : 'server.cjs')
  const data = await readFile(resolve('dist', panel ? 'agentatlas-mcp.cjs' : 'server.cjs'))
  const preload = join(root, 'release.cjs')
  const asset = { name, size: data.length, digest: 'sha256:' + createHash('sha256').update(data).digest('hex') }
  await writeFile(join(root, name), data)
  await writeFile(entry, data.toString().replaceAll(version, '0.0.0'))
  // Only the network is simulated. Use the packaged code on both sides of the swap.
  await writeFile(preload, `
    const repo = 'https://github.com/IcebearHound/AgentAtlas/releases/'
    global.fetch = async url => {
      if (url === repo + 'latest/download/agentatlas-latest.json') return Response.json(${JSON.stringify({ version, assets: [asset] })})
      if (url === repo + 'download/v${version}/${name}')
        return new Response(require('node:fs').readFileSync(require('node:path').join(__dirname, '${name}')))
      throw Error('Unexpected request')
    }
  `)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  const args = ['--require', preload, entry]
  let close: (() => Promise<unknown>) | undefined
  try {
    await page.setViewportSize({width:410,height:765})
    if (panel) {
      const client = new Client({ name: 'upgrade', version })
      await client.connect(new StdioClientTransport({ command: process.execPath, args, env: { CODEX_HOME: root } }))
      close = () => client.close()
      const resource = (await client.readResource({ uri: PANEL_URI })).contents[0]
      if (!('text' in resource)) throw Error('Missing HTML')
      const html = resource.text
      await page.exposeFunction('tool', (params: { name: string; arguments: Record<string,unknown> }) => client.callTool(params))
      await page.route('https://atlas.test/', route => route.fulfill({contentType:'text/html',body:'<style>*{margin:0;border:0}iframe{width:100vw;height:100vh}</style><iframe sandbox="allow-scripts"></iframe>'}))
      await page.goto('https://atlas.test/')
      await page.evaluate(html => {
        const frame = document.querySelector('iframe')!
        window.addEventListener('message', async ({ data, source }) => {
          if (!source || source !== frame.contentWindow || data?.jsonrpc !== '2.0' || data.id == null) return
          const result = data.method === 'ui/initialize' ?
            { protocolVersion: data.params.protocolVersion, hostInfo: { name: 'upgrade', version: '1' }, hostCapabilities: { serverTools: {} }, hostContext: { displayMode: 'fullscreen' } } :
            await (window as any).tool(data.params)
          frame.contentWindow!.postMessage({ jsonrpc: '2.0', id: data.id, result }, '*')
        })
        frame.srcdoc = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src data:">`)
      }, html)
    } else {
      const child = spawn(process.execPath, [...args, '--port', '0', '--demo', '--codex-home', root], { windowsHide: true })
      close = async () => {
        if (child.exitCode !== null) return
        const done = once(child,'close')
        child.kill()
        await done
      }
      const [line] = await once(child.stdout, 'data')
      await page.goto(String(line).match(/http:\/\/127\.0\.0\.1:\d+\/\?demo/)![0])
    }
    const app = panel ? page.frameLocator('iframe') : page
    const button = (name: string) => app.getByRole('button', { name, exact: true })
    await button('使用导览').click()
    await button('下一步').click()
    await button('上一步').click()
    await button('把复盘带走').click()
    await button('打开示例会话').click()
    await expect(app.locator('.method-node')).toHaveCount(6)
    await app.locator('input[type=file]').setInputFiles(resolve('examples/cache-visibility.jsonl'))
    await expect(app.getByTestId('switch')).toHaveText('修复缓存可见性')
    await expect(app.locator('.has-release')).toBeVisible({ timeout: 10000 })
    await button('查看更新').click()
    await expect(app.getByRole('dialog')).toContainText('AgentAtlas 0.0.0')
    await expect(button('版本与更新')).toHaveAttribute('aria-expanded','true')
    await app.getByLabel('界面主题').selectOption('dark')
    const auto = app.getByRole('switch', { name: '自动检查更新' })
    // In an opaque frame the switch is controlled by the async MCP acknowledgement.
    await expect(auto).toBeChecked()
    await auto.click()
    await expect(auto).not.toBeChecked()
    await button('原地更新').click()
    await expect(app.getByRole('dialog')).toHaveCount(0, { timeout: 18000 })
    await expect(app.locator('html')).toHaveAttribute('data-theme','dark')
    await expect(app.getByTestId('switch')).toHaveText('修复缓存可见性')
    await expect(app.locator('.branch-option')).toHaveCount(2)
    await button('偏好设置').click()
    await expect(app.getByRole('dialog')).toContainText('AgentAtlas ' + version)
    await expect(button('版本与更新')).toHaveAttribute('aria-expanded','false')
    await expect(auto).not.toBeVisible()
    await button('版本与更新').click()
    await expect(auto).not.toBeChecked()
    await button('检查更新').click()
    await expect(app.getByRole('dialog')).toContainText('已是最新版本')
    expect((await readFile(entry)).equals(data)).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await close?.()
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
