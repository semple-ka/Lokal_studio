import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AspectRatioOption,
  ChatMessage,
  GeminiChatModelId,
  ImageSizeOption,
  ThinkingMode,
} from '../src/types/studio.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY to your .env file, configure a Universal Connector, or switch to Local AI mode.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const transient = /429|503|502|504|RESOURCE_EXHAUSTED|UNAVAILABLE|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
      if (!transient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (/API_KEY_INVALID|400/i.test(raw) && /key/i.test(raw)) {
    return {
      status: 400,
      message:
        'Gemini API key was rejected (400 API_KEY_INVALID). Check GEMINI_API_KEY in .env or switch to Local AI.',
    };
  }
  if (/PERMISSION_DENIED|403/i.test(raw) || /billing|paid/i.test(raw)) {
    return {
      status: 403,
      message:
        'This model requires a billing-enabled Gemini API key (403 PERMISSION_DENIED). Update GEMINI_API_KEY in .env, or switch to Local AI / Gemini 4 Hydrogen / a Universal Connector.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return {
      status: 429,
      message:
        'Gemini rate limit or quota exceeded (429 RESOURCE_EXHAUSTED). Wait briefly, upgrade your key tier, or switch to another connector.',
    };
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return {
      status: 404,
      message: `Requested Gemini model was not found (404): ${raw}`,
    };
  }
  return { status: 500, message: raw };
}

export interface GeneratedCampaignCopy {
  subjectLines: string[];
  preheader: string;
  headline: string;
  bodyCopy: string;
  ctaLabel: string;
  visualPrompt: string;
  tokensUsed: number;
}

export async function generateCampaignCopyWithGemini(params: {
  prompt: string;
  audience: string;
  tone: string;
  channel: string;
  model: GeminiChatModelId;
}): Promise<GeneratedCampaignCopy> {
  const ai = getGeminiClient();

  const systemInstruction = `You are a senior campaign strategist and copywriter inside Lokal Studio.
Generate complete, high-converting marketing campaign copy from the user's prompt.
Return valid JSON matching the exact schema:
- subjectLines: 3 distinct, compelling subject lines (under 65 characters each)
- preheader: concise inbox preview snippet (under 100 characters)
- headline: crisp hero headline for the body layout
- bodyCopy: polished multi-paragraph copy ready to publish, separated by blank lines, tailored to the requested tone and audience
- ctaLabel: clear 2-5 word action button label
- visualPrompt: rich art-direction prompt describing the ideal accompanying hero photograph or editorial illustration (lighting, composition, textures, no text overlay in the image)`;

  const userPrompt = `Campaign Brief: ${params.prompt}
Target Audience: ${params.audience || 'General professionals and customers'}
Tone: ${params.tone || 'Confident, clear, and engaging'}
Channel Format: ${params.channel || 'Email Launch'}`;

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: params.model || 'gemini-4-hydrogen',
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            subjectLines: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Three distinct subject line options.',
            },
            preheader: {
              type: Type.STRING,
              description: 'Short inbox preview text.',
            },
            headline: {
              type: Type.STRING,
              description: 'Primary hero headline.',
            },
            bodyCopy: {
              type: Type.STRING,
              description: 'Complete multi-paragraph campaign body copy.',
            },
            ctaLabel: {
              type: Type.STRING,
              description: 'Call-to-action button label.',
            },
            visualPrompt: {
              type: Type.STRING,
              description: 'Detailed prompt for generating the accompanying campaign visual.',
            },
          },
          required: [
            'subjectLines',
            'preheader',
            'headline',
            'bodyCopy',
            'ctaLabel',
            'visualPrompt',
          ],
        },
      },
    })
  );

  const rawJson = (response.text ?? '{}')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  let parsed: Partial<GeneratedCampaignCopy> = {};
  try {
    const rawParsed: unknown = JSON.parse(rawJson || '{}');
    if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)) {
      parsed = rawParsed as Partial<GeneratedCampaignCopy>;
    }
  } catch {
    parsed = {
      headline: 'Campaign Draft',
      bodyCopy: (response.text ?? '').trim() || params.prompt,
      visualPrompt: params.prompt,
    };
  }

  const usage = response.usageMetadata;
  const tokensUsed =
    (usage?.promptTokenCount ?? 0) + (usage?.candidatesTokenCount ?? 0);

  return {
    subjectLines:
      Array.isArray(parsed.subjectLines) && parsed.subjectLines.length > 0
        ? parsed.subjectLines
        : ['Introducing our latest release'],
    preheader: parsed.preheader ?? '',
    headline: parsed.headline ?? 'Campaign Headline',
    bodyCopy: parsed.bodyCopy ?? '',
    ctaLabel: parsed.ctaLabel ?? 'Learn More',
    visualPrompt: parsed.visualPrompt ?? params.prompt,
    tokensUsed,
  };
}

export async function generateVisualWithGeminiProImage(params: {
  prompt: string;
  imageSize: ImageSizeOption;
  aspectRatio: AspectRatioOption;
}): Promise<{ imageUrl: string; captionText?: string }> {
  const ai = getGeminiClient();

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: 'gemini-3-pro-image',
      contents: {
        parts: [
          {
            text: params.prompt,
          },
        ],
      },
      config: {
        imageConfig: {
          aspectRatio: params.aspectRatio || '16:9',
          imageSize: params.imageSize || '1K',
        },
      },
    })
  );

  let imageUrl = '';
  let captionText = '';

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType ?? 'image/png';
      imageUrl = `data:${mime};base64,${part.inlineData.data}`;
    } else if (part.text) {
      captionText += part.text;
    }
  }

  if (!imageUrl) {
    throw new Error('Image model returned no image data for the provided prompt.');
  }

  return { imageUrl, captionText: captionText.trim() || undefined };
}

export async function runGeminiChatTurn(params: {
  model: GeminiChatModelId;
  history: ChatMessage[];
  userMessage: string;
  systemInstruction: string;
  thinkingMode: ThinkingMode;
  shouldThink: boolean;
  ragContext?: string;
}): Promise<{
  replyText: string;
  thinkingContent?: string;
  tokensUsed: number;
}> {
  const ai = getGeminiClient();

  const sdkHistory = params.history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-24)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const fullSystemInstruction = [
    params.systemInstruction,
    params.shouldThink
      ? 'Thinking Mode is active. Briefly reason inside <think>...</think> tags before giving your clean final answer outside the tags.'
      : 'Thinking Mode is Off. Answer directly, clearly, and concisely.',
    params.ragContext
      ? `\nAttached Local Workspace Context:\n${params.ragContext}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const isGemini4 = params.model.startsWith('gemini-4-');
  const thinkingLevel = params.shouldThink
    ? ThinkingLevel.HIGH
    : isGemini4
      ? ThinkingLevel.LOW
      : ThinkingLevel.MINIMAL;

  const chat = ai.chats.create({
    model: params.model,
    history: sdkHistory,
    config: {
      systemInstruction: fullSystemInstruction,
      thinkingConfig: {
        thinkingLevel,
      },
    },
  });

  const response = await withGeminiRetry(() =>
    chat.sendMessage({
      message: params.userMessage,
    })
  );

  const rawText = (response.text ?? '').trim();
  let thinkingContent: string | undefined;
  let replyText = rawText;

  const thinkMatch = rawText.match(/<think>([\s\S]*?)<\/think>/i);
  if (thinkMatch) {
    thinkingContent = thinkMatch[1].trim();
    replyText = rawText.replace(/<think>[\s\S]*?<\/think>/i, '').trim();
  }

  const usage = response.usageMetadata;
  const tokensUsed =
    (usage?.promptTokenCount ?? 0) + (usage?.candidatesTokenCount ?? 0);

  return {
    replyText: replyText || rawText,
    thinkingContent,
    tokensUsed,
  };
}
