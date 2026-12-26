export const UPDATE_TOOL = 'agentatlas_update'
export const UPDATE_KEY = 'agentatlas/update'
export const interval = 6 * 60 * 60 * 1000
export const stable = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/
export function newer(candidate: string, current: string) {
  if (!stable.test(candidate) || !stable.test(current)) return false
  const parts = current.split('.').map(Number)
  for (const [i, n] of candidate.split('.').map(Number).entries()) {
    if (n !== parts[i]) return n > parts[i]
  }
  return false
}

export type UpdateRequest =
  | { action: 'status' | 'check' | 'auto' }
  | { action: 'configure'; enabled: boolean }
  | { action: 'apply'; version: string }
  | { action: 'page'; version: string; part: number }

export type UpdateStatus = {
  running: string
  enabled: boolean
  latest?: string
  checked?: number
  error?: string
}
export type PagePart = { chunk: string; more: boolean }
