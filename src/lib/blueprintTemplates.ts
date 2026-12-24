export interface BlueprintVirtualFile {
  archivePath: string;
  category: 'pwa' | 'web-node' | 'android-capacitor';
  content: string;
}

/**
 * Shared PWA deployment blueprint templates matching Volume 08
 * (08-mobile-web-pwa-spec.md). Bundled into both server and client ZIP exports.
 */
export const PWA_BLUEPRINT_FILES: BlueprintVirtualFile[] = [
  {
    category: 'pwa',
    archivePath: 'blueprints/pwa/manifest.webmanifest.blueprint.json',
    content: JSON.stringify(
      {
        id: '/',
        name: 'Lokal Studio',
        short_name: 'LokalStudio',
        description:
          'Local-first AI workspace with Campaign & Visual Studio, multi-turn chat, Universal AI Connector, Model Hub, Terminal, and permission-gated Autonomous Agent.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#090C10',
        background_color: '#090C10',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      null,
      2
    ),
  },
  {
    category: 'pwa',
    archivePath: 'blueprints/pwa/vite-pwa-config.blueprint.ts',
    content: `// Drop-in VitePWA plugin configuration for vite.config.ts
// Install: npm install -D vite-plugin-pwa
// Add "vite-plugin-pwa/client" to compilerOptions.types in tsconfig.json
import { VitePWA } from 'vite-plugin-pwa';

export const lokalStudioPwaPlugin = VitePWA({
  registerType: 'autoUpdate',
  includeAssets: ['icon.svg', 'apple-touch-icon.png'],
  manifest: {
    id: '/',
    name: 'Lokal Studio',
    short_name: 'LokalStudio',
    description:
      'Local-first AI workspace with WebGPU/WASM/localhost inference and offline workspace persistence.',
    theme_color: '#090C10',
    background_color: '#090C10',
    display: 'standalone',
    start_url: '/',
    scope: '/',
    icons: [
      { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm}'],
    maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
    runtimeCaching: [
      {
        urlPattern: /^https:\\/\\/fonts\\.googleapis\\.com\\/.*/i,
        handler: 'CacheFirst',
        options: {
          cacheName: 'google-fonts-cache',
          expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
          cacheableResponse: { statuses: [0, 200] },
        },
      },
      {
        urlPattern: /^https:\\/\\/fonts\\.gstatic\\.com\\/.*/i,
        handler: 'CacheFirst',
        options: {
          cacheName: 'gstatic-fonts-cache',
          expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
          cacheableResponse: { statuses: [0, 200] },
        },
      },
    ],
  },
  devOptions: {
    enabled: true,
    type: 'module',
  },
});
`,
  },
  {
    category: 'pwa',
    archivePath: 'blueprints/pwa/ios-meta-head.html',
    content: `<!-- Add inside <head> of index.html for iOS Safari standalone install compliance -->
<meta name="theme-color" content="#090C10" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="LokalStudio" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
`,
  },
  {
    category: 'pwa',
    archivePath: 'blueprints/pwa/README.md',
    content: `# Lokal Studio — PWA Deployment Blueprint

1. Install \`vite-plugin-pwa\` (\`npm install -D vite-plugin-pwa\`).
2. Add \`lokalStudioPwaPlugin\` from \`vite-pwa-config.blueprint.ts\` into \`vite.config.ts\`.
3. Add \`"vite-plugin-pwa/client"\` to \`compilerOptions.types\` in \`tsconfig.json\`.
4. Place PNG icons (\`pwa-192x192.png\`, \`pwa-512x512.png\`, padded \`pwa-maskable-512x512.png\`, and \`apple-touch-icon.png\` 180x180) inside \`public/\`.
5. Include the tags in \`ios-meta-head.html\` inside \`index.html\`.
6. Optional multi-threaded WASM headers on your reverse proxy:
   - \`Cross-Origin-Opener-Policy: same-origin\`
   - \`Cross-Origin-Embedder-Policy: credentialless\`

See \`docs/readmaps/08-mobile-web-pwa-spec.md\` for full architecture, \`usePWAInstall\`, and Workbox caching rules.
`,
  },
];

export const DEPLOYMENT_QUICKSTART_README = `# Lokal Studio — Complete Architecture Read Map Package

This archive contains the complete 11-volume Lokal Studio Read Map specification suite plus ready-to-use deployment blueprints for all three target platforms.

## Archive Structure

- \`READMAP.md\` — Root index & volume matrix
- \`MANIFEST.json\` — File inventory, byte sizes, and CRC-32 checksums
- \`docs/readmaps/\` — All 11 Markdown Read Map volumes (\`00\` through \`10\`)
  - Exact 1-to-1 specifications of the current codebase
  - Higher-Spec v2 architectural upgrades & QA verification matrix
- \`blueprints/web-node/\` — Self-hosted Express + Vite 8 + Node 22 deployment configs
- \`blueprints/pwa/\` — Offline-installable Mobile Web PWA manifest, Workbox plugin & iOS meta tags
- \`blueprints/android-capacitor/\` — Capacitor 6 Android 8.0+ (\`minSdkVersion 26\`) Gradle, Manifest & GitHub Actions APK pipeline

## Quick Start

1. Read \`docs/readmaps/00-master-index.md\` for the 8-phase clone execution order.
2. Follow \`docs/readmaps/03-server-api-and-security-vault.md\` for Web/Node deployment.
3. Follow \`docs/readmaps/08-mobile-web-pwa-spec.md\` for offline-installable PWA packaging.
4. Follow \`docs/readmaps/09-android-capacitor-apk-spec.md\` for Android 8.0+ APK builds.
`;
