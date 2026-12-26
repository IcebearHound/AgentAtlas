import { panel, updateHost } from './bridge.ts'
import type { Session } from '../core/types.ts'
import type { Position } from '../core/segments.ts'

export type Resume = { session?: Session; position?: Position; archives: boolean; imports: Session[]; files: Map<string, File> }
declare global {
  interface Window {
    atlasMounted?: () => void
    atlasNext?: { version: string; mount: () => void }
    atlasResume?: Resume
  }
}

// The host returns only the active verified build, never an arbitrary resource URL.
async function panelDocument(version: string) {
  const chunks: ArrayBuffer[] = []
  for (let part = 0; part < 100; part++) {
    const result = await updateHost({ action: 'page', version, part })
    if (!('chunk' in result) || !result.chunk) throw Error('新版面板传输中断，请重试。')
    chunks.push(Uint8Array.from(atob(result.chunk), c => c.charCodeAt(0)).buffer)
    if (!result.more) {
      const stream = new Blob(chunks).stream().pipeThrough(new DecompressionStream('gzip'))
      return new DOMParser().parseFromString(await new Response(stream).text(), 'text/html')
    }
  }
  throw Error('面板资源过大，请重新打开。')
}

export async function activatePage(version: string, resume: Resume) {
  const script = document.createElement('script')
  const previous = document.querySelector('link[rel="stylesheet"], head > style')
  let style: HTMLStyleElement | HTMLLinkElement | undefined
  let page: Document | undefined
  try {
    if (panel) {
      page = await panelDocument(version)
      style = page.querySelector('style') ?? undefined
      script.text = page.querySelector('script:not([type])')?.textContent || ''
      document.body.append(script)
    } else {
      const link = document.createElement('link')
      style = link
      link.rel = 'stylesheet'
      link.media = 'not all'
      link.href = '/app.css?v=' + version
      script.src = '/app.js?v=' + version
      await Promise.all([link, script].map(element => new Promise<void>((ok, fail) => {
        element.onload = () => ok()
        element.onerror = fail
        document.head.append(element)
      })))
    }
    const next = window.atlasNext
    if (!style || !next || next.version !== version) throw Error()
    window.atlasResume = resume
    window.atlasMounted?.()
    style.media = 'all'
    previous?.replaceWith(style)
    for (const id of ['topics', 'third-party-notices']) {
      const resource = page?.getElementById(id)
      if (resource) document.getElementById(id)?.replaceWith(resource)
    }
    document.documentElement.dataset.installed = version
    next.mount()
  } catch {
    style?.remove()
    throw Error('新版已安装，界面切换失败。请重试或重新打开 AgentAtlas。')
  } finally {
    delete window.atlasNext
    script.remove()
  }
}
