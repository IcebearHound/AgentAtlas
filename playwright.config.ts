import { defineConfig } from '@playwright/test'
import { browserChannel } from './scripts/browser.ts'

export default defineConfig({
  testDir: 'tests', testMatch: '**/*.spec.ts', workers: 1, retries: 0,
  timeout: 45000, expect: { timeout: 8500 },
  reporter: 'list',
  use: { browserName: 'chromium', channel: browserChannel,
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'reduce',
    trace: 'retain-on-failure', screenshot: 'only-on-failure' },
})
