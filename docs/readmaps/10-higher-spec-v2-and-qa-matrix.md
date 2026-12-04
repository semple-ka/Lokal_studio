# 10. Higher-Spec v2 Upgrades, Security Hardening & QA Matrix

**Applies To**: Self-Hosted Web/Node · Offline PWA · Android Capacitor APK  
**Purpose**: Blueprint for taking Lokal Studio from exact 1-to-1 parity to enterprise-grade "Higher-Spec v2" reliability, performance, and test coverage.

---

## 1. Higher-Spec v2 Engineering Roadmap

| Priority | Domain | 1-to-1 Current Baseline | Higher-Spec v2 Target Upgrade | Concrete Architectural Benefit |
| --- | --- | --- | --- | --- |
| **P0** | Client Storage (`PWA / APK`) | `localStorage` (`~5 MB` hard cap) | IndexedDB (`idb`) + OPFS model cache | Eliminates quota crashes with large documents, chat histories & offline GGUF weights |
| **P0** | Node Persistence (`Server`) | Single `data/workspace.json` atomic rewrite | `better-sqlite3` (WAL mode + migrations) | $O(1)$ append performance, full-text search (`FTS5`), safe concurrent writes |
| **P1** | Streaming Inference | Batch JSON response for Cloud/Connectors | Server-Sent Events (`SSE`) streaming + abort propagation | Instant first-token display on Gemini & Connectors matching local WASM streaming |
| **P1** | Worker Threading | WASM inference yields every 4 tokens on UI thread | Dedicated Web Worker (`Comlink`) + optional `COOP/COEP` | Zero UI jank during prompt ingestion; unlocks 2–3x multi-thread WASM speed |
| **P1** | Native Android AI | WebView WASM / WebGPU (`1–2 GB` heap ceiling) | Native JNI `llama.cpp` + Android Foreground Service | Runs 3B Q4 & Bonsai 8B 1-bit at native NEON/Vulkan speeds without WebView OOM |
| **P2** | RAG Retrieval | Substring term overlap across attachment chunks | ONNX `lokal-1b-embedding` cosine vector search | Semantic recall across hundreds of `/LokalStudio/` documents completely offline |
| **P2** | Server Auth & Multi-User | Local trusted single-user workspace | Argon2id PIN / Session cookie + RBAC scopes | Safe self-hosted LAN/team deployment behind Tailscale or reverse proxy |
| **P3** | Automated Testing | `tsc --noEmit` + `vite build` | Vitest unit suite + Playwright E2E (Desktop + Mobile) | Prevents regressions across all 10 studios, offline fallbacks & responsive breakpoints |

---

## 2. Security & Integrity Checklist (All Platforms)

- **Secret Vault Hygiene**:
  - `server/workspaceStore.ts`: Never return `encryptedApiKey` in `getPublicSnapshot()` or `/api/workspace/export`; use `CONNECTOR_ENCRYPTION_SECRET` from env in production.
  - Never expose `GEMINI_API_KEY` to `VITE_*` client bundles; proxy all built-in Gemini traffic server-side.
- **SSRF & Sandbox Enforcement**:
  - Preserve `isBlockedMetadataHost()` on all connector URLs and loopback-only restriction (`localhost`, `127.0.0.1`, `::1`) on `/api/local/chat`.
  - Enforce `normalizeSandboxPath()` (`/LokalStudio/` strict prefix, no `..` traversal or null bytes) and maintain automatic `.bak` snapshots prior to overwrite/delete.
  - Keep `escapeHtml()` + `sanitizeHttpUrl()` (`http:` / `https:` allowlist) on all generated Campaign HTML exports and rendered links.
- **PWA & Capacitor Security**:
  - Restrict `usesCleartextTraffic` / LAN access only where explicitly needed for local Ollama/LM Studio daemons; keep `webContentsDebuggingEnabled: false` on release APKs.

---

## 3. Cross-Platform Verification & QA Acceptance Matrix

Before tagging any release or APK build, verify every item in the matrix:

### 3.1 Build & Static Gates
- [ ] `npm run lint` (`tsc --noEmit`) exits with `0` errors across client, server, and config files.
- [ ] `npm run build` produces clean chunks in `dist/`, strips `dist/assets/aistudio`, and keeps initial entry JS `< 750 kB` (with `@mlc-ai/web-llm` and `@wllama/wllama` code-split into async chunks).
- [ ] `npx tsx server.ts --port 3000 --host 0.0.0.0` boots cleanly with both `DISABLE_HMR=true` and `DISABLE_HMR=false` without port `8080` or `24678` collisions, returning `200 OK` on `/`, `/api/health`, and `/api/workspace`.

### 3.2 Responsive & Touch Verification
- [ ] **XS (`320px`) & S (`375px`)**: Bottom nav renders cleanly (`<= 15%` viewport height), no horizontal scroll (`scrollWidth <= innerWidth`), touch targets `>= 44px`, drawer & `QuickModelSelectorModal` dismiss via Escape and Android hardware back button.
- [ ] **M (`768px`)**: `72px` icon rail expands cleanly to `240px` and collapses on outside canvas click.
- [ ] **XL–XXXL (`1024px–1440px+`)**: Full 2-column Campaign, Visual, Model Hub, Connector, Agent, and Read Maps layouts render cleanly inside `max-w-[1280px]`.

### 3.3 Offline, PWA & Android APK Verification
- [ ] Airplane-mode / offline toggle: `standaloneWorkspace.ts` intercepts all workspace mutations cleanly, Chat & Campaign auto-fall back to Local AI (`SmolLM2 360M` on low-RAM) + SVG offline preview cards with clear notices.
- [ ] PWA Audit: Valid `manifest.webmanifest`, `192x192` + `512x512` + `maskable` + `180x180` Apple touch PNG, active Workbox service worker, working in-app `PWAInstallButton`.
- [ ] Android 8.0+ APK: `npm run apk:sync` succeeds; `./gradlew assembleDebug` (or GitHub Actions workflow) produces installable `LokalStudio-Android8.apk` with working soft-keyboard `adjustResize`.
