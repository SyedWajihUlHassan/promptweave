import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

function subscribe(channel: string, cb: (data: unknown) => void): () => void {
  const listener = (_e: IpcRendererEvent, data: unknown): void => cb(data)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api = {
  getKeyStatus: () => ipcRenderer.invoke('key:status'),
  saveKey: (key: string) => ipcRenderer.invoke('key:save', key),
  clearKey: () => ipcRenderer.invoke('key:clear'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch: { baseURL?: string }) => ipcRenderer.invoke('config:set', patch),
  listModels: () => ipcRenderer.invoke('models:list'),
  startChat: (payload: {
    id: string
    model: string
    messages: Array<{ role: string; content: unknown }>
    temperature?: number
    maxTokens?: number
  }) => ipcRenderer.invoke('chat:start', payload),
  completeChat: (payload: { model: string; messages: Array<{ role: string; content: string }> }) =>
    ipcRenderer.invoke('chat:complete', payload),
  saveText: (payload: { filename: string; content: string }) =>
    ipcRenderer.invoke('file:saveText', payload),
  tts: (payload: { model: string; voice: string; input: string }) =>
    ipcRenderer.invoke('audio:tts', payload),
  transcribe: (payload: { model: string; dataB64: string; mime: string }) =>
    ipcRenderer.invoke('audio:transcribe', payload),
  abortChat: (id: string) => ipcRenderer.send('chat:abort', id),
  generateImage: (opts: { model: string; prompt: string; size: string; n: number; quality: string }) =>
    ipcRenderer.invoke('image:generate', opts),
  editImage: (opts: { model: string; prompt: string; size: string; n: number; images: string[] }) =>
    ipcRenderer.invoke('image:edit', opts),
  saveImage: (payload: { dataUrl: string; filename: string }) =>
    ipcRenderer.invoke('image:save', payload),
  openFiles: () => ipcRenderer.invoke('files:open'),
  usageSummary: () => ipcRenderer.invoke('usage:summary'),
  clearUsage: () => ipcRenderer.invoke('usage:clear'),
  onChunk: (cb: (d: { id: string; delta: string }) => void) =>
    subscribe('chat:chunk', cb as (d: unknown) => void),
  onDone: (cb: (d: { id: string; aborted?: boolean }) => void) =>
    subscribe('chat:done', cb as (d: unknown) => void),
  onError: (cb: (d: { id: string; error: string }) => void) =>
    subscribe('chat:error', cb as (d: unknown) => void)
}

contextBridge.exposeInMainWorld('byok', api)
