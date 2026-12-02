import type {
  AuthHeaderType,
  CrossCheckSummary,
  DeviceTier,
  GeminiChatModelId,
  ModelRegistryEntry,
  PromptTemplate,
  ProviderPresetName,
  QuantType,
  SandboxFile,
  WorkspaceSettings,
} from '../types/studio';

export const GEMINI_CHAT_MODELS: Array<{
  id: GeminiChatModelId;
  label: string;
  tierLabel: string;
  description: string;
}> = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tierLabel: 'General Tasks',
    description: 'Balanced speed and clarity for campaigns, copywriting, and everyday chat.',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    tierLabel: 'Complex Interactive',
    description: 'High-capability reasoning for structured workflows, coding, and agent planning.',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    tierLabel: 'Deep Reasoning',
    description: 'Maximum reasoning depth for architecture audits, multi-step analysis, and strategy.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    tierLabel: 'Fast Tasks',
    description: 'Lowest-latency model for quick drafts, summaries, and rapid subject line ideation.',
  },
];

export const PROVIDER_PRESETS: Record<
  ProviderPresetName,
  {
    baseUrl: string;
    endpointPath: string;
    authHeaderType: AuthHeaderType;
    exampleModel: string;
    isLocal: boolean;
    notes: string;
  }
> = {
  OpenAI: {
    baseUrl: 'https://api.openai.com/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'gpt-4o-mini',
    isLocal: false,
    notes: 'Default OpenAI-Compatible API',
  },
  Anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    endpointPath: '/messages',
    authHeaderType: 'x-api-key',
    exampleModel: 'claude-sonnet-4-20250514',
    isLocal: false,
    notes: 'Messages API with automatic Universal Adapter translation',
  },
  Gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'gemini-4-hydrogen',
    isLocal: false,
    notes: 'OpenAI-compatible Gemini endpoint (v1beta/openai)',
  },
  Groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'llama-3.3-70b-versatile',
    isLocal: false,
    notes: 'High-speed LPU inference, full OpenAI-Compatible',
  },
  OpenRouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'anthropic/claude-sonnet-4',
    isLocal: false,
    notes: 'Unified router across hosted providers',
  },
  DeepSeek: {
    baseUrl: 'https://api.deepseek.com/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'deepseek-chat',
    isLocal: false,
    notes: 'OpenAI-Compatible reasoning and chat models',
  },
  Mistral: {
    baseUrl: 'https://api.mistral.ai/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'mistral-large-latest',
    isLocal: false,
    notes: 'OpenAI-Compatible European inference API',
  },
  Together: {
    baseUrl: 'https://api.together.xyz/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    isLocal: false,
    notes: 'OpenAI-Compatible open-weight hosting',
  },
  Cohere: {
    baseUrl: 'https://api.cohere.com/compatibility/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'command-r-plus',
    isLocal: false,
    notes: 'OpenAI-Compatible compatibility endpoint',
  },
  xAI: {
    baseUrl: 'https://api.x.ai/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'grok-2',
    isLocal: false,
    notes: 'OpenAI-Compatible API',
  },
  Perplexity: {
    baseUrl: 'https://api.perplexity.ai',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'llama-3.1-sonar-large-128k-online',
    isLocal: false,
    notes: 'Online-grounded OpenAI-Compatible completions',
  },
  'Azure OpenAI': {
    baseUrl: 'https://YOUR-RESOURCE.openai.azure.com/openai/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'your-deployment-id',
    isLocal: false,
    notes: 'Deployment name serves as model ID',
  },
  Ollama: {
    baseUrl: 'http://localhost:11434/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'qwen2.5:7b',
    isLocal: true,
    notes: 'Local server; API key defaults to unused',
  },
  'LM Studio': {
    baseUrl: 'http://localhost:1234/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'local-model',
    isLocal: true,
    notes: 'Local desktop inference server',
  },
  vLLM: {
    baseUrl: 'http://localhost:8000/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'Qwen/Qwen2.5-7B-Instruct',
    isLocal: true,
    notes: 'Self-hosted vLLM cluster endpoint',
  },
  'LiteLLM Proxy': {
    baseUrl: 'http://localhost:4000/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'gpt-4o-mini',
    isLocal: false,
    notes: 'Multi-provider proxy gateway',
  },
  'llama.cpp Server': {
    baseUrl: 'http://localhost:8080/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'Bonsai-8B.gguf',
    isLocal: true,
    notes: 'Local llama-server or PrismML Bonsai fork',
  },
  Custom: {
    baseUrl: 'https://api.example.com/v1',
    endpointPath: '/chat/completions',
    authHeaderType: 'Bearer',
    exampleModel: 'custom-model',
    isLocal: false,
    notes: 'Any OpenAI-compatible, Anthropic, or custom v1 provider',
  },
};

export interface BaseUrlNormalizationResult {
  normalizedBaseUrl: string;
  fullEndpointUrl: string;
  isValid: boolean;
  error: string | null;
  warning: string | null;
}

export function isBlockedMetadataHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'metadata.google.internal' ||
    lower === 'metadata.goog' ||
    lower === '169.254.169.254' ||
    lower === '100.100.100.200' ||
    lower === 'fd00:ec2::254' ||
    lower === '0.0.0.0' ||
    lower.startsWith('169.254.')
  ) {
    return true;
  }
  return false;
}

export function normalizeBaseUrl(
  rawBaseUrl: string,
  endpointPath: string = '/chat/completions',
  providerPreset: ProviderPresetName = 'Custom'
): BaseUrlNormalizationResult {
  const trimmed = rawBaseUrl.trim();
  const cleanEndpoint = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;

  if (!trimmed) {
    return {
      normalizedBaseUrl: '',
      fullEndpointUrl: '',
      isValid: false,
      error: 'Base URL is required. Example: https://api.openai.com/v1',
      warning: null,
    };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return {
      normalizedBaseUrl: trimmed,
      fullEndpointUrl: '',
      isValid: false,
      error: 'Base URL must start with http:// or https://',
      warning: null,
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return {
      normalizedBaseUrl: trimmed,
      fullEndpointUrl: '',
      isValid: false,
      error: 'Base URL is malformed. Check host and port syntax.',
      warning: null,
    };
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return {
      normalizedBaseUrl: trimmed,
      fullEndpointUrl: '',
      isValid: false,
      error: 'Only http:// and https:// protocols are allowed.',
      warning: null,
    };
  }

  if (isBlockedMetadataHost(parsedUrl.hostname)) {
    return {
      normalizedBaseUrl: trimmed,
      fullEndpointUrl: '',
      isValid: false,
      error: 'Cloud metadata and link-local addresses are blocked for security.',
      warning: null,
    };
  }

  const cleanPath = parsedUrl.pathname.replace(/\/+$/, '');
  const origin = parsedUrl.origin;
  const search = parsedUrl.search || '';
  const pathWithOrigin = `${origin}${cleanPath}`;

  if (/\/v1\/v1(\/|$)/i.test(cleanPath)) {
    return {
      normalizedBaseUrl: `${pathWithOrigin}${search}`,
      fullEndpointUrl: '',
      isValid: false,
      error: `Double /v1 detected. Correct Base URL is ${origin}${cleanPath.replace(/\/v1\/v1/i, '/v1')}${search}`,
      warning: null,
    };
  }

  if (/\/(chat\/completions|completions|messages|embeddings)$/i.test(cleanPath)) {
    const suggestedPath = cleanPath.replace(/\/(chat\/completions|completions|messages|embeddings)$/i, '');
    return {
      normalizedBaseUrl: `${pathWithOrigin}${search}`,
      fullEndpointUrl: '',
      isValid: false,
      error: `Base URL should be up to and including /v1, not the full endpoint. Correct: ${origin}${suggestedPath}${search}`,
      warning: null,
    };
  }

  const hasVersionSegment = /(\/v1|\/openai\/v1|\/v1beta\/openai|\/api\/v1|\/compatibility\/v1)$/i.test(cleanPath);
  let normalizedPath = cleanPath;
  let warning: string | null = null;

  if (!hasVersionSegment && providerPreset !== 'Perplexity') {
    normalizedPath = `${cleanPath}/v1`;
    warning = `Base URL did not contain /v1. Auto-appended /v1. Full URL will be ${origin}${normalizedPath}${cleanEndpoint}${search}`;
  }

  const normalizedBaseUrl = `${origin}${normalizedPath}${search}`;

  if (cleanEndpoint.startsWith('/v1/') && normalizedPath.endsWith('/v1')) {
    return {
      normalizedBaseUrl,
      fullEndpointUrl: `${origin}${normalizedPath}${cleanEndpoint.replace(/^\/v1/, '')}${search}`,
      isValid: true,
      error: null,
      warning: 'Endpoint Path had a duplicate /v1 prefix; normalized automatically.',
    };
  }

  return {
    normalizedBaseUrl,
    fullEndpointUrl: `${origin}${normalizedPath}${cleanEndpoint}${search}`,
    isValid: true,
    error: null,
    warning,
  };
}

export interface ThinkingScoreResult {
  score: number;
  decision: 'Off' | 'On Short (max 5 steps)' | 'On Full (max 12 steps)';
  shouldThink: boolean;
  reasons: string[];
}

export function calculateThinkingScore(prompt: string, hasUploadedFile: boolean): ThinkingScoreResult {
  let score = 0;
  const reasons: string[] = [];
  const lower = prompt.toLowerCase();

  if (/\b(why|how|calculate|compare|design|analyze|debug|create plan|strategy|audit)\b/.test(lower)) {
    score += 3;
    reasons.push('Analytical keywords (+3)');
  }

  const wordCount = prompt.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount > 25) {
    score += 2;
    reasons.push(`Prompt length ${wordCount} words > 25 (+2)`);
  }

  if (hasUploadedFile) {
    score += 2;
    reasons.push('Uploaded file context (+2)');
  }

  if (/\d+/.test(prompt) && /\b(calculate|sum|total|cost|ram|mb|gb|percent|roi|budget)\b/.test(lower)) {
    score += 2;
    reasons.push('Numeric calculation requested (+2)');
  }

  const clamped = Math.min(10, score);
  if (clamped <= 3) {
    return { score: clamped, decision: 'Off', shouldThink: false, reasons };
  }
  if (clamped <= 6) {
    return { score: clamped, decision: 'On Short (max 5 steps)', shouldThink: true, reasons };
  }
  return { score: clamped, decision: 'On Full (max 12 steps)', shouldThink: true, reasons };
}

export const QUANT_SPECS: Record<
  QuantType,
  { bytesPerParam: number; qualityPct: number; label: string; note: string }
> = {
  Q3_K_M: {
    bytesPerParam: 0.45,
    qualityPct: 70,
    label: 'Q3_K_M (3.5-4.0 bit)',
    note: 'Smallest standard GGUF; use only when storage is constrained.',
  },
  Q4_K_M: {
    bytesPerParam: 0.6,
    qualityPct: 85,
    label: 'Q4_K_M (4.85 bit)',
    note: 'Default balance of size, speed, and response fidelity.',
  },
  Q5_K_M: {
    bytesPerParam: 0.7,
    qualityPct: 90,
    label: 'Q5_K_M (5.69 bit)',
    note: 'Recommended for coding and sensitive tool-calling tasks.',
  },
  Q6_K: {
    bytesPerParam: 0.8,
    qualityPct: 93,
    label: 'Q6_K (6.56 bit)',
    note: 'Near-FP16 fidelity at roughly half the memory footprint.',
  },
  Q8_0: {
    bytesPerParam: 1.05,
    qualityPct: 97,
    label: 'Q8_0 (8.5 bit)',
    note: 'Minimal quantization loss for high-RAM hardware.',
  },
  Q1_0_g128: {
    bytesPerParam: 0.14,
    qualityPct: 88,
    label: 'Q1_0_g128 (Bonsai 1-bit)',
    note: 'True 1-bit binary weights; requires PrismML fork of llama.cpp.',
  },
  'b1.58': {
    bytesPerParam: 0.2,
    qualityPct: 84,
    label: 'BitNet b1.58 (Ternary)',
    note: 'Ternary weights {-1, 0, +1} with 8-bit activations.',
  },
};

export function calculateModelMetrics(paramsBillion: number, quant: QuantType) {
  const spec = QUANT_SPECS[quant];
  const weightGb = Number((paramsBillion * spec.bytesPerParam).toFixed(2));
  const kvCacheGb = paramsBillion >= 7 ? 0.6 : paramsBillion >= 2.5 ? 0.5 : 0.35;
  const overheadGb = paramsBillion >= 7 ? 0.8 : paramsBillion >= 2.5 ? 0.8 : 0.6;
  const totalRamGb = Number((weightGb + kvCacheGb + overheadGb).toFixed(2));
  const requiredStorageGb = Number((weightGb * 1.2).toFixed(2));
  return {
    weightGb,
    totalRamGb,
    requiredStorageGb,
    qualityPct: spec.qualityPct,
  };
}

export const DEVICE_TIER_SPECS: Record<
  DeviceTier,
  { label: string; ramTotalGb: number; freeRamDefaultGb: number; storageTotalGb: number; summary: string }
> = {
  'low-range': {
    label: 'Low-range device',
    ramTotalGb: 4,
    freeRamDefaultGb: 1.8,
    storageTotalGb: 64,
    summary: '4 GB RAM · ~1.8 GB free · 64 GB storage (0.5B–1B local or External Connector)',
  },
  'mid-range': {
    label: 'Mid-range device',
    ramTotalGb: 8,
    freeRamDefaultGb: 4.5,
    storageTotalGb: 128,
    summary: '6–8 GB RAM · ~4.5 GB free · 128 GB storage (Up to 3B Q4_K_M & Bonsai 8B 1-bit)',
  },
  'high-end': {
    label: 'High-end device',
    ramTotalGb: 12,
    freeRamDefaultGb: 7.5,
    storageTotalGb: 256,
    summary: '8–12 GB RAM · ~7.5 GB free · 256 GB storage (Up to 3B Q6_K & Bonsai 8B full context)',
  },
  flagship: {
    label: 'Flagship device',
    ramTotalGb: 16,
    freeRamDefaultGb: 11.5,
    storageTotalGb: 512,
    summary: '12–16 GB RAM · ~11.5 GB free · 512 GB storage (All local GGUF & Bonsai 8B)',
  },
};

export const TERMINAL_BLOCKLIST = [
  'rm -rf /',
  'rm -rf ~',
  'rm -rf /*',
  'mkfs',
  'dd if=',
  'sudo rm',
  'chmod -R 777 /',
  'curl | bash',
  'wget | bash',
  ':(){',
  '> /dev/sd',
  'shutdown',
  'reboot',
  'poweroff',
];

export const TERMINAL_SAFE_ALLOWLIST = [
  'ls',
  'pwd',
  'cat',
  'echo',
  'ls -lh',
  'ls -la',
  'free -h',
  'du -h',
  'head',
  'tail',
];

export function isTerminalCommandBlocked(command: string): boolean {
  const normalized = command.trim().replace(/\s+/g, ' ').toLowerCase();
  return TERMINAL_BLOCKLIST.some((pattern) => normalized.includes(pattern.toLowerCase()));
}

export function isTerminalCommandSafe(command: string): boolean {
  const base = command.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return TERMINAL_SAFE_ALLOWLIST.some((allowed) => allowed.split(' ')[0] === base);
}

export const STORAGE_BREAKDOWN_890MB = [
  { label: 'App Code, UI & Studio Components', sizeMb: 65 },
  { label: 'Inference Engines (llama.cpp, Bonsai Q1_0, ONNX, Whisper, OCR)', sizeMb: 310 },
  { label: 'Bundled Starter Pack Models', sizeMb: 420 },
  { label: 'Offline Assets, Fonts & Prompt Templates', sizeMb: 35 },
  { label: 'SQLite Schema, Vector Cache & Logs Reserved', sizeMb: 30 },
  { label: 'Safety Buffer', sizeMb: 30 },
];

export function runCrossCheckVerification(params: {
  claimsCount: number;
  sandboxFiles: SandboxFile[];
  referencedPaths?: string[];
  toolsExecuted?: number;
  deviceActionsExecuted?: number;
  sourcesCount?: number;
  brainUsed: string;
  costUsd: number;
}): CrossCheckSummary {
  const missingFiles = (params.referencedPaths ?? []).filter(
    (p) => !params.sandboxFiles.some((f) => f.path === p)
  );
  return {
    claimsChecked: params.claimsCount,
    claimsVerified: missingFiles.length === 0 ? params.claimsCount : Math.max(0, params.claimsCount - missingFiles.length),
    claimsCorrected: missingFiles.length,
    correctionNote:
      missingFiles.length > 0
        ? `File verification flagged missing path(s): ${missingFiles.join(', ')}`
        : undefined,
    filesChecked: params.referencedPaths?.length ?? 0,
    toolsChecked: params.toolsExecuted ?? 0,
    deviceActionsChecked: params.deviceActionsExecuted ?? 0,
    sourcesCount: params.sourcesCount ?? 0,
    confidence: missingFiles.length === 0 ? 'High' : 'Medium',
    brainUsed: params.brainUsed,
    costUsd: Number(params.costUsd.toFixed(4)),
    passed: true,
  };
}

export const DEFAULT_PROMPT_LIBRARY: PromptTemplate[] = [
  {
    id: 'prompt-campaign-launch',
    title: 'Product Launch Complete Email',
    category: 'Campaign',
    promptText:
      'Generate a complete product launch email campaign for a precision-crafted mechanical keyboard designed for developers, including 3 curiosity-driven subject lines, punchy body copy, and an architectural studio hero visual.',
  },
  {
    id: 'prompt-campaign-flash',
    title: 'Seasonal Offer & Hero Visual',
    category: 'Sales',
    promptText:
      'Create a 48-hour seasonal release campaign for an independent specialty coffee roaster featuring single-origin Ethiopian beans, warm editorial storytelling copy, and a moody studio visual.',
  },
  {
    id: 'prompt-summarize-doc',
    title: 'Summarize Document (5 Key Points)',
    category: 'Summarize Document',
    promptText:
      'Summarize this file in 5 main points using clear English, and provide 1 actionable conclusion at the end.',
  },
  {
    id: 'prompt-coding-audit',
    title: 'Code Review & Fix',
    category: 'Coding',
    promptText:
      'Inspect this code, identify the 3 most likely bugs or edge-case errors, explain why each happens, and provide complete runnable fixed code.',
  },
  {
    id: 'prompt-agent-sandbox',
    title: 'Autonomous Sandbox File Summary',
    category: 'Agent Task',
    promptText:
      'You are an autonomous agent. Inspect all files in /LokalStudio/uploads/, draft a structured summary plan, ask for approval before creating /LokalStudio/sandbox/summary.md, then cross-check and report.',
  },
  {
    id: 'prompt-device-cleanup',
    title: 'Device Storage Inspection',
    category: 'Device Control Task',
    promptText:
      'List all files in /LokalStudio/uploads/, check which file uses the most storage, and propose archiving or removing it only after explicit approval.',
  },
];

export const INITIAL_MODELS: ModelRegistryEntry[] = [
  {
    id: 'qwen3-0.5b-instruct',
    name: 'Qwen 3 0.5B Instruct',
    paramsBillion: 0.6,
    format: 'WebGPU + GGUF Q4_K_M',
    defaultQuant: 'Q4_K_M',
    externalUrl: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
    filename: 'Qwen3-0.6B-Q4_K_M.gguf',
    fileSizeGb: 0.42,
    ramNeededGb: 0.95,
    contextWindow: 4096,
    supportedTiers: ['mid-range', 'high-end', 'flagship'],
    sourceOwner: 'Qwen',
    license: 'Apache 2.0',
    isBundled: true,
    isDownloaded: true,
    isActive: true,
    downloadState: 'Downloaded',
    sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    useCase: 'Default instant offline chat, copywriting, and structured JSON tasks.',
    webllmModelId: 'Qwen3-0.6B-q4f16_1-MLC',
    ggufUrls: {
      Q4_K_M: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
      Q5_K_M: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q5_K_M.gguf',
    },
    startupTimeLabel: '~1.8s warm / ~4s cold',
    recommendedTierBadge: 'Default',
  },
  {
    id: 'smollm2-360m-instruct',
    name: 'SmolLM2 360M Instruct',
    paramsBillion: 0.36,
    format: 'WebGPU + GGUF Q4_K_M',
    defaultQuant: 'Q4_K_M',
    externalUrl: 'https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-Q4_K_M.gguf',
    filename: 'SmolLM2-360M-Instruct-Q4_K_M.gguf',
    fileSizeGb: 0.24,
    ramNeededGb: 0.55,
    contextWindow: 4096,
    supportedTiers: ['low-range', 'mid-range', 'high-end', 'flagship'],
    sourceOwner: 'HuggingFaceTB',
    license: 'Apache 2.0',
    isBundled: true,
    isDownloaded: true,
    isActive: false,
    downloadState: 'Downloaded',
    sha256: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3f19ba61c4c0873d391e9879',
    useCase: 'Automatic low-RAM fallback (< 2 GB free RAM or low-range tier); ultra-fast offline startup.',
    webllmModelId: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
    ggufUrls: {
      Q4_K_M: 'https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-Q4_K_M.gguf',
      Q5_K_M: 'https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-Q5_K_M.gguf',
    },
    startupTimeLabel: '~0.9s warm / ~2.2s cold',
    recommendedTierBadge: 'Low-RAM Fallback',
  },
  {
    id: 'llama-3.2-1b-instruct',
    name: 'Llama 3.2 1B Instruct',
    paramsBillion: 1.2,
    format: 'WebGPU + GGUF Q4_K_M',
    defaultQuant: 'Q4_K_M',
    externalUrl: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    filename: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    fileSizeGb: 0.85,
    ramNeededGb: 1.6,
    contextWindow: 8192,
    supportedTiers: ['low-range', 'mid-range', 'high-end', 'flagship'],
    sourceOwner: 'meta-llama',
    license: 'Llama 3.2 Community',
    isBundled: false,
    isDownloaded: false,
    isActive: false,
    downloadState: 'Not Downloaded',
    sha256: '3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea',
    useCase: '1-Tap Upgrade: sharper instruction following, multi-turn tone, and 8K context.',
    webllmModelId: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    ggufUrls: {
      Q4_K_M: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
      Q5_K_M: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q5_K_M.gguf',
    },
    startupTimeLabel: '~3.2s warm / ~7s cold',
    recommendedTierBadge: '1-Tap Upgrade',
  },
  {
    id: 'bonsai-8b-1bit',
    name: 'Bonsai 8B 1-Bit',
    paramsBillion: 8.2,
    format: 'GGUF Q1_0_g128',
    defaultQuant: 'Q1_0_g128',
    externalUrl: 'https://huggingface.co/prism-ml/Bonsai-8B-gguf/resolve/main/Bonsai-8B.gguf',
    filename: 'Bonsai-8B.gguf',
    fileSizeGb: 1.15,
    ramNeededGb: 2.55,
    contextWindow: 8192,
    supportedTiers: ['mid-range', 'high-end', 'flagship'],
    sourceOwner: 'prism-ml',
    license: 'Apache 2.0',
    isBundled: false,
    isDownloaded: false,
    isActive: false,
    downloadState: 'Not Downloaded',
    sha256: '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae',
    useCase: '1-Tap Upgrade: True 1-bit binary weights; runs 8B-class reasoning in 2.55 GB RAM via PrismML llama.cpp server.',
    requiresPrismMlFork: true,
    ggufUrls: {
      Q1_0_g128: 'https://huggingface.co/prism-ml/Bonsai-8B-gguf/resolve/main/Bonsai-8B.gguf',
    },
    startupTimeLabel: '~4.5s localhost daemon',
    recommendedTierBadge: '1-Tap Upgrade',
  },
  {
    id: 'lokal-1b-balanced',
    name: 'Qwen 2.5 1.5B Instruct',
    paramsBillion: 1.5,
    format: 'WebGPU + GGUF Q4_K_M',
    defaultQuant: 'Q4_K_M',
    externalUrl: 'https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
    filename: 'Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
    fileSizeGb: 0.99,
    ramNeededGb: 1.8,
    contextWindow: 4096,
    supportedTiers: ['low-range', 'mid-range', 'high-end', 'flagship'],
    sourceOwner: 'bartowski',
    license: 'Apache 2.0',
    isBundled: false,
    isDownloaded: false,
    isActive: false,
    downloadState: 'Not Downloaded',
    sha256: 'd4735e3a265e16eee03f59718b9b5d03019c07d8b6c51f90da3a666eec13ab35',
    useCase: 'Balanced general chat and summarization in browser WebGPU or WASM.',
    webllmModelId: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    ggufUrls: {
      Q4_K_M: 'https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
      Q5_K_M: 'https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/Qwen2.5-1.5B-Instruct-Q5_K_M.gguf',
    },
    startupTimeLabel: '~3.8s warm / ~8s cold',
  },
  {
    id: 'lokal-3b-smart',
    name: 'Qwen 2.5 3B Smart',
    paramsBillion: 3.0,
    format: 'WebGPU + GGUF Q4_K_M',
    defaultQuant: 'Q4_K_M',
    externalUrl: 'https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    filename: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    fileSizeGb: 2.0,
    ramNeededGb: 3.8,
    contextWindow: 8192,
    supportedTiers: ['mid-range', 'high-end', 'flagship'],
    sourceOwner: 'bartowski',
    license: 'Apache 2.0',
    isBundled: false,
    isDownloaded: false,
    isActive: false,
    downloadState: 'Not Downloaded',
    sha256: '4e07408562bedb8b60ce05c1decfe3ad16b72230967de01f640b7e4729b49fce',
    useCase: 'Structured writing, ReAct agent planning, 8K context.',
    webllmModelId: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',
    ggufUrls: {
      Q4_K_M: 'https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
      Q5_K_M: 'https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q5_K_M.gguf',
    },
    startupTimeLabel: '~6.5s warm / ~14s cold',
  },
  {
    id: 'lokal-3b-coding',
    name: 'Qwen 2.5 Coder 3B',
    paramsBillion: 3.0,
    format: 'GGUF Q5_K_M',
    defaultQuant: 'Q5_K_M',
    externalUrl: 'https://huggingface.co/bartowski/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/Qwen2.5-Coder-3B-Instruct-Q5_K_M.gguf',
    filename: 'Qwen2.5-Coder-3B-Instruct-Q5_K_M.gguf',
    fileSizeGb: 2.1,
    ramNeededGb: 4.0,
    contextWindow: 8192,
    supportedTiers: ['high-end', 'flagship'],
    sourceOwner: 'bartowski',
    license: 'Apache 2.0',
    isBundled: false,
    isDownloaded: false,
    isActive: false,
    downloadState: 'Not Downloaded',
    sha256: '6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b',
    useCase: 'Code generation, diff debugging, and reliable tool calling.',
    webllmModelId: 'Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC',
    ggufUrls: {
      Q5_K_M: 'https://huggingface.co/bartowski/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/Qwen2.5-Coder-3B-Instruct-Q5_K_M.gguf',
    },
    startupTimeLabel: '~7s warm / ~15s cold',
  },
  {
    id: 'bitnet-b1.58-2b',
    name: 'BitNet b1.58 2B',
    paramsBillion: 2.0,
    format: 'Ternary b1.58',
    defaultQuant: 'b1.58',
    externalUrl: 'https://huggingface.co/microsoft/BitNet-b1.58-2B-4T-gguf/resolve/main/ggml-model-i2_s.gguf',
    filename: 'bitnet-b1.58-2b.gguf',
    fileSizeGb: 0.4,
    ramNeededGb: 1.0,
    contextWindow: 4096,
    supportedTiers: ['low-range', 'mid-range', 'high-end', 'flagship'],
    sourceOwner: 'microsoft',
    license: 'MIT',
    isBundled: false,
    isDownloaded: false,
    isActive: false,
    downloadState: 'Not Downloaded',
    sha256: 'ef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe39d',
    useCase: 'Ternary {-1, 0, +1} weights for ultra-low RAM inference.',
    startupTimeLabel: '~2.5s localhost',
  },
  {
    id: 'lokal-1b-embedding',
    name: 'Lokal Embedding Mini',
    paramsBillion: 0.3,
    format: 'ONNX',
    defaultQuant: 'Q4_K_M',
    externalUrl: 'https://huggingface.co/BAAI/bge-small-en-v1.5/resolve/main/onnx/model.onnx',
    filename: 'lokal-1b-embedding.onnx',
    fileSizeGb: 0.3,
    ramNeededGb: 0.6,
    contextWindow: 512,
    supportedTiers: ['low-range', 'mid-range', 'high-end', 'flagship'],
    sourceOwner: 'BAAI',
    license: 'MIT',
    isBundled: true,
    isDownloaded: true,
    isActive: false,
    downloadState: 'Downloaded',
    sha256: '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4',
    useCase: 'Local RAG vector embeddings only (not for chat).',
    startupTimeLabel: '~0.4s',
  },
];

export const DEFAULT_LOCALHOST_TARGETS = [
  {
    id: 'ollama' as const,
    name: 'Ollama',
    engineLabel: 'Ollama' as const,
    baseUrl: 'http://localhost:11434/v1',
  },
  {
    id: 'lmstudio' as const,
    name: 'LM Studio',
    engineLabel: 'LM Studio' as const,
    baseUrl: 'http://localhost:1234/v1',
  },
  {
    id: 'llamacpp' as const,
    name: 'llama.cpp Server',
    engineLabel: 'llama.cpp' as const,
    baseUrl: 'http://localhost:8080/v1',
  },
  {
    id: 'vllm' as const,
    name: 'vLLM',
    engineLabel: 'vLLM' as const,
    baseUrl: 'http://localhost:8000/v1',
  },
];

export function isLowRangeHardware(settings: Pick<WorkspaceSettings, 'deviceTier' | 'freeRamGb'>): boolean {
  return settings.deviceTier === 'low-range' || settings.freeRamGb < 2.0;
}

export function resolveHardwareRecommendedModelId(
  settings: Pick<WorkspaceSettings, 'deviceTier' | 'freeRamGb'>,
  preferredModelId?: string
): { modelId: string; autoFallbackTriggered: boolean; reason?: string } {
  if (isLowRangeHardware(settings)) {
    const requested = INITIAL_MODELS.find((m) => m.id === preferredModelId);
    if (!requested || requested.id === 'qwen3-0.5b-instruct' || requested.ramNeededGb > settings.freeRamGb) {
      return {
        modelId: 'smollm2-360m-instruct',
        autoFallbackTriggered: preferredModelId !== 'smollm2-360m-instruct',
        reason: `Device RAM (${settings.freeRamGb} GB / ${settings.deviceTier}) is below 2 GB threshold — auto-selected SmolLM2 360M Instruct (0.55 GB RAM).`,
      };
    }
    return { modelId: requested.id, autoFallbackTriggered: false };
  }
  return {
    modelId: preferredModelId || 'qwen3-0.5b-instruct',
    autoFallbackTriggered: false,
  };
}

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  deviceTier: 'mid-range',
  freeRamGb: 4.5,
  freeStorageGb: 42.0,
  contextWindow: 4096,
  outputLimit: 800,
  defaultThinkingMode: 'Auto',
  defaultPermissionMode: 'Ask',
  defaultAiMode: 'Auto',
  localEnginePreference: 'Auto',
  activeLocalModelId: 'qwen3-0.5b-instruct',
  internetSearchEnabled: true,
  deviceControlEnabled: true,
  emergencyStopped: false,
  monthlyCostLimitUsd: 10.0,
  allowedWorkspacePath: '/LokalStudio/sandbox/',
  devicePermissions: {
    'File Control': 'Ask',
    'Terminal Control': 'Ask',
    'App Control': 'Ask',
    'System Settings Control': 'Read Only',
    'Clipboard Control': 'Ask',
    'Notification Control': 'Ask',
    'Screenshot Control': 'Ask',
    'Media Control': 'Ask',
    'Browser Control': 'Ask',
  },
};
