import React, { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Image as ImageIcon,
  RefreshCw,
  Wand2,
} from 'lucide-react';
import type { AspectRatioOption, ImageSizeOption } from '../types/studio';
import { useBreakpoint } from '../lib/useBreakpoint';
import { apiFetch } from '../lib/standaloneWorkspace';
import {
  createOfflineVisualCardDataUrl,
  downloadDataUrlSafely,
  safeParseJsonResponse,
} from '../lib/browserUtils';

interface GeneratedVisualItem {
  id: string;
  prompt: string;
  imageSize: ImageSizeOption;
  aspectRatio: AspectRatioOption;
  imageUrl: string;
  isOfflineFallback?: boolean;
  createdAt: number;
}

interface VisualStudioViewProps {
  onSendPromptToCampaign: (prompt: string) => void;
  onToast: (message: string) => void;
}

const IMAGE_SIZES: ImageSizeOption[] = ['1K', '2K', '4K'];
const ASPECT_RATIOS: AspectRatioOption[] = ['16:9', '4:3', '1:1', '3:4', '9:16'];

export const VisualStudioView: React.FC<VisualStudioViewProps> = ({
  onSendPromptToCampaign,
  onToast,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const [compactTab, setCompactTab] = useState<'prompt' | 'canvas'>('prompt');
  const [prompt, setPrompt] = useState(
    'Architectural studio photograph of brushed anodized aluminum wireless headphones resting on dark slate stone, dramatic directional softbox rim light, crisp shadows, commercial editorial look'
  );
  const [imageSize, setImageSize] = useState<ImageSizeOption>('1K');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('16:9');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gallery, setGallery] = useState<GeneratedVisualItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const activeItem = gallery.find((g) => g.id === selectedId) ?? gallery[0] ?? null;

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    setIsGenerating(true);
    setError(null);

    try {
      const res = await apiFetch('/api/visuals/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          imageSize,
          aspectRatio,
        }),
      });
      const data = await safeParseJsonResponse<{
        imageUrl?: string;
        error?: string;
        offlineFallbackRecommended?: boolean;
      }>(res);
      if (!res.ok || !data?.imageUrl) {
        const offlineCard = createOfflineVisualCardDataUrl({
          title: prompt.trim().slice(0, 72),
          subtitle: `Offline visual layout (${imageSize} · ${aspectRatio})`,
          badge: 'OFFLINE VISUAL CARD',
          aspectRatio,
        });
        const fallbackItem: GeneratedVisualItem = {
          id: `vis-${Date.now()}`,
          prompt: prompt.trim(),
          imageSize,
          aspectRatio,
          imageUrl: offlineCard,
          isOfflineFallback: true,
          createdAt: Date.now(),
        };
        setGallery((prev) => [fallbackItem, ...prev]);
        setSelectedId(fallbackItem.id);
        if (!isDesktop) setCompactTab('canvas');
        setError(
          data?.error ||
            'Cloud image service offline — showing on-device SVG preview card.'
        );
        return;
      }

      const item: GeneratedVisualItem = {
        id: `vis-${Date.now()}`,
        prompt: prompt.trim(),
        imageSize,
        aspectRatio,
        imageUrl: data.imageUrl,
        createdAt: Date.now(),
      };
      setGallery((prev) => [item, ...prev]);
      setSelectedId(item.id);
      if (!isDesktop) setCompactTab('canvas');
      onToast(`Generated ${imageSize} visual with gemini-3-pro-image.`);
    } catch (err) {
      const offlineCard = createOfflineVisualCardDataUrl({
        title: prompt.trim().slice(0, 72),
        subtitle: `Offline visual layout (${imageSize} · ${aspectRatio})`,
        badge: 'OFFLINE VISUAL CARD',
        aspectRatio,
      });
      const fallbackItem: GeneratedVisualItem = {
        id: `vis-${Date.now()}`,
        prompt: prompt.trim(),
        imageSize,
        aspectRatio,
        imageUrl: offlineCard,
        isOfflineFallback: true,
        createdAt: Date.now(),
      };
      setGallery((prev) => [fallbackItem, ...prev]);
      setSelectedId(fallbackItem.id);
      if (!isDesktop) setCompactTab('canvas');
      setError(
        err instanceof Error
          ? `${err.message} — rendered offline SVG preview card.`
          : 'Network error generating image.'
      );
    } finally {
      setIsGenerating(false);
    }
  }

  const promptForm = (
    <form
      onSubmit={handleGenerate}
      className={`${isPhone ? 'p-3' : 'p-4'} space-y-4`}
    >
      <div className="border-b border-[#232C3B] pb-3">
        <h2 className="text-[16px] min-[1024px]:text-[18px] font-bold text-[#F1F5F9]">
          High-Resolution Visual Generator
        </h2>
        <p className="text-[12px] text-[#94A3B8] mt-0.5 font-mono">
          Engine: gemini-3-pro-image
        </p>
      </div>

      <div className="space-y-1.5">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">
          Visual Prompt
        </label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={5}
          placeholder="Describe subject, material textures, lighting, camera framing..."
          className="w-full rounded-xl bg-[#090C10] border border-[#232C3B] p-3 text-[14px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#2563EB]"
        />
      </div>

      <div className="space-y-2">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">
          Output Resolution (1K / 2K / 4K)
        </label>
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#090C10] rounded-xl">
          {IMAGE_SIZES.map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => setImageSize(sz)}
              className={`min-h-[44px] text-xs font-mono font-semibold rounded-lg transition-colors ${
                imageSize === sz
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {sz}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">
          Aspect Ratio
        </label>
        <div className="flex flex-wrap gap-1.5">
          {ASPECT_RATIOS.map((ar) => (
            <button
              key={ar}
              type="button"
              onClick={() => setAspectRatio(ar)}
              className={`min-h-[44px] min-[600px]:min-h-[36px] px-3 text-xs font-mono rounded-lg transition-colors ${
                aspectRatio === ar
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#090C10] text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {ar}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#DC2626]/10 text-[13px] text-[#FCA5A5]">
          <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-col min-[600px]:flex-row items-stretch min-[600px]:items-center gap-2.5 pt-1">
        <button
          type="submit"
          disabled={isGenerating || !prompt.trim()}
          className="flex-1 min-h-[48px] min-[600px]:min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-[14px] font-bold text-white transition-colors"
        >
          {isGenerating ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              Rendering {imageSize}...
            </>
          ) : (
            <>
              <Wand2 className="w-4 h-4" />
              Generate {imageSize} Visual
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => onSendPromptToCampaign(prompt)}
          className="min-h-[48px] min-[600px]:min-h-[44px] px-4 rounded-xl border border-[#232C3B] bg-[#090C10] hover:border-[#334155] text-[13px] font-medium text-[#E2E8F0] whitespace-nowrap"
        >
          Use in Campaign
        </button>
      </div>
    </form>
  );

  const canvasSection = activeItem ? (
    <>
      <div className="bg-[#090C10] flex items-center justify-center p-3 min-[600px]:p-4">
        <img
          src={activeItem.imageUrl}
          alt={activeItem.prompt}
          referrerPolicy="no-referrer"
          className="w-full max-h-[480px] rounded-lg object-contain"
        />
      </div>
      <div className="p-4 border-t border-[#232C3B] flex flex-col min-[600px]:flex-row min-[600px]:items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-mono text-[#94A3B8]">
            {activeItem.imageSize} · {activeItem.aspectRatio} ·{' '}
            {activeItem.isOfflineFallback ? 'Offline SVG Card' : 'gemini-3-pro-image'}
          </p>
          <p className="text-[13px] text-[#CBD5E1] truncate mt-0.5">
            {activeItem.prompt}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const ext = activeItem.isOfflineFallback ? 'svg' : 'png';
            const ok = downloadDataUrlSafely(
              activeItem.imageUrl,
              `lokal-visual-${activeItem.imageSize}.${ext}`
            );
            onToast(ok ? `Saved visual as .${ext}` : 'Download unavailable on this device.');
          }}
          className="min-h-[44px] min-[600px]:min-h-[40px] flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-xs font-semibold text-white whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Download {activeItem.isOfflineFallback ? 'SVG' : 'PNG'}
        </button>
      </div>
      {gallery.length > 1 && (
        <div className="px-4 py-3 border-t border-[#232C3B] flex items-center gap-3 overflow-x-auto">
          {gallery.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={`shrink-0 rounded-lg overflow-hidden border text-left transition-colors ${
                activeItem.id === item.id
                  ? 'border-[#2563EB]'
                  : 'border-[#232C3B] hover:border-[#334155]'
              }`}
            >
              <img
                src={item.imageUrl}
                alt={item.prompt}
                referrerPolicy="no-referrer"
                className="w-24 h-14 object-cover"
              />
              <div className="px-1.5 py-0.5 bg-[#090C10] text-[11px] font-mono text-[#94A3B8]">
                {item.imageSize} · {item.aspectRatio}
              </div>
            </button>
          ))}
        </div>
      )}
    </>
  ) : (
    <div className="p-12 text-center space-y-2.5">
      <ImageIcon className="w-8 h-8 text-[#64748B] mx-auto" />
      <h3 className="text-[15px] font-semibold text-[#F1F5F9]">
        Visual Canvas Ready
      </h3>
      <p className="text-[13px] text-[#94A3B8] max-w-sm mx-auto">
        Select 1K, 2K, or 4K resolution and generate high-fidelity campaign artwork with gemini-3-pro-image.
      </p>
    </div>
  );

  // < 1024px: Single unified card with Prompt | Canvas switcher (never stack cards)
  if (!isDesktop) {
    return (
      <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 border-b border-[#232C3B]">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#090C10] rounded-xl">
            <button
              type="button"
              onClick={() => setCompactTab('prompt')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg ${
                compactTab === 'prompt'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              Prompt &amp; Resolution
            </button>
            <button
              type="button"
              onClick={() => setCompactTab('canvas')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg ${
                compactTab === 'canvas'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              Canvas ({gallery.length})
            </button>
          </div>
        </div>
        {compactTab === 'prompt' ? promptForm : canvasSection}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-5 items-start">
      <div className="col-span-5 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        {promptForm}
      </div>
      <div className="col-span-7 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        {canvasSection}
      </div>
    </div>
  );
};
