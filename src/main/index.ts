import { app, shell, BrowserWindow, ipcMain, safeStorage, dialog } from 'electron'
import { join, extname, basename } from 'path'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'fs'
import OpenAI, { toFile } from 'openai'

let mainWindow: BrowserWindow | null = null

const keyFile = (): string => join(app.getPath('userData'), 'openai-key.enc')

function loadKey(): string | null {
  try {
    if (!existsSync(keyFile()) || !safeStorage.isEncryptionAvailable()) return null
    return safeStorage.decryptString(readFileSync(keyFile()))
  } catch {
    return null
  }
}

function persistKey(key: string): void {
  writeFileSync(keyFile(), safeStorage.encryptString(key))
}

function removeKey(): void {
  try {
    rmSync(keyFile())
  } catch {
    /* ignore */
  }
}

type AppConfig = { baseURL?: string }

const configFile = (): string => join(app.getPath('userData'), 'config.json')

function loadConfig(): AppConfig {
  try {
    return JSON.parse(readFileSync(configFile(), 'utf8')) as AppConfig
  } catch {
    return {}
  }
}

function saveConfig(cfg: AppConfig): void {
  writeFileSync(configFile(), JSON.stringify(cfg))
}

function openai(): OpenAI {
  const key = loadKey()
  if (!key) throw new Error('No API key configured.')
  const cfg = loadConfig()
  return new OpenAI({ apiKey: key, baseURL: cfg.baseURL || undefined })
}

// ---------- usage tracking (local, estimated) ----------
type UsageEvent = {
  t: number
  type: 'chat' | 'image' | 'tts' | 'stt'
  model: string
  inTok: number
  outTok: number
  count: number
  costUSD: number
}

// Approximate USD per 1M tokens (input / output). Estimates only; prices drift.
const TOKEN_PRICES: Record<string, { in: number; out: number }> = {
  'gpt-4o-mini': { in: 0.15, out: 0.6 },
  'gpt-4o': { in: 2.5, out: 10 },
  'gpt-4.1-nano': { in: 0.1, out: 0.4 },
  'gpt-4.1-mini': { in: 0.4, out: 1.6 },
  'gpt-4.1': { in: 2, out: 8 },
  'gpt-4-turbo': { in: 10, out: 30 },
  'gpt-3.5-turbo': { in: 0.5, out: 1.5 },
  'o4-mini': { in: 1.1, out: 4.4 },
  'o3-mini': { in: 1.1, out: 4.4 },
  'o3': { in: 2, out: 8 },
  'o1-mini': { in: 1.1, out: 4.4 },
  'o1': { in: 15, out: 60 }
}

function chatCostUSD(model: string, inTok: number, outTok: number): number {
  const m = model.toLowerCase()
  const key = Object.keys(TOKEN_PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => m.startsWith(k))
  if (!key) return 0
  const p = TOKEN_PRICES[key]
  return (inTok / 1e6) * p.in + (outTok / 1e6) * p.out
}

function imageCostUSD(model: string, quality: string, n: number): number {
  const m = model.toLowerCase()
  let per = 0.04
  if (m.includes('image')) per = quality === 'high' ? 0.19 : quality === 'low' ? 0.02 : 0.07
  else if (m.startsWith('dall-e-3')) per = quality === 'high' ? 0.08 : 0.04
  else if (m.startsWith('dall-e-2')) per = 0.02
  return per * (n || 1)
}

let usageCache: UsageEvent[] | null = null
const usageFile = (): string => join(app.getPath('userData'), 'usage.json')

function usageLoad(): UsageEvent[] {
  if (usageCache) return usageCache
  try {
    usageCache = JSON.parse(readFileSync(usageFile(), 'utf8')) as UsageEvent[]
  } catch {
    usageCache = []
  }
  return usageCache
}

function usageSave(): void {
  try {
    writeFileSync(usageFile(), JSON.stringify(usageCache || []))
  } catch {
    /* ignore */
  }
}

function recordUsage(e: Omit<UsageEvent, 't'>): void {
  const list = usageLoad()
  list.push({ t: Date.now(), ...e })
  if (list.length > 5000) list.splice(0, list.length - 5000)
  usageSave()
}

function friendly(err: unknown): string {
  const e = err as { status?: number; message?: string }
  if (e?.status === 401) return 'Invalid API key (401 Unauthorized).'
  if (e?.status === 429) return 'Rate limit or insufficient quota (429).'
  if (e?.status === 404) return 'Model not found or not available to this key (404).'
  return e?.message || String(err)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    show: false,
    autoHideMenuBar: true,
    title: 'Promptweave',
    icon: join(__dirname, '../../resources/icon.png'),
    backgroundColor: '#0f1115',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media')
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// ---------- IPC: API key ----------
ipcMain.handle('key:status', () => ({
  hasKey: !!loadKey(),
  secureStorage: safeStorage.isEncryptionAvailable()
}))

ipcMain.handle('key:save', async (_e, key: string) => {
  const trimmed = (key || '').trim()
  if (!trimmed) return { ok: false, error: 'Key is empty.' }
  try {
    const cfg = loadConfig()
    await new OpenAI({ apiKey: trimmed, baseURL: cfg.baseURL || undefined }).models.list()
    persistKey(trimmed)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: friendly(err) }
  }
})

ipcMain.handle('key:clear', () => {
  removeKey()
  return { ok: true }
})

ipcMain.handle('config:get', () => loadConfig())

ipcMain.handle('config:set', (_e, patch: AppConfig) => {
  const next = { ...loadConfig(), ...patch }
  if (!next.baseURL) delete next.baseURL
  saveConfig(next)
  return { ok: true, config: next }
})

// ---------- IPC: models ----------
ipcMain.handle('models:list', async () => {
  try {
    const res = await openai().models.list()
    const models = res.data.map((m) => m.id).sort()
    return { ok: true, models }
  } catch (err) {
    return { ok: false, error: friendly(err) }
  }
})

// ---------- IPC: streaming chat ----------
const controllers = new Map<string, AbortController>()

ipcMain.handle(
  'chat:start',
  async (
    e,
    payload: {
      id: string
      model: string
      messages: Array<{ role: string; content: unknown }>
      temperature?: number
      maxTokens?: number
    }
  ) => {
    const { id, model, messages, temperature, maxTokens } = payload
    const controller = new AbortController()
    controllers.set(id, controller)
    const wc = e.sender

    void (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const body: any = {
          model,
          messages,
          stream: true,
          stream_options: { include_usage: true }
        }
        if (typeof temperature === 'number') body.temperature = temperature
        if (typeof maxTokens === 'number' && maxTokens > 0) body.max_tokens = maxTokens
        let stream
        try {
          stream = await openai().chat.completions.create(body, { signal: controller.signal })
        } catch (err) {
          // Some OpenAI-compatible providers reject stream_options — retry without it.
          if (body.stream_options && !controller.signal.aborted) {
            delete body.stream_options
            stream = await openai().chat.completions.create(body, { signal: controller.signal })
          } else {
            throw err
          }
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let usage: any = null
        for await (const chunk of stream) {
          const delta = chunk.choices?.[0]?.delta?.content ?? ''
          if (delta) wc.send('chat:chunk', { id, delta })
          if (chunk.usage) usage = chunk.usage
        }
        wc.send('chat:done', { id })
        const inTok = usage?.prompt_tokens || 0
        const outTok = usage?.completion_tokens || 0
        recordUsage({
          type: 'chat',
          model,
          inTok,
          outTok,
          count: 1,
          costUSD: chatCostUSD(model, inTok, outTok)
        })
      } catch (err) {
        if (controller.signal.aborted) wc.send('chat:done', { id, aborted: true })
        else wc.send('chat:error', { id, error: friendly(err) })
      } finally {
        controllers.delete(id)
      }
    })()

    return { started: true }
  }
)

ipcMain.on('chat:abort', (_e, id: string) => {
  controllers.get(id)?.abort()
})

ipcMain.handle(
  'chat:complete',
  async (_e, payload: { model: string; messages: Array<{ role: string; content: string }> }) => {
    try {
      const res = await openai().chat.completions.create({
        model: payload.model,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        messages: payload.messages as any,
        stream: false
      })
      const inTok = res.usage?.prompt_tokens || 0
      const outTok = res.usage?.completion_tokens || 0
      recordUsage({
        type: 'chat',
        model: payload.model,
        inTok,
        outTok,
        count: 1,
        costUSD: chatCostUSD(payload.model, inTok, outTok)
      })
      return { ok: true, content: res.choices?.[0]?.message?.content ?? '' }
    } catch (err) {
      return { ok: false, error: friendly(err) }
    }
  }
)

// ---------- IPC: audio ----------
ipcMain.handle(
  'audio:tts',
  async (_e, payload: { model: string; voice: string; input: string }) => {
    try {
      const res = await openai().audio.speech.create({
        model: payload.model,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        voice: payload.voice as any,
        input: payload.input
      })
      const buf = Buffer.from(await res.arrayBuffer())
      const chars = (payload.input || '').length
      recordUsage({
        type: 'tts',
        model: payload.model,
        inTok: 0,
        outTok: 0,
        count: 1,
        costUSD: (chars / 1000) * 0.015
      })
      return { ok: true, dataUrl: `data:audio/mp3;base64,${buf.toString('base64')}` }
    } catch (err) {
      return { ok: false, error: friendly(err) }
    }
  }
)

ipcMain.handle(
  'audio:transcribe',
  async (_e, payload: { model: string; dataB64: string; mime: string }) => {
    try {
      const buf = Buffer.from(payload.dataB64, 'base64')
      const ext = payload.mime.includes('webm')
        ? 'webm'
        : payload.mime.includes('ogg')
          ? 'ogg'
          : payload.mime.includes('wav')
            ? 'wav'
            : 'mp3'
      const file = await toFile(buf, `audio.${ext}`, { type: payload.mime })
      const res = await openai().audio.transcriptions.create({ model: payload.model, file })
      recordUsage({ type: 'stt', model: payload.model, inTok: 0, outTok: 0, count: 1, costUSD: 0 })
      return { ok: true, text: res.text }
    } catch (err) {
      return { ok: false, error: friendly(err) }
    }
  }
)

ipcMain.handle('file:saveText', async (_e, payload: { filename: string; content: string }) => {
  try {
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      defaultPath: payload.filename,
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Text', extensions: ['txt'] },
        { name: 'JSON', extensions: ['json'] }
      ]
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    writeFileSync(filePath, payload.content, 'utf8')
    return { ok: true, path: filePath }
  } catch (err) {
    return { ok: false, error: friendly(err) }
  }
})

// ---------- IPC: image generation ----------
ipcMain.handle(
  'image:generate',
  async (
    _e,
    opts: { model: string; prompt: string; size: string; n: number; quality: string }
  ) => {
    const { model, prompt, size, n, quality } = opts
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const params: any = { model, prompt, n }
      if (size && size !== 'auto') params.size = size
      if (model.startsWith('dall-e')) params.response_format = 'b64_json'
      if (quality && quality !== 'auto') {
        params.quality = model.startsWith('dall-e')
          ? quality === 'high'
            ? 'hd'
            : 'standard'
          : quality
      }
      const res = await openai().images.generate(params)
      const images = (res.data || [])
        .map((d) => (d.b64_json ? `data:image/png;base64,${d.b64_json}` : d.url))
        .filter((x): x is string => !!x)
      const cnt = images.length || n || 1
      recordUsage({
        type: 'image',
        model,
        inTok: 0,
        outTok: 0,
        count: cnt,
        costUSD: imageCostUSD(model, quality || 'auto', cnt)
      })
      return { ok: true, images }
    } catch (err) {
      return { ok: false, error: friendly(err) }
    }
  }
)

ipcMain.handle(
  'image:edit',
  async (
    _e,
    payload: { model: string; prompt: string; size: string; n: number; images: string[] }
  ) => {
    try {
      const files = await Promise.all(
        payload.images.map((dataUrl, i) => {
          const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl
          return toFile(Buffer.from(b64, 'base64'), `input-${i}.png`, { type: 'image/png' })
        })
      )
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const params: any = {
        model: payload.model,
        prompt: payload.prompt,
        image: files.length === 1 ? files[0] : files,
        n: payload.n
      }
      if (payload.size && payload.size !== 'auto') params.size = payload.size
      const res = await openai().images.edit(params)
      const images = (res.data || [])
        .map((d) => (d.b64_json ? `data:image/png;base64,${d.b64_json}` : d.url))
        .filter((x): x is string => !!x)
      const cnt = images.length || payload.n || 1
      recordUsage({
        type: 'image',
        model: payload.model,
        inTok: 0,
        outTok: 0,
        count: cnt,
        costUSD: imageCostUSD(payload.model, 'auto', cnt)
      })
      return { ok: true, images }
    } catch (err) {
      return { ok: false, error: friendly(err) }
    }
  }
)

ipcMain.handle('image:save', async (_e, payload: { dataUrl: string; filename: string }) => {
  try {
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      defaultPath: payload.filename,
      filters: [{ name: 'PNG image', extensions: ['png'] }]
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    const b64 = payload.dataUrl.includes(',') ? payload.dataUrl.split(',')[1] : payload.dataUrl
    writeFileSync(filePath, Buffer.from(b64, 'base64'))
    return { ok: true, path: filePath }
  } catch (err) {
    return { ok: false, error: friendly(err) }
  }
})

// ---------- IPC: file attachments ----------
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.webp']
const TEXT_MAX = 256 * 1024

ipcMain.handle('files:open', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Supported files',
          extensions: [
            'png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf',
            'txt', 'md', 'csv', 'json', 'js', 'ts', 'tsx', 'py',
            'html', 'css', 'xml', 'yaml', 'yml', 'sh', 'java', 'go', 'rs'
          ]
        }
      ]
    })
    if (canceled) return { ok: true, files: [] }
    const files = await Promise.all(
      filePaths.map(async (p) => {
        const ext = extname(p).toLowerCase()
        const name = basename(p)
        const buf = readFileSync(p)
        if (IMAGE_EXT.includes(ext)) {
          const mime = ext === '.jpg' ? 'image/jpeg' : `image/${ext.slice(1)}`
          return { name, kind: 'image' as const, dataUrl: `data:${mime};base64,${buf.toString('base64')}` }
        }
        if (ext === '.pdf') {
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mod: any = await import('pdf-parse/lib/pdf-parse.js')
            const pdfParse = mod.default || mod
            const data = await pdfParse(buf)
            const text = String(data.text || '').slice(0, 60000)
            if (!text.trim()) {
              return { name, kind: 'error' as const, error: 'No extractable text (scanned PDF?).' }
            }
            return { name, kind: 'text' as const, text }
          } catch {
            return { name, kind: 'error' as const, error: 'Could not read PDF.' }
          }
        }
        if (buf.length > TEXT_MAX) {
          return { name, kind: 'error' as const, error: 'File too large (>256 KB).' }
        }
        return { name, kind: 'text' as const, text: buf.toString('utf8') }
      })
    )
    return { ok: true, files }
  } catch (err) {
    return { ok: false, files: [], error: friendly(err) }
  }
})

// ---------- IPC: usage stats ----------
ipcMain.handle('usage:summary', () => {
  const list = usageLoad()
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime()

  const agg = (evts: UsageEvent[]): {
    events: number
    reqs: number
    inTok: number
    outTok: number
    cost: number
  } => ({
    events: evts.length,
    reqs: evts.reduce((a, e) => a + (e.count || 1), 0),
    inTok: evts.reduce((a, e) => a + e.inTok, 0),
    outTok: evts.reduce((a, e) => a + e.outTok, 0),
    cost: evts.reduce((a, e) => a + e.costUSD, 0)
  })

  const byModel: Record<string, { model: string; reqs: number; inTok: number; outTok: number; cost: number }> = {}
  const byType: Record<string, { type: string; reqs: number; cost: number }> = {}
  const daily: Record<string, { date: string; cost: number; reqs: number }> = {}

  for (const e of list) {
    const m = (byModel[e.model] ||= { model: e.model, reqs: 0, inTok: 0, outTok: 0, cost: 0 })
    m.reqs += e.count || 1
    m.inTok += e.inTok
    m.outTok += e.outTok
    m.cost += e.costUSD

    const t = (byType[e.type] ||= { type: e.type, reqs: 0, cost: 0 })
    t.reqs += e.count || 1
    t.cost += e.costUSD

    const d = new Date(e.t)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const row = (daily[key] ||= { date: key, cost: 0, reqs: 0 })
    row.cost += e.costUSD
    row.reqs += e.count || 1
  }

  return {
    all: agg(list),
    today: agg(list.filter((e) => e.t >= startToday)),
    month: agg(list.filter((e) => e.t >= startMonth)),
    byModel: Object.values(byModel).sort((a, b) => b.cost - a.cost || b.reqs - a.reqs),
    byType: Object.values(byType),
    daily: Object.values(daily)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30)
  }
})

ipcMain.handle('usage:clear', () => {
  usageCache = []
  usageSave()
  return { ok: true }
})

// ---------- lifecycle ----------
void app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
