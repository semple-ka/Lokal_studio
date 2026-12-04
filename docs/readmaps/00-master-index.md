# 00. Master Index & Clone Execution Order

**Applies To**: Self-Hosted Web/Node · Offline Installable PWA · Android 8.0+ Capacitor APK  
**Depth**: 1-to-1 Parity Specification + Higher-Spec v2 Blueprint

---

## 1. System Architecture Map (1-to-1 Current State)

```
┌────────────────────────────────────────────────────────────────────────────┐
│                           CLIENT SHELL (React 19)                          │
│  App Shell (XS–XXXL Breakpoints) ──► LocalAiContext (WebGPU / WASM / Host) │
│   ├── Campaign Studio   ├── Chat Studio        ├── Visual Studio           │
│   ├── Universal Conn.   ├── Model Hub          ├── Terminal                │
│   ├── Agent & Device    ├── Prompt Library     ├── Read Maps Explorer      │
│   └── Settings          └── QuickModelSelectorModal                        │
└───────────────┬──────────────────────────────────────────┬─────────────────┘
                │ apiFetch('/api/...')                     │ Browser Engines
                ▼                                          ▼
┌───────────────────────────────┐          ┌─────────────────────────────────┐
│    TRANSPORT & STORAGE GATE   │          │   IN-BROWSER LOCAL AI ENGINES   │
│  • Web/Node: HTTP -> Express  │          │  1. WebGPU (@mlc-ai/web-llm)    │
│  • Android APK / Offline:     │          │  2. CPU WASM (@wllama/wllama)   │
│    standaloneWorkspace.ts     │          │     (q8_0 KV, ctx_shift, 1T-3T) │
│    (localStorage JSON store)  │          │  3. Loopback HTTP Probe/Chat    │
└───────────────┬───────────────┘          └─────────────────────────────────┘
                │ (When running Express + Vite Server)
                ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                    NODE SERVER (Express 4 + TSX + Vite 8)                  │
│  • server.ts (20+ REST routes, SPA static/Vite middleware, graceful stop)   │
│  • server/workspaceStore.ts (data/workspace.json atomic tmp->rename vault) │
│  • server/geminiService.ts (@google/genai retry + thinking + Pro Image)    │
│  • server/connectorService.ts (18 presets, Anthropic/OpenAI adapter)       │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Technology Stack Matrix (Verified 1-to-1 Dependencies)

| Layer | Package / Tool | Version / Spec | Purpose |
| --- | --- | --- | --- |
| Runtime | Node.js | `>= 22.0.0` (prod), `>= 20.0.0` (dev) | Native TS execution (`node server.ts` & `tsx server.ts`) |
| UI Framework | `react`, `react-dom` | `^19.0.1` | Client SPA & Capacitor WebView UI |
| Styling | `tailwindcss`, `@tailwindcss/vite` | `^4.3.3` | Utility-first styling with custom dark tokens |
| Icons & Motion | `lucide-react`, `motion` | `^0.546.0`, `^12.23.24` | Crisp UI icons & `MotionConfig reducedMotion="user"` |
| Bundler | `vite`, `@vitejs/plugin-react` | `^8.3.0`, `^6.1.1` | `es2022` chunks + lazy route code-splitting |
| Backend | `express`, `dotenv` | `^4.21.2`, `^17.2.3` | REST API + SPA middleware/static server |
| Cloud AI SDK | `@google/genai` | `^3.6.1` | Gemini text chat, structured JSON, Pro Image |
| Local GPU AI | `@mlc-ai/web-llm` | `^0.2.89` | Lazy-loaded WebGPU MLC inference |
| Local CPU AI | `@wllama/wllama` | `^4.0.0` | Lazy-loaded llama.cpp WASM GGUF inference |
| Mobile Native | `@capacitor/core`, `@capacitor/android` | `^6.2.4` | Android 8.0+ (`minSdkVersion 26`) APK shell |
| Type Check | `typescript` | `^7.0.2` (`tsc --noEmit`) | Zero-error strict TypeScript validation |

---

## 3. Exact 8-Phase Clone & Build Sequence

Follow this exact dependency order to clone Lokal Studio from scratch without circular imports or broken builds:

1. **Phase 1 — Foundation & Domain Contracts (`Vol 01`, `Vol 02`)**:
   - Initialize `package.json` (`"type": "module"`), `tsconfig.json` (`ES2022`, `bundler`, `allowImportingTsExtensions: true`, `noEmit: true`), `index.html`, `src/index.css`.
   - Implement `src/types/studio.ts` (all 20+ exported interfaces and union types) and `src/lib/studioLogic.ts` (constants, model catalog, presets, URL normalization, quantization math, thinking scorer, terminal policy).
2. **Phase 2 — Browser Utilities & Offline Polyfill (`Vol 07`)**:
   - Implement `src/lib/browserUtils.ts` (`copyTextSafely`, `downloadFileSafely`, `downloadDataUrlSafely`, `escapeHtml`, `sanitizeHttpUrl`, `createOfflineVisualCardDataUrl`).
   - Implement `src/lib/useBreakpoint.ts` (`XS`–`XXXL` responsive hook) and `src/lib/standaloneWorkspace.ts` (`apiFetch` router + `localStorage` state engine).
3. **Phase 3 — Hybrid Local AI Engine (`Vol 04`)**:
   - Implement `src/lib/localAiEngine.ts` (WebGPU adapter/VRAM preflight, WASM thread cap & `q8_0` KV cache config, rolling prompt compaction, loopback probing, singleton runtime controller).
   - Implement `src/lib/LocalAiContext.tsx` (React state provider exposing `runLocalChat`, `switchComputeBackend`, `stopGeneration`, header telemetry badge).
4. **Phase 4 — Node Server & Vault (`Vol 03`)**:
   - Implement `server/workspaceStore.ts` (AES-256-GCM key vault, atomic writes, ring buffers, sandbox `/LokalStudio/` path normalization).
   - Implement `server/geminiService.ts` and `server/connectorService.ts`.
   - Implement `server.ts` (`resolveListenTarget()`, Vite 8 `ws` handling, 20+ API routes, graceful shutdown).
5. **Phase 5 — Responsive Shell & Shared Modals (`Vol 01`)**:
   - Implement `src/components/ErrorBoundary.tsx`, `src/components/QuickModelSelectorModal.tsx`, and `src/App.tsx` (lazy-loaded studio views, desktop sidebar, tablet rail, phone bottom tabs + drawer, Capacitor back button handler).
6. **Phase 6 — All Studio Views (`Vol 05`, `Vol 06`)**:
   - Build Campaign, Visual, Chat, Universal Connector, Model Hub, Terminal, Agent & Device, Prompt Library, Settings, and Read Maps views.
7. **Phase 7 — Mobile Web PWA Upgrade (`Vol 08`)**:
   - Add `vite-plugin-pwa`, Web App Manifest, 192/512/maskable/Apple-touch PNG icons, Workbox runtime cache, `usePWAInstall`, and offline indicator.
8. **Phase 8 — Android 8.0+ APK & Release CI (`Vol 09`, `Vol 10`)**:
   - Sync Vite `dist/` into Capacitor `android/`, configure writable debug keystore, verify `gradlew assembleDebug`, and publish APK artifacts via GitHub Actions.

---

## 4. Higher-Spec v2 Summary Targets

When upgrading beyond the 1-to-1 baseline (detailed in every volume and consolidated in **Vol 10**):
- **Storage**: Replace `workspace.json` with `better-sqlite3` (WAL mode) on Node, and replace 5 MB `localStorage` with IndexedDB (`idb`) + OPFS model weight cache on PWA/Android.
- **Streaming**: Upgrade `/api/chat/send` and `/api/campaigns/generate` from request-response JSON to Server-Sent Events (SSE) with token abort signals.
- **PWA**: Full standalone installability, Workbox background sync queue, and optional `COOP`/`COEP` reverse-proxy preset for multi-threaded WASM.
- **Android Native**: JNI `llama.cpp` Capacitor plugin bypassing WebView heap limits + Android Foreground Service for background GGUF downloads.
