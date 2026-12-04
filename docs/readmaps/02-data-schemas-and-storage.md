# 02. Data Schemas, State Machines & Storage Contracts

**Applies To**: Self-Hosted Web/Node · Offline PWA · Android Capacitor APK  
**1-to-1 Source Targets**: `src/types/studio.ts`, `src/lib/studioLogic.ts`, `server/workspaceStore.ts`

---

## 1. Core Union Types (Exact 1-to-1 Definitions)

```ts
export type WorkspaceView =
  | 'campaign' | 'chat' | 'visual' | 'connector'
  | 'models'   | 'terminal' | 'agent' | 'prompts' | 'readmaps' | 'settings';

export type GeminiChatModelId =
  | 'gemini-4-hydrogen' | 'gemini-4-neon' | 'gemini-4-carbon' | 'gemini-3.1-flash-lite';

export type ImageSizeOption = '1K' | '2K' | '4K';
export type AspectRatioOption = '16:9' | '4:3' | '1:1' | '3:4' | '9:16';
export type ThinkingMode = 'Off' | 'On' | 'Auto';
export type AiRouterMode = 'Local' | 'External' | 'Auto';
export type PermissionMode = 'Read Only' | 'Ask' | 'Auto' | 'Deny';
export type DeviceTier = 'low-range' | 'mid-range' | 'high-end' | 'flagship';
export type LocalEngineType = 'WebGPU' | 'WASM' | 'Ollama' | 'LM Studio' | 'llama.cpp' | 'vLLM' | 'None';
export type LocalEnginePreference = 'Auto' | 'WebGPU' | 'WASM' | 'Localhost';
export type QuantType = 'Q3_K_M' | 'Q4_K_M' | 'Q5_K_M' | 'Q6_K' | 'Q8_0' | 'Q1_0_g128' | 'b1.58';
export type AuthHeaderType = 'Bearer' | 'x-api-key' | 'x-goog-api-key' | 'Custom';
```

---

## 2. Top-Level `WorkspaceSnapshot` Schema

Every client load (`GET /api/workspace`) and export (`GET /api/workspace/export`) exchanges a single typed snapshot:

| Field | Type | Default Seed | Retention / Ring Cap |
| --- | --- | --- | --- |
| `campaigns` | `CampaignBundle[]` | `[]` | Max `100` items (newest first) |
| `chats` | `ChatSession[]` | `[chat-welcome-1]` | Uncapped in seed; auto-restores default chat if last deleted |
| `connectors` | `ConnectorConfig[]` | `[]` | Secret API key stripped (`encryptedApiKey` stored server-side only) |
| `models` | `ModelRegistryEntry[]` | `INITIAL_MODELS` (9 entries) | Migrated/merged by `id` on workspace load |
| `sandboxFiles` | `SandboxFile[]` | 2 starter files under `/LokalStudio/` | Normalized path strict prefix `/LokalStudio/` |
| `backups` | `BackupEntry[]` | `[]` | Max `80` entries (auto-created before overwrite/delete) |
| `auditLog` | `AuditLogEntry[]` | `[audit-init-1]` | Max `250` entries (newest first) |
| `deviceControlLog` | `DeviceControlLogEntry[]` | `[]` | Max `250` entries (newest first) |
| `agentTasks` | `AgentTask[]` | `[]` | Max `100` entries |
| `prompts` | `PromptTemplate[]` | `DEFAULT_PROMPT_LIBRARY` (6 templates) | Merged/filtered by `id` |
| `settings` | `WorkspaceSettings` | `DEFAULT_SETTINGS` | Deep-merged with `devicePermissions` |

---

## 3. Entity Specifications

### 3.1 `CampaignBundle` & `CrossCheckSummary`
- **`CampaignBundle`**: `id` (`cmp-<uuid8>`), `prompt`, `audience`, `tone`, `channel` (`Email Launch` | `Newsletter` | `Product Announcement` | `Lifecycle Nurture`), `textModel`, `connectorId`, `subjectLines: string[]`, `selectedSubjectIndex: number`, `preheader`, `headline`, `bodyCopy`, `ctaLabel`, `ctaUrl`, `visualPrompt`, `imageUrl: string | null`, `imageError?: string | null`, `imageSize`, `aspectRatio`, `createdAt`, `crossCheck: CrossCheckSummary`.
- **`CrossCheckSummary`**: `claimsChecked`, `claimsVerified`, `claimsCorrected`, `correctionNote?`, `filesChecked`, `toolsChecked`, `deviceActionsChecked`, `sourcesCount`, `confidence` (`High` | `Medium` | `Low`), `brainUsed`, `costUsd` (4 decimals), `passed: boolean`.

### 3.2 `ChatSession`, `ChatMessage`, `ChatAttachment`, `ToolCallItem`
- **`ChatSession`**: `id`, `title`, `folder`, `isPinned`, `aiMode`, `geminiModel`, `connectorId`, `systemInstruction`, `thinkingMode`, `agentMode` (`Off` | `On`), `permissionMode`, `attachments: ChatAttachment[]`, `messages: ChatMessage[]`, `createdAt`, `updatedAt`.
- **`ChatMessage`**: `id`, `role` (`system` | `user` | `assistant` | `tool`), `content`, `thinkingContent?`, `modelUsed?`, `connectorId?`, `toolCalls?: ToolCallItem[]`, `sources?`, `crossCheck?`, `tokensUsed?`, `costEstimate?`, `createdAt`.
- **`ChatAttachment`**: `id`, `fileName`, `sizeBytes`, `chunks: string[]` (chunked for keyword RAG retrieval in chat turns).

### 3.3 `ConnectorConfig` & Security Projection
- Stored on disk as `StoredConnector extends ConnectorConfig { encryptedApiKey?: string }`.
- Public projection strips `encryptedApiKey`, exposing only `hasApiKey: boolean` and `maskedKeyPreview` (`none`, `unused`, `ab...` for `<=7` chars, or `abc...wxyz`).
- Setting `isDefault: true` clears `isDefault` on all sibling connectors atomically.

### 3.4 `SandboxFile`, `BackupEntry`, `AgentTask` & `DeviceControlLogEntry`
- **Path Security (`normalizeSandboxPath`)**: Converts `\` → `/`, requires leading `/`, runs `path.posix.normalize`, rejects `\0` null bytes, and rejects any path not strictly inside `/LokalStudio/` (and not equal to `/LokalStudio/`).
- **Backup Strategy**: Every `upsertSandboxFile` on an existing path or `deleteSandboxFile` writes a `BackupEntry` at `/LokalStudio/backups/<basename>.<timestamp>.bak` storing `previousContent`.
- **9 Device Control Categories**: `File Control`, `Terminal Control`, `App Control`, `System Settings Control`, `Clipboard Control`, `Notification Control`, `Screenshot Control`, `Media Control`, `Browser Control` (each mapped to a `PermissionMode`; default `'Ask'`, `'System Settings Control'` defaults to `'Read Only'`).

---

## 4. Storage Mechanics (1-to-1)

### 4.1 Node Server (`data/workspace.json`)
- **Lazy Singleton Cache**: `cachedData` in memory populated by `ensureLoaded()` on first request.
- **Crash-Safe Atomic Writes (`saveData`)**:
  1. Ensures `data/` directory exists (`fs.mkdirSync(..., { recursive: true })`).
  2. Enforces ring buffer caps (`250` audit/device logs, `80` backups, `100` campaigns/agentTasks).
  3. Writes JSON to `${WORKSPACE_FILE}.${process.pid}.tmp` and atomically replaces via `fs.renameSync`.
- **Legacy Model Migration**: On load, migrates deprecated model IDs (`lokal-0.5b-light`, `lokal-1b-vision`), refreshes HuggingFace URLs, preserves user download status, and guarantees at least one `isActive: true` model.

### 4.2 Browser / Android Standalone (`localStorage`)
- Key: `lokal_studio_standalone_workspace_v1`.
- Default Android seed sets `deviceTier: 'low-range'`, `freeRamGb: 1.8`, `defaultAiMode: 'Local'`, `activeLocalModelId: 'smollm2-360m-instruct'`.

---

## 5. Higher-Spec v2 Upgrades (Data & Storage)

1. **Node Persistence Upgrade (`better-sqlite3` in WAL Mode)**: Replace full-snapshot JSON rewrites with indexed relational tables (`campaigns`, `chats`, `messages`, `connectors`, `sandbox_files`, `audit_log`) for $O(1)$ message appends and concurrent multi-tab safety.
2. **Client Storage Upgrade (IndexedDB + OPFS)**: Migrate standalone Android/PWA storage from `localStorage` (~5 MB ceiling) to IndexedDB (`idb`) for unlimited chat/campaign/sandbox files and Origin Private File System (OPFS) for gigabyte-scale GGUF/MLC weights.
3. **Schema Versioning & Zod Runtime Validation**: Add `schemaVersion` integer migrations and strict Zod parsers on every API boundary and JSON import.
