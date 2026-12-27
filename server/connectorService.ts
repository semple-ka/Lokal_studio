import type {
  AuthHeaderType,
  ChatMessage,
  ConnectorConfig,
  ProviderPresetName,
} from '../src/types/studio.ts';
import { normalizeBaseUrl } from '../src/lib/studioLogic.ts';

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
]);

function clampTimeoutMs(timeoutSec: unknown): number {
  const num = Number(timeoutSec);
  const safeSec = Number.isFinite(num) ? Math.min(180, Math.max(5, num)) : 30;
  return safeSec * 1000;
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

function isLoopbackEndpoint(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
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

function buildHeaders(
  authHeaderType: AuthHeaderType,
  apiKey: string,
  customHeaders: Array<{ key: string; value: string }>,
  providerPreset: ProviderPresetName
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (apiKey) {
    if (authHeaderType === 'Bearer') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    } else if (authHeaderType === 'x-api-key') {
      headers['x-api-key'] = apiKey;
    } else if (authHeaderType === 'x-goog-api-key') {
      headers['x-goog-api-key'] = apiKey;
    } else {
      headers['Authorization'] = apiKey;
    }
  }

  if (providerPreset === 'Anthropic' || authHeaderType === 'x-api-key') {
    headers['anthropic-version'] = '2023-06-01';
  }

  for (const h of Array.isArray(customHeaders) ? customHeaders : []) {
    if (!h || typeof h.key !== 'string' || typeof h.value !== 'string') continue;
    const cleanKey = h.key.replace(/[\r\n]/g, '').trim();
    const cleanVal = h.value.replace(/[\r\n]/g, '').trim();
    if (cleanKey && cleanVal && !FORBIDDEN_CUSTOM_HEADERS.has(cleanKey.toLowerCase())) {
      headers[cleanKey] = cleanVal;
    }
  }

  return headers;
}

function mapHttpError(status: number, bodyText: string, fullUrl: string): string {
  const preview = bodyText.slice(0, 220);
  if (status === 401) {
    return `API Key rejected by server. Check your API Key. Error 401 Unauthorized. (${preview})`;
  }
  if (status === 404) {
    return `Endpoint or model not found (404) at ${fullUrl}. Check Base URL (/v1) and Model Name. (${preview})`;
  }
  if (status === 429) {
    return `Rate limit exceeded (429). Wait 60 seconds or switch to another connector. (${preview})`;
  }
  if (status >= 500) {
    return `Provider server error (${status}). Try again or switch to Local / Gemini. (${preview})`;
  }
  return `Provider error (${status}): ${preview}`;
}

export async function fetchModelsFromConnector(params: {
  baseUrl: string;
  authHeaderType: AuthHeaderType;
  apiKey: string;
  customHeaders: Array<{ key: string; value: string }>;
  providerPreset: ProviderPresetName;
  timeoutSec: number;
}): Promise<{ models: string[]; modelsUrl: string; error?: string }> {
  const norm = normalizeBaseUrl(params.baseUrl, '/models', params.providerPreset);
  if (!norm.isValid) {
    return { models: [], modelsUrl: '', error: norm.error ?? 'Invalid Base URL' };
  }

  const modelsUrl = `${norm.normalizedBaseUrl}/models`;
  const controller = new AbortController();
  const safeTimeoutMs = clampTimeoutMs(params.timeoutSec);
  const timer = setTimeout(() => controller.abort(), safeTimeoutMs);

  try {
    const res = await fetch(modelsUrl, {
      method: 'GET',
      headers: buildHeaders(
        params.authHeaderType,
        params.apiKey,
        params.customHeaders,
        params.providerPreset
      ),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      return { models: [], modelsUrl, error: mapHttpError(res.status, text, modelsUrl) };
    }
    let json: { data?: Array<{ id?: string }>; models?: Array<{ name?: string; id?: string }> };
    try {
      json = JSON.parse(text) as typeof json;
    } catch {
      return {
        models: [],
        modelsUrl,
        error: `Endpoint returned non-JSON response (${text.slice(0, 120).replace(/\s+/g, ' ')})`,
      };
    }
    const list = Array.isArray(json.data)
      ? json.data.map((m) => (typeof m?.id === 'string' ? m.id : '')).filter(Boolean)
      : Array.isArray(json.models)
        ? json.models
            .map((m) => (typeof m?.id === 'string' ? m.id : typeof m?.name === 'string' ? m.name : ''))
            .filter(Boolean)
        : [];
    return { models: list.slice(0, 80), modelsUrl };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { models: [], modelsUrl, error: `Could not reach ${modelsUrl}: ${message}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function testConnectorThreeStep(params: {
  baseUrl: string;
  endpointPath: string;
  authHeaderType: AuthHeaderType;
  apiKey: string;
  modelName: string;
  customHeaders: Array<{ key: string; value: string }>;
  providerPreset: ProviderPresetName;
  timeoutSec: number;
}): Promise<{
  status: 'OK' | 'FAILED';
  latencyMs: number;
  fullUrl: string;
  modelsFound: string[];
  modelListed: boolean;
  responsePreview: string;
  message: string;
}> {
  const norm = normalizeBaseUrl(
    params.baseUrl,
    params.endpointPath,
    params.providerPreset
  );
  if (!norm.isValid) {
    return {
      status: 'FAILED',
      latencyMs: 0,
      fullUrl: '',
      modelsFound: [],
      modelListed: false,
      responsePreview: '',
      message: norm.error ?? 'Invalid Base URL',
    };
  }

  const startedAt = Date.now();
  const modelsCheck = await fetchModelsFromConnector({
    baseUrl: norm.normalizedBaseUrl,
    authHeaderType: params.authHeaderType,
    apiKey: params.apiKey,
    customHeaders: params.customHeaders,
    providerPreset: params.providerPreset,
    timeoutSec: params.timeoutSec,
  });

  const modelListed = modelsCheck.models.includes(params.modelName);

  const isAnthropic =
    params.providerPreset === 'Anthropic' ||
    norm.fullEndpointUrl.endsWith('/messages');

  const requestBody = isAnthropic
    ? {
        model: params.modelName,
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Hello, test connection' }],
      }
    : {
        model: params.modelName,
        messages: [{ role: 'user', content: 'Hello, test connection' }],
        max_tokens: 16,
        temperature: 0,
      };

  const controller = new AbortController();
  const safeTimeoutMs = clampTimeoutMs(params.timeoutSec);
  const timer = setTimeout(() => controller.abort(), safeTimeoutMs);

  try {
    const res = await fetch(norm.fullEndpointUrl, {
      method: 'POST',
      headers: buildHeaders(
        params.authHeaderType,
        params.apiKey,
        params.customHeaders,
        params.providerPreset
      ),
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const text = await res.text();
    if (!res.ok) {
      return {
        status: 'FAILED',
        latencyMs,
        fullUrl: norm.fullEndpointUrl,
        modelsFound: modelsCheck.models,
        modelListed,
        responsePreview: text.slice(0, 200),
        message: mapHttpError(res.status, text, norm.fullEndpointUrl),
      };
    }

    let extracted = text.slice(0, 200);
    try {
      const parsed = JSON.parse(text) as {
        choices?: Array<{ message?: { content?: unknown } }>;
        content?: Array<{ text?: unknown }>;
      };
      extracted = extractMessageText(parsed) || text.slice(0, 200);
    } catch {
      // Keep raw slice
    }

    return {
      status: 'OK',
      latencyMs,
      fullUrl: norm.fullEndpointUrl,
      modelsFound: modelsCheck.models,
      modelListed,
      responsePreview: extracted.slice(0, 200),
      message: `Connection OK, server responded in ${latencyMs}ms${
        modelListed ? ', model verified in /models' : ''
      }.`,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : String(err);
    return {
      status: 'FAILED',
      latencyMs,
      fullUrl: norm.fullEndpointUrl,
      modelsFound: modelsCheck.models,
      modelListed,
      responsePreview: '',
      message: `Connection failed (${msg}). Full URL: ${norm.fullEndpointUrl}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendChatViaConnector(params: {
  connector: ConnectorConfig;
  apiKey: string;
  history: ChatMessage[];
  userMessage: string;
  systemInstruction: string;
}): Promise<{
  replyText: string;
  tokensUsed: number;
  latencyMs: number;
  costEstimate: number;
}> {
  const norm = normalizeBaseUrl(
    params.connector.baseUrl,
    params.connector.endpointPath,
    params.connector.providerPreset
  );
  if (!norm.isValid) {
    throw new Error(norm.error ?? 'Connector Base URL is invalid.');
  }

  const isAnthropic =
    params.connector.providerPreset === 'Anthropic' ||
    norm.fullEndpointUrl.endsWith('/messages');

  const priorMessages = params.history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content }));

  const body = isAnthropic
    ? {
        model: params.connector.modelName,
        system: params.systemInstruction,
        max_tokens: params.connector.maxTokens || 800,
        messages: [...priorMessages, { role: 'user', content: params.userMessage }],
      }
    : {
        model: params.connector.modelName,
        temperature: params.connector.temperature ?? 0.7,
        max_tokens: params.connector.maxTokens ?? 800,
        messages: [
          { role: 'system', content: params.systemInstruction },
          ...priorMessages,
          { role: 'user', content: params.userMessage },
        ],
      };

  const startedAt = Date.now();
  const controller = new AbortController();
  const safeTimeoutMs = clampTimeoutMs(params.connector.timeoutSec);
  const timer = setTimeout(() => controller.abort(), safeTimeoutMs);

  try {
    const res = await fetch(norm.fullEndpointUrl, {
      method: 'POST',
      headers: buildHeaders(
        params.connector.authHeaderType,
        params.apiKey,
        params.connector.customHeaders,
        params.connector.providerPreset
      ),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const text = await res.text();
    if (!res.ok) {
      throw new Error(mapHttpError(res.status, text, norm.fullEndpointUrl));
    }

    let parsed: {
      choices?: Array<{ message?: { content?: string } }>;
      content?: Array<{ text?: string }>;
      usage?: {
        total_tokens?: number;
        prompt_tokens?: number;
        completion_tokens?: number;
        input_tokens?: number;
        output_tokens?: number;
      };
    };
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      throw new Error(
        `Connector returned invalid JSON (${text.slice(0, 140).replace(/\s+/g, ' ')}). Verify Base URL and Endpoint Path.`
      );
    }

    const replyText = extractMessageText(parsed);

    const tokensUsed =
      parsed.usage?.total_tokens ??
      (parsed.usage?.prompt_tokens ?? parsed.usage?.input_tokens ?? 0) +
        (parsed.usage?.completion_tokens ?? parsed.usage?.output_tokens ?? 0);

    const isLocal = isLoopbackEndpoint(norm.fullEndpointUrl);
    const costEstimate = isLocal ? 0 : Number(((tokensUsed / 1000) * 0.0015).toFixed(5));

    return {
      replyText: replyText.trim(),
      tokensUsed,
      latencyMs,
      costEstimate,
    };
  } finally {
    clearTimeout(timer);
  }
}
