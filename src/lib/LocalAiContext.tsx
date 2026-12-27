import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  AiRouterMode,
  ConnectorConfig,
  LocalEnginePreference,
  LocalEngineType,
  LocalhostServerTarget,
  ModelRegistryEntry,
  QuantType,
  WorkspaceSettings,
} from '../types/studio';
import {
  calculateModelMetrics,
  DEFAULT_LOCALHOST_TARGETS,
  resolveHardwareRecommendedModelId,
} from './studioLogic';
import {
  checkWebGpuSupport,
  computeSafeCpuThreadCount,
  hybridLocalRuntime,
  type LocalChatMessageInput,
  type LocalInferenceResult,
  probeAllLocalhostServers,
  resolveOptimizedContextConfig,
} from './localAiEngine';
import { apiFetch } from './standaloneWorkspace';

export type LocalRuntimeStatus =
  | 'idle'
  | 'probing'
  | 'loading'
  | 'ready'
  | 'inferring'
  | 'error';

export interface LocalAiContextValue {
  runtimeStatus: LocalRuntimeStatus;
  activeEngine: LocalEngineType;
  activeModel: ModelRegistryEntry;
  activeQuant: QuantType;
  enginePreference: LocalEnginePreference;
  webgpuAvailable: boolean | null;
  webgpuReason: string | null;
  wasmAvailable: boolean;
  localhostServers: LocalhostServerTarget[];
  loadProgressPct: number;
  loadStatusText: string;
  fallbackTrail: string[];
  lastStartupMs: number | null;
  lastError: string | null;
  loadedCustomFile: string | null;
  hardwareFallbackReason: string | null;
  quickSelectorOpen: boolean;
  setQuickSelectorOpen: (open: boolean) => void;
  reprobeEngines: (forceResetWebGpu?: boolean) => Promise<LocalhostServerTarget[]>;
  loadLocalModel: (
    modelId?: string,
    quant?: QuantType,
    preferenceOverride?: LocalEnginePreference
  ) => Promise<boolean>;
  loadCustomGgufFile: (file: File) => Promise<boolean>;
  ensureEngineReady: () => Promise<boolean>;
  stopGeneration: () => void;
  runLocalChat: (params: {
    messages: LocalChatMessageInput[];
    temperature?: number;
    maxTokens?: number;
    onToken?: (accumulatedText: string) => void;
    signal?: AbortSignal;
  }) => Promise<LocalInferenceResult>;
  generateLocalCampaignCopy: (params: {
    prompt: string;
    audience: string;
    tone: string;
    channel: string;
  }) => Promise<{
    subjectLines: string[];
    preheader: string;
    headline: string;
    bodyCopy: string;
    ctaLabel: string;
    visualPrompt: string;
    engineUsed: LocalEngineType;
    modelLabel: string;
    tokensUsed: number;
    latencyMs: number;
  }>;
  generateLocalAgentPlanContent: (params: {
    taskDescription: string;
    briefContext: string;
  }) => Promise<{
    content: string;
    engineUsed: LocalEngineType;
    modelLabel: string;
  }>;
  setRouterMode: (mode: AiRouterMode) => Promise<void>;
  setEnginePreference: (pref: LocalEnginePreference) => Promise<void>;
  switchComputeBackend: (pref: LocalEnginePreference) => Promise<void>;
  cpuThreadCap: number;
  activeContextWindow: number;
  kvOptimizationLabel: string;
  lastCompactedTurns: number;
  getDisplayRamGb: () => number;
  getEffectiveTopBadge: () => {
    modeLabel: 'Local' | 'Cloud';
    modelLabel: string;
    ramLabel: string;
    engineLabel: string;
  };
}

const LocalAiContext = createContext<LocalAiContextValue | null>(null);

interface LocalAiProviderProps {
  models: ModelRegistryEntry[];
  settings: WorkspaceSettings;
  connectors: ConnectorConfig[];
  onModelsUpdated: (models: ModelRegistryEntry[]) => void;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  onToast: (message: string) => void;
  children: React.ReactNode;
}

export const LocalAiProvider: React.FC<LocalAiProviderProps> = ({
  models,
  settings,
  connectors,
  onModelsUpdated,
  onUpdateSettings,
  onToast,
  children,
}) => {
  const [runtimeStatus, setRuntimeStatus] = useState<LocalRuntimeStatus>('idle');
  const [activeEngine, setActiveEngine] = useState<LocalEngineType>('None');
  const [activeQuant, setActiveQuant] = useState<QuantType>('Q4_K_M');
  const [webgpuAvailable, setWebgpuAvailable] = useState<boolean | null>(null);
  const [webgpuReason, setWebgpuReason] = useState<string | null>(null);
  const wasmAvailable = typeof WebAssembly === 'object';
  const [localhostServers, setLocalhostServers] = useState<LocalhostServerTarget[]>(
    DEFAULT_LOCALHOST_TARGETS.map((t) => ({ ...t, online: false, models: [] }))
  );
  const [loadProgressPct, setLoadProgressPct] = useState(0);
  const [loadStatusText, setLoadStatusText] = useState('Standby — ready for instant local load');
  const [fallbackTrail, setFallbackTrail] = useState<string[]>([]);
  const [lastStartupMs, setLastStartupMs] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [loadedCustomFile, setLoadedCustomFile] = useState<string | null>(null);
  const [hardwareFallbackReason, setHardwareFallbackReason] = useState<string | null>(null);
  const [quickSelectorOpen, setQuickSelectorOpen] = useState(false);
  const [lastCompactedTurns, setLastCompactedTurns] = useState(0);

  const modelsRef = useRef(models);
  modelsRef.current = models;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const activeModel =
    models.find((m) => m.id === settings.activeLocalModelId) ??
    models.find((m) => m.isActive) ??
    models[0];

  const enginePreference = settings.localEnginePreference ?? 'Auto';

  const lastErrorRef = useRef<string | null>(null);
  lastErrorRef.current = lastError;

  const reprobeEngines = useCallback(async (forceResetWebGpu: boolean = false) => {
    setRuntimeStatus((prev) => (prev === 'idle' ? 'probing' : prev));
    try {
      const gpu = await checkWebGpuSupport({ clearSessionBreaker: forceResetWebGpu });
      setWebgpuAvailable(gpu.supported);
      setWebgpuReason(gpu.reason ?? null);

      const servers = await probeAllLocalhostServers();
      setLocalhostServers(servers);
      return servers;
    } finally {
      setRuntimeStatus((prev) =>
        prev === 'probing' ? (hybridLocalRuntime.isReady() ? 'ready' : 'idle') : prev
      );
    }
  }, []);

  // Probe WebGPU + WASM + localhost servers once on startup
  useEffect(() => {
    void reprobeEngines();
  }, [reprobeEngines]);

  // Listen for Android native low-memory pressure signals from MainActivity.onTrimMemory
  useEffect(() => {
    const onMemoryWarning = () => {
      onToast('Low device memory detected — keeping compact context budget active.');
    };
    window.addEventListener('lokal:memory-warning', onMemoryWarning);
    return () => window.removeEventListener('lokal:memory-warning', onMemoryWarning);
  }, [onToast]);

  // Hardware-aware auto-fallback: if low-range OR < 2 GB free RAM, switch Qwen 3 0.5B -> SmolLM2 360M
  useEffect(() => {
    const rec = resolveHardwareRecommendedModelId(
      { deviceTier: settings.deviceTier, freeRamGb: settings.freeRamGb },
      activeModel?.id
    );
    if (rec.autoFallbackTriggered && rec.modelId !== activeModel?.id) {
      setHardwareFallbackReason(rec.reason ?? null);
      const nextModels = modelsRef.current.map((m) => ({
        ...m,
        isActive: m.id === rec.modelId,
      }));
      onModelsUpdated(nextModels);
      void onUpdateSettings({ activeLocalModelId: rec.modelId });
      void apiFetch('/api/models/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ models: nextModels }),
      });
      onToast(rec.reason || 'Low-RAM (< 2 GB) detected: switched to SmolLM2 360M.');
    } else if (settings.freeRamGb >= 2.0 && settings.deviceTier !== 'low-range') {
      setHardwareFallbackReason(null);
    }
  }, [settings.deviceTier, settings.freeRamGb, activeModel?.id, onModelsUpdated, onUpdateSettings, onToast]);

  const loadLocalModel = useCallback(
    async (
      modelId?: string,
      quantOverride?: QuantType,
      preferenceOverride?: LocalEnginePreference
    ): Promise<boolean> => {
      const targetList = modelsRef.current;
      const requestedId = modelId ?? activeModel?.id ?? 'qwen3-0.5b-instruct';
      const rec = resolveHardwareRecommendedModelId(settingsRef.current, requestedId);
      const finalModel =
        targetList.find((m) => m.id === (modelId ? requestedId : rec.modelId)) ??
        targetList[0];

      if (!finalModel) return false;
      if (rec.autoFallbackTriggered && !modelId) {
        setHardwareFallbackReason(rec.reason ?? null);
      }

      const quant = quantOverride ?? finalModel.defaultQuant;
      const pref = preferenceOverride ?? settingsRef.current.localEnginePreference ?? 'Auto';

      setLastError(null);
      setFallbackTrail([]);
      setLoadedCustomFile(null);
      setRuntimeStatus('loading');
      setLoadProgressPct(2);
      setLoadStatusText(`Preparing ${finalModel.name} (${quant})...`);

      try {
        const result = await hybridLocalRuntime.loadModelWithCascade({
          model: finalModel,
          quant,
          preference: pref,
          nCtx: settingsRef.current.contextWindow,
          freeRamGb: settingsRef.current.freeRamGb,
          deviceTier: settingsRef.current.deviceTier,
          callbacks: {
            onProgress: (pct, text, engine) => {
              setLoadProgressPct(pct);
              setLoadStatusText(text);
              setActiveEngine(engine);
            },
            onFallback: (msg) => {
              setFallbackTrail((prev) => [...prev, msg]);
            },
          },
        });

        setActiveEngine(result.engineUsed);
        setActiveQuant(quant);
        setLastStartupMs((prev) => result.startupMs || prev);
        setRuntimeStatus('ready');
        setLoadProgressPct(100);
        setLoadStatusText(`${finalModel.name} ready on ${result.engineUsed} (${result.effectiveCtx} ctx)`);

        const gpuLossReason = hybridLocalRuntime.getWebGpuLostReason();
        if (gpuLossReason) {
          setWebgpuAvailable(false);
          setWebgpuReason(gpuLossReason);
        }

        const nextModels = modelsRef.current.map((m) =>
          m.id === finalModel.id
            ? {
                ...m,
                isActive: true,
                isDownloaded: true,
                downloadState: 'Downloaded' as const,
                defaultQuant: quant,
                lastLoadMs: result.startupMs || m.lastLoadMs,
              }
            : { ...m, isActive: false }
        );
        onModelsUpdated(nextModels);
        await Promise.all([
          onUpdateSettings({
            activeLocalModelId: finalModel.id,
            localEnginePreference: pref,
          }),
          apiFetch('/api/models/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ models: nextModels }),
          }),
        ]);

        if (result.fallbackTrail.length > 0) {
          onToast(`${finalModel.name} loaded via ${result.engineUsed} fallback.`);
        } else {
          onToast(`${finalModel.name} ready on ${result.engineUsed}.`);
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to initialize local model.';
        setLastError(msg);
        lastErrorRef.current = msg;
        setRuntimeStatus('error');
        setActiveEngine('None');
        setLoadStatusText(msg);
        return false;
      }
    },
    [activeModel?.id, onModelsUpdated, onToast, onUpdateSettings]
  );

  const loadCustomGgufFile = useCallback(
    async (file: File): Promise<boolean> => {
      setLastError(null);
      setFallbackTrail([]);
      setRuntimeStatus('loading');
      setLoadProgressPct(10);
      setLoadStatusText(`Loading ${file.name} into WASM...`);
      try {
        const result = await hybridLocalRuntime.loadLocalGgufFile(
          file,
          settingsRef.current.contextWindow,
          {
            onProgress: (pct, text, engine) => {
              setLoadProgressPct(pct);
              setLoadStatusText(text);
              setActiveEngine(engine);
            },
          },
          {
            freeRamGb: settingsRef.current.freeRamGb,
            deviceTier: settingsRef.current.deviceTier,
          }
        );
        setActiveEngine('WASM');
        setLoadedCustomFile(file.name);
        setLastStartupMs(result.startupMs);
        setRuntimeStatus('ready');
        setLoadProgressPct(100);
        setLoadStatusText(`${file.name} loaded in WASM (${result.startupMs} ms)`);
        onToast(`Loaded custom GGUF ${file.name} into WASM engine.`);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load local GGUF file.';
        setLastError(msg);
        setRuntimeStatus('error');
        return false;
      }
    },
    [onToast]
  );

  const ensureEngineReady = useCallback(async (): Promise<boolean> => {
    if (hybridLocalRuntime.isReady()) {
      setActiveEngine(hybridLocalRuntime.getActiveEngine());
      setRuntimeStatus('ready');
      return true;
    }
    return await loadLocalModel(activeModel?.id);
  }, [activeModel?.id, loadLocalModel]);

  const stopGeneration = useCallback(() => {
    hybridLocalRuntime.abortActiveGeneration();
    setRuntimeStatus((prev) =>
      prev === 'inferring' ? (hybridLocalRuntime.isReady() ? 'ready' : 'idle') : prev
    );
    onToast('Generation stopped.');
  }, [onToast]);

  const runLocalChat = useCallback(
    async (params: {
      messages: LocalChatMessageInput[];
      temperature?: number;
      maxTokens?: number;
      onToken?: (accumulatedText: string) => void;
      signal?: AbortSignal;
    }): Promise<LocalInferenceResult> => {
      const ok = await ensureEngineReady();
      if (!ok) {
        throw new Error(
          lastErrorRef.current ||
            hybridLocalRuntime.getLastError() ||
            'Local AI engine could not be initialized. Check WebGPU, WASM, or localhost servers.'
        );
      }
      setRuntimeStatus('inferring');
      try {
        const res = await hybridLocalRuntime.generateChat({
          messages: params.messages,
          temperature: params.temperature ?? 0.6,
          maxTokens: params.maxTokens ?? settingsRef.current.outputLimit,
          onToken: params.onToken,
          signal: params.signal,
          callbacks: {
            onProgress: (pct, text, engine) => {
              setLoadProgressPct(pct);
              setLoadStatusText(text);
              setActiveEngine(engine);
            },
            onFallback: (msg) => {
              setFallbackTrail((prev) => [...prev, msg]);
            },
          },
        });
        const gpuLossReason = hybridLocalRuntime.getWebGpuLostReason();
        if (gpuLossReason) {
          setWebgpuAvailable(false);
          setWebgpuReason(gpuLossReason);
        }
        setActiveEngine(res.engineUsed);
        setRuntimeStatus('ready');
        if (typeof res.compactedTurns === 'number') {
          setLastCompactedTurns(res.compactedTurns);
        }
        if (res.fallbackNotice) {
          onToast(res.fallbackNotice);
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Local inference failed.';
        const isUserAbort =
          (err instanceof Error && err.name === 'AbortError') ||
          /generation stopped by user|aborted/i.test(msg);
        if (isUserAbort) {
          setRuntimeStatus(hybridLocalRuntime.isReady() ? 'ready' : 'idle');
          throw err;
        }
        const gpuLossReason = hybridLocalRuntime.getWebGpuLostReason();
        if (gpuLossReason) {
          setWebgpuAvailable(false);
          setWebgpuReason(gpuLossReason);
          setActiveEngine('None');
        }
        setRuntimeStatus('error');
        setLastError(msg);
        lastErrorRef.current = msg;
        throw err;
      }
    },
    [ensureEngineReady, onToast]
  );

  const generateLocalCampaignCopy = useCallback(
    async (params: {
      prompt: string;
      audience: string;
      tone: string;
      channel: string;
    }) => {
      const systemPrompt = [
        'You are an expert B2B/B2C email campaign copywriter.',
        'Return ONLY valid JSON with keys: subjectLines (array of 3 crisp subject line strings), preheader (string), headline (string), bodyCopy (string with 2-3 clear paragraphs), ctaLabel (string), visualPrompt (string).',
        'Do not wrap output in markdown fences or add extra commentary.',
      ].join(' ');

      const userPrompt = `Brief: ${params.prompt}\nAudience: ${params.audience}\nTone: ${params.tone}\nChannel: ${params.channel}`;
      const res = await runLocalChat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.65,
        maxTokens: 900,
      });

      const raw = res.replyText.trim();
      const cleaned = raw
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();

      let parsed: Partial<{
        subjectLines: string[];
        preheader: string;
        headline: string;
        bodyCopy: string;
        ctaLabel: string;
        visualPrompt: string;
      }> = {};

      try {
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        const rawParsed: unknown = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
        if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)) {
          parsed = rawParsed as typeof parsed;
        } else {
          throw new Error('Non-object JSON response');
        }
      } catch {
        // Fallback structured parse when lightweight local model outputs plain copy
        const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
        parsed = {
          subjectLines: [
            lines[0]?.replace(/^#+\s*/, '').slice(0, 72) || `Launch: ${params.prompt.slice(0, 48)}`,
            `Early access: ${params.channel}`,
            `Built for ${params.audience || 'your team'}`,
          ],
          preheader: lines[1]?.slice(0, 110) || `Designed with ${params.tone} precision.`,
          headline: lines[0]?.replace(/^#+\s*/, '').slice(0, 90) || 'Introducing Our New Release',
          bodyCopy: raw,
          ctaLabel: 'Explore Release',
          visualPrompt: `Minimalist dark editorial product photography for: ${params.prompt}`,
        };
      }

      return {
        subjectLines:
          Array.isArray(parsed.subjectLines) && parsed.subjectLines.length > 0
            ? parsed.subjectLines.slice(0, 3)
            : [`Introducing ${params.prompt.slice(0, 40)}`],
        preheader: parsed.preheader || 'Fresh release crafted for clarity and speed.',
        headline: parsed.headline || 'Introducing the New Standard',
        bodyCopy: parsed.bodyCopy || raw,
        ctaLabel: parsed.ctaLabel || 'Get Started',
        visualPrompt:
          parsed.visualPrompt || `Studio editorial photograph representing: ${params.prompt}`,
        engineUsed: res.engineUsed,
        modelLabel: res.modelLabel,
        tokensUsed: res.tokensUsed,
        latencyMs: res.latencyMs,
      };
    },
    [runLocalChat]
  );

  const generateLocalAgentPlanContent = useCallback(
    async (params: { taskDescription: string; briefContext: string }) => {
      const res = await runLocalChat({
        messages: [
          {
            role: 'system',
            content:
              'You are a structured autonomous workspace planner. Produce a concise Markdown checklist file grounded strictly in the provided task and brief context.',
          },
          {
            role: 'user',
            content: `Task: ${params.taskDescription}\n\nBrief Context:\n${params.briefContext || 'No brief attached.'}`,
          },
        ],
        temperature: 0.4,
        maxTokens: 600,
      });

      return {
        content: res.replyText.trim(),
        engineUsed: res.engineUsed,
        modelLabel: res.modelLabel,
      };
    },
    [runLocalChat]
  );

  const setRouterMode = useCallback(
    async (mode: AiRouterMode) => {
      await onUpdateSettings({ defaultAiMode: mode });
      onToast(`AI Router switched to ${mode} mode.`);
    },
    [onUpdateSettings, onToast]
  );

  const setEnginePreference = useCallback(
    async (pref: LocalEnginePreference) => {
      await onUpdateSettings({ localEnginePreference: pref });
      onToast(`Local engine cascade preference set to ${pref}.`);
    },
    [onUpdateSettings, onToast]
  );

  const switchComputeBackend = useCallback(
    async (pref: LocalEnginePreference) => {
      await onUpdateSettings({ localEnginePreference: pref });
      if (pref === 'WebGPU') {
        const gpu = await checkWebGpuSupport({ clearSessionBreaker: true });
        setWebgpuAvailable(gpu.supported);
        setWebgpuReason(gpu.reason ?? null);
        if (!gpu.supported) {
          onToast(`GPU (WebGPU) unavailable: ${gpu.reason || 'unsupported'} — use CPU (WASM) or Auto.`);
          return;
        }
      }

      const targetMatchesActive =
        (pref === 'WebGPU' && activeEngine === 'WebGPU') ||
        (pref === 'WASM' && activeEngine === 'WASM');

      if (hybridLocalRuntime.isReady() && !targetMatchesActive && activeModel) {
        onToast(`Switching active model to ${pref === 'WebGPU' ? 'GPU (WebGPU)' : pref === 'WASM' ? 'CPU (WASM)' : pref}...`);
        await loadLocalModel(activeModel.id, activeQuant, pref);
        return;
      }

      const label =
        pref === 'WebGPU'
          ? 'GPU (WebGPU)'
          : pref === 'WASM'
            ? 'CPU (WASM · Low-Burden + 8x KV Memory Guard)'
            : pref === 'Localhost'
              ? 'Localhost Server'
              : 'Auto Smart Cascade';
      onToast(`Compute backend set to ${label}.`);
    },
    [activeEngine, activeModel, activeQuant, loadLocalModel, onToast, onUpdateSettings]
  );

  const cpuThreadCap = computeSafeCpuThreadCount();
  const effectiveEngineMode: 'WebGPU' | 'WASM' =
    activeEngine === 'WebGPU' || (activeEngine === 'None' && enginePreference === 'WebGPU' && Boolean(webgpuAvailable))
      ? 'WebGPU'
      : 'WASM';
  const optimizedProfile = resolveOptimizedContextConfig({
    requestedCtx: settings.contextWindow,
    freeRamGb: settings.freeRamGb,
    deviceTier: settings.deviceTier,
    engine: effectiveEngineMode,
  });
  const activeContextWindow =
    activeEngine !== 'None' ? hybridLocalRuntime.getActiveEffectiveCtx() : optimizedProfile.effectiveCtx;
  const kvOptimizationLabel = optimizedProfile.kvLabel;

  const getDisplayRamGb = useCallback(() => {
    if (!activeModel) return 0.95;
    return calculateModelMetrics(activeModel.paramsBillion, activeQuant).totalRamGb;
  }, [activeModel, activeQuant]);

  const getEffectiveTopBadge = useCallback(() => {
    const isLocalMode =
      settings.defaultAiMode === 'Local' ||
      (settings.defaultAiMode === 'Auto' &&
        (activeEngine !== 'None' || !connectors.some((c) => c.isDefault)));

    if (isLocalMode) {
      const shortName = loadedCustomFile
        ? loadedCustomFile.replace(/\.gguf$/i, '').slice(0, 16)
        : (activeModel?.name ?? 'Qwen 3 0.5B')
            .replace(' Instruct', '')
            .replace(' 1-Bit', '');
      const ramGb = getDisplayRamGb();
      const engineName =
        activeEngine !== 'None'
          ? activeEngine
          : webgpuAvailable
            ? 'WebGPU (Standby)'
            : localhostServers.find((s) => s.online)?.engineLabel ?? 'WASM (Standby)';
      return {
        modeLabel: 'Local' as const,
        modelLabel: shortName,
        ramLabel: `${ramGb} GB`,
        engineLabel: engineName,
      };
    }

    const defaultConn = connectors.find((c) => c.isDefault);
    if (defaultConn) {
      return {
        modeLabel: 'Cloud' as const,
        modelLabel: defaultConn.modelName.slice(0, 18),
        ramLabel: '0.0 GB',
        engineLabel: defaultConn.name.slice(0, 14),
      };
    }

    return {
      modeLabel: 'Cloud' as const,
      modelLabel: 'Gemini 4 Hydrogen',
      ramLabel: '0.0 GB',
      engineLabel: 'Cloud API',
    };
  }, [
    settings.defaultAiMode,
    activeEngine,
    connectors,
    loadedCustomFile,
    activeModel?.name,
    getDisplayRamGb,
    webgpuAvailable,
    localhostServers,
  ]);

  return (
    <LocalAiContext.Provider
      value={{
        runtimeStatus,
        activeEngine,
        activeModel,
        activeQuant,
        enginePreference,
        webgpuAvailable,
        webgpuReason,
        wasmAvailable,
        localhostServers,
        loadProgressPct,
        loadStatusText,
        fallbackTrail,
        lastStartupMs,
        lastError,
        loadedCustomFile,
        hardwareFallbackReason,
        quickSelectorOpen,
        setQuickSelectorOpen,
        reprobeEngines,
        loadLocalModel,
        loadCustomGgufFile,
        ensureEngineReady,
        stopGeneration,
        runLocalChat,
        generateLocalCampaignCopy,
        generateLocalAgentPlanContent,
        setRouterMode,
        setEnginePreference,
        switchComputeBackend,
        cpuThreadCap,
        activeContextWindow,
        kvOptimizationLabel,
        lastCompactedTurns,
        getDisplayRamGb,
        getEffectiveTopBadge,
      }}
    >
      {children}
    </LocalAiContext.Provider>
  );
};

export function useLocalAi(): LocalAiContextValue {
  const ctx = useContext(LocalAiContext);
  if (!ctx) {
    throw new Error('useLocalAi must be used within a LocalAiProvider');
  }
  return ctx;
}
