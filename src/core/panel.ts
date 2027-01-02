import type { Request, Response } from './types.ts'

export const PANEL_TOOL = 'agentatlas'
export const READ_TOOL = 'agentatlas_read'
export const READING_TOOL = 'agentatlas_reading'
export const READING_KEY = 'agentatlas/reading'
export const PANEL_URI = 'ui://agentatlas/codex/panel.html'
export const panelUri = (version:string) => 'ui://agentatlas/codex/v'+version+'/panel.html'
export const BUILD_KEY = 'agentatlas/build'
export const PACKET_KEY = 'agentatlas/panel'
export const ROW_LIMIT = 4096
export type TopicRequest = { method: 'topicRows'; version: string; indices: number[] }
export type PanelRequest = Request | { method: 'current' } | { method: 'continue'; cursor: string }
export type PanelPacket =
  | { data: Response }
  | { gzip: string; next?: string }
  | { rows: string }
  | { error: string }
