import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDriveUpload,
  RefreshCw,
  Server,
  X,
  Zap,
} from 'lucide-react';
import type {
  AiRouterMode,
  ConnectorConfig,
  LocalEnginePreference,
  ModelRegistryEntry,
  QuantType,
  WorkspaceSettings,
} from '../types/studio';
import { useLocalAi } from '../lib/LocalAiContext';
import { calculateModelMetrics, isLowRangeHardware } from '../lib/studioLogic';

interface QuickModelSelectorModalProps {
  open: boolean;
  onClose: () => void;
  models: ModelRegistryEntry[];
  settings: WorkspaceSettings;
  connectors: ConnectorConfig[];
  onOpenModelHub: () => void;
}

const FEATURED_MODEL_IDS = [
  'qwen3-0.5b-instruct',
  'smollm2-360m-instruct',
  'llama-3.2-1b-instruct',
  'bonsai-8b-1bit',
];

const SELECTABLE_QUANTS: QuantType[] = ['Q4_K_M', 'Q5_K_M', 'Q1_0_g128'];

export const QuickModelSelectorModal: React.FC<QuickModelSelectorModalProps> = ({
  open,
  onClose,
  models,
  settings,
  connectors,
  onOpenModelHub,
}) => {
  const {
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
    cpuThreadCap,
    activeContextWindow,
    kvOptimizationLabel,
    lastCompactedTurns,
    reprobeEngines,
    loadLocalModel,
    loadCustomGgufFile,
    setRouterMode,
    switchComputeBackend,
  } = useLocalAi();

  const [quantByModel, setQuantByModel] = useState<Record<string, QuantType>>({});
  const [probing, setProbing] = useState(false);

  if (!open) return null;

  const featuredModels = FEATURED_MODEL_IDS.map((id) =>
    models.find((m) => m.id === id)
  ).filter((m): m is ModelRegistryEntry => Boolean(m));

  const lowRam = isLowRangeHardware(settings);
  const onlineServers = localhostServers.filter((s) => s.online);
  const defaultConn = connectors.find((c) => c.isDefault);

  async function handleReprobe() {
    setProbing(true);
    try {
      await reprobeEngines();
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end min-[600px]:justify-center min-[600px]:items-center p-0 min-[600px]:p-4">
      <div className="fixed inset-0 bg-black/75" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Local and Cloud AI Model Selector"
        className="relative z-10 w-full min-[600px]:max-w-[680px] max-h-[92dvh] bg-[#11161F] border border-[#232C3B] rounded-t-2xl min-[600px]:rounded-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-[#232C3B] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-[16px] font-bold text-[#F1F5F9] truncate">
              AI Runtime &amp; Model Selector
            </h2>
            <p className="text-[12px] font-mono text-[#94A3B8] truncate">
              Active Engine:{' '}
              <span className="text-[#F1F5F9] font-semibold">
                {activeEngine === 'None' ? 'Standby' : activeEngine}
              </span>{' '}
              · Tier: {settings.deviceTier} ({settings.freeRamGb} GB free)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close selector"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F1F5F9]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Router Mode & Engine Preference Row */}
          <div className="grid grid-cols-1 min-[600px]:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block text-[12px] font-medium text-[#CBD5E1]">
                Workspace AI Router
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#090C10] border border-[#232C3B] rounded-xl">
                {(['Local', 'Auto', 'External'] as AiRouterMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setRouterMode(mode)}
                    className={`min-h-[36px] px-2 text-xs font-semibold rounded-lg whitespace-nowrap ${
                      settings.defaultAiMode === mode
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {mode === 'External' ? 'Cloud' : mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[12px] font-medium text-[#CBD5E1]">
                Compute Mode (1-Tap Switch)
              </span>
              <div className="grid grid-cols-4 gap-1 p-1 bg-[#090C10] border border-[#232C3B] rounded-xl">
                {(
                  [
                    ['Auto', 'Auto'],
                    ['WebGPU', 'GPU'],
                    ['WASM', 'CPU'],
                    ['Localhost', 'Host'],
                  ] as [LocalEnginePreference, string][]
                ).map(([pref, label]) => {
                  const selected = enginePreference === pref;
                  const busy = runtimeStatus === 'loading' || runtimeStatus === 'inferring';
                  return (
                    <button
                      key={pref}
                      type="button"
                      disabled={busy}
                      onClick={() => void switchComputeBackend(pref)}
                      className={`min-h-[36px] px-1.5 text-xs font-mono font-semibold rounded-lg whitespace-nowrap transition-colors disabled:opacity-50 ${
                        selected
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
                  );
                })}
              </div>
            </div>
          </div>

          {/* CPU Stability & Long-Context RAM Optimization Strip */}
          <div className="px-3 py-2 rounded-xl bg-[#090C10] border border-[#232C3B] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="text-[#CBD5E1]">
              Long Context: <strong className="text-[#86EFAC]">{activeContextWindow} tok</strong> · {kvOptimizationLabel}
            </span>
            <span className="text-[#94A3B8] tabular-nums">
              CPU Cap: ≤{cpuThreadCap} threads
              {lastCompactedTurns > 0 ? ` · Compacted ${lastCompactedTurns} turns` : ''}
            </span>
          </div>

          {/* Live Cascade & Probe Telemetry */}
          <div className="p-3 rounded-xl bg-[#090C10] border border-[#232C3B] space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#E2E8F0] flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-[#2563EB]" />
                Engine Availability &amp; Auto-Fallback Chain
              </span>
              <button
                type="button"
                onClick={handleReprobe}
                disabled={probing}
                className="min-h-[36px] px-2 inline-flex items-center gap-1.5 rounded-lg text-[#60A5FA] hover:text-[#93C5FD] font-mono"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
                Re-Probe
              </button>
            </div>

            <div className="grid grid-cols-1 min-[600px]:grid-cols-3 gap-2 font-mono">
              <div className="p-2 rounded-lg bg-[#11161F] border border-[#232C3B]">
                <p className="text-[#64748B]">1. WebGPU</p>
                <p
                  className={
                    webgpuAvailable ? 'text-[#16A34A] font-semibold' : 'text-[#D97706]'
                  }
                >
                  {webgpuAvailable === null
                    ? 'Checking...'
                    : webgpuAvailable
                      ? 'GPU Ready'
                      : 'Unavailable'}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-[#11161F] border border-[#232C3B]">
                <p className="text-[#64748B]">2. WASM GGUF</p>
                <p className={wasmAvailable ? 'text-[#16A34A] font-semibold' : 'text-[#DC2626]'}>
                  {wasmAvailable ? 'Browser Ready' : 'Unsupported'}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-[#11161F] border border-[#232C3B]">
                <p className="text-[#64748B]">3. Localhost Servers</p>
                <p className={onlineServers.length > 0 ? 'text-[#16A34A] font-semibold' : 'text-[#94A3B8]'}>
                  {onlineServers.length > 0
                    ? `${onlineServers.map((s) => s.engineLabel).join(', ')}`
                    : '0 / 4 Detected'}
                </p>
              </div>
            </div>

            {!webgpuAvailable && webgpuReason && (
              <p className="text-[11px] font-mono text-[#94A3B8]">
                WebGPU note: {webgpuReason} (cascade will fall back to WASM or Localhost).
              </p>
            )}

            <div className="flex flex-wrap gap-2 text-[11px] font-mono text-[#64748B]">
              {localhostServers.map((s) => (
                <span
                  key={s.id}
                  className={s.online ? 'text-[#86EFAC]' : 'text-[#64748B]'}
                >
                  {s.name}: {s.online ? `Online (${s.latencyMs ?? 0}ms)` : 'Offline'}
                </span>
              ))}
            </div>
          </div>

          {/* Hardware / Load Progress / Fallback Notices */}
          {(runtimeStatus === 'loading' || lastStartupMs !== null) && (
            <div className="p-3 rounded-xl bg-[#171E29] border border-[#232C3B] space-y-1.5 text-xs font-mono">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#F1F5F9] truncate">{loadStatusText}</span>
                <span className="text-[#60A5FA] tabular-nums shrink-0">
                  {runtimeStatus === 'loading'
                    ? `${loadProgressPct}%`
                    : lastStartupMs !== null
                      ? `${lastStartupMs} ms`
                      : ''}
                </span>
              </div>
              {runtimeStatus === 'loading' && (
                <div className="h-1.5 w-full bg-[#090C10] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#2563EB] transition-all"
                    style={{ width: `${loadProgressPct}%` }}
                  />
                </div>
              )}
              {fallbackTrail.length > 0 && (
                <p className="text-[#FCD34D]">Cascade: {fallbackTrail.join(' → ')}</p>
              )}
            </div>
          )}

          {hardwareFallbackReason && (
            <div className="p-2.5 rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-xs text-[#FCD34D]">
              {hardwareFallbackReason}
            </div>
          )}

          {lastError && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
              <span>{lastError}</span>
            </div>
          )}

          {/* Core Offline Models + 1-Tap Upgrades */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#CBD5E1]">
                Instant Offline &amp; 1-Tap Upgrade Models
              </span>
              {loadedCustomFile && (
                <span className="text-[11px] font-mono text-[#86EFAC]">
                  Custom GGUF: {loadedCustomFile}
                </span>
              )}
            </div>

            <div className="divide-y divide-[#232C3B] border border-[#232C3B] rounded-xl overflow-hidden bg-[#090C10]">
              {featuredModels.map((model) => {
                const isSelected = activeModel?.id === model.id && !loadedCustomFile;
                const quant =
                  quantByModel[model.id] ??
                  (isSelected ? activeQuant : model.defaultQuant);
                const metrics = calculateModelMetrics(model.paramsBillion, quant);
                const exceedsRam = metrics.totalRamGb > settings.freeRamGb;
                const isLoadingThis =
                  runtimeStatus === 'loading' && activeModel?.id === model.id;

                return (
                  <div
                    key={model.id}
                    className={`p-3 flex flex-col min-[600px]:flex-row min-[600px]:items-center justify-between gap-3 ${
                      isSelected ? 'bg-[#171E29]/80' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-[#F1F5F9]">
                          {model.name}
                        </span>
                        <span className="text-[11px] font-mono text-[#60A5FA]">
                          {model.recommendedTierBadge}
                        </span>
                        {model.id === 'smollm2-360m-instruct' && lowRam && (
                          <span className="text-[11px] font-mono text-[#16A34A]">
                            Auto-Selected (&lt;2GB)
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] font-mono tabular-nums text-[#94A3B8]">
                        RAM: {metrics.totalRamGb} GB · Startup: {model.startupTimeLabel ?? '~2s'}
                        {model.lastLoadMs ? ` · Last: ${model.lastLoadMs} ms` : ''}
                      </p>
                      <p className="text-[12px] text-[#64748B] truncate">{model.useCase}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={quant}
                        onChange={(e) =>
                          setQuantByModel((prev) => ({
                            ...prev,
                            [model.id]: e.target.value as QuantType,
                          }))
                        }
                        aria-label={`Quantization for ${model.name}`}
                        className="min-h-[38px] bg-[#11161F] border border-[#232C3B] rounded-lg px-2 text-xs font-mono text-[#E2E8F0]"
                      >
                        {SELECTABLE_QUANTS.filter((q) =>
                          model.requiresPrismMlFork ? q === 'Q1_0_g128' : q !== 'Q1_0_g128'
                        ).map((q) => (
                          <option key={q} value={q}>
                            {q}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={runtimeStatus === 'loading'}
                        onClick={async () => {
                          await loadLocalModel(model.id, quant);
                        }}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                          isSelected && activeEngine !== 'None'
                            ? 'bg-[#16A34A] text-white'
                            : exceedsRam
                              ? 'bg-[#D97706] hover:bg-[#F59E0B] text-white'
                              : 'bg-[#2563EB] hover:bg-[#3B82F6] text-white'
                        }`}
                      >
                        {isLoadingThis ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : isSelected && activeEngine !== 'None' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <Zap className="w-3.5 h-3.5" />
                        )}
                        {isSelected && activeEngine !== 'None'
                          ? `Active (${activeEngine})`
                          : model.recommendedTierBadge === '1-Tap Upgrade'
                            ? 'Upgrade & Load'
                            : 'Load Local'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cloud Summary Row */}
          <div className="p-3 rounded-xl bg-[#090C10] border border-[#232C3B] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#CBD5E1] font-mono">
              Cloud Brain: {defaultConn ? `${defaultConn.name} (${defaultConn.modelName})` : 'Gemini 4 Hydrogen / Neon / Carbon'}
            </span>
            <span className="text-[#64748B] font-mono">
              Switch Router above to use Cloud or Auto
            </span>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[#232C3B] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#090C10]">
          <label className="cursor-pointer min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-[#232C3B] bg-[#11161F] hover:border-[#334155] text-xs font-medium text-[#E2E8F0]">
            <HardDriveUpload className="w-3.5 h-3.5 text-[#2563EB]" />
            Load Local .gguf File (WASM)
            <input
              type="file"
              accept=".gguf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  await loadCustomGgufFile(file);
                }
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenModelHub();
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#171E29] hover:bg-[#1E293B] border border-[#232C3B] text-xs font-medium text-[#F1F5F9]"
          >
            <Cpu className="w-3.5 h-3.5 text-[#60A5FA]" />
            Full Model Hub
          </button>
        </div>
      </div>
    </div>
  );
};
