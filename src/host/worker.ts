import { parentPort, workerData } from 'node:worker_threads'
import { Observer } from './service.ts'
import type { Request } from '../core/types.ts'

const observer = new Observer(workerData.home, workerData.workspace, workerData.trace)
let queue = Promise.resolve()
parentPort!.on('message', ({ id, request, picked }: { id: number; request: Request; picked?: string }) => {
  queue = queue.then(async () => {
    try {
      parentPort!.postMessage({ id, data: picked ? await observer.library.attach(picked) : await observer.request(request) })
    } catch (e) {
      const message = e instanceof Error && !('code' in e) ? e.message : '无法读取本机会话。请检查文件是否仍可访问。'
      parentPort!.postMessage({ id, error: message })
    }
  })
})
