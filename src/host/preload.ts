import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopAPI } from '../core/desktop.ts'

const api: DesktopAPI = { request: input => ipcRenderer.invoke('atlas:request', input) }
contextBridge.exposeInMainWorld('agentAtlas', api)
