# 04. Hybrid Local AI Engine (WebGPU / WASM `q8_0` / Localhost)

**Applies To**: Web · Offline PWA · Android Capacitor APK  
**1-to-1 Source Targets**: `src/lib/localAiEngine.ts`, `src/lib/LocalAiContext.tsx`, `src/lib/studioLogic.ts`

---

## 1. Engine Execution Cascade

When `ensureEngineReady()` or `loadLocalModel(modelId, quant, preference)` runs, `HybridLocalRuntime` resolves engines in deterministic priority based on `LocalEnginePreference`:

| Preference | Resolution Order | Automatic Fallback Behavior |
| --- | --- | --- |
| `'Localhost'` | 1. Probe localhost daemons (`11434`, `1234`, `8080`, `8000`) | Throws explicit setup guidance if none online |
| `'WebGPU'` | 1. WebGPU preflight (`navigator.gpu`) → `@mlc-ai/web-llm` | Drops cleanly to `'WASM'` (unless hard-blocked) and logs `fallbackTrail` |
| `'WASM'` | 1. `@wllama/wllama` pure CPU (`n_gpu_layers: 0`) | Single-thread safe mode when non-COOP/COEP |
| `'Auto'` | 1. WebGPU (`webllmModelId` + preflight pass) → 2. CPU WASM (`@wllama/wllama`) → 3. Online Localhost Daemon | Skips WebGPU when `isLowRangeHardware(settings)` (`low-range` or `freeRamGb < 2.0`) to protect low-RAM Android WebView |

Both `@mlc-ai/web-llm` and `@wllama/wllama` are loaded **on demand** via dynamic `import(...)` so the initial Vite bundle stays slim (`~680 kB` raw / `~207 kB` gzip) and non-AI tabs load instantaneously.

---

## 2. Memory & Thermal Optimization Rules (Exact 1-to-1 Math)

### 2.1 Safe CPU Thread Cap (`computeSafeCpuThreadCount`)
- Checks `(globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated`.
- **If `false`** (standard Android Capacitor WebView or servers without COOP/COEP headers): returns **`1`** thread so `SharedArrayBuffer` worker spawning never throws.
- **If `true`**: returns `Math.max(1, Math.min(3, Math.floor(hardwareConcurrency / 2)))` (never exceeds 50% of cores or 3 threads to preserve UI responsiveness and thermal stability).

### 2.2 Context & KV Cache Sizing (`resolveOptimizedContextConfig`)

| Engine | Hardware Condition | `effectiveCtx` | `nBatch` | `nUbatch` | KV Optimization Strategy |
| --- | --- | --- | --- | --- | --- |
| `WASM` | `freeRamGb < 2.0` | `min(requested, 2048)` | `64` | `32` | `1-slot` · `q8_0` (`type_k: 'q8_0', type_v: 'q8_0'`) · `kv_unified: true` · `ctx_shift: true` (~8x less KV RAM) |
| `WASM` | `freeRamGb >= 2.0` | `min(requested, 8192)` | `64` | `32` | Same `q8_0` + `ctx_shift` long-context protection |
| `WebGPU` | `freeRamGb < 2.0` | `1024` | `128` | `64` | Sliding prompt budget guard |
| `WebGPU` | `mid-range` | `min(requested, 2048)` | `128` | `64` | Balanced VRAM context cap |
| `WebGPU` | `high-end` / `flagship` | `min(requested, 4096)` | `128` | `64` | Full 4K WebGPU context |

### 2.3 WebGPU Hardware Preflight (`checkWebGpuSupport`)
- Inspects `navigator.gpu.requestAdapter()`.
- Rejects software/fallback adapters (`adapter.info?.isFallbackAdapter`), enforces minimum `maxBufferSize >= 256 MB` and `maxStorageBindingSize >= 128 MB`, and logs `shader-f16` support.

### 2.4 Rolling Context Compaction (`compactMessagesForContextBudget`)
- Approximates tokens as `Math.ceil(len / 3.6) + 6`.
- Caps system instruction to `38%` of prompt budget (`budget = effectiveCtx - maxOutputTokens`).
- Always preserves the latest user turn, packs prior turns newest-to-oldest, and if earlier turns are dropped, reserves `140` tokens for a compact conversation digest `[Earlier context summary: ...]` so multi-turn memory survives without hitting KV OOM.
- During WASM streaming tokens, yields to the browser event loop (`setTimeout(..., 0)`) every 4 tokens (`UI_YIELD_INTERVAL`) so scrolling and the **Stop** button remain crisp on low-end CPUs.

---

## 3. Model Catalog & Quantization Calculator (1-to-1 Specs)

### 3.1 `QUANT_SPECS` Formula (`calculateModelMetrics`)
$$\text{weightGb} = \text{paramsBillion} \times \text{bytesPerParam}, \quad \text{totalRamGb} = \text{weightGb} + \text{kvCacheGb} + \text{overheadGb}$$
(`kvCacheGb`: `0.6` for `>=7B`, `0.5` for `>=2.5B`, `0.35` below; `overheadGb`: `0.8` for `>=2.5B`, `0.6` below; `requiredStorageGb = weightGb * 1.2`).

| Quant | Bytes/Param | Quality % | Notes |
| --- | --- | --- | --- |
| `Q3_K_M` | `0.45` | `70%` | Tight-storage emergency quantization |
| `Q4_K_M` | `0.60` | `85%` | Default speed/size/quality balance |
| `Q5_K_M` | `0.70` | `90%` | Recommended for coding & structured JSON |
| `Q6_K` | `0.80` | `93%` | High fidelity |
| `Q8_0` | `1.05` | `97%` | Near-FP16 on flagship devices |
| `Q1_0_g128` | `0.14` | `88%` | 1-bit binary weights (PrismML llama.cpp fork) |
| `b1.58` | `0.20` | `84%` | Ternary BitNet weights `{-1, 0, +1}` |

### 3.2 Bundled & Featured Registry (`INITIAL_MODELS`)
1. **`qwen3-0.5b-instruct`** (`Default`): 0.6B · `0.42 GB` · `0.95 GB` RAM · WebGPU MLC + GGUF
2. **`smollm2-360m-instruct`** (`Low-RAM Fallback`): 0.36B · `0.24 GB` · `0.55 GB` RAM · Auto-selected when `deviceTier === 'low-range'` or `freeRamGb < 2.0`
3. **`llama-3.2-1b-instruct`** (`1-Tap Upgrade`): 1.2B · `0.85 GB` · `1.6 GB` RAM · `8192` ctx
4. **`bonsai-8b-1bit`** (`1-Tap Upgrade`): 8.2B · `1.15 GB` · `2.55 GB` RAM · `Q1_0_g128` via PrismML localhost daemon
5. Plus `Qwen 2.5 1.5B`, `Qwen 2.5 3B Smart`, `Qwen 2.5 Coder 3B`, `BitNet b1.58 2B`, and `Lokal Embedding Mini (ONNX)`.

---

## 4. `LocalAiContext` Public Interface
Exposes: `runtimeStatus` (`idle` | `probing` | `loading` | `ready` | `inferring` | `error`), `activeEngine`, `activeModel`, `activeQuant`, `enginePreference`, `webgpuAvailable`, `localhostServers`, `loadProgressPct`, `fallbackTrail`, `hardwareFallbackReason`, `cpuThreadCap`, `activeContextWindow`, `kvOptimizationLabel`, `reprobeEngines()`, `loadLocalModel()`, `loadCustomGgufFile()`, `stopGeneration()`, `runLocalChat()`, `generateLocalCampaignCopy()`, `generateLocalAgentPlanContent()`, `switchComputeBackend()`, `getEffectiveTopBadge()`.

---

## 5. Higher-Spec v2 Upgrades (Local AI)

1. **Web Worker Isolation**: Move `@wllama/wllama` tokenization + generation loops completely into a dedicated Web Worker to guarantee 60fps UI animations even during cold 8K prompt ingestion.
2. **Real OPFS Model Vault & SHA-256 Resumable Downloader**: Stream HuggingFace GGUFs in range-requested chunks into OPFS with real incremental SHA-256 verification and pause/resume survival across page reloads.
3. **On-Device Embeddings RAG (`@huggingface/transformers` / ONNX)**: Use the registered `lokal-1b-embedding` ONNX model in-browser for semantic cosine vector search over `/LokalStudio/` workspace chunks.
