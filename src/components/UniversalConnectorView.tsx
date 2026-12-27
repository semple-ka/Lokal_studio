import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Plug,
  RefreshCw,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AuthHeaderType,
  ConnectorConfig,
  ProviderPresetName,
} from '../types/studio';
import { normalizeBaseUrl, PROVIDER_PRESETS } from '../lib/studioLogic';
import { useBreakpoint } from '../lib/useBreakpoint';
import { apiFetch } from '../lib/standaloneWorkspace';
import { safeParseJsonResponse } from '../lib/browserUtils';

interface UniversalConnectorViewProps {
  connectors: ConnectorConfig[];
  onSaved: (connector: ConnectorConfig) => void;
  onDeleted: (id: string) => void;
  onToast: (message: string) => void;
}

const PRESET_NAMES = Object.keys(PROVIDER_PRESETS) as ProviderPresetName[];

export const UniversalConnectorView: React.FC<UniversalConnectorViewProps> = ({
  connectors,
  onSaved,
  onDeleted,
  onToast,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const [compactTab, setCompactTab] = useState<'configure' | 'saved'>('configure');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [providerPreset, setProviderPreset] = useState<ProviderPresetName>('Groq');
  const [baseUrl, setBaseUrl] = useState(PROVIDER_PRESETS.Groq.baseUrl);
  const [endpointPath, setEndpointPath] = useState(PROVIDER_PRESETS.Groq.endpointPath);
  const [authHeaderType, setAuthHeaderType] = useState<AuthHeaderType>(
    PROVIDER_PRESETS.Groq.authHeaderType
  );
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [modelName, setModelName] = useState(PROVIDER_PRESETS.Groq.exampleModel);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(800);
  const [timeoutSec, setTimeoutSec] = useState(30);
  const [supportsTools, setSupportsTools] = useState(true);
  const [supportsVision, setSupportsVision] = useState(false);

  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: 'OK' | 'FAILED';
    latencyMs: number;
    fullUrl: string;
    message: string;
    responsePreview: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const normalization = normalizeBaseUrl(baseUrl, endpointPath, providerPreset);
  const presetInfo = PROVIDER_PRESETS[providerPreset];

  function applyPreset(preset: ProviderPresetName) {
    const spec = PROVIDER_PRESETS[preset];
    setProviderPreset(preset);
    setBaseUrl(spec.baseUrl);
    setEndpointPath(spec.endpointPath);
    setAuthHeaderType(spec.authHeaderType);
    setModelName(spec.exampleModel);
    if (spec.isLocal && !apiKey) {
      setApiKey('unused');
    }
    setTestResult(null);
    setFormError(null);
  }

  function loadForEdit(c: ConnectorConfig) {
    setEditingId(c.id);
    setName(c.name);
    setProviderPreset(c.providerPreset);
    setBaseUrl(c.baseUrl);
    setEndpointPath(c.endpointPath);
    setAuthHeaderType(c.authHeaderType);
    setApiKey('');
    setModelName(c.modelName);
    setFetchedModels(c.availableModels ?? []);
    setTemperature(c.temperature);
    setMaxTokens(c.maxTokens);
    setTimeoutSec(c.timeoutSec);
    setSupportsTools(c.supportsTools);
    setSupportsVision(c.supportsVision);
    setTestResult(null);
    setFormError(null);
    if (!isDesktop) setCompactTab('configure');
  }

  function resetForm() {
    setEditingId(null);
    setName('');
    applyPreset('Groq');
    setApiKey('');
    setFetchedModels([]);
    setTestResult(null);
    setFormError(null);
  }

  async function handleFetchModels() {
    if (!normalization.isValid) {
      setFormError(normalization.error);
      return;
    }
    setIsFetchingModels(true);
    setFormError(null);
    try {
      const res = await apiFetch('/api/connectors/fetch-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectorId: editingId ?? undefined,
          baseUrl: normalization.normalizedBaseUrl,
          authHeaderType,
          apiKey: apiKey.trim() || (presetInfo.isLocal ? 'unused' : ''),
          providerPreset,
          timeoutSec,
        }),
      });
      const data =
        (await safeParseJsonResponse<{
          models?: string[];
          modelsUrl?: string;
          error?: string;
        }>(res)) ?? {};
      if (!res.ok || data.error) {
        setFormError(data.error || `HTTP ${res.status} fetching /models`);
      } else if (Array.isArray(data.models) && data.models.length > 0) {
        setFetchedModels(data.models);
        onToast(`Fetched ${data.models.length} models from ${data.modelsUrl}`);
      } else {
        setFormError('Connected to /models, but provider returned an empty model list.');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to fetch models.');
    } finally {
      setIsFetchingModels(false);
    }
  }

  async function handleTestConnection() {
    if (!normalization.isValid) {
      setFormError(normalization.error);
      return;
    }
    if (!modelName.trim()) {
      setFormError('Model Name is required before testing.');
      return;
    }
    setIsTesting(true);
    setFormError(null);
    setTestResult(null);

    try {
      const res = await apiFetch('/api/connectors/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectorId: editingId ?? undefined,
          baseUrl: normalization.normalizedBaseUrl,
          endpointPath,
          authHeaderType,
          apiKey: apiKey.trim() || (presetInfo.isLocal ? 'unused' : ''),
          modelName: modelName.trim(),
          providerPreset,
          timeoutSec,
        }),
      });
      const data =
        (await safeParseJsonResponse<{
          status?: 'OK' | 'FAILED';
          latencyMs?: number;
          fullUrl?: string;
          message?: string;
          responsePreview?: string;
          modelsFound?: string[];
          error?: string;
        }>(res)) ?? {};
      setTestResult({
        status: data.status ?? (res.ok ? 'OK' : 'FAILED'),
        latencyMs: Number(data.latencyMs ?? 0),
        fullUrl: data.fullUrl ?? normalization.fullEndpointUrl,
        message: data.message ?? data.error ?? `HTTP ${res.status}`,
        responsePreview: data.responsePreview ?? '',
      });
      if (Array.isArray(data.modelsFound) && data.modelsFound.length > 0) {
        setFetchedModels(data.modelsFound);
      }
    } catch (err) {
      setTestResult({
        status: 'FAILED',
        latencyMs: 0,
        fullUrl: normalization.fullEndpointUrl,
        message: err instanceof Error ? err.message : 'Test connection request failed.',
        responsePreview: '',
      });
    } finally {
      setIsTesting(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Connector Name is required (max 50 chars).');
      return;
    }
    if (!normalization.isValid) {
      setFormError(normalization.error);
      return;
    }
    const cleanModel = modelName.trim();
    if (cleanModel.length < 3 || /\s/.test(cleanModel)) {
      setFormError('Model Name must be at least 3 characters with no spaces.');
      return;
    }
    if (!editingId && !presetInfo.isLocal && !apiKey.trim()) {
      setFormError('API Key is required for hosted cloud providers.');
      return;
    }

    const rawTemp = Number(temperature);
    const safeTemp = Math.min(2, Math.max(0, Number.isFinite(rawTemp) ? rawTemp : 0.7));
    const rawMaxTokens = Number(maxTokens);
    const safeMaxTokens = Math.min(16384, Math.max(64, Math.round(Number.isFinite(rawMaxTokens) ? rawMaxTokens : 800)));
    const rawTimeout = Number(timeoutSec);
    const safeTimeout = Math.min(120, Math.max(5, Math.round(Number.isFinite(rawTimeout) ? rawTimeout : 30)));

    setIsSaving(true);
    setFormError(null);
    try {
      const res = await apiFetch('/api/connectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingId ?? undefined,
          name: name.trim(),
          providerPreset,
          baseUrl: normalization.normalizedBaseUrl,
          endpointPath,
          authHeaderType,
          apiKey:
            apiKey.trim() || (presetInfo.isLocal && !editingId ? 'unused' : undefined),
          modelName: cleanModel,
          availableModels: fetchedModels,
          temperature: safeTemp,
          maxTokens: safeMaxTokens,
          timeoutSec: safeTimeout,
          supportsTools,
          supportsVision,
        }),
      });
      const data =
        (await safeParseJsonResponse<{
          connector?: ConnectorConfig;
          error?: string;
        }>(res)) ?? {};
      if (!res.ok || !data.connector) {
        setFormError(data.error || 'Could not save connector.');
        return;
      }
      onSaved(data.connector);
      onToast(`Saved connector "${data.connector.name}" (key encrypted at rest).`);
      resetForm();
      if (!isDesktop) setCompactTab('saved');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Network error saving connector.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  const twoColGrid = isPhone ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-2 gap-3';
  const threeColGrid = isPhone ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-3 gap-3';

  const configForm = (
    <form
      onSubmit={handleSave}
      className={`${isPhone ? 'p-3' : 'p-5'} space-y-4`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232C3B] pb-3">
        <div>
          <h2 className="text-[16px] min-[1024px]:text-[18px] font-bold text-[#F1F5F9]">
            {editingId ? 'Edit Universal Connector' : 'Universal AI Connector'}
          </h2>
          <p className="text-[12px] text-[#94A3B8] mt-0.5">
            Connect OpenAI-compatible, Anthropic, Gemini, Ollama, LM Studio, or any custom /v1 endpoint.
          </p>
        </div>
        {editingId && (
          <button
            type="button"
            onClick={resetForm}
            className="min-h-[36px] px-2 text-xs text-[#94A3B8] hover:text-[#F1F5F9] underline"
          >
            Cancel Edit
          </button>
        )}
      </div>

      <div className={twoColGrid}>
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Connector Name
          </label>
          <input
            type="text"
            maxLength={50}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. My Groq Production Key"
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#2563EB]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Provider Preset
          </label>
          <select
            value={providerPreset}
            onChange={(e) => applyPreset(e.target.value as ProviderPresetName)}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            {PRESET_NAMES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className={threeColGrid}>
          <div className={isPhone ? 'space-y-1.5' : 'col-span-2 space-y-1.5'}>
            <label className="block text-[13px] font-medium text-[#CBD5E1]">
              Base URL (up to and including /v1)
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[13px] font-medium text-[#CBD5E1]">
              Endpoint Path
            </label>
            <select
              value={endpointPath}
              onChange={(e) => setEndpointPath(e.target.value)}
              className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
            >
              <option value="/chat/completions">/chat/completions</option>
              <option value="/messages">/messages</option>
              <option value="/completions">/completions</option>
              <option value="/responses">/responses</option>
            </select>
          </div>
        </div>

        <div className="py-2.5 px-3 rounded-xl bg-[#090C10] space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
            <span>Full Endpoint Preview</span>
            <span>{presetInfo.notes}</span>
          </div>
          <p className="text-[12px] font-mono text-[#E2E8F0] break-all">
            {normalization.isValid
              ? normalization.fullEndpointUrl
              : 'Fix Base URL format below to generate endpoint preview'}
          </p>
          {normalization.error && (
            <p className="text-xs text-[#FCA5A5]">{normalization.error}</p>
          )}
          {normalization.warning && (
            <p className="text-xs text-[#FCD34D]">{normalization.warning}</p>
          )}
        </div>
      </div>

      <div className={threeColGrid}>
        <div className={isPhone ? 'space-y-1.5' : 'col-span-2 space-y-1.5'}>
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            External Provider API Key{' '}
            {editingId ? '(blank keeps encrypted key)' : ''}
          </label>
          <div className="relative flex items-center">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                presetInfo.isLocal
                  ? 'unused (local server)'
                  : 'sk-... or gsk_... or sk-or-...'
              }
              className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] pl-3 pr-12 text-[13px] font-mono text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#2563EB]"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              className="absolute right-1 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#64748B] hover:text-[#F1F5F9]"
              title={showKey ? 'Hide key' : 'Show key'}
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Auth Header
          </label>
          <select
            value={authHeaderType}
            onChange={(e) => setAuthHeaderType(e.target.value as AuthHeaderType)}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            <option value="Bearer">Bearer</option>
            <option value="x-api-key">x-api-key</option>
            <option value="x-goog-api-key">x-goog-api-key</option>
            <option value="Custom">Custom</option>
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Model Name
          </label>
          <button
            type="button"
            onClick={handleFetchModels}
            disabled={isFetchingModels}
            className="min-h-[36px] text-xs text-[#60A5FA] hover:text-[#93C5FD] flex items-center gap-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isFetchingModels ? 'animate-spin' : ''}`}
            />
            Fetch Models From /models
          </button>
        </div>
        <input
          type="text"
          list="connector-models-datalist"
          value={modelName}
          onChange={(e) => setModelName(e.target.value)}
          placeholder={presetInfo.exampleModel}
          className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
        />
        <datalist id="connector-models-datalist">
          {fetchedModels.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </div>

      <div className={threeColGrid}>
        <div className="space-y-1.5">
          <label className="block text-[12px] text-[#94A3B8]">
            Temperature ({temperature.toFixed(1)})
          </label>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value))}
            className="w-full min-h-[40px] accent-[#2563EB]"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-[12px] text-[#94A3B8]">Max Tokens</label>
          <input
            type="number"
            min={100}
            max={8192}
            value={maxTokens}
            onChange={(e) => setMaxTokens(Number(e.target.value))}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono tabular-nums text-[#F1F5F9]"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-[12px] text-[#94A3B8]">Timeout (sec)</label>
          <input
            type="number"
            min={5}
            max={120}
            value={timeoutSec}
            onChange={(e) => setTimeoutSec(Number(e.target.value))}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[13px] font-mono tabular-nums text-[#F1F5F9]"
          />
        </div>
      </div>

      <div className="flex flex-col min-[600px]:flex-row flex-wrap items-start min-[600px]:items-center gap-3 text-[13px] text-[#CBD5E1]">
        <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={supportsTools}
            onChange={(e) => setSupportsTools(e.target.checked)}
            className="w-4 h-4 accent-[#2563EB]"
          />
          Supports Native Tool Calling
        </label>
        <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={supportsVision}
            onChange={(e) => setSupportsVision(e.target.checked)}
            className="w-4 h-4 accent-[#2563EB]"
          />
          Supports Vision Inputs
        </label>
      </div>

      {formError && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-[#DC2626]/10 text-[13px] text-[#FCA5A5]">
          <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {testResult && (
        <div
          className={`p-3 rounded-xl text-xs space-y-1.5 ${
            testResult.status === 'OK'
              ? 'bg-[#16A34A]/10 text-[#86EFAC]'
              : 'bg-[#DC2626]/10 text-[#FCA5A5]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
            <span className="flex items-center gap-1.5">
              {testResult.status === 'OK' ? (
                <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
              ) : (
                <XCircle className="w-4 h-4 text-[#DC2626]" />
              )}
              {testResult.status} · {testResult.latencyMs}ms
            </span>
            <span className="font-mono text-[11px] break-all">
              {testResult.fullUrl}
            </span>
          </div>
          <p>{testResult.message}</p>
          {testResult.responsePreview && (
            <p className="font-mono text-[11px] text-[#CBD5E1] bg-[#090C10]/60 p-2 rounded-lg break-words">
              Response: {testResult.responsePreview}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-col min-[600px]:flex-row items-stretch min-[600px]:items-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={handleTestConnection}
          disabled={isTesting}
          className="min-h-[48px] min-[600px]:min-h-[44px] px-4 rounded-xl border border-[#232C3B] bg-[#090C10] hover:border-[#334155] text-[14px] font-semibold text-[#E2E8F0] flex items-center justify-center gap-2"
        >
          <RefreshCw className={`w-4 h-4 ${isTesting ? 'animate-spin' : ''}`} />
          {isTesting ? 'Probing 3-Step Test...' : 'Test Connection'}
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="min-h-[48px] min-[600px]:min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-[14px] font-bold text-white flex items-center justify-center gap-2"
        >
          <Plug className="w-4 h-4" />
          {editingId ? 'Update Connector' : 'Save Encrypted Connector'}
        </button>
      </div>
    </form>
  );

  const savedList = (
    <div className={`${isPhone ? 'p-3' : 'p-5'} space-y-4`}>
      <div className="flex items-center justify-between border-b border-[#232C3B] pb-3">
        <h3 className="text-[15px] font-bold text-[#F1F5F9]">
          Configured Connectors
        </h3>
        <span className="text-xs font-mono tabular-nums text-[#64748B]">
          {connectors.length} saved
        </span>
      </div>

      {connectors.length === 0 ? (
        <div className="py-12 text-center space-y-2">
          <Plug className="w-7 h-7 text-[#64748B] mx-auto" />
          <p className="text-sm font-medium text-[#CBD5E1]">
            No external connectors added yet
          </p>
          <p className="text-xs text-[#94A3B8] max-w-xs mx-auto">
            Add Groq, OpenRouter, Ollama, LM Studio, Anthropic, or a custom /v1 endpoint.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#232C3B]">
          {connectors.map((c) => (
            <div key={c.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-[#F1F5F9] truncate">
                      {c.name}
                    </span>
                    {c.isDefault && (
                      <span className="text-[11px] font-mono text-[#60A5FA]">
                        · Default
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] font-mono text-[#94A3B8] truncate mt-0.5">
                    {c.providerPreset} · {c.modelName}
                  </p>
                </div>

                <span
                  className={`text-[12px] font-mono shrink-0 ${
                    c.lastTestStatus === 'OK'
                      ? 'text-[#16A34A]'
                      : c.lastTestStatus === 'FAILED'
                        ? 'text-[#DC2626]'
                        : 'text-[#64748B]'
                  }`}
                >
                  {c.lastTestStatus}
                  {c.lastLatencyMs ? ` · ${c.lastLatencyMs}ms` : ''}
                </span>
              </div>

              <p className="text-[12px] font-mono text-[#64748B] break-all">
                {c.baseUrl}
                {c.endpointPath} · Key: {c.maskedKeyPreview}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <span className="font-mono tabular-nums text-[12px] text-[#94A3B8]">
                  {c.totalTokensUsed} tokens · ${c.totalCostEstimate.toFixed(4)}
                </span>

                <div className="flex items-center gap-3">
                  {!c.isDefault && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiFetch(`/api/connectors/${c.id}/default`, {
                            method: 'POST',
                          });
                          if (res.ok) {
                            const data = await safeParseJsonResponse<{ connector?: ConnectorConfig }>(res);
                            if (data?.connector) {
                              onSaved(data.connector);
                              onToast(`${c.name} set as default connector.`);
                            }
                          } else {
                            onToast('Failed to update default connector.');
                          }
                        } catch {
                          onToast('Network error updating default connector.');
                        }
                      }}
                      className="min-h-[40px] px-2 text-[#94A3B8] hover:text-[#F1F5F9] flex items-center gap-1"
                    >
                      <Star className="w-3.5 h-3.5" />
                      Default
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => loadForEdit(c)}
                    className="min-h-[40px] px-2 text-[#60A5FA] hover:text-[#93C5FD]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await apiFetch(`/api/connectors/${c.id}`, {
                          method: 'DELETE',
                        });
                        if (!res.ok) {
                          onToast('Unable to delete connector.');
                          return;
                        }
                        if (editingId === c.id) resetForm();
                        onDeleted(c.id);
                        onToast(`Deleted connector ${c.name}.`);
                      } catch {
                        onToast('Network error deleting connector.');
                      }
                    }}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#64748B] hover:text-[#DC2626]"
                    title="Delete connector"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  // < 1024px: Single unified card with Configure | Saved tabs (never stack cards)
  if (!isDesktop) {
    return (
      <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 border-b border-[#232C3B]">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#090C10] rounded-xl">
            <button
              type="button"
              onClick={() => setCompactTab('configure')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg ${
                compactTab === 'configure'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              Configure
            </button>
            <button
              type="button"
              onClick={() => setCompactTab('saved')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg tabular-nums ${
                compactTab === 'saved'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              Saved ({connectors.length})
            </button>
          </div>
        </div>
        {compactTab === 'configure' ? configForm : savedList}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-5 items-start">
      <div className="col-span-7 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        {configForm}
      </div>
      <div className="col-span-5 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden sticky top-6">
        {savedList}
      </div>
    </div>
  );
};
