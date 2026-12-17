import { useEffect, useRef, useState } from 'react'
import Markdown from './Markdown'
import type { Conversation, UIMessage } from './App'
import { uid } from './App'

type Props = {
  conversation: Conversation
  models: string[]
  onPersist: (patch: Partial<Conversation>) => void
}

type PendingAttachment = {
  name: string
  kind: 'image' | 'text' | 'error'
  dataUrl?: string
  text?: string
  error?: string
}

type ApiMessage = { role: string; content: unknown }
type SavedPrompt = { id: string; name: string; prompt: string }

const PROMPTS_KEY = 'byok.prompts'
const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'onyx', 'nova', 'sage', 'shimmer']

function loadPrompts(): SavedPrompt[] {
  try {
    return JSON.parse(localStorage.getItem(PROMPTS_KEY) || '[]') as SavedPrompt[]
  } catch {
    return []
  }
}

export default function Chat({ conversation, models, onPersist }: Props): JSX.Element {
  const [messages, setMessages] = useState<UIMessage[]>(conversation.messages)
  const [model, setModel] = useState<string>(conversation.model)
  const [title, setTitle] = useState<string>(conversation.title)
  const [systemPrompt, setSystemPrompt] = useState<string>(conversation.systemPrompt || '')
  const [temperature, setTemperature] = useState<number | undefined>(conversation.temperature)
  const [maxTokens, setMaxTokens] = useState<number | undefined>(conversation.maxTokens)
  const [input, setInput] = useState('')
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [busy, setBusy] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  const [voice, setVoice] = useState('alloy')
  const [ttsBusyId, setTtsBusyId] = useState<string | null>(null)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [audioError, setAudioError] = useState<string | null>(null)

  const [prompts, setPrompts] = useState<SavedPrompt[]>(loadPrompts)
  const [promptName, setPromptName] = useState('')

  const streamingId = useRef<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const messagesRef = useRef<UIMessage[]>(messages)
  const didAutoTitle = useRef(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const recRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  messagesRef.current = messages

  useEffect(() => {
    onPersist({ messages, model, title, systemPrompt, temperature, maxTokens })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, model, title, systemPrompt, temperature, maxTokens])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages])

  useEffect(() => {
    const offChunk = window.byok.onChunk(({ id, delta }) => {
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: m.content + delta } : m)))
    })
    const offDone = window.byok.onDone(({ id }) => {
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, streaming: false } : m)))
      if (streamingId.current === id) {
        streamingId.current = null
        setBusy(false)
        void maybeAutoTitle()
      }
    })
    const offError = window.byok.onError(({ id, error }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                content: m.content + (m.content ? '\n\n' : '') + '⚠️ ' + error,
                streaming: false,
                error: true
              }
            : m
        )
      )
      if (streamingId.current === id) {
        streamingId.current = null
        setBusy(false)
      }
    })
    return () => {
      offChunk()
      offDone()
      offError()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model])

  async function maybeAutoTitle(): Promise<void> {
    if (didAutoTitle.current) return
    const msgs = messagesRef.current
    const firstUser = msgs.find((m) => m.role === 'user')
    const hasAssistant = msgs.some((m) => m.role === 'assistant' && !m.error && m.content)
    if (!firstUser || !hasAssistant) return
    if (title && title !== 'New chat' && title !== deriveTitle(msgs)) return
    didAutoTitle.current = true
    const res = await window.byok.completeChat({
      model,
      messages: [
        {
          role: 'system',
          content: 'Give a 3-5 word title for this conversation. Reply with only the title, no quotes.'
        },
        { role: 'user', content: firstUser.content.slice(0, 600) }
      ]
    })
    if (res.ok && res.content) {
      const clean = res.content.trim().replace(/^["'#\s]+|["'.\s]+$/g, '').slice(0, 60)
      if (clean) setTitle(clean)
    }
  }

  function toApiMessages(history: UIMessage[], lastContent?: unknown): ApiMessage[] {
    const msgs: ApiMessage[] = history.map((m, i) => ({
      role: m.role,
      content: i === history.length - 1 && lastContent !== undefined ? lastContent : m.content
    }))
    if (systemPrompt.trim()) msgs.unshift({ role: 'system', content: systemPrompt.trim() })
    return msgs
  }

  function runAssistant(history: UIMessage[], apiMessages: ApiMessage[]): void {
    const asstId = uid()
    const asstMsg: UIMessage = { id: asstId, role: 'assistant', content: '', streaming: true }
    setMessages([...history, asstMsg])
    setBusy(true)
    streamingId.current = asstId
    void window.byok
      .startChat({ id: asstId, model, messages: apiMessages, temperature, maxTokens })
      .catch((err) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstId
              ? { ...m, content: '⚠️ ' + String(err), streaming: false, error: true }
              : m
          )
        )
        streamingId.current = null
        setBusy(false)
      })
  }

  async function pickFiles(): Promise<void> {
    const res = await window.byok.openFiles()
    if (res.ok && res.files.length) {
      setAttachments((prev) => [...prev, ...(res.files as PendingAttachment[])])
    }
  }

  function send(): void {
    const text = input.trim()
    const atts = attachments.filter((a) => a.kind !== 'error')
    if ((!text && atts.length === 0) || busy) return

    const userMsg: UIMessage = {
      id: uid(),
      role: 'user',
      content: text,
      attachments: atts.map((a) => ({ name: a.name, kind: a.kind }))
    }
    const history = [...messages, userMsg]
    if (!title || title === 'New chat') setTitle(deriveTitle(history))
    setInput('')
    setAttachments([])
    runAssistant(history, toApiMessages(history, buildUserContent(text, atts)))
  }

  function regenerate(assistantId: string): void {
    if (busy) return
    const idx = messages.findIndex((m) => m.id === assistantId)
    if (idx < 0) return
    const history = messages.slice(0, idx)
    if (history.length === 0) return
    runAssistant(history, toApiMessages(history))
  }

  function editMessage(messageId: string): void {
    const idx = messages.findIndex((m) => m.id === messageId)
    if (idx < 0) return
    setInput(messages[idx].content)
    setMessages(messages.slice(0, idx))
  }

  function deleteMessage(messageId: string): void {
    setMessages((prev) => prev.filter((m) => m.id !== messageId))
  }

  async function copyText(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      /* ignore */
    }
  }

  // ---- audio: read aloud ----
  async function readAloud(m: UIMessage): Promise<void> {
    if (playingId === m.id) {
      audioRef.current?.pause()
      setPlayingId(null)
      return
    }
    audioRef.current?.pause()
    setAudioError(null)
    setTtsBusyId(m.id)
    let res = await window.byok.tts({ model: 'gpt-4o-mini-tts', voice, input: m.content.slice(0, 4000) })
    if (!res.ok) res = await window.byok.tts({ model: 'tts-1', voice, input: m.content.slice(0, 4000) })
    setTtsBusyId(null)
    if (res.ok && res.dataUrl) {
      const audio = new Audio(res.dataUrl)
      audioRef.current = audio
      setPlayingId(m.id)
      audio.onended = () => setPlayingId(null)
      void audio.play()
    } else {
      setAudioError(res.error || 'Text-to-speech failed.')
    }
  }

  // ---- audio: dictation ----
  async function toggleDictate(): Promise<void> {
    if (recording) {
      recRef.current?.stop()
      return
    }
    setAudioError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      chunksRef.current = []
      rec.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data)
      }
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        setRecording(false)
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' })
        const b64 = await blobToBase64(blob)
        setTranscribing(true)
        let res = await window.byok.transcribe({ model: 'gpt-4o-transcribe', dataB64: b64, mime: blob.type })
        if (!res.ok) res = await window.byok.transcribe({ model: 'whisper-1', dataB64: b64, mime: blob.type })
        setTranscribing(false)
        if (res.ok && res.text) setInput((prev) => (prev ? prev + ' ' : '') + res.text)
        else setAudioError(res.error || 'Transcription failed.')
      }
      recRef.current = rec
      rec.start()
      setRecording(true)
    } catch (e) {
      setAudioError('Microphone unavailable: ' + String(e))
    }
  }

  // ---- prompt library ----
  function persistPrompts(next: SavedPrompt[]): void {
    setPrompts(next)
    try {
      localStorage.setItem(PROMPTS_KEY, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

  function saveCurrentPrompt(): void {
    const name = promptName.trim()
    if (!name || !systemPrompt.trim()) return
    persistPrompts([...prompts, { id: uid(), name, prompt: systemPrompt.trim() }])
    setPromptName('')
  }

  function exportMarkdown(): void {
    let md = `# ${title || 'Conversation'}\n\n_Model: ${model}_\n\n`
    if (systemPrompt.trim()) md += `**System prompt:** ${systemPrompt.trim()}\n\n---\n\n`
    for (const m of messages) {
      md += `### ${m.role === 'user' ? 'You' : 'Assistant'}\n\n${m.content}\n\n`
    }
    const safe = (title || 'conversation').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-')
    void window.byok.saveText({ filename: `${safe || 'conversation'}.md`, content: md })
  }

  function stop(): void {
    if (streamingId.current) window.byok.abortChat(streamingId.current)
  }

  return (
    <div className="chat">
      <div className="chat-topbar">
        <span className="topbar-label">Model</span>
        <select className="model-select" value={model} onChange={(e) => setModel(e.target.value)}>
          {!models.includes(model) && <option value={model}>{model}</option>}
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <div className="topbar-spacer" />
        <button
          className={'icon-btn' + (showSettings ? ' active' : '')}
          title="Chat settings (system prompt, parameters, prompts)"
          onClick={() => setShowSettings((s) => !s)}
        >
          ⚙
        </button>
        <button
          className="icon-btn"
          title="Export conversation to Markdown"
          disabled={messages.length === 0}
          onClick={exportMarkdown}
        >
          ⬇
        </button>
      </div>

      {showSettings && (
        <div className="chat-settings">
          <label className="field">
            <span>System prompt</span>
            <textarea
              placeholder="You are a helpful assistant…"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              rows={2}
            />
          </label>

          <div className="prompt-library">
            {prompts.length > 0 && (
              <div className="prompt-chips">
                {prompts.map((p) => (
                  <span key={p.id} className="att-chip small">
                    <button className="chip-apply" title="Apply" onClick={() => setSystemPrompt(p.prompt)}>
                      {p.name}
                    </button>
                    <button
                      className="att-remove"
                      title="Delete"
                      onClick={() => persistPrompts(prompts.filter((x) => x.id !== p.id))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="prompt-save">
              <input
                placeholder="Save current system prompt as…"
                value={promptName}
                onChange={(e) => setPromptName(e.target.value)}
              />
              <button className="ghost bordered" disabled={!promptName.trim() || !systemPrompt.trim()} onClick={saveCurrentPrompt}>
                Save
              </button>
            </div>
          </div>

          <div className="field-row">
            <label className="field">
              <span>Temperature (blank = default)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                max={2}
                placeholder="default"
                value={temperature ?? ''}
                onChange={(e) =>
                  setTemperature(e.target.value === '' ? undefined : Number(e.target.value))
                }
              />
            </label>
            <label className="field">
              <span>Max tokens (blank = default)</span>
              <input
                type="number"
                min={1}
                placeholder="default"
                value={maxTokens ?? ''}
                onChange={(e) =>
                  setMaxTokens(e.target.value === '' ? undefined : Number(e.target.value))
                }
              />
            </label>
            <label className="field">
              <span>Voice (read aloud)</span>
              <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                {VOICES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      <div className="messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="chat-empty">Send a message to start the conversation.</div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={'msg msg-' + m.role}>
            <div className="msg-role">{m.role === 'user' ? 'You' : 'Assistant'}</div>
            <div className={'msg-body' + (m.error ? ' msg-error' : '')}>
              {m.role === 'assistant' ? (
                <>
                  <Markdown content={m.content || ''} />
                  {m.streaming && <span className="cursor">▍</span>}
                </>
              ) : (
                <div className="user-text">{m.content}</div>
              )}
              {m.attachments && m.attachments.length > 0 && (
                <div className="msg-atts">
                  {m.attachments.map((a, i) => (
                    <span key={i} className="att-chip small">
                      {a.kind === 'image' ? '🖼' : '📄'} {a.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {!m.streaming && (
              <div className="msg-actions">
                <button onClick={() => void copyText(m.content)}>Copy</button>
                {m.role === 'assistant' && m.content && (
                  <button disabled={ttsBusyId === m.id} onClick={() => void readAloud(m)}>
                    {ttsBusyId === m.id ? 'Loading…' : playingId === m.id ? '⏸ Stop' : '🔊 Read'}
                  </button>
                )}
                {m.role === 'assistant' && (
                  <button disabled={busy} onClick={() => regenerate(m.id)}>
                    Regenerate
                  </button>
                )}
                {m.role === 'user' && (
                  <button disabled={busy} onClick={() => editMessage(m.id)}>
                    Edit
                  </button>
                )}
                <button onClick={() => deleteMessage(m.id)}>Delete</button>
              </div>
            )}
          </div>
        ))}
      </div>

      {audioError && (
        <div className="audio-error">
          ⚠️ {audioError}
          <button className="att-remove" onClick={() => setAudioError(null)}>
            ×
          </button>
        </div>
      )}

      {attachments.length > 0 && (
        <div className="att-tray">
          {attachments.map((a, i) => (
            <span key={i} className={'att-chip' + (a.kind === 'error' ? ' att-error' : '')}>
              {a.kind === 'image' ? '🖼' : a.kind === 'error' ? '⚠️' : '📄'} {a.name}
              {a.kind === 'error' && <em> — {a.error}</em>}
              <button className="att-remove" onClick={() => setAttachments((p) => p.filter((_, idx) => idx !== i))}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="composer">
        <button className="attach-btn" title="Attach image or text file" onClick={() => void pickFiles()}>
          +
        </button>
        <button
          className={'attach-btn' + (recording ? ' recording' : '')}
          title={recording ? 'Stop recording' : 'Dictate (speech to text)'}
          disabled={transcribing}
          onClick={() => void toggleDictate()}
        >
          {transcribing ? '…' : recording ? '⏹' : '🎤'}
        </button>
        <textarea
          className="composer-input"
          placeholder="Message… (Enter to send, Shift+Enter for newline)"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
          rows={1}
        />
        {busy ? (
          <button className="stop" onClick={stop}>
            Stop
          </button>
        ) : (
          <button
            className="send"
            disabled={!input.trim() && attachments.filter((a) => a.kind !== 'error').length === 0}
            onClick={send}
          >
            Send
          </button>
        )}
      </div>
    </div>
  )
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = String(reader.result || '')
      resolve(result.includes(',') ? result.split(',')[1] : result)
    }
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

function buildUserContent(text: string, atts: PendingAttachment[]): unknown {
  const images = atts.filter((a) => a.kind === 'image' && a.dataUrl)
  const texts = atts.filter((a) => a.kind === 'text' && typeof a.text === 'string')

  let fullText = text
  for (const t of texts) {
    fullText += `\n\n--- Attached file: ${t.name} ---\n${t.text}`
  }

  if (images.length === 0) return fullText

  return [
    { type: 'text', text: fullText || 'Describe the attached image(s).' },
    ...images.map((img) => ({ type: 'image_url', image_url: { url: img.dataUrl } }))
  ]
}

function deriveTitle(messages: UIMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user')
  if (!firstUser) return 'New chat'
  const t = (firstUser.content || 'Image chat').trim().replace(/\s+/g, ' ')
  return t.length > 40 ? t.slice(0, 40) + '…' : t
}
