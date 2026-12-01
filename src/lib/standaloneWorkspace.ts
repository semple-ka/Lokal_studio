import type {
  AgentTask,
  CampaignBundle,
  ChatSession,
  ConnectorConfig,
  DeviceControlLogEntry,
  LocalhostServerTarget,
  ModelRegistryEntry,
  PromptTemplate,
  SandboxFile,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../types/studio';
import {
  DEFAULT_LOCALHOST_TARGETS,
  DEFAULT_PROMPT_LIBRARY,
  DEFAULT_SETTINGS,
  INITIAL_MODELS,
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
    };
  }
}

export function isCapacitorAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.());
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
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota overflow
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

async function handleStandaloneApi(
  rawFetch: typeof window.fetch,
  urlPath: string,
  init?: RequestInit
): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const bodyText = typeof init?.body === 'string' ? init.body : '';
  const body = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
  const state = readState();

  if (urlPath === '/api/workspace' && method === 'GET') {
    return jsonResponse(toPublicSnapshot(state));
  }

  if (urlPath === '/api/workspace/export' && method === 'GET') {
    return new Response(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          app: 'Lokal Studio (Android Standalone)',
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
    state.settings = { ...state.settings, ...(body as Partial<WorkspaceSettings>) };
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
    const idx = state.chats.findIndex((c) => c.id === session.id);
    if (idx >= 0) state.chats[idx] = session;
    else state.chats.unshift(session);
    saveState(state);
    return jsonResponse({ chat: session });
  }

  if (urlPath.startsWith('/api/chat/session/') && method === 'DELETE') {
    const id = decodeURIComponent(urlPath.replace('/api/chat/session/', ''));
    state.chats = state.chats.filter((c) => c.id !== id);
    if (!state.chats.length) state.chats = createSeedState().chats;
    saveState(state);
    return jsonResponse({ ok: true });
  }

  if (urlPath === '/api/campaigns/update' && method === 'POST') {
    const campaign = body as unknown as CampaignBundle;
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
    return jsonResponse({ ok: true });
  }

  if (urlPath === '/api/prompts' && method === 'POST') {
    const tpl = body as unknown as PromptTemplate;
    const idx = state.prompts.findIndex((p) => p.id === tpl.id);
    if (idx >= 0) state.prompts[idx] = tpl;
    else state.prompts.unshift(tpl);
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
    const filePath = String(body.filePath ?? '');
    const content = String(body.content ?? '');
    if (!filePath.startsWith('/LokalStudio/')) {
      return jsonResponse({ error: 'Path must stay inside /LokalStudio/ sandbox.' }, 403);
    }
    const existing = state.sandboxFiles.find((f) => f.path === filePath);
    if (existing) {
      state.backups.unshift({
        id: `bak-${Date.now()}`,
        originalPath: filePath,
        backupPath: `/LokalStudio/.backups/${Date.now()}-${existing.name}`,
        previousContent: existing.content,
        createdAt: Date.now(),
        taskId: String(body.taskId ?? 'manual'),
      });
    }
    const updated: SandboxFile = {
      path: filePath,
      name: filePath.split('/').pop() || 'file.txt',
      content,
      sizeBytes: new Blob([content]).size,
      updatedAt: Date.now(),
    };
    state.sandboxFiles = [
      updated,
      ...state.sandboxFiles.filter((f) => f.path !== filePath),
    ];
    saveState(state);
    return jsonResponse({ file: updated });
  }

  if (urlPath === '/api/sandbox/file' && method === 'DELETE') {
    const filePath = String(body.filePath ?? '');
    const existing = state.sandboxFiles.find((f) => f.path === filePath);
    if (existing) {
      state.backups.unshift({
        id: `bak-${Date.now()}`,
        originalPath: filePath,
        backupPath: `/LokalStudio/.backups/${Date.now()}-${existing.name}`,
        previousContent: existing.content,
        createdAt: Date.now(),
        taskId: 'delete',
      });
    }
    state.sandboxFiles = state.sandboxFiles.filter((f) => f.path !== filePath);
    saveState(state);
    return jsonResponse({ ok: true });
  }

  if (urlPath === '/api/sandbox/restore' && method === 'POST') {
    const backupId = String(body.backupId ?? '');
    const bak = state.backups.find((b) => b.id === backupId);
    if (bak) {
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
    }
    return jsonResponse({ ok: true });
  }

  if (urlPath === '/api/agent/task' && method === 'POST') {
    const task = body as unknown as AgentTask;
    const idx = state.agentTasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) state.agentTasks[idx] = task;
    else state.agentTasks.unshift(task);
    saveState(state);
    return jsonResponse({ task });
  }

  if (urlPath === '/api/agent/emergency-stop' && method === 'POST') {
    state.agentTasks = state.agentTasks.map((t) =>
      t.status === 'Running' || t.status === 'Waiting Approval'
        ? { ...t, status: 'Cancelled' }
        : t
    );
    saveState(state);
    return jsonResponse({ tasks: state.agentTasks, stopped: true });
  }

  if (urlPath === '/api/device/log' && method === 'POST') {
    const entry: DeviceControlLogEntry = {
      id: `dev-${Date.now()}`,
      executedAt: Date.now(),
      ...(body as Omit<DeviceControlLogEntry, 'id' | 'executedAt'>),
    };
    state.deviceControlLog.unshift(entry);
    saveState(state);
    return jsonResponse({ entry });
  }

  if (urlPath === '/api/terminal/log' && method === 'POST') {
    const entry = {
      id: `audit-${Date.now()}`,
      executedAt: Date.now(),
      taskId: 'terminal',
      toolName: 'terminal',
      permissionResult: 'Allowed' as const,
      userDecision: 'Auto' as const,
      ...body,
    };
    state.auditLog.unshift(entry as WorkspaceSnapshot['auditLog'][number]);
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
              : `${target.baseUrl.replace('localhost', '127.0.0.1')}/models`;
          const resp = await rawFetch(probeUrl, { signal: controller.signal });
          clearTimeout(timer);
          if (!resp.ok) {
            return { ...target, online: false, models: [], source: 'browser' as const };
          }
          const json = (await resp.json()) as {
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
    const baseUrl = String(body.baseUrl ?? '');
    const endpoint = `${baseUrl.replace(/\/+$/, '').replace('localhost', '127.0.0.1')}/chat/completions`;
    try {
      const resp = await rawFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: body.model,
          messages: body.messages,
          temperature: body.temperature ?? 0.6,
          max_tokens: body.maxTokens ?? 800,
          stream: false,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) return jsonResponse(json, resp.status);
      const replyText = json?.choices?.[0]?.message?.content ?? '';
      return jsonResponse({
        replyText,
        tokensUsed: Number(json?.usage?.total_tokens ?? 0),
        modelUsed: String(body.model ?? 'localhost'),
      });
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? `Localhost server unreachable on Android: ${err.message}`
              : 'Localhost server unreachable.',
        },
        503
      );
    }
  }

  if (urlPath === '/api/connectors' && method === 'POST') {
    const incoming = body as Record<string, unknown>;
    const id = String(incoming.id ?? `conn-${Date.now()}`);
    const apiKey = String(incoming.apiKey ?? '');
    const existing = state.connectors.find((c) => c.id === id);
    const now = Date.now();
    const saved: StandaloneConnector = {
      id,
      name: String(incoming.name ?? 'Custom Connector'),
      providerPreset:
        (incoming.providerPreset as ConnectorConfig['providerPreset']) ?? 'Custom OpenAI-Compatible',
      baseUrl: String(incoming.baseUrl ?? ''),
      endpointPath: String(incoming.endpointPath ?? '/chat/completions'),
      authHeaderType:
        (incoming.authHeaderType as ConnectorConfig['authHeaderType']) ?? 'Bearer',
      maskedKeyPreview: apiKey
        ? `${apiKey.slice(0, 3)}...${apiKey.slice(-4)}`
        : existing?.maskedKeyPreview ?? 'none',
      hasApiKey: Boolean(apiKey || existing?.localApiKey),
      modelName: String(incoming.modelName ?? ''),
      availableModels: Array.isArray(incoming.availableModels)
        ? (incoming.availableModels as string[])
        : existing?.availableModels ?? [],
      customHeaders: Array.isArray(incoming.customHeaders)
        ? (incoming.customHeaders as Array<{ key: string; value: string }>)
        : existing?.customHeaders ?? [],
      temperature: Number(incoming.temperature ?? existing?.temperature ?? 0.6),
      maxTokens: Number(incoming.maxTokens ?? existing?.maxTokens ?? 1024),
      timeoutSec: Number(incoming.timeoutSec ?? existing?.timeoutSec ?? 30),
      supportsTools: Boolean(incoming.supportsTools ?? existing?.supportsTools ?? false),
      supportsVision: Boolean(incoming.supportsVision ?? existing?.supportsVision ?? false),
      isDefault: Boolean(incoming.isDefault),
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
    else state.connectors.push(saved);
    saveState(state);
    const { localApiKey: _omit, ...publicConn } = saved;
    return jsonResponse({ connector: publicConn });
  }

  if (urlPath.endsWith('/default') && urlPath.startsWith('/api/connectors/') && method === 'POST') {
    const id = decodeURIComponent(
      urlPath.replace('/api/connectors/', '').replace('/default', '')
    );
    state.connectors = state.connectors.map((c) => ({ ...c, isDefault: c.id === id }));
    saveState(state);
    const updated = state.connectors.find((c) => c.id === id);
    if (!updated) return jsonResponse({ error: 'Connector not found' }, 404);
    const { localApiKey: _omit, ...publicConn } = updated;
    return jsonResponse({ connector: publicConn });
  }

  if (urlPath.startsWith('/api/connectors/') && method === 'DELETE') {
    const id = decodeURIComponent(urlPath.replace('/api/connectors/', ''));
    state.connectors = state.connectors.filter((c) => c.id !== id);
    saveState(state);
    return jsonResponse({ ok: true });
  }

  return jsonResponse(
    {
      error:
        'Cloud backend endpoints require a running Node server. Switch to Local AI mode (WebGPU / CPU WASM / Termux localhost) to run 100% offline inside the Android APK.',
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
    if (input === '/api/workspace' && (!resp.ok || !contentType.includes('application/json'))) {
      standaloneActive = true;
      return handleStandaloneApi(nativeFetch, '/api/workspace', init);
    }
    return resp;
  } catch {
    standaloneActive = true;
    return handleStandaloneApi(nativeFetch, input.split('?')[0], init);
  }
}
