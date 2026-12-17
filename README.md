<div align="center">

![Promptweave](assets/banner.png)

# Promptweave

**The open-source control room for your AI — on your own keys.**

A local-first Windows desktop app for OpenAI (and any OpenAI-compatible provider). Bring your own
API key, and get streaming chat, image generation, file & vision attachments, voice, and a usage
dashboard — in one clean, private app.

![License](https://img.shields.io/badge/license-MIT-4F8CFF)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0F1115)
![Built with Electron](https://img.shields.io/badge/built%20with-Electron%20%2B%20React%20%2B%20TypeScript-3a6fd8)
![BYOK](https://img.shields.io/badge/BYOK-your%20key%2C%20your%20PC-E6E8EE?labelColor=4F8CFF)

</div>

---

## Why Promptweave

Most AI desktop clients ask you to trust *their* servers with your key and your data. Promptweave
doesn't. Your API key is **validated once and stored encrypted on your PC** (Windows DPAPI via
Electron `safeStorage`), lives only in the app's main process, and is **only ever sent to the
provider you choose** — never to us, never to anyone else. The whole app runs on your machine.

Point it at OpenAI, or at a **local model** (Ollama, LM Studio, Jan) or any OpenAI-compatible
endpoint — same app, your keys, your hardware.

## Features

🔑 **Bring your own key** — paste your `sk-...` once; encrypted at rest, only sent to your provider.

💬 **Streaming chat** — token-by-token with a stop button, model picker, and per-chat **system
prompt**, **temperature** and **max tokens**. Copy / regenerate / edit / delete any message,
auto-generated titles, full-text **conversation search**, and **export to Markdown**.

✍️ **Rich rendering** — Markdown with syntax highlighting, **KaTeX math**, and **Mermaid diagrams**.

🎨 **Image generation** — the OpenAI Images API with **13 size presets**, including social formats
(Instagram post / portrait / story, YouTube, X, LinkedIn, Pinterest…). Non-API sizes are produced
at the nearest valid size and **cropped on-device to exact pixels**. Attach **reference images**
(compose/edit) and **PDF / text instructions** alongside your prompt. One-click PNG download.

📎 **Attachments** — images for **vision**, **PDF** text extraction, and text/code files folded
into your message.

🔊 **Voice** — **read aloud** (TTS, with voice picker) on any reply, and **mic dictation**
(speech-to-text) in the composer.

📚 **Prompt library** — save and reuse system prompts / assistants across chats.

📊 **Usage dashboard** — local tracking of requests, **exact token counts**, and estimated cost,
broken down by model and type with a daily chart. (Your real bill still lives at your provider.)

🔌 **Any OpenAI-compatible provider** — set a custom base URL for Ollama, LM Studio, Jan, or others.

🌗 **Light / dark theme.**

## Install

### Download (recommended)

Grab the latest **`Promptweave Setup x.y.z.exe`** from the [Releases](../../releases) page and run it.

> The installer is currently **unsigned**, so Windows SmartScreen may show
> *"Windows protected your PC"* → click **More info → Run anyway**. (Code signing is on the roadmap.)

### Build from source

Requirements: **Node.js 20+** and **Windows 10/11**.

```powershell
npm install
npm run dev
```

To produce the installer yourself:

```powershell
npm run dist
```

The installer is written to the `release/` folder.

## How it works

| Layer | What it does |
|---|---|
| `src/main/` | Electron main process — encrypted key storage, model listing, streaming chat, image/audio calls, usage recording. The OpenAI SDK is called **only here**, so the key never reaches the UI. |
| `src/preload/` | A safe `contextBridge` API exposed to the renderer (no Node access in the web layer). |
| `src/renderer/` | React + TypeScript UI — chat, images, usage dashboard, settings. Conversations are stored locally. |

**Stack:** Electron · electron-vite · React · TypeScript · the `openai` SDK.

## Roadmap

- **Recipes** — parameterized, multi-step prompt workflows (the core idea).
- **Provider gallery** — one-click presets for local & cloud providers.
- **Chaining & batch runs** with run history.
- Realtime speech-to-speech voice.
- Video via a pluggable provider.

> **Note on video:** OpenAI retired the Sora video API in Sept 2026, so native video generation
> isn't available through an OpenAI key today — it's designed as a future pluggable-provider slot.

## Privacy

Promptweave is local-first. Your key and conversations stay on your machine. The app makes network
requests **only** to the provider you configure, to fulfill your requests. No telemetry.

## License

[MIT](LICENSE) © 2026 Promptweave
