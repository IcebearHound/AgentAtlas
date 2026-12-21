import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { browserChannel } from './browser.ts'

const offline = pathToFileURL(resolve('dist/AgentAtlas.html')).href
const output = process.argv[2] || '.local'
const url = process.argv[3] || offline
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ channel: browserChannel })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'zh-CN' })
  page.on('pageerror', e => console.error(e.message))
  page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 320)) })
  await page.goto(url)
  await page.locator('.loading').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: '执行树', exact: true }).click()
  await page.locator('.branch-hit,.exec-root').first().waitFor({ timeout: 10000 })
  await page.evaluate(() => document.fonts.ready)
  async function snap(name, width, height) {
    if (width) await page.setViewportSize({ width, height })
    await page.waitForTimeout(250)
    await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' })
  }
  if (await page.locator('.exec-root').isVisible()) {
    await snap('execution')
    await page.getByRole('button', {name:'操作明细',exact:true}).click()
  }
  await snap('tree')
  if (process.argv.includes('--tree')) process.exitCode = 0
  else {
    await page.getByRole('button', { name: '对话树',exact:true }).click()
    await snap('messages')
    await page.getByRole('button', { name: '知识边界' }).first().click()
    await snap('topics')
    await page.getByRole('button', { name: '技术细节',exact:true }).click()
    await snap('knowledge')
    await page.locator('.gap-link').click()
    await snap('gaps')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '探索日志' }).first().click()
    await snap('journal')
    if (url === offline) {
      await page.getByRole('button', { name: '失败复盘' }).click()
      await snap('review')
      await page.keyboard.press('Escape')
    }
    await page.getByRole('button', { name: '执行树', exact: true }).click()
    if (await page.locator('.exec-root').isVisible()) await page.getByRole('button', { name:'操作明细',exact:true }).click()
    if (url === offline) {
      await page.locator('.metric-link').click()
      await snap('compare')
      await page.keyboard.press('Escape')
      const theme = async mode => {
        await page.getByLabel('偏好设置').click()
        await page.getByLabel('界面主题').selectOption(mode)
        await page.keyboard.press('Escape')
      }
      await theme('dark')
      await snap('dark')
      await theme('light')
    }
    await snap('compact', 1280, 720)
    await page.getByRole('tab', { name: '代码变更' }).click()
    await snap('diff', 1366, 768)
    await page.getByLabel('关闭详情').click()
    await snap('mobile', 390, 844)
    await page.getByRole('button', { name: '知识边界' }).first().click()
    await snap('mobile-knowledge')
    await page.getByLabel('切换项目与会话').click()
    await snap('switch', 390, 844)
  }
} finally { await browser.close() }
