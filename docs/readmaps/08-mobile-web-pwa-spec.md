# 08. Installable Mobile Web PWA & Service Worker Blueprint

**Applies To**: Mobile Web PWA (Offline Installable on Android Chrome, iOS Safari, Desktop Edge/Chrome)  
**Target Stack**: Vite 8 + `vite-plugin-pwa` + Workbox + Custom Install/Offline Hooks

---

## 1. Current Parity vs. Complete PWA Implementation Spec

Currently, `index.html` already includes foundational mobile/PWA meta tags (`viewport-fit=cover`, `theme-color: #090C10`, `mobile-web-app-capable="yes"`) and `standaloneWorkspace.ts` + `@wllama/wllama` + `@mlc-ai/web-llm` already enable full offline execution once assets are cached. To elevate the web build into a **100% Lighthouse-compliant installable offline PWA**, implement the following exact specification.

---

## 2. Build & Manifest Configuration (`vite.config.ts`)

### 2.1 Dependency & TypeScript Wiring
- Install dev dependency: `npm install -D vite-plugin-pwa`.
- Add `"vite-plugin-pwa/client"` to `compilerOptions.types` in `tsconfig.json`.

### 2.2 Web App Manifest Contract (All Required Fields)

| Field | Required Value | Validation Rule |
| --- | --- | --- |
| `id` | `"/"` | Stable Chromium app identity |
| `start_url` | `"/"` | Home screen launch entry |
| `scope` | `"/"` | Full SPA navigation scope |
| `name` | `"Lokal Studio"` | Human-readable full app title |
| `short_name` | `"LokalStudio"` | Strictly `<= 12` chars (prevents launcher truncation) |
| `description` | Matches `metadata.json` | 1–2 sentence workspace summary |
| `display` | `"standalone"` | Hides browser chrome like a native app |
| `theme_color` | `"#090C10"` | Matches dark studio canvas |
| `background_color` | `"#090C10"` | Eliminates white flash on cold splash |
| `icons` | `192x192` (`any`), `512x512` (`any`), `512x512` (`maskable`) | Never combine `"any maskable"` on unpadded icons; maskable requires 10–15% safe zone |

### 2.3 Workbox Precaching & Runtime Strategy
- `registerType: 'autoUpdate'`
- `globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm}']`
- `maximumFileSizeToCacheInBytes: 15 * 1024 * 1024` (ensures lazy WASM/runtime chunks cache safely).
- `runtimeCaching`:
  - `fonts.googleapis.com` & `fonts.gstatic.com` → `CacheFirst` (`maxAgeSeconds: 31536000`, `statuses: [0, 200]`).
  - `/assets/*` & Read Map static assets → `StaleWhileRevalidate`.
- `devOptions: { enabled: true, type: 'module' }` so PWA installability works inside preview and local dev environments.

### 2.4 iOS Safari Meta & Icon Requirements (`index.html`)
iOS WebKit does not read SVG `apple-touch-icon` files or trigger `beforeinstallprompt`. Include:
```html
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="LokalStudio" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" /> <!-- 180x180 PNG -->
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
```

---

## 3. Mandatory In-App Install & Connectivity UI

1. **`usePWAInstall` Hook**:
   - Detects `display-mode: standalone` (hides install button when already installed).
   - Captures `beforeinstallprompt`, calls `e.preventDefault()`, and triggers `deferredPrompt.prompt()` on user tap.
   - Detects `/iphone|ipad|ipod/` UA to surface an accessible iOS `"Share -> Add to Home Screen"` instruction sheet.
2. **`PWAInstallButton` Placement**:
   - Mounted cleanly in the **Settings** header card and inside the **Mobile Drawer** (`App.tsx`) — keeping the top header bar strictly uncluttered and well within the `15%` mobile sticky height cap.
3. **`useOnlineStatus` Connectivity Indicator**:
   - Listens to `window` `'online'` / `'offline'` events and automatically flips offline/local fallbacks while showing a quiet non-blocking notice (`Offline Mode — Running on local workspace & on-device AI`).

---

## 4. Higher-Spec v2 Upgrades (PWA Performance & AI Caching)

1. **Dedicated Model Cache Bucket / OPFS Service Worker Bypass**: Configure Workbox `navigateFallbackDenylist` + range-request bypasses for HuggingFace `.gguf` streams so multi-hundred-MB downloads stream into OPFS rather than hitting Workbox's Cache Storage quota limits.
2. **Optional Cross-Origin Isolation Mode (`COOP`/`COEP`)**: Document reverse-proxy headers (`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: credentialless`) to unlock `SharedArrayBuffer` multi-threaded WASM (`2–3x` faster token/sec on desktop & Android Chrome) without breaking Google Fonts.
3. **Background Periodic Model Integrity Check**: Verify cached WASM/MLC shards on app launch and prompt a clean toast if stale chunks were evicted by iOS Safari's 7-day ITP storage policy.
