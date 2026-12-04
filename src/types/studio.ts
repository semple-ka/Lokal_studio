export type WorkspaceView =
  | 'campaign'
  | 'chat'
  | 'visual'
  | 'connector'
  | 'models'
  | 'terminal'
  | 'agent'
  | 'prompts'
  | 'readmaps'
  | 'settings';

export type GeminiChatModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-4-neon'
  | 'gemini-4-carbon'
  | 'gemini-3.1-flash-lite';

export type ImageSizeOption = '1K' | '2K' | '4K';
export type AspectRatioOption = '16:9' | '4:3' | '1:1' | '3:4' | '9:16';

export type ThinkingMode = 'Off' | 'On' | 'Auto';
export type AiRouterMode = 'Local' | 'External' | 'Auto';
export type PermissionMode = 'Read Only' | 'Ask' | 'Auto' | 'Deny';
export type DeviceTier = 'low-range' | 'mid-range' | 'high-end' | 'flagship';

export type LocalEngineType =
  | 'WebGPU'
  | 'WASM'
  | 'Ollama'
  | 'LM Studio'
  | 'llama.cpp'
  | 'vLLM'
  | 'None';

export type LocalEnginePreference = 'Auto' | 'WebGPU' | 'WASM' | 'Localhost';

export interface LocalhostServerTarget {
  id: 'ollama' | 'lmstudio' | 'llamacpp' | 'vllm';
  name: string;
  engineLabel: Exclude<LocalEngineType, 'WebGPU' | 'WASM' | 'None'>;
  baseUrl: string;
  online: boolean;
  models: string[];
  latencyMs?: number;
  source?: 'browser' | 'server';
}

export type QuantType =
  | 'Q3_K_M'
  | 'Q4_K_M'
  | 'Q5_K_M'
  | 'Q6_K'
  | 'Q8_0'
  | 'Q1_0_g128'
  | 'b1.58';

export type ProviderPresetName =
  | 'OpenAI'
  | 'Anthropic'
  | 'Gemini'
  | 'Groq'
  | 'OpenRouter'
  | 'DeepSeek'
  | 'Mistral'
  | 'Together'
  | 'Cohere'
  | 'xAI'
  | 'Perplexity'
  | 'Azure OpenAI'
  | 'Ollama'
  | 'LM Studio'
  | 'vLLM'
  | 'LiteLLM Proxy'
  | 'llama.cpp Server'
  | 'Custom';

export type AuthHeaderType = 'Bearer' | 'x-api-key' | 'x-goog-api-key' | 'Custom';

export interface CrossCheckSummary {
  claimsChecked: number;
  claimsVerified: number;
  claimsCorrected: number;
  correctionNote?: string;
  filesChecked: number;
  toolsChecked: number;
  deviceActionsChecked: number;
  sourcesCount: number;
  confidence: 'High' | 'Medium' | 'Low';
  brainUsed: string;
  costUsd: number;
  passed: boolean;
}

export interface CampaignBundle {
  id: string;
  prompt: string;
  audience: string;
  tone: string;
  channel: 'Email Launch' | 'Newsletter' | 'Product Announcement' | 'Lifecycle Nurture';
  textModel: string;
  connectorId?: string | null;
  subjectLines: string[];
  selectedSubjectIndex: number;
  preheader: string;
  headline: string;
  bodyCopy: string;
  ctaLabel: string;
  ctaUrl: string;
  visualPrompt: string;
  imageUrl: string | null;
  imageError?: string | null;
  imageSize: ImageSizeOption;
  aspectRatio: AspectRatioOption;
  createdAt: number;
  crossCheck: CrossCheckSummary;
}

export interface ChatAttachment {
  id: string;
  fileName: string;
  sizeBytes: number;
  chunks: string[];
}

export interface ToolCallItem {
  id: string;
  name: string;
  argumentsJson: string;
  tier: 'Native' | 'Hermes XML' | 'ReAct';
  status: 'Pending Approval' | 'Approved' | 'Denied' | 'Executed' | 'Blocked';
  diffPreview?: string;
  resultSummary?: string;
}

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  thinkingContent?: string;
  modelUsed?: string;
  connectorId?: string | null;
  toolCalls?: ToolCallItem[];
  sources?: Array<{ title: string; url: string }>;
  crossCheck?: CrossCheckSummary;
  tokensUsed?: number;
  costEstimate?: number;
  createdAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  folder: string;
  isPinned: boolean;
  aiMode: AiRouterMode;
  geminiModel: GeminiChatModelId;
  connectorId: string | null;
  systemInstruction: string;
  thinkingMode: ThinkingMode;
  agentMode: 'Off' | 'On';
  permissionMode: PermissionMode;
  attachments: ChatAttachment[];
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ConnectorConfig {
  id: string;
  name: string;
  providerPreset: ProviderPresetName;
  baseUrl: string;
  endpointPath: string;
  authHeaderType: AuthHeaderType;
  maskedKeyPreview: string;
  hasApiKey: boolean;
  modelName: string;
  availableModels: string[];
  customHeaders: Array<{ key: string; value: string }>;
  temperature: number;
  maxTokens: number;
  timeoutSec: number;
  supportsTools: boolean;
  supportsVision: boolean;
  isActive: boolean;
  isDefault: boolean;
  lastTestStatus: 'OK' | 'FAILED' | 'UNTESTED';
  lastTestMessage?: string;
  lastLatencyMs?: number;
  lastTestAt?: number;
  totalTokensUsed: number;
  totalCostEstimate: number;
  createdAt: number;
  updatedAt: number;
}

export interface ModelRegistryEntry {
  id: string;
  name: string;
  paramsBillion: number;
  format: string;
  defaultQuant: QuantType;
  externalUrl: string;
  filename: string;
  fileSizeGb: number;
  ramNeededGb: number;
  contextWindow: number;
  supportedTiers: DeviceTier[];
  sourceOwner: string;
  license: string;
  isBundled: boolean;
  isDownloaded: boolean;
  isActive: boolean;
  downloadProgress?: number;
  downloadState: 'Not Downloaded' | 'Downloading' | 'Paused' | 'Verifying SHA256' | 'Downloaded' | 'Failed';
  sha256: string;
  useCase: string;
  requiresPrismMlFork?: boolean;
  webllmModelId?: string;
  ggufUrls?: Partial<Record<QuantType, string>>;
  startupTimeLabel?: string;
  lastLoadMs?: number;
  recommendedTierBadge?: 'Default' | 'Low-RAM Fallback' | '1-Tap Upgrade';
}

export interface SandboxFile {
  path: string;
  name: string;
  content: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface BackupEntry {
  id: string;
  originalPath: string;
  backupPath: string;
  previousContent: string;
  createdAt: number;
  taskId: string;
}

export interface AuditLogEntry {
  id: string;
  taskId: string;
  toolName: string;
  action: string;
  targetPath: string;
  diffPreview?: string;
  permissionResult: 'Allowed' | 'Asked' | 'Denied' | 'Blocked';
  userDecision: 'Allowed' | 'Denied' | 'Auto' | 'Timeout';
  executedAt: number;
  resultSummary: string;
  brainUsed: string;
}

export type DeviceControlCategory =
  | 'File Control'
  | 'Terminal Control'
  | 'App Control'
  | 'System Settings Control'
  | 'Clipboard Control'
  | 'Notification Control'
  | 'Screenshot Control'
  | 'Media Control'
  | 'Browser Control';

export interface DeviceControlLogEntry {
  id: string;
  taskId: string;
  category: DeviceControlCategory;
  deviceAction: string;
  target: string;
  permissionResult: 'Allowed' | 'Asked' | 'Denied' | 'Blocked';
  userDecision: 'Allow Once' | 'Allow Always' | 'Deny' | 'Emergency Stop';
  executedAt: number;
  resultSummary: string;
}

export interface AgentTask {
  id: string;
  description: string;
  brainUsed: string;
  toolTier: 'Native' | 'Hermes XML' | 'ReAct';
  status: 'Planning' | 'Running' | 'Waiting Approval' | 'Done' | 'Failed' | 'Cancelled';
  steps: Array<{
    stepNumber: number;
    label: string;
    toolName: string;
    target: string;
    status: 'Pending' | 'Waiting Approval' | 'Done' | 'Denied' | 'Failed';
    diffPreview?: string;
    output?: string;
  }>;
  createdAt: number;
  updatedAt: number;
}

export interface PromptTemplate {
  id: string;
  title: string;
  category:
    | 'Campaign'
    | 'Summarize Document'
    | 'Coding'
    | 'Sales'
    | 'Translate'
    | 'Agent Task'
    | 'Device Control Task';
  promptText: string;
}

export interface WorkspaceSettings {
  deviceTier: DeviceTier;
  freeRamGb: number;
  freeStorageGb: number;
  contextWindow: 2048 | 4096 | 8192;
  outputLimit: 300 | 800 | 1500;
  defaultThinkingMode: ThinkingMode;
  defaultPermissionMode: PermissionMode;
  defaultAiMode: AiRouterMode;
  localEnginePreference: LocalEnginePreference;
  activeLocalModelId: string;
  internetSearchEnabled: boolean;
  deviceControlEnabled: boolean;
  emergencyStopped: boolean;
  monthlyCostLimitUsd: number;
  allowedWorkspacePath: string;
  devicePermissions: Record<DeviceControlCategory, PermissionMode>;
}

export interface WorkspaceSnapshot {
  campaigns: CampaignBundle[];
  chats: ChatSession[];
  connectors: ConnectorConfig[];
  models: ModelRegistryEntry[];
  sandboxFiles: SandboxFile[];
  backups: BackupEntry[];
  auditLog: AuditLogEntry[];
  deviceControlLog: DeviceControlLogEntry[];
  agentTasks: AgentTask[];
  prompts: PromptTemplate[];
  settings: WorkspaceSettings;
}
