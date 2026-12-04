# 07. Offline Standalone Bridge & Client API Interceptor

**Applies To**: Mobile Web PWA · Android Capacitor APK  
**1-to-1 Source Target**: `src/lib/standaloneWorkspace.ts`

---

## 1. Purpose & Detection Contract

When Lokal Studio is packaged inside an Android Capacitor APK (`capacitor://`, `http://localhost` WebView shell) or installed offline without a live Node Express backend, UI components continue calling `apiFetch('/api/...')` identically. `standaloneWorkspace.ts` seamlessly routes calls between the Node server and an on-device state engine stored in `localStorage`.

### 1.1 `isStandaloneOfflineMode()` Detection Logic
Returns `true` when ANY of the following hold:
1. Running inside native Capacitor (`window.Capacitor?.isNativePlatform?.() === true`).
2. Origin protocol is `file:` or `capacitor:`.
3. Running offline PWA / static bundle without an Express backend detected (persisted fallback flag once `/api/workspace` fails with network error or `502`/`503` offline state).

---

## 2. Client Storage & Automatic Safe Seed (`STORAGE_KEY = 'lokal_studio_standalone_workspace_v1'`)

On first launch in offline/Capacitor mode, `createSeedState()` initializes realistic mobile-safe defaults:
- `deviceTier: 'low-range'`
- `freeRamGb: 1.8`
- `defaultAiMode: 'Local'`
- `activeLocalModelId: 'smollm2-360m-instruct'` (guarantees <600 MB RAM startup on 4 GB Android phones)
- `localEnginePreference: 'Auto'`
- `contextWindow: 4096`
- 2 sample `/LokalStudio/` sandbox files (`product_brief.md`, `launch_notes.txt`), welcome chat session, initial audit entry, `INITIAL_MODELS`, and `DEFAULT_PROMPT_LIBRARY`.

---

## 3. Intercepted `/api/*` Route Parity Matrix

`apiFetch(input, init)` implements **1-to-1 endpoint parity** in-browser when `isStandaloneOfflineMode()` is active (and falls back cleanly if a live server call rejects offline):

| Intercepted Route | Standalone Client Implementation |
| --- | --- |
| `GET /api/workspace` | Reads & migrates `localStorage`, strips `localApiKey` (`maskedKeyPreview` only) |
| `GET /api/workspace/export` | Returns downloadable JSON payload matching server snapshot shape |
| `GET /api/local/probe` | Probes `127.0.0.1` ports (`11434`, `1234`, `8080`, `8000`) directly from browser/WebView with `1100ms` abort |
| `POST /api/local/chat` | Validates loopback host; forwards directly to local loopback `/chat/completions` |
| `POST /api/campaigns/generate` | If `connectorId` matches an active standalone connector, executes direct browser fetch; otherwise returns `503 { offlineFallbackRecommended: true }` so UI triggers `generateLocalCampaignCopy` + SVG card |
| `POST /api/campaigns/update` / `DELETE /api/campaigns/:id` | Mutates `campaigns[]` in `localStorage` |
| `POST /api/visuals/generate` | Returns `503 { offlineFallbackRecommended: true }` triggering deterministic offline SVG visual card |
| `POST /api/chat/session` / `DELETE /api/chat/session/:id` | Mutates `chats[]`, preserving at least 1 default session |
| `POST /api/chat/send` | If connector selected, executes direct client fetch with attachment RAG chunks + `calculateThinkingScore`; otherwise returns `503 { offlineFallbackRecommended: true }` for local WebGPU/WASM execution |
| `POST /api/connectors/*` & `DELETE /api/connectors/:id` | Validates URL via `normalizeBaseUrl()`, runs direct browser fetch-models & 3-step tests, persists `localApiKey` cleanly |
| `POST /api/models/update` | Updates model registry state in `localStorage` |
| `POST/DELETE /api/sandbox/file` & `POST /api/sandbox/restore` | Enforces `/LokalStudio/` sandbox path normalization (`403` outside boundary), creates `.bak` backups (`80` cap), appends `auditLog` |
| `POST /api/terminal/log`, `/api/agent/*`, `/api/device/log`, `/api/prompts/*`, `/api/settings` | Enforces exact ring buffers, emergency-stop flag, and deep settings merge |

---

## 4. Critical Runtime Rule (`Window.prototype.fetch`)

Never overwrite `window.fetch = ...` directly (throws `TypeError: Cannot set property fetch of #<Window> which has only a getter` in strict Chromium/WebView environments). All components import and call `apiFetch(...)` explicitly from `src/lib/standaloneWorkspace.ts`.

---

## 5. Higher-Spec v2 Upgrades (Offline Standalone Bridge)

1. **IndexedDB Storage Driver (`idb`)**: Eliminate the ~5 MB `localStorage` quota failure risk when users store large campaigns, chat attachments, or many backups offline.
2. **Encrypted WebCrypto Connector Vault**: Encrypt `localApiKey` at rest inside IndexedDB using a device-bound AES-GCM `CryptoKey` generated via WebCrypto (`extractable: false`) instead of plain `localStorage` JSON.
3. **Sync-Back Reconciliation**: Track dirty `updatedAt` vector timestamps so an offline PWA/APK session can optionally sync differential updates back to a user's self-hosted Node server when back on LAN.
