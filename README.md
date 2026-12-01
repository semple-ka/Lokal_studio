# Lokal Studio

Local-first AI workspace featuring **Campaign & Visual Studio**, **Multi-Turn Chat Studio**, **Hybrid Local AI** (in-browser WebGPU, safe low-CPU WASM GGUF, and localhost servers), **Universal Connectors**, **Model Hub**, **Sandbox Terminal**, and a **Permission-Gated Agent & Device Console**.

Works out of the box when downloaded or cloned from GitHub — no cloud API key required for local browser or localhost inference.

---

## Quick Start (GitHub Clone or ZIP)

### Prerequisites
- **Node.js** `>= 22.0.0` for `npm start` (`node server.ts`), or `>= 20.0.0` for `npm run dev`
- **npm** `>= 10`

### 1. Install & Run (Development)

```bash
git clone <your-github-repo-url>
cd lokal-studio
npm install
npm run dev
```

Open **http://localhost:3000** in Chrome, Edge, or any modern browser.

### 2. Production Build & Start

```bash
npm run build
NODE_ENV=production npm start
```

Set a custom port with `PORT=8080 NODE_ENV=production npm start` (default `3000`).

---

## Environment Variables (Optional)

Lokal Studio runs **100% locally without `.env`**. To enable Gemini cloud models alongside Local AI, copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

- `GEMINI_API_KEY` *(optional)* — enables built-in Gemini cloud chat and image generation.
- `CONNECTOR_ENCRYPTION_SECRET` *(optional)* — passphrase used for the local AES-256-GCM API key vault when saving Universal Connectors.
- `PORT` *(optional)* — server port (defaults to `3000`).

---

## Hybrid Local AI Engines

Switch anytime between **Auto**, **GPU (WebGPU)**, and **CPU (WASM)** from the header badge, Chat Studio, Model Hub, or Quick Model Selector:

1. **In-Browser WebGPU** (`@mlc-ai/web-llm`) — GPU-accelerated local inference with hardware buffer preflight checks and automatic fallback on constrained adapters.
2. **In-Browser CPU WASM** (`@wllama/wllama`) — pure CPU GGUF execution (`n_gpu_layers: 0`) with thread capping, UI frame yields, `q8_0` quantized KV cache, and context shifting (`4096`–`8192` token budget with rolling memory compaction to prevent out-of-memory crashes).
3. **Localhost Servers** — auto-probes loopback daemons on your machine:
   - **Ollama**: `http://localhost:11434`
   - **LM Studio**: `http://localhost:1234`
   - **llama.cpp / PrismML Bonsai**: `http://localhost:8080`
   - **vLLM**: `http://localhost:8000`
4. **Custom `.gguf` Files** — load your own local `.gguf` file directly in Model Hub or Quick Model Selector.

---

## Workspace Persistence & Security

- Runtime state (`chats`, `campaigns`, `models`, `sandboxFiles`, `auditLog`, and encrypted connector entries) is stored locally in `data/workspace.json` (auto-created on first launch, gitignored by default).
- Connector API keys are encrypted at rest with AES-256-GCM and never returned to the browser.
- The `/api/local/chat` bridge strictly allows loopback (`localhost` / `127.0.0.1`) targets.
- Export a sanitized backup anytime from **Settings** (`Export Workspace JSON`) or `GET /api/workspace/export`.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port `3000` |
| `npm run build` | Build frontend assets to `dist/` |
| `npm start` | Run `node server.ts` (`NODE_ENV=production` serves `dist/`) |
| `npm run lint` | Run `tsc --noEmit` type-checking |
| `npm run apk:sync` | Build `dist/` and sync web assets into `android/` |
| `npm run apk:build` | Sync and compile Android 8.0+ (`minSdkVersion 26`) debug APK |

---

## Android 8.0+ APK Build & Download

Lokal Studio includes a native Capacitor Android project in `android/` configured for **Android 8.0+ (`minSdkVersion 26`, `targetSdkVersion 34`)**, responsive phone/tablet layouts (`XS`–`XXXL` breakpoints, `viewport-fit=cover`, `adjustResize` keyboard handling), and automatic on-device offline persistence (`localStorage` + WebGPU/CPU WASM + loopback `127.0.0.1` support).

### Option A: Download APK from GitHub Actions
Push this repository to GitHub and open **Actions → Build Android 8+ APK** (or run the workflow manually via **Run workflow**) to download `LokalStudio-Android8+-debug-apk` (`app-debug.apk`).

### Option B: Build APK Locally (Requires JDK 17 + Android SDK)

```bash
npm install --legacy-peer-deps
npm run apk:build
```

The generated APK is written to:
`android/app/build/outputs/apk/debug/app-debug.apk`

