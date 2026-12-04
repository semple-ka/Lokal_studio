# Lokal Studio — Complete Read Map Suite (1-to-1 & Higher-Spec v2)

Welcome to the **Lokal Studio Read Map Suite**. Every document in `docs/readmaps/` provides a self-contained engineering specification to clone Lokal Studio **1-to-1** or build a **Higher-Spec v2** cross-platform application tool targeting:

1. **Self-Hosted Web & Node Server Tool** (Node 22+ · Express · Vite 8 SPA · AES-256-GCM local vault)
2. **Offline-Installable Mobile Web PWA** (`vite-plugin-pwa` · Workbox precache · WebGPU/WASM · iOS & Chromium install flows)
3. **Android 8.0+ APK via Capacitor** (`minSdkVersion 26` · `targetSdkVersion 34` · Offline API bridge · GitHub Actions CI)

All volumes can also be browsed, searched, filtered by platform, copied section-by-section, or exported as a combined Markdown bundle inside the **Read Maps** view of the running Lokal Studio app.

---

## Volume Directory

| Vol | Title | Scope | Target Platforms |
| --- | --- | --- | --- |
| [00](docs/readmaps/00-master-index.md) | **Master Index & Clone Execution Order** | System map, module dependency graph, 8-phase build sequence | All |
| [01](docs/readmaps/01-design-system-and-shell.md) | **Design System, Breakpoints & Responsive Shell** | Color tokens, typography, `XS`–`XXXL` layout geometry, top bar, rail/drawer, modals | Web · PWA · APK |
| [02](docs/readmaps/02-data-schemas-and-storage.md) | **Data Schemas, State Machines & Storage Contracts** | All TypeScript interfaces, defaults, seed records, ring buffers, atomic persistence | Web · PWA · APK |
| [03](docs/readmaps/03-server-api-and-security-vault.md) | **Express + Vite Server, REST APIs & Vault** | Server boot/port resolution, Vite 8 middleware, 20+ endpoints, Gemini & Connector adapters | Web/Node |
| [04](docs/readmaps/04-hybrid-local-ai-engine.md) | **Hybrid Local AI Engine** | Localhost → WebGPU → WASM cascade, `q8_0` KV shift, thread cap, context compaction | Web · PWA · APK |
| [05](docs/readmaps/05-studio-modules-creative.md) | **Creative & Chat Studios** | Campaign Studio, Visual Studio, Chat Studio, Prompt Library specs & exporters | Web · PWA · APK |
| [06](docs/readmaps/06-studio-modules-ops.md) | **Operations & Agent Studios** | Universal Connector, Model Hub, Sandbox Terminal, Agent & Device Console | Web · PWA · APK |
| [07](docs/readmaps/07-offline-standalone-bridge.md) | **Offline Standalone Bridge & API Interceptor** | Client-side `/api/*` router, `localStorage` persistence, offline fallbacks | PWA · APK |
| [08](docs/readmaps/08-mobile-web-pwa-spec.md) | **Installable Mobile Web PWA Blueprint** | `vite-plugin-pwa`, manifest, 192/512/maskable/Apple icons, `usePWAInstall`, Workbox | PWA |
| [09](docs/readmaps/09-android-capacitor-apk-spec.md) | **Android 8.0+ Capacitor APK & CI/CD Pipeline** | Capacitor config, Gradle SDKs, AndroidManifest, asset stripping, GitHub Actions release | Android APK |
| [10](docs/readmaps/10-higher-spec-v2-and-qa-matrix.md) | **Higher-Spec v2 Upgrades & QA Matrix** | SQLite/IndexedDB upgrades, SSE streaming, native JNI, full verification matrix | Web · PWA · APK |
