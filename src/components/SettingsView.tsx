import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Download, HardDrive, Settings as SettingsIcon } from 'lucide-react';
import type {
  AiRouterMode,
  ConnectorConfig,
  DeviceTier,
  LocalEnginePreference,
  PermissionMode,
  ThinkingMode,
  WorkspaceSettings,
} from '../types/studio';
import {
  DEVICE_TIER_SPECS,
  STORAGE_BREAKDOWN_890MB,
} from '../lib/studioLogic';
import { useBreakpoint } from '../lib/useBreakpoint';
import { useLocalAi } from '../lib/LocalAiContext';
import { apiFetch } from '../lib/standaloneWorkspace';
import { downloadFileSafely } from '../lib/browserUtils';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  connectors: ConnectorConfig[];
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  onToast: (message: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  connectors,
  onUpdateSettings,
  onToast,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const [compactTab, setCompactTab] = useState<'defaults' | 'storage'>('defaults');
  const {
    activeModel,
    activeEngine,
    hardwareFallbackReason,
    cpuThreadCap,
    activeContextWindow,
    kvOptimizationLabel,
    switchComputeBackend,
    getDisplayRamGb,
    setQuickSelectorOpen,
  } = useLocalAi();

  const total890 = STORAGE_BREAKDOWN_890MB.reduce((acc, x) => acc + x.sizeMb, 0);
  const monthlySpend = connectors.reduce((acc, c) => acc + c.totalCostEstimate, 0);

  const [costLimitDraft, setCostLimitDraft] = useState(
    String(settings.monthlyCostLimitUsd)
  );
  const [freeRamDraft, setFreeRamDraft] = useState(String(settings.freeRamGb));
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setCostLimitDraft(String(settings.monthlyCostLimitUsd));
  }, [settings.monthlyCostLimitUsd]);

  useEffect(() => {
    setFreeRamDraft(String(settings.freeRamGb));
  }, [settings.freeRamGb]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  function commitNumericPatch(patch: Partial<WorkspaceSettings>) {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void onUpdateSettings(patch);
    }, 450);
  }

  async function handleTierChange(tier: DeviceTier) {
    const spec = DEVICE_TIER_SPECS[tier];
    await onUpdateSettings({
      deviceTier: tier,
      freeRamGb: spec.freeRamDefaultGb,
      freeStorageGb: Math.round(spec.storageTotalGb * 0.4),
    });
    onToast(`Switched hardware profile to ${spec.label}.`);
  }

  const tierGrid = isPhone ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-2 gap-2';
  const threeFieldGrid = isPhone
    ? 'grid grid-cols-1 gap-3'
    : 'grid grid-cols-3 gap-3';

  const defaultsSection = (
    <div className={`${isPhone ? 'p-3' : 'p-5'} space-y-5`}>
      <div className="flex items-center gap-2 border-b border-[#232C3B] pb-3">
        <SettingsIcon className="w-4 h-4 text-[#2563EB]" />
        <h2 className="text-[16px] min-[1024px]:text-[18px] font-bold text-[#F1F5F9]">
          Workspace, Router &amp; Hardware Defaults
        </h2>
      </div>

      <div className="space-y-2">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">
          Target Device Tier Profile
        </label>
        <div className={`${tierGrid} p-1.5 bg-[#090C10] rounded-xl`}>
          {(Object.keys(DEVICE_TIER_SPECS) as DeviceTier[]).map((tier) => {
            const spec = DEVICE_TIER_SPECS[tier];
            const active = settings.deviceTier === tier;
            return (
              <button
                key={tier}
                type="button"
                onClick={() => handleTierChange(tier)}
                className={`min-h-[56px] p-3 rounded-lg text-left transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#CBD5E1] hover:bg-[#171E29]'
                }`}
              >
                <p className="text-[13px] font-semibold">{spec.label}</p>
                <p
                  className={`text-[12px] mt-0.5 ${
                    active ? 'text-white/85' : 'text-[#94A3B8]'
                  }`}
                >
                  {spec.summary}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      <div className={threeFieldGrid}>
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Default AI Router
          </label>
          <select
            value={settings.defaultAiMode}
            onChange={(e) =>
              onUpdateSettings({ defaultAiMode: e.target.value as AiRouterMode })
            }
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] text-[#F1F5F9]"
          >
            <option value="Auto">Auto (Lowest Latency &amp; Cost)</option>
            <option value="External">External Connector Only</option>
            <option value="Local">Local Model Only</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Default Thinking Mode
          </label>
          <select
            value={settings.defaultThinkingMode}
            onChange={(e) =>
              onUpdateSettings({
                defaultThinkingMode: e.target.value as ThinkingMode,
              })
            }
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] text-[#F1F5F9]"
          >
            <option value="Auto">Auto (Score 0–10)</option>
            <option value="On">On (Step-by-step)</option>
            <option value="Off">Off (Direct)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Default Permission Mode
          </label>
          <select
            value={settings.defaultPermissionMode}
            onChange={(e) =>
              onUpdateSettings({
                defaultPermissionMode: e.target.value as PermissionMode,
              })
            }
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] text-[#F1F5F9]"
          >
            <option value="Ask">Ask (Recommended)</option>
            <option value="Read Only">Read Only</option>
            <option value="Auto">Auto (Safe Actions Only)</option>
            <option value="Deny">Deny</option>
          </select>
        </div>
      </div>

      <div className={threeFieldGrid}>
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Context Window
          </label>
          <select
            value={settings.contextWindow}
            onChange={(e) =>
              onUpdateSettings({
                contextWindow: Number(e.target.value) as 2048 | 4096 | 8192,
              })
            }
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono text-[#F1F5F9]"
          >
            <option value={2048}>2048 tokens (Ultra Low-RAM)</option>
            <option value={4096}>4096 tokens (Long-Context q8_0 KV)</option>
            <option value={8192}>8192 tokens (Max Long-Context + CtxShift)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Output Token Limit
          </label>
          <select
            value={settings.outputLimit}
            onChange={(e) =>
              onUpdateSettings({
                outputLimit: Number(e.target.value) as 300 | 800 | 1500,
              })
            }
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono text-[#F1F5F9]"
          >
            <option value={300}>300 tokens</option>
            <option value={800}>800 tokens</option>
            <option value={1500}>1500 tokens</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Monthly Cost Limit (USD)
          </label>
          <input
            type="number"
            min={1}
            step={1}
            value={costLimitDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setCostLimitDraft(raw);
              const parsed = Number(raw);
              if (Number.isFinite(parsed) && parsed >= 1) {
                commitNumericPatch({ monthlyCostLimitUsd: parsed });
              }
            }}
            onBlur={() => {
              const safeVal = Math.max(1, Number(costLimitDraft) || 1);
              setCostLimitDraft(String(safeVal));
              void onUpdateSettings({ monthlyCostLimitUsd: safeVal });
            }}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono tabular-nums text-[#F1F5F9]"
          />
        </div>
      </div>

      <div className={threeFieldGrid}>
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Local Engine Cascade
          </label>
          <select
            value={settings.localEnginePreference ?? 'Auto'}
            onChange={(e) =>
              void switchComputeBackend(e.target.value as LocalEnginePreference)
            }
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] text-[#F1F5F9]"
          >
            <option value="Auto">Auto (WebGPU → WASM → Localhost)</option>
            <option value="WebGPU">In-Browser WebGPU (GPU)</option>
            <option value="WASM">In-Browser WASM (Safe Low-CPU)</option>
            <option value="Localhost">Localhost Servers Only</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Free RAM Threshold (GB)
          </label>
          <input
            type="number"
            min={0.5}
            max={64}
            step={0.1}
            value={freeRamDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setFreeRamDraft(raw);
              const parsed = Number(raw);
              if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 64) {
                commitNumericPatch({ freeRamGb: parsed });
              }
            }}
            onBlur={() => {
              const safeVal = Math.min(64, Math.max(0.5, Number(freeRamDraft) || 0.5));
              setFreeRamDraft(String(safeVal));
              void onUpdateSettings({ freeRamGb: safeVal });
            }}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono tabular-nums text-[#F1F5F9]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Active Local Model
          </label>
          <button
            type="button"
            onClick={() => setQuickSelectorOpen(true)}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] hover:border-[#2563EB] px-3 flex items-center justify-between gap-2 text-left text-[12px] font-mono text-[#F1F5F9]"
          >
            <span className="truncate flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
              {activeModel?.name ?? 'Qwen 3 0.5B'}
            </span>
            <span className="text-[#94A3B8] shrink-0">{getDisplayRamGb()} GB</span>
          </button>
        </div>
      </div>

      <div className="px-3 py-2 rounded-xl bg-[#090C10] border border-[#232C3B] flex flex-wrap items-center justify-between gap-2 text-[12px] font-mono text-[#94A3B8]">
        <span>
          Active RAM &amp; Long-Context Guard:{' '}
          <strong className="text-[#86EFAC]">{activeContextWindow} tokens</strong> ({kvOptimizationLabel})
        </span>
        <span className="tabular-nums">CPU Stability Cap: ≤{cpuThreadCap} threads</span>
      </div>

      {hardwareFallbackReason && (
        <div className="px-3 py-2.5 rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-[12px] text-[#FCD34D]">
          {hardwareFallbackReason} (Active Engine: {activeEngine})
        </div>
      )}

      <div className="pt-3 border-t border-[#232C3B] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
        <span className="text-[#94A3B8]">
          Estimated External Connector Spend This Month
        </span>
        <span
          className={
            monthlySpend > settings.monthlyCostLimitUsd
              ? 'text-[#DC2626] font-semibold'
              : 'text-[#16A34A] font-semibold'
          }
        >
          ${monthlySpend.toFixed(4)} / ${settings.monthlyCostLimitUsd.toFixed(2)} USD
        </span>
      </div>
    </div>
  );

  const storageSection = (
    <div className={`${isPhone ? 'p-3' : 'p-5'} space-y-4`}>
      <div className="flex items-center justify-between border-b border-[#232C3B] pb-3">
        <div className="flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-[#2563EB]" />
          <h3 className="text-[15px] font-bold text-[#F1F5F9]">
            890 MB Edition Storage Architecture
          </h3>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#60A5FA]">
          {total890} MB
        </span>
      </div>

      <div className="divide-y divide-[#232C3B] text-xs">
        {STORAGE_BREAKDOWN_890MB.map((row) => {
          const pct = Math.round((row.sizeMb / total890) * 100);
          return (
            <div key={row.label} className="py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] text-[#CBD5E1]">{row.label}</span>
                <span className="font-mono tabular-nums text-[#F1F5F9] shrink-0">
                  {row.sizeMb} MB ({pct}%)
                </span>
              </div>
              <div className="h-1.5 w-full bg-[#090C10] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2563EB]"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[12px] text-[#94A3B8] leading-relaxed">
        Starter Pack models (0.5B Light, 1B Embedding, 1B Vision Tiny, Whisper Tiny, TTS) ship inside the 890 MB footprint; larger models such as Bonsai 8B (1.15 GB) and 3B Q4_K_M are fetched on demand from external links.
      </p>

      <div className="pt-3 border-t border-[#232C3B] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold text-[#F1F5F9]">
              Self-Hosted &amp; GitHub Portability
            </p>
            <p className="text-[12px] text-[#94A3B8]">
              Run locally offline (<code className="font-mono text-[#CBD5E1]">npm install &amp;&amp; npm run dev</code>) or export workspace JSON without secrets.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await apiFetch('/api/workspace/export');
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const jsonText = await res.text();
                const result = await downloadFileSafely({
                  filename: 'lokal-studio-workspace.json',
                  content: jsonText,
                  mimeType: 'application/json;charset=utf-8',
                });
                if (result === 'downloaded') onToast('Exported workspace JSON backup.');
                else if (result === 'copied') onToast('Copied workspace JSON to clipboard.');
                else onToast('Unable to export workspace JSON.');
              } catch {
                onToast('Unable to export workspace JSON.');
              }
            }}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#090C10] border border-[#232C3B] hover:border-[#2563EB] text-xs font-medium text-[#E2E8F0] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#60A5FA]" />
            Export Workspace JSON
          </button>
        </div>
      </div>
    </div>
  );

  // < 1024px: Single unified card with Defaults | Storage tabs (never stack cards)
  if (!isDesktop) {
    return (
      <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 border-b border-[#232C3B]">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#090C10] rounded-xl">
            <button
              type="button"
              onClick={() => setCompactTab('defaults')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg ${
                compactTab === 'defaults'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              Defaults &amp; Hardware
            </button>
            <button
              type="button"
              onClick={() => setCompactTab('storage')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg ${
                compactTab === 'storage'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              890 MB Storage
            </button>
          </div>
        </div>
        {compactTab === 'defaults' ? defaultsSection : storageSection}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-5 items-start">
      <div className="col-span-7 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        {defaultsSection}
      </div>
      <div className="col-span-5 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        {storageSection}
      </div>
    </div>
  );
};
