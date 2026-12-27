import type { InitProgressReport, MLCEngine } from '@mlc-ai/web-llm';
import type { Wllama } from '@wllama/wllama';
import type {
  DeviceTier,
  LocalEnginePreference,
  LocalEngineType,
  LocalhostServerTarget,
  ModelRegistryEntry,
  QuantType,
} from '../types/studio';
import { DEFAULT_LOCALHOST_TARGETS } from './studioLogic';
import { apiFetch } from './standaloneWorkspace';

export interface LocalLoadCallbacks {
  onProgress?: (pct: number, statusText: string, engine: LocalEngineType) => void;
  onFallback?: (message: string) => void;
}

export interface LocalChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LocalInferenceResult {
  replyText: string;
  engineUsed: LocalEngineType;
  modelLabel: string;
  tokensUsed: number;
  latencyMs: number;
  fallbackNotice?: string;
  compactedTurns?: number;
}

export interface LocalLoadResult {
  engineUsed: LocalEngineType;
  startupMs: number;
  modelLabel: string;
  fallbackTrail: string[];
  localhostServer?: LocalhostServerTarget;
  effectiveCtx: number;
}

export interface WebGpuSupportInfo {
  supported: boolean;
  reason?: string;
  isFallbackAdapter?: boolean;
  hasShaderF16?: boolean;
  maxBufferSizeMb?: number;
  maxStorageBindingMb?: number;
}

export interface MemoryOptimizationProfile {
  effectiveCtx: number;
  cpuThreads: number;
  nBatch: number;
  nUbatch: number;
  kvLabel: string;
}

export function computeSafeCpuThreadCount(): number {
  const isCrossOriginIsolated =
    typeof globalThis !== 'undefined' &&
    Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated);

  // Android Capacitor WebView and non-COOP/COEP servers lack SharedArrayBuffer;
  // force single-threaded WASM so worker thread spawning never throws runtime errors.
  if (!isCrossOriginIsolated) {
    return 1;
  }

  const cores =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  // Cap at <= 50% of logical cores (max 3) so browser UI stays smooth and cool
  return Math.max(1, Math.min(3, Math.floor(cores / 2)));
}

export function resolveOptimizedContextConfig(params: {
  requestedCtx: number;
  freeRamGb: number;
  deviceTier: DeviceTier;
  engine: 'WebGPU' | 'WASM';
}): MemoryOptimizationProfile {
  const cpuThreads = computeSafeCpuThreadCount();

  if (params.engine === 'WASM') {
    // 1-slot q8_0 KV cache + kv_unified + ctx_shift reduces KV RAM by ~8x vs wllama defaults,
    // allowing stable 4K-8K long context on CPU WASM without OOM.
    const safeCtx =
      params.freeRamGb < 2.0
        ? Math.min(params.requestedCtx, 2048)
        : Math.min(params.requestedCtx, 8192);
    return {
      effectiveCtx: safeCtx,
      cpuThreads,
      nBatch: 64,
      nUbatch: 32,
      kvLabel: `1-Slot q8_0 KV · CtxShift · ${cpuThreads}T CPU`,
    };
  }

  const webgpuCtx =
    params.freeRamGb < 2.0
      ? 1024
      : params.deviceTier === 'mid-range'
        ? Math.min(params.requestedCtx, 2048)
        : Math.min(params.requestedCtx, 4096);

  return {
    effectiveCtx: webgpuCtx,
    cpuThreads,
    nBatch: 128,
    nUbatch: 64,
    kvLabel: `WebGPU ${webgpuCtx} ctx · Sliding Prompt Guard`,
  };
}

function estimateTokens(text: string): number {
  return Math.ceil((text || '').length / 3.6) + 6;
}

export function compactMessagesForContextBudget(
  messages: LocalChatMessageInput[],
  maxPromptTokens: number
): { compacted: LocalChatMessageInput[]; droppedTurns: number } {
  if (messages.length === 0) return { compacted: [], droppedTurns: 0 };

  const systemMsg = messages.find((m) => m.role === 'system');
  const convo = messages.filter((m) => m.role !== 'system');
  if (convo.length === 0) {
    return { compacted: systemMsg ? [systemMsg] : [], droppedTurns: 0 };
  }

  let budget = Math.max(384, maxPromptTokens);
  let safeSystem: LocalChatMessageInput | null = null;
  if (systemMsg) {
    const maxSystemTokens = Math.floor(budget * 0.38);
    const sysToks = estimateTokens(systemMsg.content);
    if (sysToks > maxSystemTokens) {
      const maxChars = Math.max(240, maxSystemTokens * 3);
      safeSystem = {
        role: 'system',
        content: `${systemMsg.content.slice(0, maxChars)}\n[System context trimmed to preserve conversation memory.]`,
      };
    } else {
      safeSystem = systemMsg;
    }
    budget -= estimateTokens(safeSystem.content);
  }

  // Always preserve the latest turn
  const latest = convo[convo.length - 1];
  const latestTokens = estimateTokens(latest.content);
  const keptTail: LocalChatMessageInput[] = [];
  let usedTokens = 0;

  if (latestTokens <= budget) {
    keptTail.unshift(latest);
    usedTokens += latestTokens;
  } else {
    const allowedChars = Math.max(200, Math.floor(budget * 3.2));
    keptTail.unshift({
      role: latest.role,
      content: `${latest.content.slice(0, allowedChars)}...`,
    });
    usedTokens = budget;
  }

  // Pack earlier turns backward within remaining token budget
  let firstKeptIndex = convo.length - 1;
  for (let i = convo.length - 2; i >= 0; i--) {
    const turn = convo[i];
    const toks = estimateTokens(turn.content);
    // Reserve ~140 tokens for a digest summary if older turns get dropped
    const reserveForDigest = i > 0 ? 140 : 0;
    if (usedTokens + toks + reserveForDigest <= budget) {
      keptTail.unshift(turn);
      usedTokens += toks;
      firstKeptIndex = i;
    } else {
      break;
    }
  }

  const dropped = convo.slice(0, firstKeptIndex);
  const result: LocalChatMessageInput[] = [];
  if (safeSystem) result.push(safeSystem);

  if (dropped.length > 0) {
    const digestLines = dropped
      .slice(-6)
      .map((d) => {
        const clean = d.content.replace(/\s+/g, ' ').trim();
        return `- ${d.role}: ${clean.slice(0, 90)}${clean.length > 90 ? '...' : ''}`;
      })
      .join('\n');
    result.push({
      role: 'system',
      content: `[Long-Context Memory Digest (${dropped.length} earlier messages compressed to prevent OOM)]:\n${digestLines}`,
    });
  }

  result.push(...keptTail);
  return { compacted: result, droppedTurns: dropped.length };
}

function isWebGpuDeviceError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /device was lost|gpudevicelost|devicelost|instance dropped|poperrorscope|valid external instance|operationerror|out of memory|insufficient memory|webgpu/i.test(
    msg
  );
}

export async function checkWebGpuSupport(options?: {
  clearSessionBreaker?: boolean;
}): Promise<WebGpuSupportInfo> {
  if (options?.clearSessionBreaker) {
    hybridLocalRuntime.clearWebGpuCircuitBreaker();
  }

  const breakerReason = hybridLocalRuntime.getWebGpuLostReason();
  if (breakerReason) {
    return {
      supported: false,
      reason: breakerReason,
    };
  }

  if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
    return { supported: false, reason: 'navigator.gpu is not available in this browser' };
  }

  try {
    interface MinimalGpuAdapter {
      info?: { isFallbackAdapter?: boolean; description?: string };
      isFallbackAdapter?: boolean;
      features?: { has: (feature: string) => boolean };
      limits?: {
        maxBufferSize?: number;
        maxStorageBufferBindingSize?: number;
      };
    }

    const gpu = (
      navigator as unknown as {
        gpu?: {
          requestAdapter: (opts?: { powerPreference?: string }) => Promise<MinimalGpuAdapter | null>;
        };
      }
    ).gpu;

    const adapterPromise = gpu?.requestAdapter({ powerPreference: 'high-performance' });
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const adapter = adapterPromise
      ? await Promise.race([
          adapterPromise,
          new Promise<null>((resolve) => {
            timeoutId = setTimeout(() => resolve(null), 2500);
          }),
        ]).finally(() => {
          if (timeoutId) clearTimeout(timeoutId);
        })
      : null;
    if (!adapter) {
      return { supported: false, reason: 'No active WebGPU adapter detected (or driver timed out)' };
    }

    const desc = (adapter.info?.description || '').toLowerCase();
    const isFallback =
      Boolean(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter) ||
      /swiftshader|llvmpipe|software|microsoft basic render/.test(desc);
    if (isFallback) {
      return {
        supported: false,
        isFallbackAdapter: true,
        reason: 'Software/fallback WebGPU adapter detected (insufficient GPU memory for ML)',
      };
    }

    const maxBufferSizeMb = Math.round(
      (adapter.limits?.maxBufferSize ?? 0) / (1024 * 1024)
    );
    const maxStorageBindingMb = Math.round(
      (adapter.limits?.maxStorageBufferBindingSize ?? 0) / (1024 * 1024)
    );
    const hasShaderF16 = adapter.features?.has('shader-f16') ?? false;

    if (maxBufferSizeMb < 1024) {
      return {
        supported: false,
        maxBufferSizeMb,
        maxStorageBindingMb,
        hasShaderF16,
        reason: `WebGPU maxBufferSize (${maxBufferSizeMb} MB) below 1024 MB safe ML threshold -> using CPU WASM`,
      };
    }

    if (maxStorageBindingMb < 512) {
      return {
        supported: false,
        maxBufferSizeMb,
        maxStorageBindingMb,
        hasShaderF16,
        reason: `WebGPU maxStorageBufferBindingSize (${maxStorageBindingMb} MB) below 512 MB safe ML threshold -> using CPU WASM`,
      };
    }

    return {
      supported: true,
      isFallbackAdapter: false,
      hasShaderF16,
      maxBufferSizeMb,
      maxStorageBindingMb,
    };
  } catch (err) {
    return {
      supported: false,
      reason: err instanceof Error ? err.message : 'WebGPU adapter request failed',
    };
  }
}

export async function probeAllLocalhostServers(): Promise<LocalhostServerTarget[]> {
  let serverSide: LocalhostServerTarget[] = DEFAULT_LOCALHOST_TARGETS.map((t) => ({
    ...t,
    online: false,
    models: [],
    source: 'server' as const,
  }));

  try {
    const resp = await apiFetch('/api/local/probe');
    if (resp.ok) {
      const text = await resp.text();
      try {
        const json = JSON.parse(text) as { servers?: LocalhostServerTarget[] };
        if (Array.isArray(json.servers)) {
          serverSide = json.servers;
        }
      } catch {
        // Ignore non-JSON probe response
      }
    }
  } catch {
    // Ignore backend probe error; continue with browser-side probe
  }

  // Skip direct http://localhost probes on remote HTTPS web previews to avoid mixed-content noise
  const isRemoteHttpsWeb =
    typeof window !== 'undefined' &&
    window.location?.protocol === 'https:' &&
    window.location?.hostname !== 'localhost' &&
    window.location?.hostname !== '127.0.0.1' &&
    !window.Capacitor?.isNativePlatform?.();

  if (isRemoteHttpsWeb) {
    return serverSide;
  }

  const browserProbes = await Promise.all(
    serverSide.map(async (target) => {
      if (target.online) return target;
      const started = performance.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 900);
      try {
        const probeUrl =
          target.id === 'ollama'
            ? 'http://localhost:11434/api/tags'
            : `${target.baseUrl}/models`;
        const r = await fetch(probeUrl, { method: 'GET', signal: controller.signal });
        clearTimeout(timer);
        if (!r.ok) return target;
        const raw = await r.text();
        const json = JSON.parse(raw) as {
          models?: Array<{ name?: string }>;
          data?: Array<{ id?: string }>;
        };
        const discovered =
          target.id === 'ollama'
            ? (json.models ?? []).map((m) => m.name || '').filter(Boolean)
            : (json.data ?? []).map((m) => m.id || '').filter(Boolean);
        return {
          ...target,
          online: true,
          models: discovered,
          latencyMs: Math.round(performance.now() - started),
          source: 'browser' as const,
        };
      } catch {
        clearTimeout(timer);
        return target;
      }
    })
  );

  return browserProbes;
}

class HybridLocalRuntime {
  private mlcEngine: MLCEngine | null = null;
  private loadedMlcModelId: string | null = null;

  private wllamaEngine: Wllama | null = null;
  private loadedWllamaKey: string | null = null;

  private activeEngine: LocalEngineType = 'None';
  private activeLocalhost: LocalhostServerTarget | null = null;
  private activeLocalhostModel: string | null = null;
  private activeModelLabel: string = '';

  private lastLoadedModel: ModelRegistryEntry | null = null;
  private lastLoadedQuant: QuantType = 'Q4_K_M';
  private lastPreference: LocalEnginePreference = 'Auto';
  private lastNCtx: number = 4096;
  private activeEffectiveCtx: number = 4096;
  private lastFreeRamGb: number = 4.5;
  private lastDeviceTier: DeviceTier = 'mid-range';
  private webgpuDeviceLostReason: string | null = null;
  private lastError: string | null = null;
  private operationQueue: Promise<void> = Promise.resolve();
  private activeAbortController: AbortController | null = null;

  private enqueueLoad<T>(task: () => Promise<T>): Promise<T> {
    const run = this.operationQueue.then(task, task);
    this.operationQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public abortActiveGeneration(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    try {
      const maybeInterrupt = this.mlcEngine as unknown as { interruptGenerate?: () => void } | null;
      maybeInterrupt?.interruptGenerate?.();
    } catch {
      // Ignore engine interrupt errors
    }
  }

  public getActiveEngine(): LocalEngineType {
    return this.activeEngine;
  }

  public getActiveEffectiveCtx(): number {
    return this.activeEffectiveCtx;
  }

  public getWebGpuLostReason(): string | null {
    return this.webgpuDeviceLostReason;
  }

  public clearWebGpuCircuitBreaker(): void {
    this.webgpuDeviceLostReason = null;
  }

  public isReady(): boolean {
    if (this.activeEngine === 'WebGPU') {
      return this.mlcEngine !== null && this.webgpuDeviceLostReason === null;
    }
    if (this.activeEngine === 'WASM') return this.wllamaEngine?.isModelLoaded() ?? false;
    if (
      this.activeEngine === 'Ollama' ||
      this.activeEngine === 'LM Studio' ||
      this.activeEngine === 'llama.cpp' ||
      this.activeEngine === 'vLLM'
    ) {
      return this.activeLocalhost !== null;
    }
    return false;
  }

  public async unloadBrowserEngines(options?: { skipMlcUnload?: boolean }): Promise<void> {
    if (this.mlcEngine) {
      const engineRef = this.mlcEngine;
      this.mlcEngine = null;
      this.loadedMlcModelId = null;
      if (!options?.skipMlcUnload) {
        try {
          await engineRef.unload();
        } catch {
          // Ignore unload errors when GPU device is already lost
        }
      }
    }
    if (this.wllamaEngine) {
      const wllamaRef = this.wllamaEngine;
      this.wllamaEngine = null;
      this.loadedWllamaKey = null;
      try {
        await wllamaRef.exit();
      } catch {
        // Ignore exit errors
      }
    }
  }

  public async loadLocalGgufFile(
    file: File,
    nCtx: number = 4096,
    callbacks?: LocalLoadCallbacks,
    hardware?: { freeRamGb: number; deviceTier: DeviceTier }
  ): Promise<LocalLoadResult> {
    return this.enqueueLoad(async () => {
      const start = performance.now();
      this.abortActiveGeneration();
      await this.unloadBrowserEngines();
      const profile = resolveOptimizedContextConfig({
        requestedCtx: nCtx,
        freeRamGb: hardware?.freeRamGb ?? this.lastFreeRamGb,
        deviceTier: hardware?.deviceTier ?? this.lastDeviceTier,
        engine: 'WASM',
      });

      callbacks?.onProgress?.(
        10,
        `Initializing CPU WASM (${profile.effectiveCtx} ctx, ${profile.cpuThreads} thread${profile.cpuThreads === 1 ? '' : 's'}) for ${file.name}...`,
        'WASM'
      );

      const [{ Wllama }, { default: wllamaWasmUrl }] = await Promise.all([
        import('@wllama/wllama'),
        import('@wllama/wllama/esm/wasm/wllama.wasm?url'),
      ]);

      const wllama = new Wllama(
        { default: wllamaWasmUrl },
        { suppressNativeLog: true, allowOffline: true }
      );
      callbacks?.onProgress?.(45, `Loading ${file.name} with q8_0 KV memory optimization...`, 'WASM');
      try {
        await wllama.loadModel([file], {
          n_ctx: profile.effectiveCtx,
          n_batch: profile.nBatch,
          n_ubatch: profile.nUbatch,
          n_threads: profile.cpuThreads,
          n_parallel: 1,
          kv_unified: true,
          cache_type_k: 'q8_0',
          cache_type_v: 'q8_0',
          ctx_shift: true,
          n_keep: 128,
          n_gpu_layers: 0,
          token_embd_on_gpu: false,
          no_kv_offload: true,
        });
      } catch (loadErr) {
        try {
          await wllama.exit();
        } catch {
          // Ignore cleanup errors on failed WASM init
        }
        throw loadErr;
      }
      const startupMs = Math.round(performance.now() - start);
      this.wllamaEngine = wllama;
      this.loadedWllamaKey = `file:${file.name}`;
      this.activeEngine = 'WASM';
      this.activeLocalhost = null;
      this.activeModelLabel = file.name;
      this.activeEffectiveCtx = profile.effectiveCtx;
    callbacks?.onProgress?.(100, `Loaded ${file.name} (${profile.effectiveCtx} ctx) in ${startupMs} ms`, 'WASM');

    return {
      engineUsed: 'WASM',
      startupMs,
      modelLabel: file.name,
      fallbackTrail: [],
      effectiveCtx: profile.effectiveCtx,
    };
    });
  }

  public async loadModelWithCascade(params: {
    model: ModelRegistryEntry;
    quant?: QuantType;
    preference: LocalEnginePreference;
    nCtx?: number;
    freeRamGb?: number;
    deviceTier?: DeviceTier;
    callbacks?: LocalLoadCallbacks;
  }): Promise<LocalLoadResult> {
    return this.enqueueLoad(() => this.performCascadeLoad(params));
  }

  private async performCascadeLoad(params: {
    model: ModelRegistryEntry;
    quant?: QuantType;
    preference: LocalEnginePreference;
    nCtx?: number;
    freeRamGb?: number;
    deviceTier?: DeviceTier;
    callbacks?: LocalLoadCallbacks;
  }): Promise<LocalLoadResult> {
    const {
      model,
      preference,
      nCtx = 4096,
      freeRamGb = 4.5,
      deviceTier = 'mid-range',
      callbacks,
    } = params;
    const quant = params.quant ?? model.defaultQuant;
    const fallbackTrail: string[] = [];
    const totalStart = performance.now();
    this.abortActiveGeneration();
    this.lastError = null;

    this.lastLoadedModel = model;
    this.lastLoadedQuant = quant;
    this.lastPreference = preference;
    this.lastNCtx = nCtx;
    this.lastFreeRamGb = freeRamGb;
    this.lastDeviceTier = deviceTier;

    const recordFallback = (msg: string) => {
      fallbackTrail.push(msg);
      callbacks?.onFallback?.(msg);
    };

    const isBonsai1Bit = quant === 'Q1_0_g128' || model.requiresPrismMlFork;

    // 1. WebGPU Stage (@mlc-ai/web-llm)
    const shouldTryWebGpu =
      !isBonsai1Bit &&
      (preference === 'Auto' || preference === 'WebGPU') &&
      Boolean(model.webllmModelId);

    if (shouldTryWebGpu && model.webllmModelId) {
      const gpuCheck = await checkWebGpuSupport({
        clearSessionBreaker: preference === 'WebGPU',
      });

      let webllmMod: typeof import('@mlc-ai/web-llm') | null = null;
      if (gpuCheck.supported) {
        callbacks?.onProgress?.(1, `Loading WebGPU runtime module...`, 'WebGPU');
        webllmMod = await import('@mlc-ai/web-llm');
      }

      const modelRecord = webllmMod?.prebuiltAppConfig.model_list.find(
        (m) => m.model_id === model.webllmModelId
      );

      const missingShaderF16 =
        Boolean(modelRecord?.required_features?.includes('shader-f16')) &&
        gpuCheck.hasShaderF16 === false;

      const exceedsAdapterBuffer =
        Boolean(modelRecord?.vram_required_MB) &&
        Boolean(gpuCheck.maxBufferSizeMb) &&
        (modelRecord?.vram_required_MB ?? 0) > (gpuCheck.maxBufferSizeMb as number);

      if (gpuCheck.supported && webllmMod && modelRecord && !missingShaderF16 && !exceedsAdapterBuffer) {
        const gpuProfile = resolveOptimizedContextConfig({
          requestedCtx: nCtx,
          freeRamGb,
          deviceTier,
          engine: 'WebGPU',
        });

        if (
          this.mlcEngine &&
          this.loadedMlcModelId === model.webllmModelId &&
          !this.webgpuDeviceLostReason &&
          this.activeEffectiveCtx === gpuProfile.effectiveCtx
        ) {
          this.activeEngine = 'WebGPU';
          this.activeModelLabel = model.name;
          return {
            engineUsed: 'WebGPU',
            startupMs: 0,
            modelLabel: model.name,
            fallbackTrail,
            effectiveCtx: gpuProfile.effectiveCtx,
          };
        }

        try {
          await this.unloadBrowserEngines();
          callbacks?.onProgress?.(
            2,
            `Booting WebGPU (${gpuProfile.effectiveCtx} ctx) for ${model.name}...`,
            'WebGPU'
          );
          const webgpuStart = performance.now();
          const engine = await webllmMod.CreateMLCEngine(
            model.webllmModelId,
            {
              logLevel: 'SILENT',
              initProgressCallback: (report: InitProgressReport) => {
                const pct = Math.max(1, Math.min(99, Math.round((report.progress || 0) * 100)));
                callbacks?.onProgress?.(pct, report.text || `Loading ${model.name}...`, 'WebGPU');
              },
            },
            { context_window_size: gpuProfile.effectiveCtx }
          );
          const startupMs = Math.round(performance.now() - webgpuStart);
          this.mlcEngine = engine;
          this.loadedMlcModelId = model.webllmModelId;
          this.activeEngine = 'WebGPU';
          this.activeLocalhost = null;
          this.activeModelLabel = model.name;
          this.activeEffectiveCtx = gpuProfile.effectiveCtx;
          callbacks?.onProgress?.(100, `WebGPU ready (${gpuProfile.effectiveCtx} ctx · ${startupMs} ms)`, 'WebGPU');
          return {
            engineUsed: 'WebGPU',
            startupMs,
            modelLabel: model.name,
            fallbackTrail,
            effectiveCtx: gpuProfile.effectiveCtx,
          };
        } catch (err) {
          const rawReason = err instanceof Error ? err.message : 'WebGPU load error';
          const deviceLost = isWebGpuDeviceError(err);
          const cleanReason = deviceLost
            ? `WebGPU GPU device lost / insufficient VRAM (${model.name} requires ~${Math.round(modelRecord.vram_required_MB ?? 900)} MB VRAM)`
            : rawReason;

          if (deviceLost) {
            this.webgpuDeviceLostReason = cleanReason;
          }
          await this.unloadBrowserEngines({ skipMlcUnload: deviceLost });
          this.activeEngine = 'None';

          if (preference === 'WebGPU') {
            throw new Error(`WebGPU failed: ${cleanReason}`);
          }
          recordFallback(`${cleanReason} -> falling back to CPU WASM`);
        }
      } else {
        const why = !gpuCheck.supported
          ? gpuCheck.reason || 'WebGPU unsupported'
          : missingShaderF16
            ? `Browser GPU missing shader-f16 required by ${model.name}`
            : exceedsAdapterBuffer
              ? `GPU maxBufferSize (${gpuCheck.maxBufferSizeMb} MB) too small for ${model.name}`
              : `No MLC WebGPU artifact for ${model.name}`;
        if (preference === 'WebGPU') {
          throw new Error(`WebGPU unavailable: ${why}`);
        }
        recordFallback(`${why} -> using CPU WASM`);
      }
    } else if (isBonsai1Bit && preference !== 'Localhost') {
      recordFallback('Q1_0_g128 Bonsai 1-bit requires PrismML llama.cpp kernels -> routing to Localhost');
    }

    // 2. WASM Stage (@wllama/wllama pure CPU GGUF with KV-cache memory optimization)
    const ggufUrl =
      model.ggufUrls?.[quant] ?? model.ggufUrls?.[model.defaultQuant] ?? model.externalUrl;
    const shouldTryWasm =
      !isBonsai1Bit &&
      quant !== 'b1.58' &&
      (preference === 'Auto' || preference === 'WASM') &&
      Boolean(ggufUrl);

    if (shouldTryWasm && ggufUrl) {
      const wasmProfile = resolveOptimizedContextConfig({
        requestedCtx: nCtx,
        freeRamGb,
        deviceTier,
        engine: 'WASM',
      });
      const wasmKey = `${model.id}:${quant}:${wasmProfile.effectiveCtx}`;

      if (this.wllamaEngine?.isModelLoaded() && this.loadedWllamaKey === wasmKey) {
        this.activeEngine = 'WASM';
        this.activeModelLabel = `${model.name} (${quant})`;
        this.activeEffectiveCtx = wasmProfile.effectiveCtx;
        return {
          engineUsed: 'WASM',
          startupMs: 0,
          modelLabel: this.activeModelLabel,
          fallbackTrail,
          effectiveCtx: wasmProfile.effectiveCtx,
        };
      }
      try {
        await this.unloadBrowserEngines({ skipMlcUnload: Boolean(this.webgpuDeviceLostReason) });
        callbacks?.onProgress?.(
          5,
          `Initializing CPU WASM (${wasmProfile.effectiveCtx} ctx, ${wasmProfile.cpuThreads}T, q8_0 KV)...`,
          'WASM'
        );
        const wasmStart = performance.now();
        const [{ Wllama }, { default: wllamaWasmUrl }] = await Promise.all([
          import('@wllama/wllama'),
          import('@wllama/wllama/esm/wasm/wllama.wasm?url'),
        ]);
        const wllama = new Wllama(
          { default: wllamaWasmUrl },
          { suppressNativeLog: true, allowOffline: true }
        );
        const loadOpts = (useCache: boolean) => ({
          n_ctx: wasmProfile.effectiveCtx,
          n_batch: wasmProfile.nBatch,
          n_ubatch: wasmProfile.nUbatch,
          n_threads: wasmProfile.cpuThreads,
          n_parallel: 1,
          kv_unified: true,
          cache_type_k: 'q8_0' as const,
          cache_type_v: 'q8_0' as const,
          ctx_shift: true,
          n_keep: 128,
          n_gpu_layers: 0,
          token_embd_on_gpu: false,
          no_kv_offload: true,
          useCache,
          progressCallback: ({ loaded, total }: { loaded: number; total: number }) => {
            const pct = total > 0 ? Math.max(5, Math.min(98, Math.round((loaded / total) * 100))) : 25;
            const mbLoaded = (loaded / 1024 / 1024).toFixed(0);
            const mbTotal = total > 0 ? (total / 1024 / 1024).toFixed(0) : '?';
            callbacks?.onProgress?.(
              pct,
              `Downloading GGUF ${quant}: ${mbLoaded}/${mbTotal} MB`,
              'WASM'
            );
          },
        });
        try {
          await wllama.loadModelFromUrl(ggufUrl, loadOpts(true));
        } catch (cacheErr) {
          const msg = cacheErr instanceof Error ? cacheErr.message : '';
          if (/cache|quota|storage|opfs|indexeddb/i.test(msg)) {
            callbacks?.onFallback?.('WebView storage quota hit — retrying GGUF stream without disk cache');
            try {
              await wllama.loadModelFromUrl(ggufUrl, loadOpts(false));
            } catch (retryErr) {
              try {
                await wllama.exit();
              } catch {
                // Ignore cleanup error
              }
              throw retryErr;
            }
          } else {
            try {
              await wllama.exit();
            } catch {
              // Ignore cleanup error
            }
            throw cacheErr;
          }
        }
        const startupMs = Math.round(performance.now() - wasmStart);
        this.wllamaEngine = wllama;
        this.loadedWllamaKey = wasmKey;
        this.activeEngine = 'WASM';
        this.activeLocalhost = null;
        this.activeModelLabel = `${model.name} (${quant})`;
        this.activeEffectiveCtx = wasmProfile.effectiveCtx;
        callbacks?.onProgress?.(
          100,
          `CPU WASM ready (${wasmProfile.effectiveCtx} ctx · ${wasmProfile.cpuThreads}T · ${startupMs} ms)`,
          'WASM'
        );
        return {
          engineUsed: 'WASM',
          startupMs,
          modelLabel: this.activeModelLabel,
          fallbackTrail,
          effectiveCtx: wasmProfile.effectiveCtx,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'WASM GGUF load error';
        if (preference === 'WASM') {
          throw new Error(`CPU WASM GGUF failed: ${reason}`);
        }
        recordFallback(`CPU WASM GGUF failed (${reason}) -> probing Localhost servers`);
      }
    }

    // 3. Localhost Server Stage (Ollama, LM Studio, llama.cpp, vLLM)
    callbacks?.onProgress?.(60, 'Probing Ollama, LM Studio, llama.cpp, and vLLM on localhost...', 'Ollama');
    const servers = await probeAllLocalhostServers();
    const onlineServers = servers.filter((s) => s.online);

    const preferredServer = isBonsai1Bit
      ? onlineServers.find((s) => s.id === 'llamacpp') ?? onlineServers[0]
      : onlineServers.find((s) => s.id === 'ollama') ??
        onlineServers.find((s) => s.id === 'lmstudio') ??
        onlineServers.find((s) => s.id === 'llamacpp') ??
        onlineServers.find((s) => s.id === 'vllm');

    if (!preferredServer) {
      const startupNote = isBonsai1Bit
        ? `Bonsai 8B (${quant}) requires the PrismML llama.cpp server running on http://localhost:8080/v1 (or enable Ollama/LM Studio).`
        : 'WebGPU & CPU WASM fallback failed and no localhost inference server was detected on ports 11434 (Ollama), 1234 (LM Studio), 8080 (llama.cpp), or 8000 (vLLM).';
      this.lastError = startupNote;
      throw new Error(startupNote);
    }

    await this.unloadBrowserEngines({ skipMlcUnload: Boolean(this.webgpuDeviceLostReason) });
    const startupMs = Math.round(performance.now() - totalStart);
    this.activeEngine = preferredServer.engineLabel;
    this.activeLocalhost = preferredServer;
    this.activeLocalhostModel = preferredServer.models[0] || model.filename;
    this.activeModelLabel = `${model.name} (${this.activeLocalhostModel})`;
    this.activeEffectiveCtx = nCtx;
    callbacks?.onProgress?.(
      100,
      `Connected to ${preferredServer.name} (${this.activeLocalhostModel})`,
      preferredServer.engineLabel
    );

    return {
      engineUsed: preferredServer.engineLabel,
      startupMs,
      modelLabel: this.activeModelLabel,
      fallbackTrail,
      localhostServer: preferredServer,
      effectiveCtx: nCtx,
    };
  }

  public async generateChat(params: {
    messages: LocalChatMessageInput[];
    temperature?: number;
    maxTokens?: number;
    onToken?: (accumulatedText: string) => void;
    callbacks?: LocalLoadCallbacks;
    signal?: AbortSignal;
  }): Promise<LocalInferenceResult> {
    const started = performance.now();
    const temperature = params.temperature ?? 0.6;
    const maxTokens = Math.min(params.maxTokens ?? 800, Math.floor(this.activeEffectiveCtx * 0.45));
    const maxPromptBudget = Math.max(384, this.activeEffectiveCtx - maxTokens - 64);

    this.abortActiveGeneration();
    const controller = new AbortController();
    this.activeAbortController = controller;
    const onExternalAbort = () => controller.abort();
    params.signal?.addEventListener('abort', onExternalAbort, { once: true });

    const { compacted: safeMessages, droppedTurns } = compactMessagesForContextBudget(
      params.messages,
      maxPromptBudget
    );

    try {
      if (this.activeEngine === 'WebGPU' && this.mlcEngine) {
        try {
          const stream = await this.mlcEngine.chat.completions.create({
            messages: safeMessages,
            temperature,
            max_tokens: maxTokens,
            stream: true,
            stream_options: { include_usage: true },
          });
          let accumulated = '';
          let tokensUsed = 0;
          for await (const chunk of stream) {
            if (controller.signal.aborted) break;
            const delta = chunk.choices?.[0]?.delta?.content;
            if (delta) {
              accumulated += delta;
              params.onToken?.(accumulated);
            }
            if (chunk.usage?.total_tokens) {
              tokensUsed = chunk.usage.total_tokens;
            }
          }
          if (controller.signal.aborted && !accumulated.trim()) {
            throw new Error('Generation stopped by user.');
          }
          return {
            replyText: controller.signal.aborted
              ? `${accumulated}\n\n[Generation stopped by user.]`
              : accumulated,
            engineUsed: 'WebGPU',
            modelLabel: this.activeModelLabel || this.loadedMlcModelId || 'WebGPU Model',
            tokensUsed: tokensUsed || Math.ceil(accumulated.length / 4),
            latencyMs: Math.round(performance.now() - started),
            compactedTurns: droppedTurns,
          };
        } catch (err) {
          if (!isWebGpuDeviceError(err)) {
            throw err;
          }
          const reason =
            'WebGPU GPU device lost during inference -> switched to low-burden CPU WASM';
          this.webgpuDeviceLostReason = reason;
          await this.unloadBrowserEngines({ skipMlcUnload: true });
          this.activeEngine = 'None';

          if (this.lastLoadedModel && this.lastPreference !== 'WebGPU' && !controller.signal.aborted) {
            params.callbacks?.onFallback?.(reason);
            await this.loadModelWithCascade({
              model: this.lastLoadedModel,
              quant: this.lastLoadedQuant,
              preference: 'WASM',
              nCtx: this.lastNCtx,
              freeRamGb: this.lastFreeRamGb,
              deviceTier: this.lastDeviceTier,
              callbacks: params.callbacks,
            });
            if (controller.signal.aborted || params.signal?.aborted) {
              throw new Error('Generation stopped by user.');
            }
            const retried = await this.generateChat({
              messages: params.messages,
              temperature,
              maxTokens,
              onToken: params.onToken,
              signal: params.signal,
            });
            return {
              ...retried,
              fallbackNotice: reason,
            };
          }
          throw new Error(reason);
        }
      }

      if (this.activeEngine === 'WASM' && this.wllamaEngine?.isModelLoaded()) {
        const runWasmStream = async (msgs: LocalChatMessageInput[]) => {
          const stream = await this.wllamaEngine!.createChatCompletion({
            messages: msgs,
            temperature,
            max_tokens: maxTokens,
            stream: true,
          });
          let accumulated = '';
          let tokensUsed = 0;
          let tokenStep = 0;
          for await (const chunk of stream) {
            if (controller.signal.aborted) break;
            const delta = chunk.choices?.[0]?.delta?.content;
            if (delta) {
              accumulated += delta;
              params.onToken?.(accumulated);
              tokenStep++;
              // Yield every 4 tokens so touch input & Stop stay responsive on mobile CPUs
              if (tokenStep % 4 === 0) {
                await new Promise((r) => setTimeout(r, 0));
              }
            }
            if (chunk.usage?.total_tokens) {
              tokensUsed = chunk.usage.total_tokens;
            }
          }
          return { accumulated, tokensUsed };
        };

        try {
          const { accumulated, tokensUsed } = await runWasmStream(safeMessages);
          if (controller.signal.aborted && !accumulated.trim()) {
            throw new Error('Generation stopped by user.');
          }
          return {
            replyText: controller.signal.aborted
              ? `${accumulated}\n\n[Generation stopped by user.]`
              : accumulated,
            engineUsed: 'WASM',
            modelLabel: this.activeModelLabel || 'CPU WASM GGUF',
            tokensUsed: tokensUsed || Math.ceil(accumulated.length / 4),
            latencyMs: Math.round(performance.now() - started),
            compactedTurns: droppedTurns,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (/kv_cache_full|context|oom/i.test(msg) && !controller.signal.aborted) {
            // Emergency retry with tighter 50% prompt compaction
            const { compacted: tightMsgs, droppedTurns: tightDropped } =
              compactMessagesForContextBudget(params.messages, Math.floor(maxPromptBudget * 0.5));
            const { accumulated, tokensUsed } = await runWasmStream(tightMsgs);
            if (controller.signal.aborted && !accumulated.trim()) {
              throw new Error('Generation stopped by user.');
            }
            return {
              replyText: controller.signal.aborted
                ? `${accumulated}\n\n[Generation stopped by user.]`
                : accumulated,
              engineUsed: 'WASM',
              modelLabel: this.activeModelLabel || 'CPU WASM GGUF',
              tokensUsed: tokensUsed || Math.ceil(accumulated.length / 4),
              latencyMs: Math.round(performance.now() - started),
              compactedTurns: tightDropped,
              fallbackNotice: 'Auto-compacted long context to avoid browser OOM.',
            };
          }

          if (!controller.signal.aborted) {
            await this.unloadBrowserEngines({ skipMlcUnload: true });
            this.activeEngine = 'None';
          }
          throw err instanceof Error
            ? err
            : new Error('CPU WASM inference failed. Try reloading the model or switching to Localhost.');
        }
      }

      if (this.activeLocalhost) {
        const targetModel =
          this.activeLocalhostModel || this.activeLocalhost.models[0] || 'local-model';

        if (this.activeLocalhost.source === 'browser') {
          const reqTimeout = setTimeout(() => controller.abort(), 90_000);
          let resp: Response;
          try {
            resp = await fetch(`${this.activeLocalhost.baseUrl}/chat/completions`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                model: targetModel,
                messages: safeMessages,
                temperature,
                max_tokens: maxTokens,
                stream: false,
              }),
            });
          } finally {
            clearTimeout(reqTimeout);
          }
          const raw = await resp.text();
          let data: {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { total_tokens?: number };
            error?: { message?: string };
          } = {};
          try {
            data = JSON.parse(raw) as typeof data;
          } catch {
            if (!resp.ok) {
              throw new Error(
                `Localhost ${this.activeLocalhost.name} returned HTTP ${resp.status}: ${raw.slice(0, 120)}`
              );
            }
          }
          if (!resp.ok) {
            throw new Error(
              data.error?.message ||
                `Localhost ${this.activeLocalhost.name} returned HTTP ${resp.status}`
            );
          }
          const rawChoice = data.choices?.[0]?.message?.content as unknown;
          const replyText =
            typeof rawChoice === 'string'
              ? rawChoice
              : Array.isArray(rawChoice)
                ? rawChoice
                    .map((p) => (typeof p === 'string' ? p : typeof (p as { text?: unknown })?.text === 'string' ? (p as { text: string }).text : ''))
                    .join('')
                : '';
          params.onToken?.(replyText);
          return {
            replyText,
            engineUsed: this.activeLocalhost.engineLabel,
            modelLabel: `${this.activeLocalhost.name} · ${targetModel}`,
            tokensUsed: data.usage?.total_tokens ?? Math.ceil(replyText.length / 4),
            latencyMs: Math.round(performance.now() - started),
            compactedTurns: droppedTurns,
          };
        }

        const resp = await apiFetch('/api/local/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            baseUrl: this.activeLocalhost.baseUrl,
            model: targetModel,
            messages: safeMessages,
            temperature,
            maxTokens,
          }),
        });
        const raw = await resp.text();
        let data: {
          replyText?: string;
          tokensUsed?: number;
          model?: string;
          error?: string;
        } = {};
        try {
          data = JSON.parse(raw) as typeof data;
        } catch {
          if (!resp.ok) {
            throw new Error(
              `Localhost ${this.activeLocalhost.name} returned HTTP ${resp.status}.`
            );
          }
        }
        if (!resp.ok) {
          throw new Error(data.error || `Localhost ${this.activeLocalhost.name} error.`);
        }
        const replyText = typeof data.replyText === 'string' ? data.replyText : '';
        params.onToken?.(replyText);
        return {
          replyText,
          engineUsed: this.activeLocalhost.engineLabel,
          modelLabel: `${this.activeLocalhost.name} · ${data.model || targetModel}`,
          tokensUsed: data.tokensUsed ?? Math.ceil(replyText.length / 4),
          latencyMs: Math.round(performance.now() - started),
          compactedTurns: droppedTurns,
        };
      }

      throw new Error('No local model loaded yet.');
    } finally {
      params.signal?.removeEventListener('abort', onExternalAbort);
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }
}

export const hybridLocalRuntime = new HybridLocalRuntime();
