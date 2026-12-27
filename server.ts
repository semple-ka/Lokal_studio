import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AgentTask,
  AspectRatioOption,
  CampaignBundle,
  ChatMessage,
  ChatSession,
  DeviceControlCategory,
  GeminiChatModelId,
  ImageSizeOption,
  LocalhostServerTarget,
  ModelRegistryEntry,
  PromptTemplate,
  WorkspaceSettings,
} from './src/types/studio.ts';
import {
  calculateThinkingScore,
  DEFAULT_LOCALHOST_TARGETS,
  isTerminalCommandBlocked,
  normalizeBaseUrl,
  runCrossCheckVerification,
} from './src/lib/studioLogic.ts';
import {
  appendAuditLog,
  appendDeviceLog,
  cancelAllAgentTasks,
  deleteCampaign,
  deleteChatSession,
  deleteConnector,
  deletePromptTemplate,
  deleteSandboxFile,
  getConnectorWithSecret,
  getPublicSnapshot,
  normalizeSandboxPath,
  restoreBackup,
  saveAgentTask,
  saveCampaign,
  saveChatSession,
  updateConnectorTelemetry,
  updateModels,
  updateSettings,
  upsertConnector,
  upsertPromptTemplate,
  upsertSandboxFile,
} from './server/workspaceStore.ts';
import {
  formatGeminiError,
  generateCampaignCopyWithGemini,
  generateVisualWithGeminiProImage,
  runGeminiChatTurn,
} from './server/geminiService.ts';
import {
  fetchModelsFromConnector,
  sendChatViaConnector,
  testConnectorThreeStep,
} from './server/connectorService.ts';
import {
  buildServerReadMapZip,
  READMAP_ZIP_FILENAME,
} from './server/readMapExport.ts';

function resolveListenTarget(): { port: number; host: string } {
  const args = process.argv.slice(2);
  let cliPort: number | undefined;
  let cliHost: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[++i]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        cliPort = parsed;
      }
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        cliPort = parsed;
      }
    } else if (arg === '--host' && args[i + 1]) {
      cliHost = args[++i];
    } else if (arg.startsWith('--host=')) {
      cliHost = arg.slice('--host='.length);
    }
  }

  const envPort = process.env.PORT ? Number(process.env.PORT) : undefined;
  const nginxPort = process.env.NGINX_PORT ? Number(process.env.NGINX_PORT) : undefined;
  const fallbackPort = Number(process.env.DEFAULT_APP_PORT || 3000);
  const safeEnvPort =
    envPort && Number.isInteger(envPort) && envPort > 0 && envPort !== nginxPort
      ? envPort
      : undefined;

  return {
    port: cliPort ?? safeEnvPort ?? fallbackPort,
    host: cliHost || process.env.HOST || '0.0.0.0',
  };
}

function clampFiniteNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '15mb' }));
  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && err.status === 400) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/workspace', (_req, res) => {
    res.json(getPublicSnapshot());
  });

  app.get('/api/workspace/export', (_req, res) => {
    const snapshot = getPublicSnapshot();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="lokal-studio-workspace.json"'
    );
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          app: 'Lokal Studio',
          ...snapshot,
        },
        null,
        2
      )
    );
  });

  app.get('/api/readmaps/export.zip', (_req, res) => {
    try {
      const { zipBytes, manifest } = buildServerReadMapZip(process.cwd());
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${READMAP_ZIP_FILENAME}"`
      );
      res.setHeader('Content-Length', String(zipBytes.byteLength));
      res.setHeader('X-ReadMap-File-Count', String(manifest.totalFiles));
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(zipBytes));
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Failed to build Read Map ZIP archive: ${err.message}`
            : 'Failed to build Read Map ZIP archive.',
      });
    }
  });

  app.get('/api/local/probe', async (_req, res) => {
    const results: LocalhostServerTarget[] = await Promise.all(
      DEFAULT_LOCALHOST_TARGETS.map(async (target) => {
        const started = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1100);
        try {
          const probeUrl =
            target.id === 'ollama'
              ? 'http://127.0.0.1:11434/api/tags'
              : `${target.baseUrl.replace(/^(https?:\/\/)localhost\b/i, '$1127.0.0.1')}/models`;
          const resp = await fetch(probeUrl, {
            method: 'GET',
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (!resp.ok) {
            return { ...target, online: false, models: [], source: 'server' as const };
          }
          const raw = await resp.text();
          const json = JSON.parse(raw) as {
            models?: Array<{ name?: string }>;
            data?: Array<{ id?: string }>;
          };
          const discovered =
            target.id === 'ollama'
              ? (Array.isArray(json.models) ? json.models : []).map((m) => m?.name || '').filter(Boolean)
              : (Array.isArray(json.data) ? json.data : []).map((m) => m?.id || '').filter(Boolean);
          return {
            ...target,
            online: true,
            models: discovered,
            latencyMs: Date.now() - started,
            source: 'server' as const,
          };
        } catch {
          clearTimeout(timer);
          return { ...target, online: false, models: [], source: 'server' as const };
        }
      })
    );
    res.json({ servers: results });
  });

  app.post('/api/local/chat', async (req, res) => {
    const {
      baseUrl,
      model,
      messages,
      temperature = 0.6,
      maxTokens = 800,
    } = req.body as {
      baseUrl?: string;
      model?: string;
      messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      temperature?: number;
      maxTokens?: number;
    };

    if (!baseUrl || !Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'baseUrl and non-empty messages array are required.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(baseUrl);
    } catch {
      res.status(400).json({ error: 'Invalid localhost baseUrl.' });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    if (
      (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') ||
      (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1' && host !== '[::1]')
    ) {
      res.status(403).json({
        error: 'Only local loopback servers (localhost / 127.0.0.1 / [::1]) are permitted on /api/local/chat.',
      });
      return;
    }

    const endpoint = `${baseUrl
      .replace(/\/+$/, '')
      .replace(/^(https?:\/\/)localhost\b/i, '$1127.0.0.1')}/chat/completions`;
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: model || 'local-model',
          messages,
          temperature: clampFiniteNumber(temperature, 0, 2, 0.6),
          max_tokens: Math.round(clampFiniteNumber(maxTokens, 16, 8192, 800)),
          stream: false,
        }),
      });
      clearTimeout(timer);
      const raw = await resp.text();
      let data: {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { total_tokens?: number };
        model?: string;
        error?: { message?: string };
      } = {};
      try {
        data = JSON.parse(raw) as typeof data;
      } catch {
        res.status(502).json({
          error: `Localhost server returned non-JSON response (HTTP ${resp.status}).`,
        });
        return;
      }
      if (!resp.ok) {
        res.status(resp.status).json({
          error: data.error?.message || `Localhost server returned HTTP ${resp.status}.`,
        });
        return;
      }
      const replyText = data.choices?.[0]?.message?.content ?? '';
      res.json({
        replyText,
        model: data.model || model || 'local-model',
        tokensUsed: data.usage?.total_tokens ?? 0,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      clearTimeout(timer);
      res.status(503).json({
        error:
          err instanceof Error
            ? `Localhost server unreachable at ${baseUrl}: ${err.message}`
            : `Localhost server unreachable at ${baseUrl}.`,
      });
    }
  });

  app.post('/api/campaigns/generate', async (req, res) => {
    try {
      const {
        prompt,
        audience = '',
        tone = 'Clear, authoritative, and modern',
        channel = 'Email Launch',
        textModel = 'gemini-4-hydrogen',
        connectorId = null,
        imageSize = '1K',
        aspectRatio = '16:9',
        visualStylePrompt = '',
      } = req.body as {
        prompt?: string;
        audience?: string;
        tone?: string;
        channel?: CampaignBundle['channel'];
        textModel?: GeminiChatModelId;
        connectorId?: string | null;
        imageSize?: ImageSizeOption;
        aspectRatio?: AspectRatioOption;
        visualStylePrompt?: string;
      };

      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Campaign prompt is required.' });
        return;
      }

      const snapshot = getPublicSnapshot();
      let copyResult: {
        subjectLines: string[];
        preheader: string;
        headline: string;
        bodyCopy: string;
        ctaLabel: string;
        visualPrompt: string;
        tokensUsed: number;
      };
      let brainUsed = `Gemini: ${textModel}`;
      let costUsd = 0;

      if (connectorId) {
        const found = getConnectorWithSecret(connectorId);
        if (!found) {
          res.status(404).json({ error: 'Selected Universal Connector not found.' });
          return;
        }
        brainUsed = `${found.connector.name} · ${found.connector.modelName}`;
        const connectorResp = await sendChatViaConnector({
          connector: found.connector,
          apiKey: found.apiKey,
          history: [],
          systemInstruction:
            'Return ONLY valid JSON with keys: subjectLines (array of 3 strings), preheader (string), headline (string), bodyCopy (string), ctaLabel (string), visualPrompt (string). No markdown fences.',
          userMessage: `Prompt: ${prompt}\nAudience: ${audience}\nTone: ${tone}\nChannel: ${channel}`,
        });
        costUsd = connectorResp.costEstimate;
        updateConnectorTelemetry(connectorId, {
          addTokens: connectorResp.tokensUsed,
          addCost: connectorResp.costEstimate,
          lastLatencyMs: connectorResp.latencyMs,
          lastTestStatus: 'OK',
          lastTestAt: Date.now(),
        });

        const cleaned = connectorResp.replyText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        let parsed: Partial<typeof copyResult> = {};
        try {
          const rawParsed: unknown = JSON.parse(cleaned || '{}');
          if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)) {
            parsed = rawParsed as Partial<typeof copyResult>;
          }
        } catch {
          parsed = {
            headline: 'Campaign Copy Draft',
            bodyCopy: connectorResp.replyText,
          };
        }
        copyResult = {
          subjectLines: parsed.subjectLines?.length
            ? parsed.subjectLines
            : ['Introducing our latest update'],
          preheader: parsed.preheader ?? '',
          headline: parsed.headline ?? 'Campaign Headline',
          bodyCopy: parsed.bodyCopy ?? connectorResp.replyText,
          ctaLabel: parsed.ctaLabel ?? 'Explore Now',
          visualPrompt: parsed.visualPrompt ?? prompt,
          tokensUsed: connectorResp.tokensUsed,
        };
      } else {
        copyResult = await generateCampaignCopyWithGemini({
          prompt: prompt.trim(),
          audience,
          tone,
          channel,
          model: textModel,
        });
      }

      const finalVisualPrompt = visualStylePrompt.trim()
        ? `${copyResult.visualPrompt}. Style direction: ${visualStylePrompt.trim()}`
        : copyResult.visualPrompt;

      let imageUrl: string | null = null;
      let imageError: string | null = null;
      try {
        const img = await generateVisualWithGeminiProImage({
          prompt: finalVisualPrompt,
          imageSize,
          aspectRatio,
        });
        imageUrl = img.imageUrl;
      } catch (imgErr) {
        const formatted = formatGeminiError(imgErr);
        imageError = formatted.message;
      }

      const campaign: CampaignBundle = {
        id: `cmp-${crypto.randomUUID().slice(0, 8)}`,
        prompt: prompt.trim(),
        audience,
        tone,
        channel,
        textModel: connectorId ? brainUsed : textModel,
        connectorId,
        subjectLines: copyResult.subjectLines,
        selectedSubjectIndex: 0,
        preheader: copyResult.preheader,
        headline: copyResult.headline,
        bodyCopy: copyResult.bodyCopy,
        ctaLabel: copyResult.ctaLabel,
        ctaUrl: 'https://example.com/launch',
        visualPrompt: finalVisualPrompt,
        imageUrl,
        imageError,
        imageSize,
        aspectRatio,
        createdAt: Date.now(),
        crossCheck: runCrossCheckVerification({
          claimsCount: 4,
          sandboxFiles: snapshot.sandboxFiles,
          brainUsed,
          costUsd,
        }),
      };

      saveCampaign(campaign);
      res.json({ campaign });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/campaigns/update', (req, res) => {
    const campaign = req.body as CampaignBundle;
    if (!campaign || typeof campaign !== 'object' || typeof campaign.id !== 'string' || !campaign.id.trim()) {
      res.status(400).json({ error: 'Campaign id is required.' });
      return;
    }
    res.json({ campaign: saveCampaign(campaign) });
  });

  app.delete('/api/campaigns/:id', (req, res) => {
    const ok = deleteCampaign(req.params.id);
    res.json({ deleted: ok });
  });

  app.post('/api/visuals/generate', async (req, res) => {
    try {
      const {
        prompt,
        imageSize = '1K',
        aspectRatio = '16:9',
        campaignId,
      } = req.body as {
        prompt?: string;
        imageSize?: ImageSizeOption;
        aspectRatio?: AspectRatioOption;
        campaignId?: string;
      };

      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Visual prompt is required.' });
        return;
      }

      const result = await generateVisualWithGeminiProImage({
        prompt: prompt.trim(),
        imageSize,
        aspectRatio,
      });

      if (campaignId) {
        const snapshot = getPublicSnapshot();
        const existing = snapshot.campaigns.find((c) => c.id === campaignId);
        if (existing) {
          saveCampaign({
            ...existing,
            visualPrompt: prompt.trim(),
            imageUrl: result.imageUrl,
            imageError: null,
            imageSize,
            aspectRatio,
          });
        }
      }

      res.json({
        imageUrl: result.imageUrl,
        captionText: result.captionText,
        imageSize,
        aspectRatio,
        model: 'gemini-3-pro-image',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/chat/session', (req, res) => {
    const session = req.body as ChatSession;
    if (!session || typeof session !== 'object' || typeof session.id !== 'string' || !session.id.trim()) {
      res.status(400).json({ error: 'Chat session payload is invalid.' });
      return;
    }
    res.json({ session: saveChatSession(session) });
  });

  app.delete('/api/chat/session/:id', (req, res) => {
    res.json({ deleted: deleteChatSession(req.params.id) });
  });

  app.post('/api/chat/send', async (req, res) => {
    try {
      const { sessionId, message } = req.body as {
        sessionId?: string;
        message?: string;
      };
      if (!sessionId || !message?.trim()) {
        res.status(400).json({ error: 'Session ID and non-empty message are required.' });
        return;
      }

      const snapshot = getPublicSnapshot();
      const session = snapshot.chats.find((c) => c.id === sessionId);
      if (!session) {
        res.status(404).json({ error: 'Chat session not found.' });
        return;
      }

      const trimmedMsg = message.trim();
      const userMsg: ChatMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        role: 'user',
        content: trimmedMsg,
        createdAt: Date.now(),
      };

      const scoreInfo = calculateThinkingScore(
        trimmedMsg,
        session.attachments.length > 0
      );
      const shouldThink =
        session.thinkingMode === 'On'
          ? true
          : session.thinkingMode === 'Off'
            ? false
            : scoreInfo.shouldThink;

      // Simple local chunk matching across attached files
      const queryTerms = trimmedMsg
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length > 3);
      const matchedChunks: string[] = [];
      for (const att of session.attachments) {
        for (const chunk of att.chunks) {
          const lowerChunk = chunk.toLowerCase();
          const hits = queryTerms.filter((t) => lowerChunk.includes(t)).length;
          if (hits > 0 || session.attachments.length === 1) {
            matchedChunks.push(`[${att.fileName}]: ${chunk}`);
          }
        }
      }
      const ragContext = matchedChunks.slice(0, 5).join('\n\n');

      // Decide brain via AI Router
      const defaultConn = !process.env.GEMINI_API_KEY
        ? snapshot.connectors.find((c) => c.isDefault && c.isActive)
        : undefined;
      const targetConnectorId =
        session.aiMode === 'External' || (session.aiMode === 'Auto' && session.connectorId)
          ? session.connectorId
          : session.aiMode === 'Auto' && defaultConn
            ? defaultConn.id
            : null;

      const activeConnector = targetConnectorId
        ? getConnectorWithSecret(targetConnectorId)
        : null;

      let replyText = '';
      let thinkingContent: string | undefined;
      let tokensUsed = 0;
      let costEstimate = 0;
      let brainUsed = `Gemini: ${session.geminiModel}`;

      if (session.aiMode === 'Local') {
        res.status(400).json({
          error:
            'Local AI mode executes in-browser (WebGPU/WASM) or via /api/local/chat localhost bridge.',
        });
        return;
      }

      if (activeConnector) {
        brainUsed = `${activeConnector.connector.name} · ${activeConnector.connector.modelName}`;
        const result = await sendChatViaConnector({
          connector: activeConnector.connector,
          apiKey: activeConnector.apiKey,
          history: session.messages,
          userMessage: trimmedMsg,
          systemInstruction: ragContext
            ? `${session.systemInstruction}\n\nWorkspace Context:\n${ragContext}`
            : session.systemInstruction,
        });
        replyText = result.replyText;
        tokensUsed = result.tokensUsed;
        costEstimate = result.costEstimate;
        updateConnectorTelemetry(activeConnector.connector.id, {
          addTokens: tokensUsed,
          addCost: costEstimate,
          lastLatencyMs: result.latencyMs,
          lastTestStatus: 'OK',
          lastTestAt: Date.now(),
        });
      } else {
        const result = await runGeminiChatTurn({
          model: session.geminiModel,
          history: session.messages,
          userMessage: trimmedMsg,
          systemInstruction: session.systemInstruction,
          thinkingMode: session.thinkingMode,
          shouldThink,
          ragContext,
        });
        replyText = result.replyText;
        thinkingContent = result.thinkingContent;
        tokensUsed = result.tokensUsed;
      }

      const assistantMsg: ChatMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        role: 'assistant',
        content: replyText,
        thinkingContent,
        modelUsed: brainUsed,
        connectorId: activeConnector?.connector.id ?? null,
        tokensUsed,
        costEstimate,
        crossCheck: runCrossCheckVerification({
          claimsCount: 3,
          sandboxFiles: snapshot.sandboxFiles,
          brainUsed,
          costUsd: costEstimate,
        }),
        createdAt: Date.now(),
      };

      const nextTitle =
        session.title === 'New Chat' || session.title === 'Studio Assistant Session'
          ? trimmedMsg.split(/\s+/).slice(0, 5).join(' ')
          : session.title;

      const updatedSession: ChatSession = {
        ...session,
        title: nextTitle,
        messages: [...session.messages, userMsg, assistantMsg],
        updatedAt: Date.now(),
      };

      saveChatSession(updatedSession);
      res.json({ session: updatedSession, thinkingScore: scoreInfo });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/connectors/fetch-models', async (req, res) => {
    try {
      const {
        connectorId,
        baseUrl,
        authHeaderType = 'Bearer',
        apiKey = '',
        customHeaders = [],
        providerPreset = 'Custom',
        timeoutSec = 30,
      } = req.body as {
        connectorId?: string;
        baseUrl: string;
        authHeaderType?: 'Bearer' | 'x-api-key' | 'x-goog-api-key' | 'Custom';
        apiKey?: string;
        customHeaders?: Array<{ key: string; value: string }>;
        providerPreset?: any;
        timeoutSec?: number;
      };

      let resolvedKey = apiKey;
      if (!resolvedKey && connectorId) {
        resolvedKey = getConnectorWithSecret(connectorId)?.apiKey ?? '';
      }

      const result = await fetchModelsFromConnector({
        baseUrl,
        authHeaderType,
        apiKey: resolvedKey,
        customHeaders,
        providerPreset,
        timeoutSec,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        models: [],
        modelsUrl: '',
        error: err instanceof Error ? err.message : 'Failed to fetch connector models.',
      });
    }
  });

  app.post('/api/connectors/test', async (req, res) => {
    try {
      const {
        connectorId,
        baseUrl,
        endpointPath = '/chat/completions',
        authHeaderType = 'Bearer',
        apiKey = '',
        modelName,
        customHeaders = [],
        providerPreset = 'Custom',
        timeoutSec = 30,
      } = req.body as {
        connectorId?: string;
        baseUrl: string;
        endpointPath?: string;
        authHeaderType?: 'Bearer' | 'x-api-key' | 'x-goog-api-key' | 'Custom';
        apiKey?: string;
        modelName: string;
        customHeaders?: Array<{ key: string; value: string }>;
        providerPreset?: any;
        timeoutSec?: number;
      };

      let resolvedKey = apiKey;
      if (!resolvedKey && connectorId) {
        resolvedKey = getConnectorWithSecret(connectorId)?.apiKey ?? '';
      }

      const result = await testConnectorThreeStep({
        baseUrl,
        endpointPath,
        authHeaderType,
        apiKey: resolvedKey,
        modelName,
        customHeaders,
        providerPreset,
        timeoutSec,
      });

      if (connectorId) {
        updateConnectorTelemetry(connectorId, {
          lastTestStatus: result.status,
          lastTestMessage: result.message,
          lastLatencyMs: result.latencyMs,
          lastTestAt: Date.now(),
          availableModels: result.modelsFound.length ? result.modelsFound : undefined,
        });
      }

      res.json(result);
    } catch (err) {
      res.status(500).json({
        status: 'FAILED',
        latencyMs: 0,
        fullUrl: '',
        modelsFound: [],
        modelListed: false,
        responsePreview: '',
        message: err instanceof Error ? err.message : 'Connector test failed.',
      });
    }
  });

  app.post('/api/connectors', (req, res) => {
    const body = req.body as Parameters<typeof upsertConnector>[0];
    if (!body?.name?.trim() || !body?.baseUrl?.trim() || !body?.modelName?.trim()) {
      res.status(400).json({ error: 'Name, Base URL, and Model Name are required.' });
      return;
    }
    const norm = normalizeBaseUrl(body.baseUrl, body.endpointPath, body.providerPreset);
    if (!norm.isValid) {
      res.status(400).json({ error: norm.error ?? 'Invalid Base URL.' });
      return;
    }
    const saved = upsertConnector({
      ...body,
      baseUrl: norm.normalizedBaseUrl,
      temperature: clampFiniteNumber(body.temperature, 0, 2, 0.6),
      maxTokens: Math.round(clampFiniteNumber(body.maxTokens, 64, 32768, 1024)),
      timeoutSec: Math.round(clampFiniteNumber(body.timeoutSec, 5, 180, 30)),
    });
    res.json({ connector: saved });
  });

  app.post('/api/connectors/:id/default', (req, res) => {
    const updated = updateConnectorTelemetry(req.params.id, { isDefault: true });
    if (!updated) {
      res.status(404).json({ error: 'Connector not found.' });
      return;
    }
    res.json({ connector: updated });
  });

  app.delete('/api/connectors/:id', (req, res) => {
    res.json({ deleted: deleteConnector(req.params.id) });
  });

  app.post('/api/models/update', (req, res) => {
    const { models } = req.body as { models: ModelRegistryEntry[] };
    if (!Array.isArray(models)) {
      res.status(400).json({ error: 'Invalid models array.' });
      return;
    }
    res.json({ models: updateModels(models) });
  });

  app.post('/api/sandbox/file', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      filePath?: unknown;
      content?: unknown;
      taskId?: unknown;
      brainUsed?: unknown;
    };
    const filePath = typeof body.filePath === 'string' ? body.filePath : '';
    const content = typeof body.content === 'string' ? body.content : String(body.content ?? '');
    const taskId = typeof body.taskId === 'string' && body.taskId.trim() ? body.taskId : 'manual-edit';
    const brainUsed = typeof body.brainUsed === 'string' && body.brainUsed.trim() ? body.brainUsed : 'User';

    const safePath = normalizeSandboxPath(filePath);
    if (!safePath) {
      appendAuditLog({
        taskId,
        toolName: 'file_edit',
        action: 'Blocked write outside /LokalStudio/ workspace',
        targetPath: filePath || '(empty)',
        permissionResult: 'Blocked',
        userDecision: 'Denied',
        resultSummary: 'Access denied: Path is outside allowed /LokalStudio/ workspace.',
        brainUsed,
      });
      res.status(403).json({
        error: 'Access denied. Normalized path must remain inside /LokalStudio/ workspace.',
      });
      return;
    }

    const { file, backup } = upsertSandboxFile(safePath, content, taskId);
    appendAuditLog({
      taskId,
      toolName: backup ? 'file_edit' : 'file_create',
      action: backup ? `Edited ${safePath}` : `Created ${safePath}`,
      targetPath: safePath,
      permissionResult: 'Allowed',
      userDecision: 'Allowed',
      resultSummary: backup
        ? `Saved update (${file.sizeBytes} bytes). Backup at ${backup.backupPath}.`
        : `Created new file (${file.sizeBytes} bytes).`,
      brainUsed,
    });
    res.json({ file, backup });
  });

  app.delete('/api/sandbox/file', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      filePath?: unknown;
      taskId?: unknown;
      brainUsed?: unknown;
    };
    const filePath = typeof body.filePath === 'string' ? body.filePath : '';
    const taskId = typeof body.taskId === 'string' && body.taskId.trim() ? body.taskId : 'manual-delete';
    const brainUsed = typeof body.brainUsed === 'string' && body.brainUsed.trim() ? body.brainUsed : 'User';
    const safePath = filePath ? normalizeSandboxPath(filePath) : null;
    if (!safePath) {
      res.status(400).json({ error: 'Valid /LokalStudio/ filePath is required.' });
      return;
    }
    const backup = deleteSandboxFile(safePath, taskId);
    if (!backup) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    appendAuditLog({
      taskId,
      toolName: 'file_delete',
      action: `Deleted ${safePath}`,
      targetPath: safePath,
      permissionResult: 'Allowed',
      userDecision: 'Allowed',
      resultSummary: `Deleted file; backup preserved at ${backup.backupPath}.`,
      brainUsed,
    });
    res.json({ deleted: true, backup });
  });

  app.post('/api/sandbox/restore', (req, res) => {
    const { backupId } = req.body as { backupId: string };
    const restored = restoreBackup(backupId);
    if (!restored) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    appendAuditLog({
      taskId: 'backup-restore',
      toolName: 'backup_restore',
      action: `Restored ${restored.path}`,
      targetPath: restored.path,
      permissionResult: 'Allowed',
      userDecision: 'Allowed',
      resultSummary: `Restored ${restored.path} from backup ${backupId}.`,
      brainUsed: 'User',
    });
    res.json({ file: restored });
  });

  app.post('/api/terminal/log', (req, res) => {
    const body = (req.body ?? {}) as {
      command?: unknown;
      resultSummary?: unknown;
      brainUsed?: unknown;
    };
    const command = String(body.command ?? '').trim();
    const resultSummary = String(body.resultSummary ?? '').trim();
    const brainUsed = String(body.brainUsed ?? 'Terminal');
    const blocked = isTerminalCommandBlocked(command);
    const entry = appendAuditLog({
      taskId: `term-${Date.now()}`,
      toolName: 'terminal_run',
      action: command || '(empty)',
      targetPath: '/LokalStudio/sandbox/',
      permissionResult: blocked ? 'Blocked' : 'Allowed',
      userDecision: blocked ? 'Denied' : 'Allowed',
      resultSummary,
      brainUsed,
    });
    res.json({ entry });
  });

  app.post('/api/agent/task', (req, res) => {
    const task = req.body as AgentTask;
    if (!task || typeof task !== 'object' || typeof task.id !== 'string' || !task.id.trim()) {
      res.status(400).json({ error: 'Agent task payload invalid.' });
      return;
    }
    res.json({ task: saveAgentTask(task) });
  });

  app.post('/api/agent/emergency-stop', (_req, res) => {
    const tasks = cancelAllAgentTasks();
    appendAuditLog({
      taskId: 'emergency-stop',
      toolName: 'emergency_stop',
      action: 'Emergency Stop triggered by user',
      targetPath: '/LokalStudio/',
      permissionResult: 'Denied',
      userDecision: 'Denied',
      resultSummary: 'All pending and active agent actions halted immediately.',
      brainUsed: 'User Safety Gate',
    });
    res.json({ tasks, stopped: true });
  });

  app.post('/api/device/log', (req, res) => {
    const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const allowedPerm = new Set(['Allowed', 'Asked', 'Denied', 'Blocked']);
    const allowedDecision = new Set(['Allow Once', 'Allow Always', 'Deny', 'Emergency Stop']);
    const perm = typeof raw.permissionResult === 'string' && allowedPerm.has(raw.permissionResult)
      ? (raw.permissionResult as 'Allowed' | 'Asked' | 'Denied' | 'Blocked')
      : 'Asked';
    const decision = typeof raw.userDecision === 'string' && allowedDecision.has(raw.userDecision)
      ? (raw.userDecision as 'Allow Once' | 'Allow Always' | 'Deny' | 'Emergency Stop')
      : 'Deny';
    const entry = appendDeviceLog({
      taskId: typeof raw.taskId === 'string' && raw.taskId.trim() ? raw.taskId : `dev-${Date.now()}`,
      category: (typeof raw.category === 'string' ? raw.category : 'File Control') as DeviceControlCategory,
      deviceAction: typeof raw.deviceAction === 'string' ? raw.deviceAction : 'Device action',
      target: typeof raw.target === 'string' ? raw.target : '/LokalStudio/',
      permissionResult: perm,
      userDecision: decision,
      resultSummary: typeof raw.resultSummary === 'string' ? raw.resultSummary : '',
    });
    res.json({ entry });
  });

  app.post('/api/prompts', (req, res) => {
    const tpl = req.body as Partial<PromptTemplate>;
    const title = typeof tpl?.title === 'string' ? tpl.title.trim() : '';
    const promptText = typeof tpl?.promptText === 'string' ? tpl.promptText.trim() : '';
    if (!title || !promptText) {
      res.status(400).json({ error: 'Title and promptText are required.' });
      return;
    }
    const id =
      typeof tpl.id === 'string' && tpl.id.trim()
        ? tpl.id.trim()
        : `prompt-${crypto.randomUUID().slice(0, 8)}`;
    res.json({
      prompts: upsertPromptTemplate({
        id,
        title,
        category: tpl.category ?? 'Campaign',
        promptText,
      }),
    });
  });

  app.delete('/api/prompts/:id', (req, res) => {
    res.json({ prompts: deletePromptTemplate(req.params.id) });
  });

  app.post('/api/settings', (req, res) => {
    const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Partial<WorkspaceSettings>;
    const patch: Partial<WorkspaceSettings> = { ...raw };
    if (raw.freeRamGb !== undefined) {
      patch.freeRamGb = clampFiniteNumber(raw.freeRamGb, 0.5, 128, 4.5);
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
    res.json({ settings: updateSettings(patch) });
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const disableHmr = process.env.DISABLE_HMR === 'true';
  let viteServer: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (!isProd) {
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: !disableHmr,
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const { port, host } = resolveListenTarget();

  httpServer.on('error', (err) => {
    console.error(`HTTP server error on ${host}:${port}:`, err);
    process.exit(1);
  });

  const shutdown = async () => {
    try {
      await viteServer?.close();
    } catch {
      // ignore close errors during shutdown
    }
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  httpServer.listen(port, host, () => {
    console.log(`Lokal Studio server running on http://${host}:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Lokal Studio server:', err);
  process.exit(1);
});
