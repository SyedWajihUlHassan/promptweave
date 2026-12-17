import { useEffect, useMemo, useState } from 'react'
import Chat from './Chat'
import Images from './Images'
import Usage from './Usage'
import { Wordmark } from './Logo'

export type UIMessage = {
  id: string
  role: ChatRole
  content: string
  attachments?: { name: string; kind: string }[]
  streaming?: boolean
  error?: boolean
}

export type Conversation = {
  id: string
  title: string
  model: string
  messages: UIMessage[]
  createdAt: number
  systemPrompt?: string
  temperature?: number
  maxTokens?: number
}

type Mode = 'chat' | 'image' | 'usage'
type Theme = 'dark' | 'light'

const CONV_KEY = 'byok.conversations'
const THEME_KEY = 'byok.theme'

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONV_KEY)
    if (!raw) return []
    return JSON.parse(raw) as Conversation[]
  } catch {
    return []
  }
}

function saveConversations(convs: Conversation[]): void {
  try {
    localStorage.setItem(CONV_KEY, JSON.stringify(convs))
  } catch {
    /* ignore */
  }
}

const NON_CHAT = [
  'image', 'dall-e', 'tts', 'whisper', 'transcribe', 'audio', 'realtime',
  'embedding', 'moderation', 'search', 'sora', 'omni-moderation', 'codex'
]

export function filterChatModels(models: string[]): string[] {
  const chat = models.filter((m) => {
    const lower = m.toLowerCase()
    if (NON_CHAT.some((n) => lower.includes(n))) return false
    return lower.startsWith('gpt-') || /^o\d/.test(lower) || lower.startsWith('chatgpt')
  })
  return chat.length > 0 ? chat : models
}

export function filterImageModels(models: string[]): string[] {
  const imgs = models.filter((m) => {
    const lower = m.toLowerCase()
    return lower.includes('image') || lower.startsWith('dall-e')
  })
  return imgs.length > 0 ? imgs : ['gpt-image-1', 'dall-e-3', 'dall-e-2']
}

function pickDefaultModel(models: string[]): string {
  if (models.length === 0) return 'gpt-4o-mini'
  const prefer = ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1']
  for (const p of prefer) if (models.includes(p)) return p
  return models[0]
}

export default function App(): JSX.Element {
  const [loading, setLoading] = useState(true)
  const [hasKey, setHasKey] = useState(false)
  const [secure, setSecure] = useState(true)
  const [models, setModels] = useState<string[]>([])
  const [mode, setMode] = useState<Mode>('chat')
  const [conversations, setConversations] = useState<Conversation[]>(loadConversations)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [search, setSearch] = useState('')
  const [theme, setTheme] = useState<Theme>(
    (localStorage.getItem(THEME_KEY) as Theme) || 'dark'
  )

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    void (async () => {
      const status = await window.byok.getKeyStatus()
      setHasKey(status.hasKey)
      setSecure(status.secureStorage)
      if (status.hasKey) await refreshModels()
      setLoading(false)
    })()
  }, [])

  useEffect(() => {
    saveConversations(conversations)
  }, [conversations])

  async function refreshModels(): Promise<void> {
    const res = await window.byok.listModels()
    if (res.ok && res.models) setModels(res.models)
  }

  const chatModels = useMemo(() => filterChatModels(models), [models])
  const imageModels = useMemo(() => filterImageModels(models), [models])
  const defaultModel = useMemo(() => pickDefaultModel(chatModels), [chatModels])

  const visibleConvs = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    )
  }, [conversations, search])

  function newConversation(): void {
    const conv: Conversation = {
      id: uid(),
      title: 'New chat',
      model: defaultModel,
      messages: [],
      createdAt: Date.now()
    }
    setConversations((prev) => [conv, ...prev])
    setActiveId(conv.id)
    setMode('chat')
  }

  function updateConversation(id: string, patch: Partial<Conversation>): void {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }

  function deleteConversation(id: string): void {
    setConversations((prev) => prev.filter((c) => c.id !== id))
    if (activeId === id) setActiveId(null)
  }

  const active = conversations.find((c) => c.id === activeId) || null

  if (loading) {
    return (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    )
  }

  if (!hasKey) {
    return (
      <KeyGate
        secure={secure}
        onSaved={async () => {
          setHasKey(true)
          await refreshModels()
        }}
      />
    )
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="app-logo">
          <Wordmark />
        </div>
        <div className="mode-switch">
          <button
            className={'mode-btn' + (mode === 'chat' ? ' active' : '')}
            onClick={() => setMode('chat')}
          >
            💬 Chat
          </button>
          <button
            className={'mode-btn' + (mode === 'image' ? ' active' : '')}
            onClick={() => setMode('image')}
          >
            🎨 Images
          </button>
          <button
            className={'mode-btn' + (mode === 'usage' ? ' active' : '')}
            onClick={() => setMode('usage')}
          >
            📊 Usage
          </button>
        </div>

        {mode === 'chat' && (
          <>
            <button className="new-chat" onClick={newConversation}>
              + New chat
            </button>
            <input
              className="search-input"
              placeholder="Search conversations…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="conv-list">
              {visibleConvs.length === 0 && (
                <div className="empty-hint">
                  {search ? 'No matches.' : 'No conversations yet.'}
                </div>
              )}
              {visibleConvs.map((c) => (
                <div
                  key={c.id}
                  className={'conv-item' + (c.id === activeId ? ' active' : '')}
                  onClick={() => setActiveId(c.id)}
                >
                  <span className="conv-title">{c.title || 'Untitled'}</span>
                  <button
                    className="conv-del"
                    title="Delete"
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteConversation(c.id)
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {mode === 'image' && (
          <div className="sidebar-note">
            Generate images with the OpenAI Images API. Configure model, size, quality and count on
            the right, then download results.
          </div>
        )}

        {mode === 'usage' && (
          <div className="sidebar-note">
            Local usage &amp; estimated cost for everything you run through Promptweave. Your actual
            OpenAI bill lives on platform.openai.com.
          </div>
        )}

        <div className="sidebar-footer">
          <button
            className="icon-btn"
            title="Toggle light/dark"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
          <button className="settings-btn" onClick={() => setShowSettings(true)}>
            ⚙ Settings
          </button>
        </div>
      </aside>

      <main className="main">
        {mode === 'usage' ? (
          <Usage />
        ) : mode === 'image' ? (
          <Images models={imageModels} />
        ) : active ? (
          <Chat
            key={active.id}
            conversation={active}
            models={chatModels}
            onPersist={(patch) => updateConversation(active.id, patch)}
          />
        ) : (
          <div className="welcome">
            <Wordmark className="welcome-logo" />
            <p>Your keys, your desktop. Start a new chat to begin.</p>
            <button className="new-chat big" onClick={newConversation}>
              + New chat
            </button>
          </div>
        )}
      </main>

      {showSettings && (
        <Settings
          secure={secure}
          modelCount={models.length}
          theme={theme}
          onTheme={setTheme}
          onClose={() => setShowSettings(false)}
          onCleared={() => {
            setHasKey(false)
            setModels([])
            setShowSettings(false)
          }}
          onBaseUrlChanged={refreshModels}
        />
      )}
    </div>
  )
}

function KeyGate({
  secure,
  onSaved
}: {
  secure: boolean
  onSaved: () => void | Promise<void>
}): JSX.Element {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(): Promise<void> {
    setBusy(true)
    setError(null)
    const res = await window.byok.saveKey(key)
    setBusy(false)
    if (res.ok) await onSaved()
    else setError(res.error || 'Could not save key.')
  }

  return (
    <div className="center-screen">
      <div className="gate-card">
        <Wordmark className="gate-logo" />
        <p className="muted">
          Paste your OpenAI API key. It is validated once, then stored encrypted on this PC
          {secure ? ' (Windows secure storage).' : '.'}
        </p>
        {!secure && (
          <p className="warn">
            OS secure storage is unavailable, so the key cannot be stored safely. It will not be
            saved.
          </p>
        )}
        <input
          className="key-input"
          type="password"
          placeholder="sk-..."
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && key.trim() && !busy) void save()
          }}
          autoFocus
        />
        {error && <div className="error-box">{error}</div>}
        <button className="primary" disabled={busy || !key.trim()} onClick={() => void save()}>
          {busy ? 'Validating…' : 'Save & continue'}
        </button>
        <p className="muted small">
          The key is only sent to OpenAI. Get one at platform.openai.com/api-keys.
        </p>
      </div>
    </div>
  )
}

function Settings({
  secure,
  modelCount,
  theme,
  onTheme,
  onClose,
  onCleared,
  onBaseUrlChanged
}: {
  secure: boolean
  modelCount: number
  theme: Theme
  onTheme: (t: Theme) => void
  onClose: () => void
  onCleared: () => void
  onBaseUrlChanged: () => void | Promise<void>
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [baseURL, setBaseURL] = useState('')
  const [savedNote, setSavedNote] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const cfg = await window.byok.getConfig()
      setBaseURL(cfg.baseURL || '')
    })()
  }, [])

  async function clear(): Promise<void> {
    setBusy(true)
    await window.byok.clearKey()
    setBusy(false)
    onCleared()
  }

  async function saveBaseUrl(): Promise<void> {
    await window.byok.setConfig({ baseURL: baseURL.trim() })
    setSavedNote('Saved. Reloading model list…')
    await onBaseUrlChanged()
    setTimeout(() => setSavedNote(null), 2500)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>

        <div className="setting-block">
          <span className="setting-label">Theme</span>
          <div className="seg">
            <button className={theme === 'dark' ? 'active' : ''} onClick={() => onTheme('dark')}>
              Dark
            </button>
            <button className={theme === 'light' ? 'active' : ''} onClick={() => onTheme('light')}>
              Light
            </button>
          </div>
        </div>

        <div className="setting-block">
          <span className="setting-label">API base URL (OpenAI-compatible)</span>
          <input
            className="key-input"
            placeholder="https://api.openai.com/v1 (default)"
            value={baseURL}
            onChange={(e) => setBaseURL(e.target.value)}
          />
          <p className="muted small">
            Leave blank for OpenAI. Point at a local server (Ollama, LM Studio, Jan) or another
            compatible provider.
          </p>
          <button className="ghost bordered" onClick={() => void saveBaseUrl()}>
            Save base URL
          </button>
          {savedNote && <p className="muted small">{savedNote}</p>}
        </div>

        <div className="setting-block">
          <p className="muted small">
            API key stored {secure ? 'encrypted via Windows secure storage' : 'in this session'}.
            {' '}
            {modelCount} models available.
          </p>
          <button className="danger" disabled={busy} onClick={() => void clear()}>
            {busy ? 'Removing…' : 'Remove API key'}
          </button>
        </div>

        <button className="ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
