import type { Request } from './types.ts'
import type { UpdateRequest } from './updates.ts'

export const DESKTOP_TOOL = 'agentatlas_desktop'
export const DESKTOP_KEY = 'agentatlas/desktop'
export const handle = /^[\w-]{22}$/
export const threadId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export type DesktopAction =
  | { action: 'status' }
  | { action: 'configure'; enabled: boolean }
  | { action: 'open'; id?: string; archived?: boolean }
export type DesktopStatus = { supported: boolean; enabled: boolean; error?: string }
export type DesktopRequest = Request
  | { method: 'desktop'; input: DesktopAction }
  | { method: 'codex'; id?: string }
  | { method: 'caption'; name: string }
  | { method: 'updates'; input: UpdateRequest }
  | { method: 'pick' | 'topics' }
  | { method: 'save'; name: string; content: string }
  | { method: 'copy'; text: string }

export interface DesktopAPI {
  request: (request: DesktopRequest) => Promise<{ data?: unknown; error?: string }>
}
