# 01. Design System, Breakpoints & Responsive Shell

**Applies To**: Web · Offline PWA · Android Capacitor APK  
**1-to-1 Source Targets**: `index.html`, `src/index.css`, `src/lib/useBreakpoint.ts`, `src/App.tsx`, `src/components/ErrorBoundary.tsx`, `src/components/QuickModelSelectorModal.tsx`

---

## 1. Visual Design Tokens (Exact 1-to-1 Values)

### 1.1 Color Palette (60-30-10 Dark Obsidian Studio)

| Token Role | Hex / Value | Usage |
| --- | --- | --- |
| Primary Canvas (60%) | `#090C10` | `body`, root viewport, terminal box, nested dark inputs/segmented rails |
| Structural Surface (30%) | `#11161F` | Sidebar `<aside>`, top `<header>`, primary cards, bottom nav bar, modals |
| Elevated Hover Surface | `#171E29` | Interactive row hover, toast container background, active chip surface |
| Hairline Border | `#232C3B` | `1px solid` card, sidebar, header, and input dividers |
| Border Subtle Hover | `#334155` | Custom scrollbar thumb hover, secondary focus boundaries |
| Primary Text | `#F1F5F9` | Headings, active copy, primary button labels |
| Secondary Text | `#CBD5E1` / `#E2E8F0` | Form labels, badge telemetry, menu icons |
| Muted Metadata Text | `#94A3B8` / `#64748B` | Captions, sidebar telemetry summary, timestamps, `·` separators |
| Primary Accent (10%) | `#2563EB` (hover `#3B82F6`) | Active nav item, primary CTAs (`Open Chat Studio`, `New Campaign`) |
| Semantic Emerald | `#16A34A` / `#86EFAC` | Local AI engine ready dot, WebGPU active pill, `"Local"` badge label |
| Semantic Sky/Cloud | `#0EA5E9` / `#60A5FA` | `"Cloud"` mode badge, WASM CPU active pill, mobile active bottom tab |
| Semantic Amber | `#D97706` | Runtime error dot, low-RAM fallback notice, warning alert |
| Semantic Crimson | `#DC2626` | Emergency Stop action, blocked terminal/sandbox rule alerts |

### 1.2 Typography & CSS Baseline (`src/index.css` & `index.html`)

- **Google Fonts Loaded**:
  - Display: `Plus Jakarta Sans` (`500`, `600`, `700`) → `--font-display`, applied to `h1`–`h4` and `.font-display` with `text-wrap: balance`.
  - Body Prose: `Public Sans` (`400`, `500`, `600`) → `--font-sans`.
  - Code & Telemetry: `JetBrains Mono` (`400`, `500`, `600`) → `--font-mono`, paired with `.tabular-nums` (`font-variant-numeric: tabular-nums`).
- **Base Font Sizing**: `14.5px` on `<1024px`, scaling to `15px` at `@media (min-width: 1024px)`.
- **Viewport & Safe Area Rules**:
  - `html, body, #root` locked to `height: 100dvh; width: 100%; overflow-x: hidden; -webkit-text-size-adjust: 100%; touch-action: manipulation;`.
  - `#root` applies notch safe-area insets: `env(safe-area-inset-top/bottom/left/right, 0px)`.
  - Tailwind v4 dark variant declaration immediately after `@import "tailwindcss";`:
    `@custom-variant dark (&:where(.dark, .dark *));`
  - `<html lang="en" class="dark">` with `viewport-fit=cover` in `<meta name="viewport">`.

---

## 2. Responsive Breakpoints & Layout Geometry (`useBreakpoint.ts`)

| Breakpoint | Viewport Width | Device Class | Navigation Shell | Content Grid | Header Height |
| --- | --- | --- | --- | --- | --- |
| `XS` | `< 360px` | Compact Phone | Bottom Nav (`campaign`, `chat`, `models`, `More`) + Drawer | 1-col stacked with view tabs | `48px` (`h-12`) |
| `S` | `360px – 599px` | Standard Phone | Bottom Nav (`campaign`, `chat`, `models`, `terminal`, `More`) + Drawer | 1-col stacked with view tabs | `48px` (`h-12`) |
| `M` | `600px – 839px` | Tablet / Foldable | `72px` Icon Rail (toggleable to `240px` overlay) | 1-col unified tabbed layout | `56px` (`h-14`) |
| `L` | `840px – 1023px` | Small Laptop / Landscape Tablet | `250px` Sidebar (collapsible to `72px` rail) | 1-col unified tabbed layout | `56px` (`h-14`) |
| `XL` | `1024px – 1279px` | Laptop (`isDesktop = true`) | `268px` Sidebar (collapsible to `72px` rail) | 2-column side-by-side layout | `60px` (`h-[60px]`) |
| `XXL` | `1280px – 1439px` | Desktop | `268px` Sidebar | 2-col (`max-w-[1280px] mx-auto`) | `60px` (`h-[60px]`) |
| `XXXL` | `>= 1440px` | Ultrawide Monitor | `268px` Sidebar | 2-col (`max-w-[1280px] mx-auto`) | `60px` (`h-[60px]`) |

### Layout Containment Rules
- **Full-Height Flex Views (`chat`, `terminal`)**: `<main>` omits outer scroll (`flex-1 min-h-0 flex flex-col overflow-hidden`) so internal message/terminal scrollers own vertical scrolling while composers stay anchored at bottom.
- **Scrollable Form/Dashboard Views (`campaign`, `visual`, `connector`, `models`, `agent`, `prompts`, `settings`, `readmaps`)**: `<main>` uses `flex-1 min-h-0 overflow-y-auto`.
- **Touch Target Floor**: All interactive phone drawer/nav controls enforce `min-h-[40px]` to `min-h-[44px]`.

---

## 3. Top Bar, Navigation & Modal Specifications

### 3.1 Top Header Controls
- **Left Slot**: Mobile menu hamburger (`isPhone` only, `40x40px`) + active view title (`shortLabel` on phone, full `label` on `>= 600px`).
- **Right Slot (Telemetry + Backend Switch + Primary Action)**:
  1. **Global Model & Engine Selector Button**: Opens `QuickModelSelectorModal`. Displays live status dot/spinner + `{modeLabel} · {modelLabel or Loading %} · {ramLabel} · {engineLabel}` with responsive hiding (`min-[420px]` for RAM, `min-[720px]` for engine).
  2. **1-Tap Compute Switcher (`>= 640px` header, also inside Phone Drawer)**: `Auto` / `GPU` (`WebGPU`) / `CPU` (`WASM`) calling `switchComputeBackend(pref)`; disabled during `loading` or `inferring`.
  3. **Quick View Switch CTA**: Toggles between `'campaign'` and `'chat'`.

### 3.2 Primary Navigation Items (`NAV_ITEMS`)
1. `campaign` (`Campaign Studio` / `Campaign`)
2. `chat` (`Chat Studio` / `Chat`)
3. `visual` (`Visual Studio` / `Visual`)
4. `connector` (`Universal Connector` / `Connector`)
5. `models` (`Model Hub` / `Models`)
6. `terminal` (`Terminal` / `Terminal`)
7. `agent` (`Agent & Device` / `Agent`)
8. `prompts` (`Prompt Library` / `Prompts`)
9. `readmaps` (`Read Maps` / `ReadMaps`)
10. `settings` (`Settings` / `Settings`)

### 3.3 `QuickModelSelectorModal` Spec
- **Trigger**: Clicking header status badge, sidebar/card runtime triggers, or Terminal `/model` prompt.
- **Dismissal**: Backdrop tap, Close (`X`) button, `Escape` key, or Android hardware `backButton` listener (`window.Capacitor?.Plugins?.App?.addListener('backButton', ...)`).
- **Controls**:
  - *Workspace AI Router*: `Local` | `Auto` | `Cloud` (`External`).
  - *Compute Mode*: `Auto` | `WebGPU` | `WASM` | `Localhost`.
  - *Hardware Status Telemetry*: WebGPU adapter status + reason, CPU thread cap, active context window, KV optimization summary, and compacted turn count.
  - *Featured Instant Models*: `qwen3-0.5b-instruct`, `smollm2-360m-instruct`, `llama-3.2-1b-instruct`, `bonsai-8b-1bit` with per-model quantization dropdown (`Q4_K_M`, `Q5_K_M`, `Q1_0_g128`) and calculated RAM requirements.
  - *Custom `.gguf` File Loader*: Local `<input type="file" accept=".gguf">` routed into `loadCustomGgufFile(file)`.
  - *Re-Probe Engines Button*: Calls `reprobeEngines(true)`.

### 3.4 `ErrorBoundary` & Global Toast Spec
- Root `ErrorBoundary` wraps `<LocalAiProvider>` and a nested `ErrorBoundary` wraps each lazy-loaded `<Suspense>` view so a crash in one studio allows isolated recovery without losing workspace state.
- Toast notification auto-dismisses after `3400ms` via `window.setTimeout` cleanup; positioned at `bottom-16` on phone (above bottom nav) and `bottom-5 right-5` on tablet/desktop.

---

## 4. Higher-Spec v2 Upgrades (UI & Shell)

1. **Global Command Palette (`Cmd/Ctrl + K`)**: Fuzzy jump across all 10 studio views, recent chats, campaigns, sandbox files, Read Map headings, and quick backend toggles.
2. **Light / High-Contrast Theme Pair**: Complete CSS custom property palette paired under `:root` vs `.dark` so users can toggle Studio Slate Dark vs High-Contrast Daylight without `!important` hacks.
3. **Resilient PWA Top/Drawer Install Action**: Conditionally render `<PWAInstallButton />` cleanly inside the mobile drawer and Settings header when `isInstallable || isIOS` (`Vol 08`).
