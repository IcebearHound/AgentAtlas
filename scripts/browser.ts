import { existsSync } from 'node:fs'
import { join } from 'node:path'

const installed = (path: string) => process.platform === 'win32' &&
  [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].some(dir => !!dir && existsSync(join(dir, path)))

export const browserChannel = process.env.BROWSER_CHANNEL ||
  (installed('Google/Chrome/Application/chrome.exe') ? 'chrome' :
    installed('Microsoft/Edge/Application/msedge.exe') ? 'msedge' : undefined)
