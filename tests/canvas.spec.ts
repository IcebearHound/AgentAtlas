import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

test('a burst of wheel updates preserves the full zoom and pan before the next paint', async ({ page }) => {
  await page.goto(pathToFileURL(resolve('dist/AgentAtlas.html')).href)
  await expect(page.locator('.method-node').first()).toBeVisible()
  const viewport = page.locator('.solution-map .viewport')
  const camera = () => viewport.locator('.world').evaluate(el => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform)
    return { x: matrix.e, y: matrix.f, zoom: matrix.a }
  })
  const before = await camera()
  await viewport.evaluate(el => {
    const box = el.getBoundingClientRect()
    const send = (deltaY: number, deltaX = 0) => el.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, clientX: box.left + 120, clientY: box.top + 90, deltaX, deltaY,
    }))
    for (let i = 0; i < 4; i++) send(50)
    send(-200)
    for (let i = 0; i < 3; i++) send(-8, 12)
  })
  await expect.poll(async () => (await camera()).x).toBeCloseTo(before.x - 36, 1)
  const after = await camera()
  expect(after.y).toBeCloseTo(before.y + 24, 1)
  expect(after.zoom).toBeCloseTo(before.zoom, 4)
})
