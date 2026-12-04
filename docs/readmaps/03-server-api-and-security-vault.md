# 03. Express + Vite Server, REST APIs & Security Vault

**Applies To**: Self-Hosted Web & Node Server Tool  
**1-to-1 Source Targets**: `server.ts`, `server/workspaceStore.ts`, `server/geminiService.ts`, `server/connectorService.ts`, `vite.config.ts`

---

## 1. Server Bootstrap, Port Resolution & Vite 8 Middleware

### 1.1 Port & Host Resolution (`resolveListenTarget`)
Priority order prevents container/reverse-proxy `EADDRINUSE` crashes (such as `NGINX_PORT=8080`):
1. Explicit CLI flags: `--port <n>` / `--port=<n>` and `--host <h>` / `--host=<h>`.
2. `process.env.PORT` **only if** valid integer `1..65535` AND `!== Number(process.env.NGINX_PORT)`.
3. `Number(process.env.DEFAULT_APP_PORT || 3000)` on `'0.0.0.0'`.

### 1.2 Vite 8 Dev Middleware & Graceful Shutdown
- Creates `httpServer = http.createServer(app)` **before** initializing Vite.
- In non-production (`NODE_ENV !== 'production'`):
  - When `DISABLE_HMR === 'true'`: sets `hmr: false` and **`ws: false`** (critical in Vite 8 so no standalone WebSocket binds port `24678`).
  - When HMR is enabled: sets `hmr: true` and **`ws: { server: httpServer }`** (attaches WebSocket cleanly to the HTTP server without deprecation warnings or port collisions) plus `allowedHosts: true`.
- In production (`NODE_ENV === 'production'`): serves static `dist/` + SPA `index.html` fallback (`*`).
- `SIGINT` / `SIGTERM` handler closes `viteServer` and `httpServer` cleanly with a `1500ms` `.unref()` exit guard.

### 1.3 Vite Build Configuration (`vite.config.ts`)
- `build: { target: 'es2022', chunkSizeWarningLimit: 1200 }`.
- `resolve.alias['@'] = path.resolve(import.meta.dirname, '.')` (avoids `__dirname` warning under Vite native loader).
- Post-build `closeBundle` hook copies `src/assets` → `dist/src/assets` and strips `dist/assets/aistudio` so prompt screenshot attachments never bloat APK/web bundles.

---

## 2. Complete REST API Specification (1-to-1 Contracts)

All JSON bodies use `express.json({ limit: '15mb' })`. Unmatched `/api/*` routes return `404 { error: 'API endpoint not found.' }`.

| Method & Path | Request Payload / Params | Success Response (`200`) | Error / Security Behavior |
| --- | --- | --- | --- |
| `GET /api/health` | — | `{ ok: true }` | Fast liveness check without disk I/O |
| `GET /api/workspace` | — | `WorkspaceSnapshot` | Strips `encryptedApiKey` from connectors |
| `GET /api/workspace/export` | — | Attachment JSON (`lokal-studio-workspace.json`) | Adds `exportedAt` & `app: 'Lokal Studio'` |
| `GET /api/local/probe` | — | `{ servers: LocalhostServerTarget[] }` | `1100ms` abort probes on `127.0.0.1` ports `11434, 1234, 8080, 8000` |
| `POST /api/local/chat` | `{ baseUrl, model?, messages, temperature?, maxTokens? }` | `{ replyText, model, tokensUsed, latencyMs }` | **`403`** if host not in `localhost`, `127.0.0.1`, `::1`; `90s` timeout |
| `POST /api/campaigns/generate` | `{ prompt, audience?, tone?, channel?, textModel?, connectorId?, imageSize?, aspectRatio?, visualStylePrompt? }` | `{ campaign: CampaignBundle }` | Routes copy to Connector or Gemini (`gemini-4-hydrogen`); image via `gemini-3-pro-image` (non-fatal if image fails) |
| `POST /api/campaigns/update` | `CampaignBundle` | `{ campaign }` | `400` if missing `campaign.id` |
| `DELETE /api/campaigns/:id` | `:id` | `{ deleted: boolean }` | Deletes campaign by id |
| `POST /api/visuals/generate` | `{ prompt, imageSize?, aspectRatio?, campaignId? }` | `{ imageUrl, captionText, imageSize, aspectRatio, model }` | Optionally updates linked campaign; maps quota/key errors cleanly |
| `POST /api/chat/session` | `ChatSession` | `{ session }` | Creates or updates session metadata |
| `DELETE /api/chat/session/:id` | `:id` | `{ deleted: boolean }` | Ensures at least 1 default session persists |
| `POST /api/chat/send` | `{ sessionId, message }` | `{ session, thinkingScore }` | Computes thinking score, matches top 5 attachment RAG chunks, routes via Connector or Gemini (`400` if `aiMode === 'Local'`) |
| `POST /api/connectors/fetch-models` | `{ connectorId?, baseUrl, authHeaderType?, apiKey?, customHeaders?, providerPreset?, timeoutSec? }` | `{ models, modelsUrl, error? }` | Resolves stored secret if `connectorId` provided; blocks metadata IPs |
| `POST /api/connectors/test` | `{ connectorId?, baseUrl, endpointPath?, authHeaderType?, apiKey?, modelName, ... }` | `{ status, latencyMs, fullUrl, modelsFound, modelListed, responsePreview, message }` | Runs 3-step URL → `/models` → chat test; updates connector telemetry |
| `POST /api/connectors` | Connector form fields | `{ connector }` | Normalizes `baseUrl`; encrypts `apiKey` via AES-256-GCM |
| `POST /api/connectors/:id/default` | `:id` | `{ connector }` | `404` if unknown; marks default & unsets others |
| `DELETE /api/connectors/:id` | `:id` | `{ deleted: boolean }` | Removes connector and secret |
| `POST /api/models/update` | `{ models: ModelRegistryEntry[] }` | `{ models }` | Persists download/active model state |
| `POST /api/sandbox/file` | `{ filePath, content, taskId?, brainUsed? }` | `{ file, backup }` | **`403`** + audit log `"Blocked"` if outside `/LokalStudio/` |
| `DELETE /api/sandbox/file` | `{ filePath, taskId?, brainUsed? }` | `{ deleted: true, backup }` | Creates `.bak` before removal; `404` if missing |
| `POST /api/sandbox/restore` | `{ backupId }` | `{ file }` | Restores `previousContent` and writes audit log |
| `POST /api/terminal/log` | `{ command, resultSummary, brainUsed? }` | `{ entry: AuditLogEntry }` | Checks `isTerminalCommandBlocked(command)` |
| `POST /api/agent/task` | `AgentTask` | `{ task }` | Persists planner steps & statuses |
| `POST /api/agent/emergency-stop` | — | `{ tasks, stopped: true }` | Cancels active tasks & sets `emergencyStopped: true` |
| `POST /api/device/log` | Device action log fields | `{ entry }` | Appends `DeviceControlLogEntry` |
| `POST /api/prompts` | `PromptTemplate` | `{ prompts }` | Upserts template |
| `DELETE /api/prompts/:id` | `:id` | `{ prompts }` | Deletes template |
| `POST /api/settings` | `Partial<WorkspaceSettings>` | `{ settings }` | Deep-merges settings & `devicePermissions` |

---

## 3. AES-256-GCM Secret Vault & SSRF Protection

- **Encryption Key Derivation**: `SHA-256` digest of `process.env.CONNECTOR_ENCRYPTION_SECRET || process.env.GEMINI_API_KEY || 'lokal-studio-default-local-vault-seed'`.
- **Cipher Format**: `<12-byte random IV hex>:<16-byte GCM auth tag hex>:<ciphertext hex>`.
- **SSRF / Metadata Blocking (`isBlockedMetadataHost`)**: Blocks `metadata.google.internal`, `metadata.goog`, `169.254.169.254`, `169.254.*`, `100.100.100.200`, `fd00:ec2::254`, `0.0.0.0`, non-HTTP(S) protocols, and non-loopback targets on `/api/local/chat`.

---

## 4. Service Integrations (`geminiService.ts` & `connectorService.ts`)

- **Gemini Retry Policy**: Up to `2` retries (`600ms * 2^attempt`) on transient `429`, `503`, `502`, `504`, `RESOURCE_EXHAUSTED`, `UNAVAILABLE`, `ECONNRESET`, `ETIMEDOUT`.
- **Gemini Chat & Thinking Mapping**:
  - `ThinkingMode === 'Off'` or auto score `<= 3`: `ThinkingLevel.MINIMAL`.
  - `ThinkingMode === 'On'` or auto score `>= 4`: `ThinkingLevel.HIGH` (extracts `thought === true` parts into `thinkingContent`).
- **Gemini Campaign Copy**: Uses `responseSchema` JSON mode (`Type.OBJECT` with `subjectLines`, `preheader`, `headline`, `bodyCopy`, `ctaLabel`, `visualPrompt`).
- **Gemini Visuals**: Uses `gemini-3-pro-image` with `imageConfig: { aspectRatio, imageSize }`, extracting inline base64 PNG/JPEG into `data:<mime>;base64,...`.
- **Universal Connector Adapter**: Automatically detects `Anthropic` / `/messages` endpoints (translates `system` top-level field, `max_tokens`, and `x-api-key` + `anthropic-version: 2023-06-01`) vs standard OpenAI-compatible `/chat/completions`.

---

## 5. Higher-Spec v2 Upgrades (Server & Security)

1. **SSE Streaming Routes**: Add `POST /api/chat/stream` emitting `data: {"delta": "..."}` events with `req.on('close')` abort propagation to Gemini/Connector fetches.
2. **Validation & Hardening**: Introduce Zod request schemas, `helmet` security headers, Express rate-limiters on generation/connector routes, and DNS-resolved IP SSRF checks against private RFC1918 ranges for remote connectors.
3. **Configurable Local Workspace Auth**: Optional PIN / Bearer token gate when exposing the self-hosted Node tool over LAN (`0.0.0.0`).
