import type {
  AgentTask,
  AuthHeaderType,
  CampaignBundle,
  ChatMessage,
  ChatSession,
  ConnectorConfig,
  DeviceControlLogEntry,
  LocalhostServerTarget,
  ModelRegistryEntry,
  PromptTemplate,
  ProviderPresetName,
  SandboxFile,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../types/studio';
import {
  calculateThinkingScore,
  DEFAULT_LOCALHOST_TARGETS,
  DEFAULT_PROMPT_LIBRARY,
  DEFAULT_SETTINGS,
  INITIAL_MODELS,
  isTerminalCommandBlocked,
  normalizeBaseUrl,
  runCrossCheckVerification,
} from './studioLogic';

const STORAGE_KEY = 'lokal_studio_standalone_workspace_v1';

interface StandaloneConnector extends ConnectorConfig {
  localApiKey?: string;
}

interface StandaloneState extends Omit<WorkspaceSnapshot, 'connectors'> {
  connectors: StandaloneConnector[];
}

declare global {
  interface Window {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: {
        App?: {
          addListener?: (
            eventName: string,
            handler: (event: { canGoBack?: boolean }) => void
          ) => Promise<{ remove: () => Promise<void> }>;
          exitApp?: () => Promise<void>;
        };
      };
    };
  }
}

export function isCapacitorAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  const proto = window.location?.protocol || '';
  return proto === 'capacitor:' || proto === 'file:';
}

export function clampFiniteNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function extractMessageText(parsed: {
  choices?: Array<{ message?: { content?: unknown } }>;
  content?: Array<{ text?: unknown }>;
}): string {
  const choiceContent = parsed.choices?.[0]?.message?.content;
  if (typeof choiceContent === 'string') return choiceContent;
  if (Array.isArray(choiceContent)) {
    const joined = choiceContent
      .map((part) => (typeof part === 'string' ? part : typeof (part as { text?: unknown })?.text === 'string' ? (part as { text: string }).text : ''))
      .join('');
    if (joined) return joined;
  }
  const anthropicText = parsed.content?.[0]?.text;
  if (typeof anthropicText === 'string') return anthropicText;
  return '';
}

function normalizeClientSandboxPath(rawPath: string): string | null {
  if (
    !rawPath ||
    typeof rawPath !== 'string' ||
    rawPath.includes('\0') ||
    /%00/i.test(rawPath) ||
    /%2e%2e/i.test(rawPath)
  ) {
    return null;
  }
  const cleaned = rawPath.trim().replace(/\\/g, '/');
  if (!cleaned.startsWith('/LokalStudio/') || cleaned === '/LokalStudio/') return null;
  const parts: string[] = [];
  for (const segment of cleaned.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  const normalized = `/${parts.join('/')}`;
  if (
    !normalized.startsWith('/LokalStudio/') ||
    normalized === '/LokalStudio/' ||
    normalized.includes('\0')
  ) {
    return null;
  }
  return normalized;
}

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '10.0.2.2' ||
      host === '10.0.3.2'
    );
  } catch {
    return false;
  }
}

function replaceLocalhostHost(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/^(https?:\/\/)localhost\b/i, '$1127.0.0.1');
}

function buildLocalRagContext(session: ChatSession, query: string): string {
  const attachments = session.attachments ?? [];
  if (attachments.length === 0) return '';
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  const scored: Array<{ source: string; text: string; score: number }> = [];
  for (const att of attachments) {
    for (const chunk of att.chunks ?? []) {
      const lower = chunk.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (lower.includes(term)) score++;
      }
      if (score > 0 || terms.length === 0) {
        scored.push({ source: att.fileName, text: chunk, score });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const fallbackChunks = attachments.flatMap((a) =>
    (a.chunks ?? []).slice(0, 1).map((c) => ({ source: a.fileName, text: c, score: 0 }))
  );
  const top = (scored.length > 0 ? scored : fallbackChunks).slice(0, 4);
  if (top.length === 0) return '';
  return top
    .map((item, i) => `[Attachment ${i + 1}: ${item.source}]\n${item.text.slice(0, 900)}`)
    .join('\n\n');
}

function createSeedState(): StandaloneState {
  const now = Date.now();
  const initialSandboxFiles: SandboxFile[] = [
    {
      path: '/LokalStudio/uploads/product_brief.md',
      name: 'product_brief.md',
      content:
        '# Q4 Hardware Launch Brief\n\nProduct: Precision Tactile Workstation Keyboard\nAudience: Software engineers, technical writers, and studio creators.\nKey Pillars:\n1. Machined anodized aluminum chassis\n2. Low-latency wired + wireless tri-mode switching\n3. Silent tactile switches tuned for long coding sessions\nOffer: Early studio batch ships with custom coiled cable.\n',
      sizeBytes: 312,
      updatedAt: now - 3600_000,
    },
    {
      path: '/LokalStudio/sandbox/launch_notes.txt',
      name: 'launch_notes.txt',
      content:
        'Launch target: Tuesday 09:00 PST.\nPrimary segment: Newsletter subscribers & past hardware buyers.\nReminder: Verify hero image dimensions before scheduling.\n',
      sizeBytes: 158,
      updatedAt: now - 1800_000,
    },
  ];

  const initialChat: ChatSession = {
    id: 'chat-welcome-1',
    title: 'Studio Assistant Session',
    folder: 'General',
    isPinned: false,
    aiMode: 'Local',
    geminiModel: 'gemini-4-hydrogen',
    connectorId: null,
    systemInstruction:
      'You are Lokal Studio, an offline-capable AI assistant focused on clear copywriting, engineering, and verifiable local workspace reasoning.',
    thinkingMode: 'Auto',
    agentMode: 'Off',
    permissionMode: 'Ask',
    attachments: [],
    messages: [],
    createdAt: now,
    updatedAt: now,
  };

  return {
    campaigns: [],
    chats: [initialChat],
    connectors: [],
    models: INITIAL_MODELS,
    sandboxFiles: initialSandboxFiles,
    backups: [],
    auditLog: [
      {
        id: 'audit-init-1',
        taskId: 'system-init',
        toolName: 'workspace_init',
        action: 'Initialize Android on-device sandbox & security policy',
        targetPath: '/LokalStudio/sandbox/',
        permissionResult: 'Allowed',
        userDecision: 'Auto',
        executedAt: now,
        resultSummary: 'Standalone Android storage ready for offline Local AI.',
        brainUsed: 'On-Device',
      },
    ],
    deviceControlLog: [],
    agentTasks: [],
    prompts: DEFAULT_PROMPT_LIBRARY,
    settings: {
      ...DEFAULT_SETTINGS,
      deviceTier: 'low-range',
      freeRamGb: 1.8,
      defaultAiMode: 'Local',
      activeLocalModelId: 'smollm2-360m-instruct',
      localEnginePreference: 'Auto',
      contextWindow: 4096,
    },
  };
}

function readState(): StandaloneState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StandaloneState;
      return {
        ...createSeedState(),
        ...parsed,
        settings: {
          ...DEFAULT_SETTINGS,
          ...(parsed.settings ?? {}),
          devicePermissions: {
            ...DEFAULT_SETTINGS.devicePermissions,
            ...(parsed.settings?.devicePermissions ?? {}),
          },
        },
        models: parsed.models?.length ? parsed.models : INITIAL_MODELS,
        prompts: parsed.prompts?.length ? parsed.prompts : DEFAULT_PROMPT_LIBRARY,
      };
    }
  } catch {
    // Ignore corrupted local storage
  }
  const seeded = createSeedState();
  saveState(seeded);
  return seeded;
}

function saveState(state: StandaloneState): void {
  if (state.auditLog.length > 150) state.auditLog.length = 150;
  if (state.deviceControlLog.length > 150) state.deviceControlLog.length = 150;
  if (state.backups.length > 40) state.backups.length = 40;
  if (state.campaigns.length > 50) state.campaigns.length = 50;
  if (state.agentTasks.length > 100) state.agentTasks.length = 100;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Prune heavy base64 images & excess logs if Android WebView storage quota is tight
    try {
      state.campaigns = state.campaigns.map((c, idx) =>
        idx > 2 && c.imageUrl?.startsWith('data:image/')
          ? {
              ...c,
              imageUrl: null,
              imageError: 'Cleared cached hero image from older campaign to save device storage.',
            }
          : c
      );
      state.auditLog = state.auditLog.slice(0, 40);
      state.deviceControlLog = state.deviceControlLog.slice(0, 40);
      state.backups = state.backups.slice(0, 15);
      state.agentTasks = state.agentTasks.slice(0, 40);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Last-resort trim: keep recent chat messages only
      try {
        state.chats = state.chats.map((c) => ({
          ...c,
          messages: c.messages.slice(-24),
        }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore unrecoverable quota overflow
      }
    }
  }
}

function toPublicSnapshot(state: StandaloneState): WorkspaceSnapshot {
  return {
    ...state,
    connectors: state.connectors.map(({ localApiKey: _omit, ...rest }) => rest),
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildConnectorHeaders(
  authHeaderType: AuthHeaderType,
  apiKey: string,
  customHeaders: Array<{ key: string; value: string }>,
  providerPreset: ProviderPresetName
): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) {
    if (authHeaderType === 'x-api-key') headers['x-api-key'] = apiKey;
    else if (authHeaderType === 'x-goog-api-key') headers['x-goog-api-key'] = apiKey;
    else if (authHeaderType === 'Custom') headers['Authorization'] = apiKey;
    else headers['Authorization'] = `Bearer ${apiKey}`;
  }
  if (providerPreset === 'Anthropic' || authHeaderType === 'x-api-key') {
    headers['anthropic-version'] = '2023-06-01';
  }
  const forbiddenHeaders = new Set([
    'host',
    'content-length',
    'transfer-encoding',
    'connection',
    'keep-alive',
    'upgrade',
  ]);
  for (const h of Array.isArray(customHeaders) ? customHeaders : []) {
    if (!h || typeof h.key !== 'string' || typeof h.value !== 'string') continue;
    const k = h.key.replace(/[\r\n]/g, '').trim();
    const v = h.value.replace(/[\r\n]/g, '').trim();
    if (k && v && !forbiddenHeaders.has(k.toLowerCase())) headers[k] = v;
  }
  return headers;
}

async function callConnectorDirectly(params: {
  rawFetch: typeof window.fetch;
  connector: StandaloneConnector;
  history: ChatMessage[];
  userMessage: string;
  systemInstruction: string;
}): Promise<{ replyText: string; tokensUsed: number; latencyMs: number; costEstimate: number }> {
  const norm = normalizeBaseUrl(
    params.connector.baseUrl,
    params.connector.endpointPath,
    params.connector.providerPreset
  );
  if (!norm.isValid) {
    throw new Error(norm.error ?? 'Invalid connector Base URL');
  }
  const isAnthropic =
    params.connector.providerPreset === 'Anthropic' ||
    norm.fullEndpointUrl.endsWith('/messages');
  const prior = params.history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content }));

  const reqBody = isAnthropic
    ? {
        model: params.connector.modelName,
        system: params.systemInstruction,
        max_tokens: params.connector.maxTokens || 800,
        messages: [...prior, { role: 'user', content: params.userMessage }],
      }
    : {
        model: params.connector.modelName,
        temperature: params.connector.temperature ?? 0.7,
        max_tokens: params.connector.maxTokens ?? 800,
        messages: [
          { role: 'system', content: params.systemInstruction },
          ...prior,
          { role: 'user', content: params.userMessage },
        ],
      };

  const startedAt = Date.now();
  const safeTimeoutMs = clampFiniteNumber(params.connector.timeoutSec, 5, 180, 30) * 1000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeTimeoutMs);
  try {
    const res = await params.rawFetch(norm.fullEndpointUrl, {
      method: 'POST',
      headers: buildConnectorHeaders(
        params.connector.authHeaderType,
        params.connector.localApiKey || '',
        params.connector.customHeaders,
        params.connector.providerPreset
      ),
      body: JSON.stringify(reqBody),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Connector HTTP ${res.status}: ${text.slice(0, 180)}`);
    }
    let parsed: {
      choices?: Array<{ message?: { content?: unknown } }>;
      content?: Array<{ text?: unknown }>;
      usage?: {
        total_tokens?: number;
        prompt_tokens?: number;
        completion_tokens?: number;
        input_tokens?: number;
        output_tokens?: number;
      };
    } = {};
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      throw new Error('Connector returned non-JSON response.');
    }
    const replyText = extractMessageText(parsed);
    const tokensUsed =
      parsed.usage?.total_tokens ??
      (parsed.usage?.prompt_tokens ?? parsed.usage?.input_tokens ?? 0) +
        (parsed.usage?.completion_tokens ?? parsed.usage?.output_tokens ?? 0);
    const isLocal = isLoopbackUrl(norm.fullEndpointUrl);
    const costEstimate = isLocal ? 0 : Number(((tokensUsed / 1000) * 0.0015).toFixed(5));
    return { replyText: replyText.trim(), tokensUsed, latencyMs, costEstimate };
  } finally {
    clearTimeout(timer);
  }
}

async function handleStandaloneApi(
  rawFetch: typeof window.fetch,
  urlPath: string,
  init?: RequestInit
): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const bodyText = typeof init?.body === 'string' ? init.body : '';
  let body: Record<string, unknown> = {};
  if (bodyText) {
    try {
      body = JSON.parse(bodyText) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Malformed JSON payload.' }, 400);
    }
  }
  const state = readState();

  if (urlPath === '/api/workspace' && method === 'GET') {
    return jsonResponse(toPublicSnapshot(state));
  }

  if (urlPath === '/api/workspace/export' && method === 'GET') {
    return new Response(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          app: 'Lokal Studio (Standalone)',
          ...toPublicSnapshot(state),
        },
        null,
        2
      ),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="lokal-studio-workspace.json"',
        },
      }
    );
  }

  if (urlPath === '/api/settings' && method === 'POST') {
    const raw = body as Partial<WorkspaceSettings>;
    const patch: Partial<WorkspaceSettings> = { ...raw };
    if (raw.freeRamGb !== undefined) {
      patch.freeRamGb = clampFiniteNumber(raw.freeRamGb, 0.5, 128, 1.8);
    }
    if (raw.freeStorageGb !== undefined) {
      patch.freeStorageGb = clampFiniteNumber(raw.freeStorageGb, 0.5, 4096, 42);
    }
    if (raw.monthlyCostLimitUsd !== undefined) {
      patch.monthlyCostLimitUsd = clampFiniteNumber(raw.monthlyCostLimitUsd, 0, 100000, 10);
    }
    if (raw.contextWindow !== undefined && ![2048, 4096, 8192].includes(Number(raw.contextWindow))) {
      delete patch.contextWindow;
    }
    if (raw.outputLimit !== undefined && ![300, 800, 1500].includes(Number(raw.outputLimit))) {
      delete patch.outputLimit;
    }
    state.settings = {
      ...state.settings,
      ...patch,
      devicePermissions: {
        ...state.settings.devicePermissions,
        ...(patch.devicePermissions ?? {}),
      },
    };
    saveState(state);
    return jsonResponse({ settings: state.settings });
  }

  if (urlPath === '/api/models/update' && method === 'POST') {
    const models = (body.models as ModelRegistryEntry[]) ?? state.models;
    state.models = models;
    saveState(state);
    return jsonResponse({ models: state.models });
  }

  if (urlPath === '/api/chat/session' && method === 'POST') {
    const session = body as unknown as ChatSession;
    if (!session?.id) {
      return jsonResponse({ error: 'Chat session id is required.' }, 400);
    }
    const idx = state.chats.findIndex((c) => c.id === session.id);
    if (idx >= 0) state.chats[idx] = session;
    else state.chats.unshift(session);
    saveState(state);
    return jsonResponse({ session });
  }

  if (urlPath.startsWith('/api/chat/session/') && method === 'DELETE') {
    const id = decodeURIComponent(urlPath.replace('/api/chat/session/', ''));
    state.chats = state.chats.filter((c) => c.id !== id);
    if (!state.chats.length) state.chats = createSeedState().chats;
    saveState(state);
    return jsonResponse({ deleted: true });
  }

  if (urlPath === '/api/chat/send' && method === 'POST') {
    const sessionId = String(body.sessionId ?? '');
    const message = String(body.message ?? '').trim();
    const session = state.chats.find((c) => c.id === sessionId);
    if (!session || !message) {
      return jsonResponse({ error: 'Chat session not found or empty message.' }, 400);
    }

    const defaultConn = state.connectors.find((c) => c.isDefault && c.isActive);
    const targetConnId =
      session.connectorId ?? (session.aiMode === 'Auto' && defaultConn ? defaultConn.id : null);
    const activeConn = targetConnId
      ? state.connectors.find((c) => c.id === targetConnId)
      : undefined;

    if (!activeConn) {
      return jsonResponse(
        {
          error:
            'Cloud Gemini API requires an online Node server. Switching to On-Device Local AI or configure a Universal Connector.',
          offlineFallbackRecommended: true,
        },
        503
      );
    }

    try {
      const ragContext = buildLocalRagContext(session, message);
      const effectiveSystem = ragContext
        ? `${session.systemInstruction}\n\nAttached Workspace Context:\n${ragContext}`
        : session.systemInstruction;
      const result = await callConnectorDirectly({
        rawFetch,
        connector: activeConn,
        history: session.messages,
        userMessage: message,
        systemInstruction: effectiveSystem,
      });
      const connIdx = state.connectors.findIndex((c) => c.id === activeConn.id);
      if (connIdx >= 0) {
        const cur = state.connectors[connIdx];
        state.connectors[connIdx] = {
          ...cur,
          totalTokensUsed: cur.totalTokensUsed + result.tokensUsed,
          totalCostEstimate: Number((cur.totalCostEstimate + result.costEstimate).toFixed(5)),
          lastLatencyMs: result.latencyMs,
          lastTestStatus: 'OK',
          lastTestAt: Date.now(),
          updatedAt: Date.now(),
        };
      }
      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        content: message,
        createdAt: Date.now(),
      };
      const brainUsed = `${activeConn.name} · ${activeConn.modelName}`;
      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: result.replyText,
        modelUsed: brainUsed,
        connectorId: activeConn.id,
        tokensUsed: result.tokensUsed,
        costEstimate: result.costEstimate,
        crossCheck: runCrossCheckVerification({
          claimsCount: 3,
          sandboxFiles: state.sandboxFiles,
          brainUsed,
          costUsd: result.costEstimate,
        }),
        createdAt: Date.now(),
      };
      const updatedSession: ChatSession = {
        ...session,
        title:
          session.title === 'New Chat' || session.title === 'Studio Assistant Session'
            ? message.split(/\s+/).slice(0, 5).join(' ')
            : session.title,
        messages: [...session.messages, userMsg, assistantMsg],
        updatedAt: Date.now(),
      };
      const idx = state.chats.findIndex((c) => c.id === updatedSession.id);
      if (idx >= 0) state.chats[idx] = updatedSession;
      saveState(state);
      return jsonResponse({
        session: updatedSession,
        thinkingScore: calculateThinkingScore(message, session.attachments.length > 0),
      });
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? `Direct connector request failed (${err.message}). If this endpoint blocks browser CORS, switch to Local AI mode.`
              : 'Connector request failed offline.',
        },
        502
      );
    }
  }

  if (urlPath === '/api/campaigns/generate' && method === 'POST') {
    const connectorId = body.connectorId ? String(body.connectorId) : null;
    const prompt = String(body.prompt ?? '').trim();
    if (!prompt) return jsonResponse({ error: 'Campaign prompt is required.' }, 400);
    const activeConn = connectorId
      ? state.connectors.find((c) => c.id === connectorId)
      : undefined;
    if (!activeConn) {
      return jsonResponse(
        {
          error:
            'Cloud Gemini campaign generation is offline in standalone APK mode. Switch text engine to Local AI or connect a LAN/API endpoint.',
          offlineFallbackRecommended: true,
        },
        503
      );
    }
    try {
      const result = await callConnectorDirectly({
        rawFetch,
        connector: activeConn,
        history: [],
        systemInstruction:
          'Return ONLY valid JSON with keys: subjectLines (array of 3 strings), preheader (string), headline (string), bodyCopy (string), ctaLabel (string), visualPrompt (string). No markdown fences.',
        userMessage: `Prompt: ${prompt}\nAudience: ${String(body.audience ?? '')}\nTone: ${String(body.tone ?? '')}\nChannel: ${String(body.channel ?? 'Email Launch')}`,
      });
      const cleaned = result.replyText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      let parsed: Partial<CampaignBundle> = {};
      try {
        const rawParsed: unknown = JSON.parse(cleaned || '{}');
        if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)) {
          parsed = rawParsed as Partial<CampaignBundle>;
        }
      } catch {
        parsed = { headline: 'Campaign Draft', bodyCopy: result.replyText };
      }
      const campaign: CampaignBundle = {
        id: `cmp-${Date.now().toString(36)}`,
        prompt,
        audience: String(body.audience ?? ''),
        tone: String(body.tone ?? 'Clear and engaging'),
        channel: (body.channel as CampaignBundle['channel']) ?? 'Email Launch',
        textModel: `${activeConn.name} · ${activeConn.modelName}`,
        connectorId: activeConn.id,
        subjectLines: parsed.subjectLines?.length ? parsed.subjectLines : ['Launch Release'],
        selectedSubjectIndex: 0,
        preheader: parsed.preheader ?? '',
        headline: parsed.headline ?? 'Campaign Headline',
        bodyCopy: parsed.bodyCopy ?? result.replyText,
        ctaLabel: parsed.ctaLabel ?? 'Explore Now',
        ctaUrl: 'https://example.com/launch',
        visualPrompt: parsed.visualPrompt ?? prompt,
        imageUrl: null,
        imageError: 'Cloud image generation requires online server; showing offline preview card.',
        imageSize: (body.imageSize as CampaignBundle['imageSize']) ?? '1K',
        aspectRatio: (body.aspectRatio as CampaignBundle['aspectRatio']) ?? '16:9',
        createdAt: Date.now(),
        crossCheck: runCrossCheckVerification({
          claimsCount: 4,
          sandboxFiles: state.sandboxFiles,
          brainUsed: `${activeConn.name} · ${activeConn.modelName}`,
          costUsd: result.costEstimate,
        }),
      };
      const connIdx = state.connectors.findIndex((c) => c.id === activeConn.id);
      if (connIdx >= 0) {
        const cur = state.connectors[connIdx];
        state.connectors[connIdx] = {
          ...cur,
          totalTokensUsed: cur.totalTokensUsed + result.tokensUsed,
          totalCostEstimate: Number((cur.totalCostEstimate + result.costEstimate).toFixed(5)),
          lastLatencyMs: result.latencyMs,
          lastTestStatus: 'OK',
          lastTestAt: Date.now(),
          updatedAt: Date.now(),
        };
      }
      state.campaigns.unshift(campaign);
      saveState(state);
      return jsonResponse({ campaign });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Offline connector campaign failed.' },
        502
      );
    }
  }

  if (urlPath === '/api/campaigns/update' && method === 'POST') {
    const campaign = body as unknown as CampaignBundle;
    if (!campaign?.id) {
      return jsonResponse({ error: 'Campaign id is required.' }, 400);
    }
    const idx = state.campaigns.findIndex((c) => c.id === campaign.id);
    if (idx >= 0) state.campaigns[idx] = campaign;
    else state.campaigns.unshift(campaign);
    saveState(state);
    return jsonResponse({ campaign });
  }

  if (urlPath.startsWith('/api/campaigns/') && method === 'DELETE') {
    const id = decodeURIComponent(urlPath.replace('/api/campaigns/', ''));
    state.campaigns = state.campaigns.filter((c) => c.id !== id);
    saveState(state);
    return jsonResponse({ deleted: true });
  }

  if (urlPath === '/api/prompts' && method === 'POST') {
    const tpl = body as Partial<PromptTemplate>;
    const title = typeof tpl?.title === 'string' ? tpl.title.trim() : '';
    const promptText = typeof tpl?.promptText === 'string' ? tpl.promptText.trim() : '';
    if (!title || !promptText) {
      return jsonResponse({ error: 'Title and promptText are required.' }, 400);
    }
    const id =
      typeof tpl.id === 'string' && tpl.id.trim()
        ? tpl.id.trim()
        : `prompt-${Date.now().toString(36)}`;
    const normalized: PromptTemplate = {
      id,
      title,
      category: tpl.category ?? 'Campaign',
      promptText,
    };
    const idx = state.prompts.findIndex((p) => p.id === id);
    if (idx >= 0) state.prompts[idx] = normalized;
    else state.prompts.unshift(normalized);
    saveState(state);
    return jsonResponse({ prompts: state.prompts });
  }

  if (urlPath.startsWith('/api/prompts/') && method === 'DELETE') {
    const id = decodeURIComponent(urlPath.replace('/api/prompts/', ''));
    state.prompts = state.prompts.filter((p) => p.id !== id);
    saveState(state);
    return jsonResponse({ prompts: state.prompts });
  }

  if (urlPath === '/api/sandbox/file' && method === 'POST') {
    const safePath = normalizeClientSandboxPath(String(body.filePath ?? ''));
    const content = String(body.content ?? '');
    if (!safePath) {
      return jsonResponse({ error: 'Normalized path must stay inside /LokalStudio/ sandbox.' }, 403);
    }
    const existing = state.sandboxFiles.find((f) => f.path === safePath);
    let backup;
    if (existing) {
      backup = {
        id: `bak-${Date.now()}`,
        originalPath: safePath,
        backupPath: `/LokalStudio/.backups/${Date.now()}-${existing.name}`,
        previousContent: existing.content,
        createdAt: Date.now(),
        taskId: String(body.taskId ?? 'manual'),
      };
      state.backups.unshift(backup);
    }
    const updated: SandboxFile = {
      path: safePath,
      name: safePath.split('/').pop() || 'file.txt',
      content,
      sizeBytes: new Blob([content]).size,
      updatedAt: Date.now(),
    };
    state.sandboxFiles = [
      updated,
      ...state.sandboxFiles.filter((f) => f.path !== safePath),
    ];
    saveState(state);
    return jsonResponse({ file: updated, backup });
  }

  if (urlPath === '/api/sandbox/file' && method === 'DELETE') {
    const safePath = normalizeClientSandboxPath(String(body.filePath ?? ''));
    if (!safePath) return jsonResponse({ error: 'Valid /LokalStudio/ filePath required.' }, 400);
    const existing = state.sandboxFiles.find((f) => f.path === safePath);
    if (!existing) return jsonResponse({ error: 'File not found.' }, 404);
    const backup = {
      id: `bak-${Date.now()}`,
      originalPath: safePath,
      backupPath: `/LokalStudio/.backups/${Date.now()}-${existing.name}`,
      previousContent: existing.content,
      createdAt: Date.now(),
      taskId: 'delete',
    };
    state.backups.unshift(backup);
    state.sandboxFiles = state.sandboxFiles.filter((f) => f.path !== safePath);
    saveState(state);
    return jsonResponse({ deleted: true, backup });
  }

  if (urlPath === '/api/sandbox/restore' && method === 'POST') {
    const backupId = String(body.backupId ?? '');
    const bak = state.backups.find((b) => b.id === backupId);
    if (!bak) {
      return jsonResponse({ error: 'Backup not found.' }, 404);
    }
    const restored: SandboxFile = {
      path: bak.originalPath,
      name: bak.originalPath.split('/').pop() || 'file.txt',
      content: bak.previousContent,
      sizeBytes: new Blob([bak.previousContent]).size,
      updatedAt: Date.now(),
    };
    state.sandboxFiles = [
      restored,
      ...state.sandboxFiles.filter((f) => f.path !== bak.originalPath),
    ];
    saveState(state);
    return jsonResponse({ file: restored });
  }

  if (urlPath === '/api/agent/task' && method === 'POST') {
    const task = body as unknown as AgentTask;
    if (!task?.id) {
      return jsonResponse({ error: 'Agent task id is required.' }, 400);
    }
    const idx = state.agentTasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) state.agentTasks[idx] = task;
    else state.agentTasks.unshift(task);
    saveState(state);
    return jsonResponse({ task });
  }

  if (urlPath === '/api/agent/emergency-stop' && method === 'POST') {
    state.settings.emergencyStopped = true;
    state.agentTasks = state.agentTasks.map((t) =>
      t.status === 'Running' || t.status === 'Waiting Approval' || t.status === 'Planning'
        ? { ...t, status: 'Cancelled', updatedAt: Date.now() }
        : t
    );
    saveState(state);
    return jsonResponse({ tasks: state.agentTasks, stopped: true });
  }

  if (urlPath === '/api/device/log' && method === 'POST') {
    const allowedPerm = new Set(['Allowed', 'Asked', 'Denied', 'Blocked']);
    const allowedDecision = new Set(['Allow Once', 'Allow Always', 'Deny', 'Emergency Stop']);
    const perm = typeof body.permissionResult === 'string' && allowedPerm.has(body.permissionResult)
      ? (body.permissionResult as DeviceControlLogEntry['permissionResult'])
      : 'Asked';
    const decision = typeof body.userDecision === 'string' && allowedDecision.has(body.userDecision)
      ? (body.userDecision as DeviceControlLogEntry['userDecision'])
      : 'Deny';
    const entry: DeviceControlLogEntry = {
      id: `dev-${Date.now()}`,
      executedAt: Date.now(),
      taskId: typeof body.taskId === 'string' && body.taskId.trim() ? body.taskId : `dev-${Date.now()}`,
      category: (typeof body.category === 'string' ? body.category : 'File Control') as DeviceControlLogEntry['category'],
      deviceAction: typeof body.deviceAction === 'string' ? body.deviceAction : 'Device action',
      target: typeof body.target === 'string' ? body.target : '/LokalStudio/',
      permissionResult: perm,
      userDecision: decision,
      resultSummary: typeof body.resultSummary === 'string' ? body.resultSummary : '',
    };
    state.deviceControlLog.unshift(entry);
    saveState(state);
    return jsonResponse({ entry });
  }

  if (urlPath === '/api/terminal/log' && method === 'POST') {
    const command = String(body.command ?? '').trim();
    const blocked = isTerminalCommandBlocked(command);
    const entry: WorkspaceSnapshot['auditLog'][number] = {
      id: `audit-${Date.now()}`,
      executedAt: Date.now(),
      taskId: `term-${Date.now()}`,
      toolName: 'terminal_run',
      action: command || '(empty)',
      targetPath: '/LokalStudio/sandbox/',
      permissionResult: blocked ? 'Blocked' : 'Allowed',
      userDecision: blocked ? 'Denied' : 'Allowed',
      resultSummary: String(body.resultSummary ?? '').trim(),
      brainUsed: String(body.brainUsed ?? 'Terminal'),
    };
    state.auditLog.unshift(entry);
    saveState(state);
    return jsonResponse({ entry });
  }

  if (urlPath === '/api/local/probe' && method === 'GET') {
    const results: LocalhostServerTarget[] = await Promise.all(
      DEFAULT_LOCALHOST_TARGETS.map(async (target) => {
        const started = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 900);
        try {
          const probeUrl =
            target.id === 'ollama'
              ? 'http://127.0.0.1:11434/api/tags'
              : `${replaceLocalhostHost(target.baseUrl)}/models`;
          const resp = await rawFetch(probeUrl, { signal: controller.signal });
          clearTimeout(timer);
          if (!resp.ok) {
            return { ...target, online: false, models: [], source: 'browser' as const };
          }
          const raw = await resp.text();
          let json: {
            models?: Array<{ name?: string }>;
            data?: Array<{ id?: string }>;
          } = {};
          try {
            json = JSON.parse(raw) as typeof json;
          } catch {
            return { ...target, online: false, models: [], source: 'browser' as const };
          }
          const discovered =
            target.id === 'ollama'
              ? (Array.isArray(json.models) ? json.models : []).map((m) => m?.name || '').filter(Boolean)
              : (Array.isArray(json.data) ? json.data : []).map((m) => m?.id || '').filter(Boolean);
          return {
            ...target,
            online: true,
            models: discovered,
            latencyMs: Date.now() - started,
            source: 'browser' as const,
          };
        } catch {
          clearTimeout(timer);
          return { ...target, online: false, models: [], source: 'browser' as const };
        }
      })
    );
    return jsonResponse({ servers: results });
  }

  if (urlPath === '/api/local/chat' && method === 'POST') {
    const baseUrl = String(body.baseUrl ?? '').trim();
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return jsonResponse({ error: 'baseUrl and non-empty messages array are required.' }, 400);
    }
    if (!baseUrl || !isLoopbackUrl(baseUrl)) {
      return jsonResponse(
        { error: 'Only loopback URLs (localhost, 127.0.0.1, [::1], 10.0.2.2) are permitted for local chat.' },
        403
      );
    }
    const endpoint = `${replaceLocalhostHost(baseUrl)}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      const resp = await rawFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: body.model,
          messages: body.messages,
          temperature: clampFiniteNumber(body.temperature, 0, 2, 0.6),
          max_tokens: Math.round(clampFiniteNumber(body.maxTokens, 16, 8192, 800)),
          stream: false,
        }),
      });
      const rawText = await resp.text();
      let json: {
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: { total_tokens?: number };
        model?: string;
        error?: { message?: string };
      } = {};
      try {
        json = JSON.parse(rawText) as typeof json;
      } catch {
        return jsonResponse({ error: `Non-JSON response from ${baseUrl}` }, 502);
      }
      if (!resp.ok) return jsonResponse(json, resp.status);
      const replyText = extractMessageText(json);
      return jsonResponse({
        replyText,
        tokensUsed: Number(json?.usage?.total_tokens ?? 0),
        model: json?.model || String(body.model ?? 'localhost'),
      });
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? `Localhost server unreachable on device: ${err.message}`
              : 'Localhost server unreachable.',
        },
        503
      );
    } finally {
      clearTimeout(timer);
    }
  }

  if (urlPath === '/api/connectors/fetch-models' && method === 'POST') {
    const baseUrl = String(body.baseUrl ?? '');
    const providerPreset = (body.providerPreset as ProviderPresetName) ?? 'Custom';
    const norm = normalizeBaseUrl(baseUrl, '/models', providerPreset);
    if (!norm.isValid) {
      return jsonResponse({ models: [], modelsUrl: '', error: norm.error });
    }
    const connectorId = body.connectorId ? String(body.connectorId) : '';
    const resolvedKey =
      String(body.apiKey ?? '') ||
      (connectorId ? state.connectors.find((c) => c.id === connectorId)?.localApiKey ?? '' : '');
    const modelsUrl = `${norm.normalizedBaseUrl.split('?')[0]}/models`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await rawFetch(modelsUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: buildConnectorHeaders(
          (body.authHeaderType as AuthHeaderType) ?? 'Bearer',
          resolvedKey,
          Array.isArray(body.customHeaders)
            ? (body.customHeaders as Array<{ key: string; value: string }>)
            : [],
          providerPreset
        ),
      });
      const text = await res.text();
      if (!res.ok) {
        return jsonResponse({ models: [], modelsUrl, error: `HTTP ${res.status}: ${text.slice(0, 140)}` });
      }
      let json: {
        data?: Array<{ id?: string }>;
        models?: Array<{ id?: string; name?: string }>;
      };
      try {
        json = JSON.parse(text) as typeof json;
      } catch {
        return jsonResponse({
          models: [],
          modelsUrl,
          error: 'Endpoint returned a non-JSON response.',
        });
      }
      const models = Array.isArray(json.data)
        ? json.data.map((m) => (typeof m?.id === 'string' ? m.id : '')).filter(Boolean)
        : Array.isArray(json.models)
          ? json.models
              .map((m) => (typeof m?.id === 'string' ? m.id : typeof m?.name === 'string' ? m.name : ''))
              .filter(Boolean)
          : [];
      return jsonResponse({ models: models.slice(0, 80), modelsUrl });
    } catch (err) {
      return jsonResponse({
        models: [],
        modelsUrl,
        error:
          err instanceof Error
            ? `Direct fetch blocked or unreachable (${err.message})`
            : 'Unable to reach endpoint directly.',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  if (urlPath === '/api/connectors/test' && method === 'POST') {
    const connectorId = body.connectorId ? String(body.connectorId) : '';
    const existingConn = connectorId
      ? state.connectors.find((c) => c.id === connectorId)
      : undefined;
    const tempConn: StandaloneConnector = {
      id: connectorId || 'test',
      name: 'Test',
      providerPreset: (body.providerPreset as ProviderPresetName) ?? 'Custom',
      baseUrl: String(body.baseUrl ?? ''),
      endpointPath: String(body.endpointPath ?? '/chat/completions'),
      authHeaderType: (body.authHeaderType as AuthHeaderType) ?? 'Bearer',
      maskedKeyPreview: '',
      hasApiKey: true,
      modelName: String(body.modelName ?? ''),
      availableModels: [],
      customHeaders: Array.isArray(body.customHeaders)
        ? (body.customHeaders as Array<{ key: string; value: string }>)
        : [],
      temperature: 0,
      maxTokens: 16,
      timeoutSec: Number(body.timeoutSec ?? 25),
      supportsTools: false,
      supportsVision: false,
      isActive: true,
      isDefault: false,
      lastTestStatus: 'UNTESTED',
      totalTokensUsed: 0,
      totalCostEstimate: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      localApiKey: String(body.apiKey ?? '') || existingConn?.localApiKey || '',
    };
    const normTest = normalizeBaseUrl(
      tempConn.baseUrl,
      tempConn.endpointPath,
      tempConn.providerPreset
    );
    const displayUrl = normTest.isValid
      ? normTest.fullEndpointUrl
      : tempConn.baseUrl + tempConn.endpointPath;
    const started = Date.now();
    try {
      const result = await callConnectorDirectly({
        rawFetch,
        connector: tempConn,
        history: [],
        userMessage: 'Hello, test connection',
        systemInstruction: 'Reply concisely with OK.',
      });
      return jsonResponse({
        status: 'OK',
        latencyMs: result.latencyMs,
        fullUrl: displayUrl,
        modelsFound: [],
        modelListed: false,
        responsePreview: result.replyText.slice(0, 180),
        message: `Direct device connection OK (${result.latencyMs}ms).`,
      });
    } catch (err) {
      return jsonResponse({
        status: 'FAILED',
        latencyMs: Date.now() - started,
        fullUrl: displayUrl,
        modelsFound: [],
        modelListed: false,
        responsePreview: '',
        message:
          err instanceof Error
            ? `Direct test failed (${err.message}). If provider forbids browser CORS, use a CORS-enabled gateway or Local AI.`
            : 'Direct test failed.',
      });
    }
  }

  if (urlPath === '/api/connectors' && method === 'POST') {
    const incoming = body as Record<string, unknown>;
    const cleanName = String(incoming.name ?? '').trim();
    const cleanModelName = String(incoming.modelName ?? '').trim();
    const rawBaseUrl = String(incoming.baseUrl ?? '');
    if (!cleanName || !rawBaseUrl.trim() || !cleanModelName) {
      return jsonResponse({ error: 'Name, Base URL, and Model Name are required.' }, 400);
    }
    const providerPreset =
      (incoming.providerPreset as ConnectorConfig['providerPreset']) ?? 'Custom';
    const endpointPath = String(incoming.endpointPath ?? '/chat/completions');
    const norm = normalizeBaseUrl(rawBaseUrl, endpointPath, providerPreset);
    if (!norm.isValid) {
      return jsonResponse({ error: norm.error ?? 'Invalid Base URL.' }, 400);
    }

    const id = String(incoming.id ?? `conn-${Date.now()}`);
    const apiKey = String(incoming.apiKey ?? '').trim();
    const existing = state.connectors.find((c) => c.id === id);
    const now = Date.now();
    const saved: StandaloneConnector = {
      id,
      name: cleanName,
      providerPreset,
      baseUrl: norm.normalizedBaseUrl,
      endpointPath,
      authHeaderType:
        (incoming.authHeaderType as ConnectorConfig['authHeaderType']) ?? 'Bearer',
      maskedKeyPreview: apiKey
        ? apiKey.length <= 7
          ? `${apiKey.slice(0, 2)}...`
          : `${apiKey.slice(0, 3)}...${apiKey.slice(-4)}`
        : existing?.maskedKeyPreview ?? 'none',
      hasApiKey: Boolean(apiKey || existing?.localApiKey),
      modelName: cleanModelName,
      availableModels: Array.isArray(incoming.availableModels)
        ? (incoming.availableModels as string[])
        : existing?.availableModels ?? [],
      customHeaders: Array.isArray(incoming.customHeaders)
        ? (incoming.customHeaders as Array<{ key: string; value: string }>)
        : existing?.customHeaders ?? [],
      temperature: clampFiniteNumber(incoming.temperature, 0, 2, existing?.temperature ?? 0.6),
      maxTokens: Math.round(clampFiniteNumber(incoming.maxTokens, 64, 32768, existing?.maxTokens ?? 1024)),
      timeoutSec: Math.round(clampFiniteNumber(incoming.timeoutSec, 5, 180, existing?.timeoutSec ?? 30)),
      supportsTools: Boolean(incoming.supportsTools ?? existing?.supportsTools ?? false),
      supportsVision: Boolean(incoming.supportsVision ?? existing?.supportsVision ?? false),
      isDefault: Boolean(incoming.isDefault ?? existing?.isDefault ?? state.connectors.length === 0),
      isActive: incoming.isActive !== false,
      lastTestStatus: existing?.lastTestStatus ?? 'UNTESTED',
      lastLatencyMs: existing?.lastLatencyMs,
      lastTestAt: existing?.lastTestAt,
      totalTokensUsed: existing?.totalTokensUsed ?? 0,
      totalCostEstimate: existing?.totalCostEstimate ?? 0,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      localApiKey: apiKey || existing?.localApiKey || '',
    };
    if (saved.isDefault) {
      state.connectors = state.connectors.map((c) => ({ ...c, isDefault: false }));
    }
    const idx = state.connectors.findIndex((c) => c.id === id);
    if (idx >= 0) state.connectors[idx] = saved;
    else state.connectors.unshift(saved);
    saveState(state);
    const { localApiKey: _omit, ...publicConn } = saved;
    return jsonResponse({ connector: publicConn });
  }

  if (urlPath.endsWith('/default') && urlPath.startsWith('/api/connectors/') && method === 'POST') {
    const id = decodeURIComponent(
      urlPath.replace('/api/connectors/', '').replace('/default', '')
    );
    const exists = state.connectors.some((c) => c.id === id);
    if (!exists) return jsonResponse({ error: 'Connector not found' }, 404);
    state.connectors = state.connectors.map((c) => ({ ...c, isDefault: c.id === id }));
    saveState(state);
    const updated = state.connectors.find((c) => c.id === id)!;
    const { localApiKey: _omit, ...publicConn } = updated;
    return jsonResponse({ connector: publicConn });
  }

  if (urlPath.startsWith('/api/connectors/') && method === 'DELETE') {
    const id = decodeURIComponent(urlPath.replace('/api/connectors/', ''));
    const removed = state.connectors.find((c) => c.id === id);
    if (!removed) return jsonResponse({ deleted: false });
    state.connectors = state.connectors.filter((c) => c.id !== id);
    if (removed.isDefault && state.connectors.length > 0 && !state.connectors.some((c) => c.isDefault)) {
      state.connectors[0] = { ...state.connectors[0], isDefault: true };
    }
    state.chats = state.chats.map((chat) =>
      chat.connectorId === id ? { ...chat, connectorId: null } : chat
    );
    saveState(state);
    return jsonResponse({ deleted: true });
  }

  return jsonResponse(
    {
      error:
        'This cloud endpoint requires a running Node server. Switch to Local AI mode (WebGPU / CPU WASM / localhost) to run offline.',
      offlineFallbackRecommended: true,
    },
    503
  );
}

let standaloneActive = false;

export function isStandaloneOfflineMode(): boolean {
  return standaloneActive;
}

export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const nativeFetch = window.fetch.bind(window);
  if (!input.startsWith('/api/')) {
    return nativeFetch(input, init);
  }

  if (standaloneActive || isCapacitorAndroidRuntime()) {
    standaloneActive = true;
    return handleStandaloneApi(nativeFetch, input.split('?')[0], init);
  }

  try {
    const resp = await nativeFetch(input, init);
    const contentType = resp.headers.get('content-type') || '';
    const isBinaryDownload = input.includes('/export.zip') || contentType.includes('application/zip');
    if (
      !isBinaryDownload &&
      (contentType.includes('text/html') ||
        (input === '/api/workspace' && (!resp.ok || !contentType.includes('application/json'))))
    ) {
      standaloneActive = true;
      return handleStandaloneApi(nativeFetch, input.split('?')[0], init);
    }
    return resp;
  } catch {
    standaloneActive = true;
    return handleStandaloneApi(nativeFetch, input.split('?')[0], init);
  }
}
