# 06. Operations & Agent Studios (Connector, Models, Terminal, Agent & Settings)

**Applies To**: Web · Offline PWA · Android Capacitor APK  
**1-to-1 Source Targets**: `UniversalConnectorView.tsx`, `ModelHubView.tsx`, `TerminalView.tsx`, `AgentDeviceView.tsx`, `SettingsView.tsx`

---

## 1. Universal Connector (`UniversalConnectorView`)

### 1.1 18 Provider Presets (`PROVIDER_PRESETS`)
- **Cloud**: `OpenAI`, `Anthropic` (`/messages`, `x-api-key`), `Gemini` (`/v1beta/openai`), `Groq`, `OpenRouter`, `DeepSeek`, `Mistral`, `Together`, `Cohere`, `xAI`, `Perplexity`, `Azure OpenAI`, `LiteLLM Proxy`, `Custom`.
- **Localhost**: `Ollama` (`:11434/v1`), `LM Studio` (`:1234/v1`), `vLLM` (`:8000/v1`), `llama.cpp Server` (`:8080/v1`) — auto-fills `apiKey = 'unused'`.

### 1.2 Live Normalization, Fetch & 3-Step Diagnostics
- **Live URL Normalizer (`normalizeBaseUrl`)**:
  - Rejects non-HTTP(S), rejects metadata IPs, rejects `/v1/v1` duplicates, rejects full endpoint suffixes (`/chat/completions`, `/messages`, `/embeddings`), and auto-appends `/v1` when absent (except `Perplexity`).
- **Fetch Models (`POST /api/connectors/fetch-models`)**: Populates `<select>` / suggestions cleanly.
- **3-Step Test (`POST /api/connectors/test`)**: Validates normalized URL → probes `/models` → sends lightweight completion check, storing `lastTestStatus`, `lastLatencyMs`, and `responsePreview`.
- **Security**: Rejects whitespace (`/\s/.test`) on header/model inputs, clamps numeric parameters (`temperature`, `maxTokens`, `timeoutSec`), and never exposes stored API keys back to the client.

---

## 2. Model Hub (`ModelHubView`)

- **Filters**: `All` | `Installed` | `Compatible` (evaluated against active `deviceTier` and `freeRamGb` via `calculateModelMetrics`).
- **Per-Model Controls**:
  - Quantization selector (`Q4_K_M`, `Q5_K_M`, `Q1_0_g128`, `Q3_K_M`, `Q6_K`, `Q8_0`, `b1.58`) with live calculated weight GB, RAM GB, and quality %.
  - **Load / Activate Engine** button (`loadLocalModel`), **Mark Downloaded / Delete** (`POST /api/models/update`).
- **Localhost Probes & Custom `.gguf`**:
  - `Probe Engines` button (`isProbing` guard calling `reprobeEngines(true)`).
  - Custom `.gguf` file upload (`<input type="file" accept=".gguf">` → `loadCustomGgufFile`).
  - Live telemetry card showing `activeEngine`, `cpuThreadCap`, `activeContextWindow`, `kvOptimizationLabel`, and `fallbackTrail`.

---

## 3. Sandbox Terminal (`TerminalView`)

### 3.1 Built-in Slash Commands (Exact 1-to-1 List)
| Command | Action |
| --- | --- |
| `/help` | Lists all supported terminal commands |
| `/status` | Prints device tier, RAM, context window, permission mode, model & connector counts |
| `/storage` | Prints exact `STORAGE_BREAKDOWN_890MB` footprint (`890 MB` baseline breakdown) |
| `/local status` | Prints active engine, model, quant, WebGPU/WASM availability, and localhost servers |
| `/local probe` | Runs live `checkWebGpuSupport()` + `reprobeEngines()` without stale state |
| `/local load [modelId]` | Loads specified or active local model |
| `/local stop` | Calls `stopGeneration()` to halt active local inference |
| `/engine <auto\|webgpu\|wasm\|localhost>` | Updates `enginePreference` |
| `/file list` | Lists all sandbox files inside `/LokalStudio/` |
| `/file read <path>` | Prints file contents (`requires path arg` + existence check) |
| `/file write <path> \| <content>` | Saves sandbox file with automatic backup |
| `/file delete <path>` | Deletes sandbox file and logs backup ID |
| `/backup list` / `/backup restore <id>` | Lists backups or restores previous content |
| `/model list` | Lists registered local models + download/active flags |
| `/connector list` | Lists configured connectors & latency status |
| `/campaign <prompt>` | Routes prompt directly into Campaign Studio |
| `/ask <prompt>` | Runs local chat inference directly inside terminal |
| `/clear` | Clears terminal scrollback |

### 3.2 Shell Safety Policy
- Commands not matching `/` slash commands check `isTerminalCommandBlocked` (`rm -rf /`, `mkfs`, `dd if=`, `curl | bash`, fork bomb, `shutdown`, etc.) and `isTerminalCommandSafe` (`ls`, `pwd`, `cat`, `echo`, `free -h`, `du -h`, `head`, `tail`), logging every execution via `POST /api/terminal/log`.

---

## 4. Agent & Device Console (`AgentDeviceView`) & Settings (`SettingsView`)

- **Agent Console**:
  - Tabs: `Planner`, `Sandbox Files`, `Tasks`, `Device Permissions`, `Audit Log`.
  - Planner drafts multi-step execution plans via local AI (`generateLocalAgentPlanContent`) or structured fallback, surfacing a live diff preview modal when modifying `/LokalStudio/` files if `permissionMode === 'Ask'`.
  - **Emergency Stop** (`POST /api/agent/emergency-stop`) immediately halts active tasks and logs a safety gate audit entry.
  - **Per-Category Device Permissions**: Individual `Read Only` | `Ask` | `Auto` | `Deny` selectors for all 9 `DeviceControlCategory` scopes.
  - **Audit CSV Export**: Exports `auditLog` cleanly via `downloadFileSafely(...)`.
- **Settings (`SettingsView`)**:
  - Hardware profile (`deviceTier`, debounced `freeRamGb`), default router/thinking/permission/context (`2048 | 4096 | 8192`) / output (`300 | 800 | 1500`) settings, `monthlyCostLimitUsd` guardrail (`450ms` debounce + `onBlur` clamp), and `Export Workspace JSON`.

---

## 5. Higher-Spec v2 Upgrades (Operations & Agent)

1. **Multi-Step Autonomous ReAct Loop**: Allow verified tool calls (`read_file`, `write_file`, `grep_sandbox`, `http_connector_test`) to iterate up to `N` steps with per-step rollback checkpoints.
2. **Real-Time Connector Cost Ledger Chart**: Interactive time-series breakdown of spend vs `monthlyCostLimitUsd` with hard circuit-breaker enforcement before API calls execute.
3. **Interactive Diff Viewer**: Side-by-side line-level diff highlighting inside the Agent approval dialog before sandbox writes commit.
