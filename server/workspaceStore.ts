import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentTask,
  AuditLogEntry,
  BackupEntry,
  CampaignBundle,
  ChatSession,
  ConnectorConfig,
  DeviceControlLogEntry,
  ModelRegistryEntry,
  PromptTemplate,
  SandboxFile,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../src/types/studio.ts';
import {
  DEFAULT_PROMPT_LIBRARY,
  DEFAULT_SETTINGS,
  INITIAL_MODELS,
} from '../src/lib/studioLogic.ts';

interface StoredConnector extends ConnectorConfig {
  encryptedApiKey?: string;
}

interface PersistedData extends Omit<WorkspaceSnapshot, 'connectors'> {
  connectors: StoredConnector[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const WORKSPACE_FILE = path.join(DATA_DIR, 'workspace.json');

export function normalizeSandboxPath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (rawPath.includes('\0') || /%00/i.test(rawPath) || /%2e%2e/i.test(rawPath)) {
    return null;
  }
  const replaced = rawPath.trim().replace(/\\/g, '/');
  if (!replaced.startsWith('/')) return null;
  const normalized = path.posix.normalize(replaced);
  if (
    !normalized.startsWith('/LokalStudio/') ||
    normalized === '/LokalStudio/' ||
    normalized.includes('\0')
  ) {
    return null;
  }
  return normalized;
}

const VAULT_KEY_FILE = path.join(DATA_DIR, '.vault.key');
let cachedLocalVaultKey: Buffer | null = null;

function loadOrCreateLocalVaultKey(): Buffer {
  if (cachedLocalVaultKey) return cachedLocalVaultKey;
  try {
    if (fs.existsSync(VAULT_KEY_FILE)) {
      const existingHex = fs.readFileSync(VAULT_KEY_FILE, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(existingHex)) {
        cachedLocalVaultKey = Buffer.from(existingHex, 'hex');
        return cachedLocalVaultKey;
      }
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const generated = crypto.randomBytes(32);
    try {
      fs.writeFileSync(VAULT_KEY_FILE, `${generated.toString('hex')}\n`, {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx',
      });
      cachedLocalVaultKey = generated;
    } catch (writeErr: unknown) {
      if ((writeErr as NodeJS.ErrnoException)?.code === 'EEXIST') {
        const existingHex = fs.readFileSync(VAULT_KEY_FILE, 'utf8').trim();
        if (/^[0-9a-f]{64}$/i.test(existingHex)) {
          cachedLocalVaultKey = Buffer.from(existingHex, 'hex');
          return cachedLocalVaultKey;
        }
      }
      cachedLocalVaultKey = generated;
    }
    return cachedLocalVaultKey;
  } catch {
    cachedLocalVaultKey = crypto.randomBytes(32);
    return cachedLocalVaultKey;
  }
}

function deriveKey(): Buffer {
  const seed = process.env.CONNECTOR_ENCRYPTION_SECRET || process.env.GEMINI_API_KEY;
  if (seed) {
    return crypto.createHash('sha256').update(seed).digest();
  }
  return loadOrCreateLocalVaultKey();
}

export function encryptSecret(plainText: string): string {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText: string): string {
  if (!cipherText) return '';
  try {
    const [ivHex, tagHex, dataHex] = cipherText.split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      deriveKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'none';
  if (trimmed === 'unused') return 'unused';
  if (trimmed.length <= 7) return `${trimmed.slice(0, 2)}...`;
  return `${trimmed.slice(0, 3)}...${trimmed.slice(-4)}`;
}

function createInitialData(): PersistedData {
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
    aiMode: 'Auto',
    geminiModel: 'gemini-4-hydrogen',
    connectorId: null,
    systemInstruction:
      'You are Lokal Studio, an AI assistant focused on clear, accurate copywriting, engineering, and verifiable local workspace reasoning.',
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
        action: 'Initialize /LokalStudio/ virtual sandbox & security policy',
        targetPath: '/LokalStudio/sandbox/',
        permissionResult: 'Allowed',
        userDecision: 'Auto',
        executedAt: now,
        resultSummary: 'Created sandbox workspace with default Ask permission policy.',
        brainUsed: 'System',
      },
    ],
    deviceControlLog: [],
    agentTasks: [],
    prompts: DEFAULT_PROMPT_LIBRARY,
    settings: DEFAULT_SETTINGS,
  };
}

let cachedData: PersistedData | null = null;

function ensureLoaded(): PersistedData {
  if (cachedData) return cachedData;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(WORKSPACE_FILE)) {
    try {
      const raw = fs.readFileSync(WORKSPACE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedData;

      // Migrate settings with newly added fields
      parsed.settings = {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
        devicePermissions: {
          ...DEFAULT_SETTINGS.devicePermissions,
          ...(parsed.settings?.devicePermissions ?? {}),
        },
      };

      // Merge any newly added core models (Qwen 3 0.5B, SmolLM2 360M, Llama 3.2 1B)
      const existingById = new Map((parsed.models ?? []).map((m) => [m.id, m]));
      const mergedModels: ModelRegistryEntry[] = INITIAL_MODELS.map((seed) => {
        const existing = existingById.get(seed.id);
        if (!existing) return seed;
        return {
          ...seed,
          ...existing,
          externalUrl: existing.externalUrl?.includes('Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf')
            ? seed.externalUrl
            : existing.externalUrl || seed.externalUrl,
          webllmModelId: seed.webllmModelId ?? existing.webllmModelId,
          ggufUrls: seed.ggufUrls ?? existing.ggufUrls,
          startupTimeLabel: seed.startupTimeLabel ?? existing.startupTimeLabel,
          recommendedTierBadge: seed.recommendedTierBadge ?? existing.recommendedTierBadge,
        };
      });
      for (const extra of parsed.models ?? []) {
        if (
          extra.id !== 'lokal-0.5b-light' &&
          extra.id !== 'lokal-1b-vision' &&
          !mergedModels.some((m) => m.id === extra.id)
        ) {
          mergedModels.push(extra);
        }
      }
      if (!mergedModels.some((m) => m.isActive)) {
        const fallbackIdx = mergedModels.findIndex(
          (m) => m.id === parsed.settings.activeLocalModelId
        );
        const idx = fallbackIdx >= 0 ? fallbackIdx : 0;
        if (mergedModels[idx]) {
          mergedModels[idx] = { ...mergedModels[idx], isActive: true };
        }
      }
      parsed.models = mergedModels;
      if (
        !parsed.settings.activeLocalModelId ||
        parsed.settings.activeLocalModelId === 'lokal-0.5b-light'
      ) {
        const active = mergedModels.find((m) => m.isActive);
        parsed.settings.activeLocalModelId = active?.id ?? 'qwen3-0.5b-instruct';
      }

      cachedData = parsed;
      return cachedData;
    } catch {
      // Fall back to fresh workspace if JSON is corrupted
    }
  }
  cachedData = createInitialData();
  saveData(cachedData);
  return cachedData;
}

function saveData(data: PersistedData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (data.auditLog.length > 250) data.auditLog.length = 250;
  if (data.deviceControlLog.length > 250) data.deviceControlLog.length = 250;
  if (data.backups.length > 80) data.backups.length = 80;
  if (data.campaigns.length > 100) data.campaigns.length = 100;
  if (data.agentTasks.length > 100) data.agentTasks.length = 100;

  const tmpFile = `${WORKSPACE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, WORKSPACE_FILE);
}

export function getPublicSnapshot(): WorkspaceSnapshot {
  const data = ensureLoaded();
  return {
    ...data,
    connectors: data.connectors.map(({ encryptedApiKey: _hidden, ...rest }) => rest),
  };
}

export function getConnectorWithSecret(connectorId: string): {
  connector: ConnectorConfig;
  apiKey: string;
} | null {
  const data = ensureLoaded();
  const found = data.connectors.find((c) => c.id === connectorId);
  if (!found) return null;
  const { encryptedApiKey, ...rest } = found;
  return {
    connector: rest,
    apiKey: encryptedApiKey ? decryptSecret(encryptedApiKey) : '',
  };
}

export function upsertConnector(input: {
  id?: string;
  name: string;
  providerPreset: ConnectorConfig['providerPreset'];
  baseUrl: string;
  endpointPath: string;
  authHeaderType: ConnectorConfig['authHeaderType'];
  apiKey?: string;
  modelName: string;
  availableModels?: string[];
  customHeaders?: Array<{ key: string; value: string }>;
  temperature: number;
  maxTokens: number;
  timeoutSec: number;
  supportsTools: boolean;
  supportsVision: boolean;
  isDefault?: boolean;
}): ConnectorConfig {
  const data = ensureLoaded();
  const now = Date.now();
  const existingIndex = input.id
    ? data.connectors.findIndex((c) => c.id === input.id)
    : -1;

  if (input.isDefault) {
    data.connectors = data.connectors.map((c) => ({ ...c, isDefault: false }));
  }

  let encryptedApiKey = '';
  let maskedKeyPreview = 'none';
  let hasApiKey = false;

  if (existingIndex >= 0) {
    const prev = data.connectors[existingIndex];
    if (input.apiKey !== undefined && input.apiKey.trim() !== '') {
      encryptedApiKey = encryptSecret(input.apiKey.trim());
      maskedKeyPreview = maskApiKey(input.apiKey.trim());
      hasApiKey = true;
    } else {
      encryptedApiKey = prev.encryptedApiKey || '';
      maskedKeyPreview = prev.maskedKeyPreview;
      hasApiKey = prev.hasApiKey;
    }

    const updated: StoredConnector = {
      ...prev,
      name: input.name,
      providerPreset: input.providerPreset,
      baseUrl: input.baseUrl,
      endpointPath: input.endpointPath,
      authHeaderType: input.authHeaderType,
      maskedKeyPreview,
      hasApiKey,
      encryptedApiKey,
      modelName: input.modelName,
      availableModels: input.availableModels ?? prev.availableModels,
      customHeaders: input.customHeaders ?? prev.customHeaders,
      temperature: input.temperature,
      maxTokens: input.maxTokens,
      timeoutSec: input.timeoutSec,
      supportsTools: input.supportsTools,
      supportsVision: input.supportsVision,
      isDefault: input.isDefault ?? prev.isDefault,
      updatedAt: now,
    };
    data.connectors[existingIndex] = updated;
    saveData(data);
    const { encryptedApiKey: _hidden, ...pub } = updated;
    return pub;
  }

  const cleanKey = (input.apiKey ?? '').trim();
  encryptedApiKey = cleanKey ? encryptSecret(cleanKey) : '';
  maskedKeyPreview = cleanKey ? maskApiKey(cleanKey) : 'none';
  hasApiKey = Boolean(cleanKey);

  const created: StoredConnector = {
    id: input.id || `conn-${crypto.randomUUID().slice(0, 8)}`,
    name: input.name,
    providerPreset: input.providerPreset,
    baseUrl: input.baseUrl,
    endpointPath: input.endpointPath,
    authHeaderType: input.authHeaderType,
    maskedKeyPreview,
    hasApiKey,
    encryptedApiKey,
    modelName: input.modelName,
    availableModels: input.availableModels ?? [],
    customHeaders: input.customHeaders ?? [],
    temperature: input.temperature,
    maxTokens: input.maxTokens,
    timeoutSec: input.timeoutSec,
    supportsTools: input.supportsTools,
    supportsVision: input.supportsVision,
    isActive: true,
    isDefault: input.isDefault ?? data.connectors.length === 0,
    lastTestStatus: 'UNTESTED',
    totalTokensUsed: 0,
    totalCostEstimate: 0,
    createdAt: now,
    updatedAt: now,
  };

  data.connectors.unshift(created);
  saveData(data);
  const { encryptedApiKey: _hidden, ...pub } = created;
  return pub;
}

export function updateConnectorTelemetry(
  connectorId: string,
  patch: Partial<
    Pick<
      ConnectorConfig,
      | 'lastTestStatus'
      | 'lastTestMessage'
      | 'lastLatencyMs'
      | 'lastTestAt'
      | 'availableModels'
      | 'isDefault'
      | 'isActive'
    >
  > & { addTokens?: number; addCost?: number }
): ConnectorConfig | null {
  const data = ensureLoaded();
  const idx = data.connectors.findIndex((c) => c.id === connectorId);
  if (idx < 0) return null;

  if (patch.isDefault) {
    data.connectors = data.connectors.map((c) => ({ ...c, isDefault: false }));
  }

  const current = data.connectors[idx];
  const safeAddTokens = Number.isFinite(patch.addTokens) ? Math.max(0, Number(patch.addTokens)) : 0;
  const safeAddCost = Number.isFinite(patch.addCost) ? Math.max(0, Number(patch.addCost)) : 0;
  const updated: StoredConnector = {
    ...current,
    ...patch,
    totalTokensUsed: current.totalTokensUsed + safeAddTokens,
    totalCostEstimate: Number((current.totalCostEstimate + safeAddCost).toFixed(5)),
    updatedAt: Date.now(),
  };
  data.connectors[idx] = updated;
  saveData(data);
  const { encryptedApiKey: _hidden, ...pub } = updated;
  return pub;
}

export function deleteConnector(connectorId: string): boolean {
  const data = ensureLoaded();
  const removed = data.connectors.find((c) => c.id === connectorId);
  if (!removed) return false;
  data.connectors = data.connectors.filter((c) => c.id !== connectorId);
  if (removed.isDefault && data.connectors.length > 0 && !data.connectors.some((c) => c.isDefault)) {
    data.connectors[0] = { ...data.connectors[0], isDefault: true };
  }
  data.chats = data.chats.map((chat) =>
    chat.connectorId === connectorId ? { ...chat, connectorId: null } : chat
  );
  saveData(data);
  return true;
}

export function saveCampaign(campaign: CampaignBundle): CampaignBundle {
  const data = ensureLoaded();
  const idx = data.campaigns.findIndex((c) => c.id === campaign.id);
  if (idx >= 0) {
    data.campaigns[idx] = campaign;
  } else {
    data.campaigns.unshift(campaign);
  }
  saveData(data);
  return campaign;
}

export function deleteCampaign(campaignId: string): boolean {
  const data = ensureLoaded();
  const next = data.campaigns.filter((c) => c.id !== campaignId);
  if (next.length === data.campaigns.length) return false;
  data.campaigns = next;
  saveData(data);
  return true;
}

export function saveChatSession(session: ChatSession): ChatSession {
  const data = ensureLoaded();
  const idx = data.chats.findIndex((c) => c.id === session.id);
  if (idx >= 0) {
    data.chats[idx] = session;
  } else {
    data.chats.unshift(session);
  }
  saveData(data);
  return session;
}

export function deleteChatSession(chatId: string): boolean {
  const data = ensureLoaded();
  const next = data.chats.filter((c) => c.id !== chatId);
  if (next.length === data.chats.length) return false;
  if (next.length === 0) {
    next.push(createInitialData().chats[0]);
  }
  data.chats = next;
  saveData(data);
  return true;
}

export function updateModels(models: ModelRegistryEntry[]): ModelRegistryEntry[] {
  const data = ensureLoaded();
  data.models = models;
  saveData(data);
  return data.models;
}

export function upsertSandboxFile(
  filePath: string,
  content: string,
  taskId: string = 'manual-edit'
): { file: SandboxFile; backup?: BackupEntry } {
  const safePath = normalizeSandboxPath(filePath);
  if (!safePath) {
    throw new Error('Invalid sandbox path: must stay inside /LokalStudio/');
  }
  const data = ensureLoaded();
  const now = Date.now();
  const existingIdx = data.sandboxFiles.findIndex((f) => f.path === safePath);
  let backup: BackupEntry | undefined;

  if (existingIdx >= 0) {
    const prev = data.sandboxFiles[existingIdx];
    backup = {
      id: `bkp-${crypto.randomUUID().slice(0, 8)}`,
      originalPath: safePath,
      backupPath: `/LokalStudio/backups/${path.posix.basename(safePath)}.${now}.bak`,
      previousContent: prev.content,
      createdAt: now,
      taskId,
    };
    data.backups.unshift(backup);
    data.sandboxFiles[existingIdx] = {
      ...prev,
      content,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      updatedAt: now,
    };
    saveData(data);
    return { file: data.sandboxFiles[existingIdx], backup };
  }

  const created: SandboxFile = {
    path: safePath,
    name: path.posix.basename(safePath),
    content,
    sizeBytes: Buffer.byteLength(content, 'utf8'),
    updatedAt: now,
  };
  data.sandboxFiles.unshift(created);
  saveData(data);
  return { file: created };
}

export function deleteSandboxFile(filePath: string, taskId: string = 'manual-delete'): BackupEntry | null {
  const safePath = normalizeSandboxPath(filePath);
  if (!safePath) return null;
  const data = ensureLoaded();
  const existing = data.sandboxFiles.find((f) => f.path === safePath);
  if (!existing) return null;
  const now = Date.now();
  const backup: BackupEntry = {
    id: `bkp-${crypto.randomUUID().slice(0, 8)}`,
    originalPath: safePath,
    backupPath: `/LokalStudio/backups/${path.posix.basename(safePath)}.${now}.bak`,
    previousContent: existing.content,
    createdAt: now,
    taskId,
  };
  data.backups.unshift(backup);
  data.sandboxFiles = data.sandboxFiles.filter((f) => f.path !== safePath);
  saveData(data);
  return backup;
}

export function restoreBackup(backupId: string): SandboxFile | null {
  const data = ensureLoaded();
  const bkp = data.backups.find((b) => b.id === backupId);
  if (!bkp) return null;
  const { file } = upsertSandboxFile(bkp.originalPath, bkp.previousContent, 'backup-restore');
  return file;
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'executedAt'>): AuditLogEntry {
  const data = ensureLoaded();
  const item: AuditLogEntry = {
    ...entry,
    id: `audit-${crypto.randomUUID().slice(0, 8)}`,
    executedAt: Date.now(),
  };
  data.auditLog.unshift(item);
  saveData(data);
  return item;
}

export function appendDeviceLog(
  entry: Omit<DeviceControlLogEntry, 'id' | 'executedAt'>
): DeviceControlLogEntry {
  const data = ensureLoaded();
  const item: DeviceControlLogEntry = {
    ...entry,
    id: `dev-${crypto.randomUUID().slice(0, 8)}`,
    executedAt: Date.now(),
  };
  data.deviceControlLog.unshift(item);
  saveData(data);
  return item;
}

export function saveAgentTask(task: AgentTask): AgentTask {
  const data = ensureLoaded();
  const idx = data.agentTasks.findIndex((t) => t.id === task.id);
  if (idx >= 0) {
    data.agentTasks[idx] = task;
  } else {
    data.agentTasks.unshift(task);
  }
  saveData(data);
  return task;
}

export function cancelAllAgentTasks(): AgentTask[] {
  const data = ensureLoaded();
  data.settings.emergencyStopped = true;
  data.agentTasks = data.agentTasks.map((task) =>
    task.status === 'Running' || task.status === 'Waiting Approval' || task.status === 'Planning'
      ? { ...task, status: 'Cancelled', updatedAt: Date.now() }
      : task
  );
  saveData(data);
  return data.agentTasks;
}

export function updateSettings(patch: Partial<WorkspaceSettings>): WorkspaceSettings {
  const data = ensureLoaded();
  data.settings = {
    ...data.settings,
    ...patch,
    devicePermissions: {
      ...data.settings.devicePermissions,
      ...(patch.devicePermissions ?? {}),
    },
  };
  saveData(data);
  return data.settings;
}

export function upsertPromptTemplate(tpl: PromptTemplate): PromptTemplate[] {
  const data = ensureLoaded();
  const safeId =
    typeof tpl.id === 'string' && tpl.id.trim()
      ? tpl.id.trim()
      : `prompt-${crypto.randomUUID().slice(0, 8)}`;
  const normalized: PromptTemplate = { ...tpl, id: safeId };
  const idx = data.prompts.findIndex((p) => p.id === safeId);
  if (idx >= 0) {
    data.prompts[idx] = normalized;
  } else {
    data.prompts.unshift(normalized);
  }
  saveData(data);
  return data.prompts;
}

export function deletePromptTemplate(promptId: string): PromptTemplate[] {
  const data = ensureLoaded();
  data.prompts = data.prompts.filter((p) => p.id !== promptId);
  saveData(data);
  return data.prompts;
}
