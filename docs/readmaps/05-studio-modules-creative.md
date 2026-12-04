# 05. Creative & Chat Studios (Campaign, Visual, Chat & Prompts)

**Applies To**: Web · Offline PWA · Android Capacitor APK  
**1-to-1 Source Targets**: `src/components/CampaignStudioView.tsx`, `src/components/VisualStudioView.tsx`, `src/components/ChatStudioView.tsx`, `src/components/PromptLibraryView.tsx`

---

## 1. Campaign Studio (`CampaignStudioView`)

### 1.1 Responsive Composition
- **Desktop (`isDesktop` >= `1024px`)**: Two-column side-by-side layout — Left Card (`Compose Brief` / `Saved History` tab toggle) + Right Card (Live Desktop/Mobile Email Preview, Copy Subject Lines, Inline Field Editing, Export HTML / Markdown, Save to `/LokalStudio/sandbox/`).
- **Compact (`< 1024px`)**: Single unified card with segmented tabs: `Compose` | `Preview` | `Saved`.

### 1.2 Generation Pipeline & Brain Routing
1. User selects brain: `local-engine` (defaults automatically in standalone offline mode), any built-in `GEMINI_CHAT_MODELS`, or any saved `ConnectorConfig`.
2. **Cloud / Connector Path**: Sends `POST /api/campaigns/generate`. If response returns `503` or `offlineFallbackRecommended: true`, automatically executes **on-device local fallback**:
   - Generates structured copy via `generateLocalCampaignCopy(...)` (parses JSON block cleanly with safe prose fallback).
   - Generates deterministic offline SVG preview card via `createOfflineVisualCardDataUrl(...)` with subtle offline notice banner.
3. **Editing & Cross-Check**: Subject line picker (3 options), editable preheader, headline, body copy, CTA label, and sanitized `ctaUrl` (`sanitizeHttpUrl`). Debounced `450ms` auto-save via `POST /api/campaigns/update`.
4. **Safe Exporters**:
   - Email HTML export wraps all user/AI strings through `escapeHtml(...)` and validates `ctaUrl` with `sanitizeHttpUrl(...)` before triggering `downloadFileSafely(...)`.
   - Visual download uses `downloadDataUrlSafely(...)`.
   - One-tap `Save to Sandbox` persists `.md` copy directly to `/LokalStudio/sandbox/`.

---

## 2. Visual Studio (`VisualStudioView`)

- **Props**: `{ onSendPromptToCampaign: (prompt) => void, onToast }`.
- **Controls**: Prompt textarea, Image Size (`1K` | `2K` | `4K`), Aspect Ratio (`16:9` | `4:3` | `1:1` | `3:4` | `9:16`).
- **Execution**: Calls `POST /api/visuals/generate` (`gemini-3-pro-image`).
- **Offline / Quota Resilience**: If offline or API returns non-OK/missing image, generates a crisp dimension-matched SVG visual card (`createOfflineVisualCardDataUrl`) tagged `OFFLINE VISUAL CARD` and prepends it to the session gallery.
- **Actions**: Download image safely (`downloadDataUrlSafely`) or `Send Prompt to Campaign Studio`.

---

## 3. Multi-Turn Chat Studio (`ChatStudioView`)

### 3.1 Full-Height Workspace & Controls
- **Thread Management**: Multi-session thread list (sidebar on desktop, slide-up sheet on phone), search filter, pin toggle, create new chat, delete chat (`onDeleteSession`).
- **AI Router & Controls**:
  - `aiMode`: `Local` | `Auto` | `External` (Cloud/Connector).
  - `thinkingMode`: `Off` | `On` | `Auto` (live `calculateThinkingScore()` preview badge).
  - `agentMode`: `Off` | `On` + `permissionMode` (`Read Only` | `Ask` | `Auto` | `Deny`).
  - System Prompt Drawer with 4 built-in `ROLE_PRESETS` (`Lokal Studio Assistant`, `Campaign Copy Director`, `Senior Systems Architect`, `Document & RAG Analyst`) and `450ms` debounced persistence + `onBlur` flush.
- **Attachments & RAG Context**: `<input type="file">` reads text files, splits into chunks inside `ChatAttachment`, and matches query terms during both server and local inference.
- **Execution & Streaming Stop**:
  - In `Local` mode (or `Auto` fallback when offline/`503`), invokes `runLocalChat` streaming tokens into `streamingText` in real time.
  - Send button swaps dynamically to a **Stop** (`Square`) button wired to `stopGeneration()` + `AbortController`.
- **Message Telemetry Footer**: Shows model/engine badge, expandable `Thinking` trace block, tokens used, cost estimate, and `CrossCheckSummary` verification status.

---

## 4. Prompt Library (`PromptLibraryView`)

- **Categories**: `Campaign`, `Sales`, `Summarize Document`, `Coding`, `Translate`, `Agent Task`, `Device Control Task`.
- **Interactions**: Live category filter bar, create template form (`POST /api/prompts` with `isSaving` double-submit lock), delete template (`DELETE /api/prompts/:id`), `Use in Campaign`, and `Use in Chat` (populates draft composer + copies to clipboard via `copyTextSafely`).

---

## 5. Higher-Spec v2 Upgrades (Creative & Chat)

1. **Multimodal Vision Input in Chat & Campaign**: Attach PNG/JPEG screenshots and product photos directly into Gemini multimodal `inlineData` parts and WebGPU vision models (`Llava`/`Qwen2-VL`).
2. **True In-Browser Image Generation Fallback**: Optional WebGPU Stable Diffusion / Flux-Schnell ONNX pipeline in Visual Studio when running offline on desktop GPUs.
3. **Markdown & Syntax-Highlighted Code Blocks in Chat**: Full `react-markdown` + `rehype-sanitize` + one-tap code-block copy and direct `"Apply to Sandbox File"` action.
