import { useState } from 'react'

type Props = {
  models: string[]
}

type Preset = { label: string; w: number; h: number }
type GenSize = { w: number; h: number }
type Asset = { name: string; kind: 'image' | 'text' | 'error'; dataUrl?: string; text?: string; error?: string }

// Exact output sizes (≥10). The image is generated at the nearest API-valid size for the
// model, then cover-cropped/resized on-device to these exact pixels.
const PRESETS: Preset[] = [
  { label: 'Square · 1024×1024 (1:1)', w: 1024, h: 1024 },
  { label: 'Instagram Post · 1080×1080 (1:1)', w: 1080, h: 1080 },
  { label: 'Instagram Portrait · 1080×1350 (4:5)', w: 1080, h: 1350 },
  { label: 'Instagram Story / Reel · 1080×1920 (9:16)', w: 1080, h: 1920 },
  { label: 'TikTok · 1080×1920 (9:16)', w: 1080, h: 1920 },
  { label: 'Facebook Post · 1200×630 (1.91:1)', w: 1200, h: 630 },
  { label: 'X / Twitter · 1600×900 (16:9)', w: 1600, h: 900 },
  { label: 'LinkedIn · 1200×627 (1.91:1)', w: 1200, h: 627 },
  { label: 'YouTube Thumbnail · 1280×720 (16:9)', w: 1280, h: 720 },
  { label: 'Pinterest Pin · 1000×1500 (2:3)', w: 1000, h: 1500 },
  { label: 'Landscape · 1536×1024 (3:2)', w: 1536, h: 1024 },
  { label: 'Portrait · 1024×1536 (2:3)', w: 1024, h: 1536 },
  { label: 'Desktop Wallpaper · 1920×1080 (16:9)', w: 1920, h: 1080 }
]

const QUALITIES = ['auto', 'low', 'medium', 'high']

function allowedGenSizes(model: string): GenSize[] {
  const m = model.toLowerCase()
  if (m.startsWith('dall-e-2')) return [{ w: 1024, h: 1024 }, { w: 512, h: 512 }, { w: 256, h: 256 }]
  if (m.startsWith('dall-e-3'))
    return [{ w: 1024, h: 1024 }, { w: 1792, h: 1024 }, { w: 1024, h: 1792 }]
  return [{ w: 1024, h: 1024 }, { w: 1024, h: 1536 }, { w: 1536, h: 1024 }]
}

function nearestGenSize(model: string, target: Preset): string {
  const targetRatio = target.w / target.h
  const sizes = allowedGenSizes(model)
  let best = sizes[0]
  let bestDiff = Infinity
  for (const s of sizes) {
    const diff = Math.abs(s.w / s.h - targetRatio)
    if (diff < bestDiff) {
      bestDiff = diff
      best = s
    }
  }
  return `${best.w}x${best.h}`
}

function resizeCover(srcDataUrl: string, tw: number, th: number): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = tw
        canvas.height = th
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve(srcDataUrl)
        const scale = Math.max(tw / img.width, th / img.height)
        const dw = img.width * scale
        const dh = img.height * scale
        ctx.drawImage(img, (tw - dw) / 2, (th - dh) / 2, dw, dh)
        resolve(canvas.toDataURL('image/png'))
      } catch {
        resolve(srcDataUrl)
      }
    }
    img.onerror = () => resolve(srcDataUrl)
    img.src = srcDataUrl
  })
}

export default function Images({ models }: Props): JSX.Element {
  const [model, setModel] = useState(models[0] || 'gpt-image-1')
  const [prompt, setPrompt] = useState('')
  const [presetIdx, setPresetIdx] = useState(0)
  const [quality, setQuality] = useState('auto')
  const [count, setCount] = useState(1)
  const [assets, setAssets] = useState<Asset[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [images, setImages] = useState<string[]>([])

  const isDalle = model.startsWith('dall-e')
  const maxCount = isDalle && model !== 'dall-e-2' ? 1 : 4
  const preset = PRESETS[presetIdx]

  const imageAssets = assets.filter((a) => a.kind === 'image' && a.dataUrl)
  const docAssets = assets.filter((a) => a.kind === 'text' && a.text)
  const canCompose = model.toLowerCase().includes('image') // reference images need gpt-image

  async function attach(): Promise<void> {
    const res = await window.byok.openFiles()
    if (res.ok) {
      setAssets((prev) => [...prev, ...(res.files as Asset[])])
      const bad = res.files.find((f) => f.kind === 'error')
      if (bad) setError(`${bad.name}: ${bad.error}`)
    }
  }

  async function run(): Promise<void> {
    if (!prompt.trim() || busy) return
    if (imageAssets.length > 0 && !canCompose) {
      setError('Reference images need a gpt-image model. Pick one in the Model dropdown.')
      return
    }
    setBusy(true)
    setError(null)

    let fullPrompt = prompt.trim()
    for (const d of docAssets) {
      fullPrompt += `\n\n--- Reference: ${d.name} ---\n${(d.text || '').slice(0, 20000)}`
    }

    const genSize = nearestGenSize(model, preset)
    const n = Math.min(count, maxCount)

    const res =
      imageAssets.length > 0
        ? await window.byok.editImage({
            model,
            prompt: fullPrompt,
            size: genSize,
            n,
            images: imageAssets.map((a) => a.dataUrl as string)
          })
        : await window.byok.generateImage({ model, prompt: fullPrompt, size: genSize, n, quality })

    if (res.ok && res.images) {
      const resized = await Promise.all(res.images.map((src) => resizeCover(src, preset.w, preset.h)))
      setImages(resized)
    } else {
      setError(res.error || 'Image request failed.')
    }
    setBusy(false)
  }

  async function download(dataUrl: string, i: number): Promise<void> {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    await window.byok.saveImage({ dataUrl, filename: `promptweave-${preset.w}x${preset.h}-${stamp}-${i + 1}.png` })
  }

  function removeAsset(i: number): void {
    setAssets((prev) => prev.filter((_, idx) => idx !== i))
  }

  return (
    <div className="images">
      <div className="images-panel">
        <h2>Image generation</h2>

        <label className="field">
          <span>Prompt</span>
          <textarea
            className="img-prompt"
            placeholder="A watercolor painting of a cat astronaut on the moon…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
          />
        </label>

        <div className="field">
          <span>Assets (logo, reference images, PDF/brief)</span>
          <button className="ghost bordered" onClick={() => void attach()}>
            + Attach assets
          </button>
          {assets.length > 0 && (
            <div className="asset-tray">
              {assets.map((a, i) =>
                a.kind === 'image' ? (
                  <div key={i} className="input-thumb">
                    <img src={a.dataUrl} alt={a.name} />
                    <button className="att-remove" onClick={() => removeAsset(i)}>
                      ×
                    </button>
                  </div>
                ) : (
                  <span key={i} className={'att-chip' + (a.kind === 'error' ? ' att-error' : '')}>
                    {a.kind === 'error' ? '⚠️' : '📄'} {a.name}
                    <button className="att-remove" onClick={() => removeAsset(i)}>
                      ×
                    </button>
                  </span>
                )
              )}
            </div>
          )}
          <p className="muted small">
            Attached images are used as references the model composes with (e.g. put this logo on a
            mug). PDFs/text are read and added to your prompt as instructions.
          </p>
        </div>

        <div className="field-row">
          <label className="field">
            <span>Model</span>
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Output size</span>
            <select value={presetIdx} onChange={(e) => setPresetIdx(Number(e.target.value))}>
              {PRESETS.map((p, i) => (
                <option key={p.label} value={i}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span>Quality</span>
            <select value={quality} onChange={(e) => setQuality(e.target.value)} disabled={imageAssets.length > 0}>
              {QUALITIES.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Count (max {maxCount})</span>
            <input
              type="number"
              min={1}
              max={maxCount}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(maxCount, Number(e.target.value) || 1)))}
            />
          </label>
        </div>

        {error && <div className="error-box">{error}</div>}

        <button className="primary" disabled={busy || !prompt.trim()} onClick={() => void run()}>
          {busy ? 'Working…' : imageAssets.length > 0 ? 'Generate with assets' : 'Generate'}
        </button>
        <p className="muted small">
          Generated at the nearest size the model supports, then resized on-device to your exact
          output dimensions. If you get a 404, pick a different model.
        </p>
      </div>

      <div className="images-results">
        {busy && images.length === 0 && (
          <div className="results-loading">
            <div className="spinner" />
            <p className="muted">Working…</p>
          </div>
        )}
        {!busy && images.length === 0 && <div className="results-empty">Results appear here.</div>}
        <div className="results-grid">
          {images.map((src, i) => (
            <div key={i} className="result-card">
              <img src={src} alt={`result ${i + 1}`} />
              <button className="send" onClick={() => void download(src, i)}>
                ⬇ Download {preset.w}×{preset.h}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
