import type { AspectRatioOption } from '../types/studio';

declare global {
  interface Window {
    LokalAndroidBridge?: {
      saveFile?: (filename: string, mimeType: string, base64Data: string) => boolean;
    };
  }
}

export async function safeParseJsonResponse<T = unknown>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    if (!text.trim()) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function tryAndroidBridgeDownload(
  filename: string,
  blob: Blob
): Promise<boolean> {
  if (typeof window === 'undefined' || !window.LokalAndroidBridge?.saveFile) {
    return false;
  }
  try {
    const buffer = await blob.arrayBuffer();
    const base64 = bytesToBase64(new Uint8Array(buffer));
    return Boolean(
      window.LokalAndroidBridge.saveFile(
        filename,
        blob.type || 'application/octet-stream',
        base64
      )
    );
  } catch {
    return false;
  }
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below for Android WebView / non-secure origins
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function downloadFileSafely(params: {
  filename: string;
  content: string | Blob;
  mimeType?: string;
}): Promise<'downloaded' | 'copied' | 'failed'> {
  if (typeof document === 'undefined') return 'failed';
  const blob =
    params.content instanceof Blob
      ? params.content
      : new Blob([params.content], {
          type: params.mimeType || 'text/plain;charset=utf-8',
        });

  if (await tryAndroidBridgeDownload(params.filename, blob)) {
    return 'downloaded';
  }

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = params.filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return 'downloaded';
  } catch {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (typeof params.content === 'string') {
      const copied = await copyTextSafely(params.content);
      return copied ? 'copied' : 'failed';
    }
    return 'failed';
  }
}

export function downloadDataUrlSafely(dataUrl: string, filename: string): boolean {
  if (typeof document === 'undefined' || !dataUrl) return false;
  if (typeof window !== 'undefined' && window.LokalAndroidBridge?.saveFile) {
    try {
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx > 0) {
        const meta = dataUrl.slice(5, commaIdx);
        const rawPayload = dataUrl.slice(commaIdx + 1);
        const mime = meta.split(';')[0] || 'application/octet-stream';
        const isBase64 = /;base64/i.test(meta);
        const base64Data = isBase64
          ? rawPayload
          : bytesToBase64(new TextEncoder().encode(decodeURIComponent(rawPayload)));
        if (window.LokalAndroidBridge.saveFile(filename, mime, base64Data)) {
          return true;
        }
      }
    } catch {
      // Fall through to standard anchor download
    }
  }
  try {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpUrl(rawUrl: string, fallback = 'https://example.com'): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject invalid URLs and javascript:/data: schemes
  }
  return fallback;
}

export function createOfflineVisualCardDataUrl(params: {
  title: string;
  subtitle?: string;
  badge?: string;
  aspectRatio?: AspectRatioOption;
}): string {
  const ratioMap: Record<AspectRatioOption, { w: number; h: number }> = {
    '16:9': { w: 960, h: 540 },
    '4:3': { w: 800, h: 600 },
    '1:1': { w: 720, h: 720 },
    '3:4': { w: 600, h: 800 },
    '9:16': { w: 540, h: 960 },
  };
  const dims = ratioMap[params.aspectRatio || '16:9'] || ratioMap['16:9'];
  const title = escapeHtml((params.title || 'Lokal Studio Visual Preview').slice(0, 88));
  const subtitle = escapeHtml((params.subtitle || 'Offline Local Studio Preview Card').slice(0, 140));
  const badge = escapeHtml((params.badge || 'OFFLINE VISUAL FALLBACK').slice(0, 36));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.w}" height="${dims.h}" viewBox="0 0 ${dims.w} ${dims.h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#090C10"/>
      <stop offset="55%" stop-color="#111827"/>
      <stop offset="100%" stop-color="#0F172A"/>
    </linearGradient>
    <radialGradient id="glow" cx="78%" cy="22%" r="55%">
      <stop offset="0%" stop-color="#2563EB" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#2563EB" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${dims.w}" height="${dims.h}" fill="url(#bg)"/>
  <rect width="${dims.w}" height="${dims.h}" fill="url(#glow)"/>
  <rect x="28" y="28" width="${dims.w - 56}" height="${dims.h - 56}" rx="18" fill="none" stroke="#232C3B" stroke-width="1.5"/>
  <rect x="56" y="58" width="210" height="28" rx="6" fill="#172554" stroke="#1D4ED8" stroke-width="1"/>
  <text x="161" y="76" text-anchor="middle" fill="#93C5FD" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="600" letter-spacing="1.2">${badge}</text>
  <text x="56" y="${Math.round(dims.h * 0.48)}" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="${dims.w < 650 ? 28 : 34}" font-weight="700">${title.slice(0, 38)}</text>
  ${title.length > 38 ? `<text x="56" y="${Math.round(dims.h * 0.48) + 40}" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="${dims.w < 650 ? 28 : 34}" font-weight="700">${title.slice(38, 78)}</text>` : ''}
  <text x="56" y="${Math.round(dims.h * 0.68)}" fill="#94A3B8" font-family="system-ui, -apple-system, sans-serif" font-size="15">${subtitle.slice(0, 58)}</text>
  <line x1="56" y1="${dims.h - 86}" x2="${dims.w - 56}" y2="${dims.h - 86}" stroke="#1E293B" stroke-width="1"/>
  <text x="56" y="${dims.h - 54}" fill="#64748B" font-family="monospace" font-size="12">LOKAL STUDIO · ON-DEVICE SAFE PREVIEW (CLOUD IMAGE UNAVAILABLE OFFLINE)</text>
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
