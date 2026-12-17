export {}

type KeyStatus = { hasKey: boolean; secureStorage: boolean }
type Result = { ok: boolean; error?: string }
type ModelsResult = { ok: boolean; models?: string[]; error?: string }

type Attachment = {
  name: string
  kind: 'image' | 'text' | 'error'
  dataUrl?: string
  text?: string
  error?: string
}

type ImageResult = { ok: boolean; images?: string[]; error?: string }
type SaveResult = { ok: boolean; path?: string; canceled?: boolean; error?: string }
type FilesResult = { ok: boolean; files: Attachment[]; error?: string }

type UsageAgg = { events: number; reqs: number; inTok: number; outTok: number; cost: number }
type UsageByModel = { model: string; reqs: number; inTok: number; outTok: number; cost: number }
type UsageByType = { type: string; reqs: number; cost: number }
type UsageDaily = { date: string; cost: number; reqs: number }
type UsageSummary = {
  all: UsageAgg
  today: UsageAgg
  month: UsageAgg
  byModel: UsageByModel[]
  byType: UsageByType[]
  daily: UsageDaily[]
}

declare global {
  type ChatRole = 'system' | 'user' | 'assistant'

  interface Window {
    byok: {
      getKeyStatus(): Promise<KeyStatus>
      saveKey(key: string): Promise<Result>
      clearKey(): Promise<Result>
      getConfig(): Promise<{ baseURL?: string }>
      setConfig(patch: { baseURL?: string }): Promise<{ ok: boolean; config: { baseURL?: string } }>
      listModels(): Promise<ModelsResult>
      startChat(p: {
        id: string
        model: string
        messages: Array<{ role: string; content: unknown }>
        temperature?: number
        maxTokens?: number
      }): Promise<{ started: boolean }>
      completeChat(p: {
        model: string
        messages: Array<{ role: string; content: string }>
      }): Promise<{ ok: boolean; content?: string; error?: string }>
      saveText(p: { filename: string; content: string }): Promise<SaveResult>
      tts(p: { model: string; voice: string; input: string }): Promise<{
        ok: boolean
        dataUrl?: string
        error?: string
      }>
      transcribe(p: { model: string; dataB64: string; mime: string }): Promise<{
        ok: boolean
        text?: string
        error?: string
      }>
      abortChat(id: string): void
      generateImage(opts: {
        model: string
        prompt: string
        size: string
        n: number
        quality: string
      }): Promise<ImageResult>
      editImage(opts: {
        model: string
        prompt: string
        size: string
        n: number
        images: string[]
      }): Promise<ImageResult>
      saveImage(p: { dataUrl: string; filename: string }): Promise<SaveResult>
      openFiles(): Promise<FilesResult>
      usageSummary(): Promise<UsageSummary>
      clearUsage(): Promise<Result>
      onChunk(cb: (d: { id: string; delta: string }) => void): () => void
      onDone(cb: (d: { id: string; aborted?: boolean }) => void): () => void
      onError(cb: (d: { id: string; error: string }) => void): () => void
    }
  }

  type UIAttachment = Attachment
}
