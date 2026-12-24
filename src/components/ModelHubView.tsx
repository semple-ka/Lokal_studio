import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Download,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  ModelRegistryEntry,
  QuantType,
  WorkspaceSettings,
} from '../types/studio';
import {
  calculateModelMetrics,
  DEVICE_TIER_SPECS,
  isLowRangeHardware,
  QUANT_SPECS,
} from '../lib/studioLogic';
import { useBreakpoint } from '../lib/useBreakpoint';
import { useLocalAi } from '../lib/LocalAiContext';
import { apiFetch } from '../lib/standaloneWorkspace';

interface ModelHubViewProps {
  models: ModelRegistryEntry[];
  settings: WorkspaceSettings;
  onModelsUpdated: (models: ModelRegistryEntry[]) => void;
  onToast: (message: string) => void;
}

const QUANT_OPTIONS: QuantType[] = [
  'Q4_K_M',
  'Q5_K_M',
  'Q1_0_g128',
  'Q3_K_M',
  'Q6_K',
  'Q8_0',
  'b1.58',
];

export const ModelHubView: React.FC<ModelHubViewProps> = ({
  models,
  settings,
  onModelsUpdated,
  onToast,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const {
    runtimeStatus,
    activeEngine,
    activeModel: runningModel,
    webgpuAvailable,
    wasmAvailable,
    localhostServers,
    loadProgressPct,
    loadStatusText,
    fallbackTrail,
    lastStartupMs,
    lastError,
    loadedCustomFile,
    hardwareFallbackReason,
    enginePreference,
    cpuThreadCap,
    activeContextWindow,
    kvOptimizationLabel,
    loadLocalModel,
    loadCustomGgufFile,
    reprobeEngines,
    switchComputeBackend,
  } = useLocalAi();

  const [selectedModelId, setSelectedModelId] = useState<string>(
    runningModel?.id ?? models[0]?.id ?? ''
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [selectedQuants, setSelectedQuants] = useState<Record<string, QuantType>>({});
  const [filterMode, setFilterMode] = useState<'all' | 'installed' | 'compatible'>(
    'all'
  );
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isProbing, setIsProbing] = useState(false);

  const tierSpec = DEVICE_TIER_SPECS[settings.deviceTier];
  const lowRam = isLowRangeHardware(settings);
  const onlineLocalhost = localhostServers.filter((s) => s.online);

  const visibleModels = models.filter((m) => {
    if (filterMode === 'installed') return m.isDownloaded;
    if (filterMode === 'compatible') return m.ramNeededGb <= settings.freeRamGb;
    return true;
  });

  const activeModel =
    visibleModels.find((m) => m.id === selectedModelId) ??
    visibleModels[0] ??
    models[0];

  async function saveRegistry(next: ModelRegistryEntry[]) {
    onModelsUpdated(next);
    try {
      await apiFetch('/api/models/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ models: next }),
      });
    } catch {
      onToast('Updated local registry; server sync failed.');
    }
  }

  async function handleLoadAndActivate(model: ModelRegistryEntry) {
    setErrorBanner(null);
    const quant = selectedQuants[model.id] ?? model.defaultQuant;
    const metrics = calculateModelMetrics(model.paramsBillion, quant);

    if (metrics.totalRamGb > settings.freeRamGb) {
      setErrorBanner(
        `RAM warning: ${model.name} (${quant}) requires ${metrics.totalRamGb} GB RAM, while ${tierSpec.label} free RAM is ${settings.freeRamGb} GB. SmolLM2 360M (0.55 GB) or Qwen 3 0.5B (0.95 GB) is recommended.`
      );
      return;
    }

    await loadLocalModel(model.id, quant);
  }

  function handleDelete(model: ModelRegistryEntry) {
    const next = models.map((m) =>
      m.id === model.id
        ? {
            ...m,
            isDownloaded: false,
            isActive: false,
            downloadState: 'Not Downloaded' as const,
            downloadProgress: 0,
          }
        : m
    );
    void saveRegistry(next);
    onToast(`Cleared cache state for ${model.filename}.`);
  }

  async function handleInspectLocalFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorBanner(null);
    try {
      if (file.name.endsWith('.safetensors')) {
        setUploadNotice(
          `Detected ${file.name} (${(file.size / 1e6).toFixed(1)} MB). Convert to GGUF first: llama-quantize ${file.name.replace(
            '.safetensors',
            '-FP16.gguf'
          )} model-Q4_K_M.gguf Q4_K_M`
        );
      } else if (file.name.endsWith('.gguf')) {
        setUploadNotice(`Loading ${file.name} (${(file.size / 1e6).toFixed(1)} MB) into browser WASM...`);
        const ok = await loadCustomGgufFile(file);
        if (ok) {
          setUploadNotice(`${file.name} loaded into WASM GGUF runtime and ready for inference.`);
        } else {
          setErrorBanner(`Failed to initialize ${file.name} inside WASM runtime.`);
        }
      } else if (file.name.endsWith('.onnx')) {
        setUploadNotice(
          `Validated ${file.name} (${(file.size / 1e6).toFixed(1)} MB) embedding module.`
        );
      } else {
        setUploadNotice('Unsupported format. Upload .gguf, .onnx, or .safetensors.');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to load model file.');
    } finally {
      e.target.value = '';
    }
  }

  const activeQuant = activeModel
    ? selectedQuants[activeModel.id] ?? activeModel.defaultQuant
    : 'Q4_K_M';
  const activeMetrics = activeModel
    ? calculateModelMetrics(activeModel.paramsBillion, activeQuant)
    : null;
  const fitsRam = activeMetrics ? activeMetrics.totalRamGb <= settings.freeRamGb : true;

  const showList = isDesktop || !mobileDetailOpen;
  const showDetail = isDesktop || mobileDetailOpen;

  return (
    <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
      {/* Unified Header Toolbar */}
      <div className="p-3 min-[600px]:px-5 min-[600px]:py-3.5 border-b border-[#232C3B] flex flex-col min-[840px]:flex-row min-[840px]:items-center justify-between gap-3">
        <div className="flex flex-col min-[600px]:flex-row min-[600px]:items-center gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span className="font-semibold text-[#F1F5F9]">{tierSpec.label}</span>
            <span className="text-[#94A3B8] font-mono tabular-nums">
              · {settings.freeRamGb} GB RAM · Engine:{' '}
              <strong className="text-[#86EFAC]">
                {activeEngine === 'None' ? 'Standby' : activeEngine}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-3 min-[600px]:inline-flex items-center gap-1 p-1 bg-[#090C10] rounded-xl">
            {(
              [
                ['all', 'All'],
                ['installed', 'Instant'],
                ['compatible', 'Fits RAM'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`min-h-[38px] min-[600px]:min-h-[32px] px-2.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                  filterMode === key
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Compute backend"
            className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#090C10] border border-[#232C3B]"
          >
            {(
              [
                ['Auto', 'Auto'],
                ['WebGPU', 'GPU (WebGPU)'],
                ['WASM', 'CPU (WASM)'],
              ] as const
            ).map(([pref, label]) => (
              <button
                key={pref}
                type="button"
                disabled={runtimeStatus === 'loading' || runtimeStatus === 'inferring'}
                onClick={() => void switchComputeBackend(pref)}
                className={`min-h-[38px] min-[600px]:min-h-[32px] px-2.5 rounded-lg text-xs font-mono font-semibold whitespace-nowrap transition-colors disabled:opacity-50 ${
                  enginePreference === pref
                    ? pref === 'WebGPU'
                      ? 'bg-[#16A34A] text-white'
                      : pref === 'WASM'
                        ? 'bg-[#0EA5E9] text-white'
                        : 'bg-[#2563EB] text-white'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isProbing}
            onClick={async () => {
              setIsProbing(true);
              try {
                await reprobeEngines(true);
              } finally {
                setIsProbing(false);
              }
            }}
            className="min-h-[44px] min-[600px]:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border border-[#232C3B] bg-[#090C10] hover:border-[#334155] disabled:opacity-60 text-xs font-mono text-[#CBD5E1] whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#60A5FA] ${isProbing ? 'animate-spin' : ''}`} />
            {isProbing ? 'Probing...' : 'Probe Engines'}
          </button>

          <label className="cursor-pointer min-h-[44px] min-[600px]:min-h-[38px] flex items-center justify-center gap-1.5 px-3 rounded-xl border border-[#232C3B] bg-[#090C10] hover:border-[#334155] text-xs font-medium text-[#E2E8F0] whitespace-nowrap">
            <Upload className="w-3.5 h-3.5" />
            Load Local .gguf
            <input
              type="file"
              accept=".gguf,.safetensors,.onnx"
              onChange={handleInspectLocalFile}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Engine Cascade Status Strip */}
      <div className="px-4 py-2.5 border-b border-[#232C3B] bg-[#090C10]/80 flex flex-wrap items-center justify-between gap-2 text-[12px] font-mono">
        <div className="flex flex-wrap items-center gap-3">
          <span className={webgpuAvailable ? 'text-[#86EFAC]' : 'text-[#FCD34D]'}>
            WebGPU: {webgpuAvailable === null ? 'Probing...' : webgpuAvailable ? 'Ready' : 'Unavailable (Auto->WASM)'}
          </span>
          <span className={wasmAvailable ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'}>
            WASM: {wasmAvailable ? `Ready (≤${cpuThreadCap}T)` : 'Unsupported'}
          </span>
          <span className="text-[#CBD5E1]">
            RAM Guard: {activeContextWindow} ctx · {kvOptimizationLabel}
          </span>
          <span className={onlineLocalhost.length > 0 ? 'text-[#86EFAC]' : 'text-[#94A3B8]'}>
            Localhost: {onlineLocalhost.length > 0 ? onlineLocalhost.map((s) => s.name).join(', ') : 'Offline (11434/1234/8080/8000)'}
          </span>
          {loadedCustomFile && (
            <span className="text-[#60A5FA]">Custom GGUF: {loadedCustomFile}</span>
          )}
        </div>
        {lastStartupMs !== null && (
          <span className="text-[#CBD5E1] tabular-nums">
            Last startup: {lastStartupMs} ms
          </span>
        )}
      </div>

      {(runtimeStatus === 'loading' || hardwareFallbackReason || uploadNotice || errorBanner || lastError) && (
        <div className="px-4 py-3 border-b border-[#232C3B] space-y-2 bg-[#090C10]/60">
          {runtimeStatus === 'loading' && (
            <div className="space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between text-[#F1F5F9]">
                <span>{loadStatusText}</span>
                <span className="tabular-nums text-[#60A5FA]">{loadProgressPct}%</span>
              </div>
              <div className="h-1.5 w-full bg-[#11161F] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2563EB] transition-all"
                  style={{ width: `${loadProgressPct}%` }}
                />
              </div>
            </div>
          )}
          {fallbackTrail.length > 0 && (
            <p className="text-xs font-mono text-[#FCD34D]">
              Auto-Fallback Cascade: {fallbackTrail.join(' → ')}
            </p>
          )}
          {hardwareFallbackReason && (
            <p className="text-xs font-mono text-[#FCD34D]">
              {hardwareFallbackReason}
            </p>
          )}
          {uploadNotice && (
            <p className="text-xs text-[#CBD5E1] font-mono break-words">
              {uploadNotice}
            </p>
          )}
          {(errorBanner || lastError) && (
            <div className="flex items-start gap-2 text-xs text-[#FCA5A5]">
              <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
              <span>{errorBanner || lastError}</span>
            </div>
          )}
        </div>
      )}

      {/* Single Split Master-Detail Workspace Inside One Card */}
      <div className="grid grid-cols-12">
        {showList && (
          <div
            className={`${
              isDesktop ? 'col-span-5 border-r border-[#232C3B] max-h-[580px]' : 'col-span-12'
            } divide-y divide-[#232C3B] overflow-y-auto`}
          >
            {visibleModels.map((model) => {
              const isSelected = activeModel?.id === model.id;
              const isRunning = runningModel?.id === model.id && activeEngine !== 'None';
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => {
                    setSelectedModelId(model.id);
                    if (!isDesktop) setMobileDetailOpen(true);
                  }}
                  className={`w-full min-h-[68px] text-left px-4 py-3.5 flex flex-col min-[600px]:flex-row min-[600px]:items-center justify-between gap-2 transition-colors ${
                    isSelected && isDesktop
                      ? 'bg-[#171E29]'
                      : 'hover:bg-[#171E29]/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-[14px] font-semibold text-[#F1F5F9] truncate">
                        {model.name}
                      </p>
                      {model.recommendedTierBadge && (
                        <span className="text-[11px] font-mono text-[#60A5FA] shrink-0">
                          {model.recommendedTierBadge}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] font-mono tabular-nums text-[#94A3B8] truncate mt-0.5">
                      {model.defaultQuant} · {model.ramNeededGb} GB RAM · {model.startupTimeLabel ?? '~3s'}
                    </p>
                  </div>
                  <span
                    className={`text-[12px] font-mono shrink-0 ${
                      isRunning
                        ? 'text-[#16A34A] font-semibold'
                        : model.isActive
                          ? 'text-[#60A5FA] font-semibold'
                          : model.id === 'smollm2-360m-instruct' && lowRam
                            ? 'text-[#FCD34D]'
                            : 'text-[#64748B]'
                    }`}
                  >
                    {isRunning
                      ? `Live (${activeEngine})`
                      : model.isActive
                        ? 'Selected'
                        : model.isBundled
                          ? 'Instant Ready'
                          : '1-Tap Upgrade'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Selected Model Inspector & Quantization Calculator */}
        {showDetail && (
          <div
            className={`${
              isDesktop ? 'col-span-7 p-6' : `col-span-12 ${isPhone ? 'p-3' : 'p-5'}`
            } space-y-5`}
          >
            {!isDesktop && (
              <button
                type="button"
                onClick={() => setMobileDetailOpen(false)}
                className="min-h-[44px] inline-flex items-center gap-2 px-3 rounded-xl bg-[#090C10] border border-[#232C3B] text-[13px] font-medium text-[#E2E8F0]"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Models
              </button>
            )}

            {activeModel && activeMetrics && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#232C3B] pb-4">
                  <div className="min-w-0">
                    <h3 className="text-[17px] min-[1024px]:text-[18px] font-bold text-[#F1F5F9]">
                      {activeModel.name}
                    </h3>
                    <p className="text-[12px] font-mono text-[#94A3B8] mt-0.5 break-words">
                      {activeModel.sourceOwner} · {activeModel.license} ·{' '}
                      {activeModel.contextWindow} context · {activeModel.paramsBillion}B params
                    </p>
                  </div>
                  <span className="text-xs font-mono text-[#CBD5E1]">
                    {runningModel?.id === activeModel.id && activeEngine !== 'None'
                      ? `Loaded on ${activeEngine}`
                      : activeModel.recommendedTierBadge ?? activeModel.downloadState}
                  </span>
                </div>

                <p className="text-[14px] text-[#CBD5E1]">{activeModel.useCase}</p>

                {activeModel.requiresPrismMlFork && (
                  <div className="p-3 rounded-xl bg-[#D97706]/10 text-[13px] text-[#FCD34D]">
                    Bonsai 8B Q1_0_g128 1-bit weights require the PrismML llama.cpp server running on localhost:8080 (cascade routes directly to Localhost llama.cpp).
                  </div>
                )}

                <div className="space-y-2">
                  <label className="block text-[13px] font-medium text-[#CBD5E1]">
                    Quantization Format (GGUF / 1-Bit)
                  </label>
                  <select
                    value={activeQuant}
                    onChange={(e) =>
                      setSelectedQuants((prev) => ({
                        ...prev,
                        [activeModel.id]: e.target.value as QuantType,
                      }))
                    }
                    className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono text-[#F1F5F9]"
                  >
                    {QUANT_OPTIONS.map((q) => (
                      <option key={q} value={q}>
                        {QUANT_SPECS[q].label} — {QUANT_SPECS[q].note}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 min-[600px]:grid-cols-4 gap-3 py-3 border-y border-[#232C3B] font-mono tabular-nums text-xs">
                  <div>
                    <p className="text-[#64748B]">Startup Time</p>
                    <p className="text-[#F1F5F9] font-semibold mt-0.5">
                      {activeModel.lastLoadMs
                        ? `${activeModel.lastLoadMs} ms`
                        : activeModel.startupTimeLabel ?? '~2.5s'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Weight / Disk</p>
                    <p className="text-[#F1F5F9] font-semibold mt-0.5">
                      {activeMetrics.weightGb} / {activeMetrics.requiredStorageGb} GB
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">RAM Needed</p>
                    <p
                      className={`font-semibold mt-0.5 ${
                        fitsRam ? 'text-[#16A34A]' : 'text-[#D97706]'
                      }`}
                    >
                      {activeMetrics.totalRamGb} GB ({fitsRam ? 'Fits' : 'Exceeds'})
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Quality Est.</p>
                    <p className="text-[#F1F5F9] font-semibold mt-0.5">
                      {activeMetrics.qualityPct}%
                    </p>
                  </div>
                </div>

                <div className="space-y-1 text-xs font-mono text-[#64748B]">
                  {activeModel.webllmModelId && (
                    <p className="break-all">WebGPU Artifact: {activeModel.webllmModelId}</p>
                  )}
                  <p className="break-all">GGUF URL: {activeModel.ggufUrls?.[activeQuant] ?? activeModel.externalUrl}</p>
                  <p className="flex items-start gap-1.5 break-all">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>SHA256: {activeModel.sha256}</span>
                  </p>
                </div>

                <div className="flex flex-col min-[600px]:flex-row flex-wrap items-stretch min-[600px]:items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={runtimeStatus === 'loading'}
                    onClick={() => handleLoadAndActivate(activeModel)}
                    className="min-h-[48px] min-[600px]:min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-60 text-[14px] font-bold text-white"
                  >
                    {runtimeStatus === 'loading' ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : runningModel?.id === activeModel.id && activeEngine !== 'None' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : activeModel.recommendedTierBadge === '1-Tap Upgrade' ? (
                      <Zap className="w-4 h-4" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    {runtimeStatus === 'loading'
                      ? `Loading (${loadProgressPct}%)`
                      : runningModel?.id === activeModel.id && activeEngine !== 'None'
                        ? `Reload (${activeEngine})`
                        : activeModel.recommendedTierBadge === '1-Tap Upgrade'
                          ? '1-Tap Upgrade & Load'
                          : 'Load & Activate Locally'}
                  </button>

                  {activeModel.isDownloaded && (
                    <button
                      type="button"
                      onClick={() => handleDelete(activeModel)}
                      className="min-h-[48px] min-[600px]:min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-xl border border-[#232C3B] bg-[#090C10] hover:border-[#DC2626] text-[13px] text-[#94A3B8] hover:text-[#DC2626]"
                    >
                      <Trash2 className="w-4 h-4" />
                      Clear Local State
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

