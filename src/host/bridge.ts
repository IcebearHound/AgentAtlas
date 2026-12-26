import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { Request, Response } from '../core/types.ts'

export class Bridge {
  private worker: Worker
  private seq = 0
  private closed = false
  private pending = new Map<number, { resolve: (v: Response) => void; reject: (e: Error) => void }>()
  constructor(workspace?: string, home?: string, trace?: string, file = join(__dirname, 'worker.cjs')) {
    this.worker = new Worker(file, { workerData: { workspace, home, trace } })
    this.worker.on('message', ({ id, data, error }) => {
      const callbacks = this.pending.get(id)
      if (!callbacks) return
      this.pending.delete(id)
      if (error) callbacks.reject(new Error(error))
      else callbacks.resolve(data)
    })
    this.worker.on('error', () => this.abort())
    this.worker.on('exit', () => this.abort())
  }
  request(request: Request) { return this.send<Response>({ request }) }
  attach(picked: string) { return this.send<string>({ picked }) }
  private send<T>(payload: { request?: Request; picked?: string }) {
    if (this.closed) return Promise.reject(new Error('监听器已断开，请重新打开 AgentAtlas。'))
    if (this.pending.size >= 16) return Promise.reject(new Error('读取队列已满，请稍后刷新。'))
    return new Promise<T>((resolve, reject) => {
      const id = ++this.seq
      this.pending.set(id, { resolve: v => resolve(v as T), reject })
      this.worker.postMessage({ id, ...payload })
    })
  }
  private abort() {
    this.closed = true
    for (const { reject } of this.pending.values()) reject(new Error('监听器已断开，请重新打开 AgentAtlas。'))
    this.pending.clear()
  }
  dispose() { this.abort(); void this.worker.terminate() }
}
