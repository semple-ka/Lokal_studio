import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  Monitor,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  Cpu,
} from 'lucide-react';
import type {
  AspectRatioOption,
  CampaignBundle,
  ConnectorConfig,
  GeminiChatModelId,
  ImageSizeOption,
} from '../types/studio';
import { GEMINI_CHAT_MODELS, runCrossCheckVerification } from '../lib/studioLogic';
import { useBreakpoint } from '../lib/useBreakpoint';
import { useLocalAi } from '../lib/LocalAiContext';
import { apiFetch, isStandaloneOfflineMode } from '../lib/standaloneWorkspace';
import {
  copyTextSafely,
  createOfflineVisualCardDataUrl,
  downloadDataUrlSafely,
  downloadFileSafely,
  escapeHtml,
  safeParseJsonResponse,
  sanitizeHttpUrl,
} from '../lib/browserUtils';

interface CampaignStudioViewProps {
  campaigns: CampaignBundle[];
  connectors: ConnectorConfig[];
  initialPrompt?: string;
  onCampaignSaved: (campaign: CampaignBundle) => void;
  onCampaignDeleted: (id: string) => void;
  onSaveToSandbox: (filePath: string, content: string) => Promise<void>;
  onToast: (message: string) => void;
}

const IMAGE_SIZES: ImageSizeOption[] = ['1K', '2K', '4K'];
const ASPECT_RATIOS: AspectRatioOption[] = ['16:9', '4:3', '1:1', '3:4', '9:16'];
const CHANNELS: CampaignBundle['channel'][] = [
  'Email Launch',
  'Newsletter',
  'Product Announcement',
  'Lifecycle Nurture',
];

export const CampaignStudioView: React.FC<CampaignStudioViewProps> = ({
  campaigns,
  connectors,
  initialPrompt = '',
  onCampaignSaved,
  onCampaignDeleted,
  onSaveToSandbox,
  onToast,
}) => {
  const { isPhone, isDesktop, breakpoint } = useBreakpoint();
  const isTwoColumn = isDesktop; // XL (1024px+) shows two side-by-side cards; <1024px renders 1 unified card with tabs
  const {
    activeModel,
    activeEngine,
    activeQuant,
    runtimeStatus,
    loadStatusText,
    loadProgressPct,
    getDisplayRamGb,
    setQuickSelectorOpen,
    generateLocalCampaignCopy,
  } = useLocalAi();

  const [compactTab, setCompactTab] = useState<'compose' | 'preview' | 'saved'>(
    'compose'
  );
  const [desktopLeftTab, setDesktopLeftTab] = useState<'compose' | 'saved'>(
    'compose'
  );
  const [prompt, setPrompt] = useState(
    initialPrompt ||
      'Launch campaign for a precision CNC-machined mechanical keyboard built for engineers and writers, highlighting acoustic dampening, tri-mode connectivity, and an early-access studio bundle.'
  );
  const [audience, setAudience] = useState(
    'Software engineers, technical writers, and studio creators'
  );
  const [tone, setTone] = useState('Crisp, editorial, confident');
  const [channel, setChannel] = useState<CampaignBundle['channel']>('Email Launch');
  const [selectedBrain, setSelectedBrain] = useState<string>(() =>
    isStandaloneOfflineMode() ? 'local-engine' : 'gemini-4-hydrogen'
  );
  const [imageSize, setImageSize] = useState<ImageSizeOption>('1K');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('16:9');
  const [visualStylePrompt, setVisualStylePrompt] = useState(
    'Minimalist dark studio product photography, subtle rim lighting, architectural slate surface'
  );

  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(
    campaigns[0]?.id ?? null
  );
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRegeneratingImage, setIsRegeneratingImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const saveTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (initialPrompt.trim()) {
      setPrompt(initialPrompt);
    }
  }, [initialPrompt]);

  React.useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const activeCampaign =
    campaigns.find((c) => c.id === activeCampaignId) ?? campaigns[0] ?? null;

  const isConnectorBrain = selectedBrain.startsWith('connector:');
  const activeConnectorId = isConnectorBrain
    ? selectedBrain.replace('connector:', '')
    : null;

  async function runLocalCampaignGeneration() {
    const localCopy = await generateLocalCampaignCopy({
      prompt: prompt.trim(),
      audience: audience.trim(),
      tone: tone.trim(),
      channel,
    });

    const finalVisualPrompt = visualStylePrompt.trim()
      ? `${localCopy.visualPrompt}. Style direction: ${visualStylePrompt.trim()}`
      : localCopy.visualPrompt;

    let imageUrl: string | null = null;
    let imageError: string | null = null;
    try {
      const imgRes = await apiFetch('/api/visuals/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: finalVisualPrompt,
          imageSize,
          aspectRatio,
        }),
      });
      const imgData = await safeParseJsonResponse<{ imageUrl?: string; error?: string }>(imgRes);
      if (imgRes.ok && imgData?.imageUrl) {
        imageUrl = imgData.imageUrl;
      } else {
        imageError =
          imgData?.error ||
          'Cloud visual server offline — rendered on-device fallback preview card.';
        imageUrl = createOfflineVisualCardDataUrl({
          title: localCopy.headline,
          subtitle: finalVisualPrompt,
          badge: 'OFFLINE VISUAL CARD',
          aspectRatio,
        });
      }
    } catch {
      imageError =
        'Visual endpoint unreachable in offline mode — rendered on-device preview card.';
      imageUrl = createOfflineVisualCardDataUrl({
        title: localCopy.headline,
        subtitle: finalVisualPrompt,
        badge: 'OFFLINE VISUAL CARD',
        aspectRatio,
      });
    }

    const localBrainLabel = `Local: ${localCopy.modelLabel} (${localCopy.engineUsed})`;
    const campaignDraft: CampaignBundle = {
      id: `cmp-${Date.now().toString(36)}`,
      prompt: prompt.trim(),
      audience: audience.trim(),
      tone: tone.trim(),
      channel,
      textModel: localBrainLabel,
      connectorId: null,
      subjectLines: localCopy.subjectLines,
      selectedSubjectIndex: 0,
      preheader: localCopy.preheader,
      headline: localCopy.headline,
      bodyCopy: localCopy.bodyCopy,
      ctaLabel: localCopy.ctaLabel,
      ctaUrl: 'https://example.com/launch',
      visualPrompt: finalVisualPrompt,
      imageUrl,
      imageError,
      imageSize,
      aspectRatio,
      createdAt: Date.now(),
      crossCheck: runCrossCheckVerification({
        claimsCount: 4,
        sandboxFiles: [],
        brainUsed: localBrainLabel,
        costUsd: 0,
      }),
    };

    const saveRes = await apiFetch('/api/campaigns/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(campaignDraft),
    });
    const savedPayload = saveRes.ok
      ? await safeParseJsonResponse<{ campaign?: CampaignBundle }>(saveRes)
      : null;
    const savedCampaign = savedPayload?.campaign ?? campaignDraft;

    onCampaignSaved(savedCampaign);
    setActiveCampaignId(savedCampaign.id);
    if (!isTwoColumn) setCompactTab('preview');
    onToast(
      `Local campaign generated via ${localCopy.engineUsed} (${localCopy.latencyMs}ms).`
    );
  }

  async function handleGenerateCampaign(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    setError(null);
    setIsGenerating(true);

    try {
      if (selectedBrain === 'local-engine') {
        await runLocalCampaignGeneration();
        return;
      }

      const res = await apiFetch('/api/campaigns/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          audience: audience.trim(),
          tone: tone.trim(),
          channel,
          textModel: isConnectorBrain
            ? 'gemini-4-hydrogen'
            : (selectedBrain as GeminiChatModelId),
          connectorId: activeConnectorId,
          imageSize,
          aspectRatio,
          visualStylePrompt,
        }),
      });
      const data = await safeParseJsonResponse<{
        campaign?: CampaignBundle;
        error?: string;
        offlineFallbackRecommended?: boolean;
      }>(res);
      if (!res.ok || !data?.campaign) {
        if ((res.status === 503 || data?.offlineFallbackRecommended) && !isConnectorBrain) {
          onToast('Cloud server offline — falling back to On-Device Local AI.');
          await runLocalCampaignGeneration();
          return;
        }
        setError(data?.error || `Failed to generate campaign (HTTP ${res.status}).`);
        return;
      }
      const nextCampaign =
        !data.campaign.imageUrl
          ? {
              ...data.campaign,
              imageUrl: createOfflineVisualCardDataUrl({
                title: data.campaign.headline,
                subtitle: data.campaign.visualPrompt,
                badge: 'OFFLINE VISUAL CARD',
                aspectRatio: data.campaign.aspectRatio,
              }),
              imageError:
                data.campaign.imageError ||
                'Cloud image API offline — displaying on-device preview card.',
            }
          : data.campaign;

      onCampaignSaved(nextCampaign);
      setActiveCampaignId(nextCampaign.id);
      if (!isTwoColumn) setCompactTab('preview');
      onToast('Complete campaign bundle generated.');
    } catch (err) {
      if (!isConnectorBrain) {
        try {
          onToast('Network unreachable — falling back to On-Device Local AI.');
          await runLocalCampaignGeneration();
          return;
        } catch (localErr) {
          setError(
            localErr instanceof Error ? localErr.message : 'Local fallback generation failed.'
          );
          return;
        }
      }
      setError(
        err instanceof Error ? err.message : 'Network error while generating campaign.'
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleRegenerateVisual(targetSize?: ImageSizeOption) {
    if (!activeCampaign || isRegeneratingImage) return;
    const sizeToUse = targetSize ?? activeCampaign.imageSize;
    setIsRegeneratingImage(true);
    setError(null);
    try {
      const res = await apiFetch('/api/visuals/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: activeCampaign.visualPrompt,
          imageSize: sizeToUse,
          aspectRatio: activeCampaign.aspectRatio,
          campaignId: activeCampaign.id,
        }),
      });
      const data = await safeParseJsonResponse<{
        imageUrl?: string;
        error?: string;
        offlineFallbackRecommended?: boolean;
      }>(res);
      if (!res.ok || !data?.imageUrl) {
        onCampaignSaved({
          ...activeCampaign,
          imageSize: sizeToUse,
          imageUrl: createOfflineVisualCardDataUrl({
            title: activeCampaign.headline,
            subtitle: activeCampaign.visualPrompt,
            badge: 'OFFLINE VISUAL CARD',
            aspectRatio: activeCampaign.aspectRatio,
          }),
          imageError:
            data?.error ||
            'Cloud image service offline — displaying on-device fallback card.',
        });
        onToast('Cloud visual offline — refreshed on-device fallback card.');
        return;
      }
      onCampaignSaved({
        ...activeCampaign,
        imageUrl: data.imageUrl,
        imageSize: sizeToUse,
        imageError: null,
      });
      onToast(`Visual rendered at ${sizeToUse} via gemini-3-pro-image.`);
    } catch (err) {
      onCampaignSaved({
        ...activeCampaign,
        imageSize: sizeToUse,
        imageUrl: createOfflineVisualCardDataUrl({
          title: activeCampaign.headline,
          subtitle: activeCampaign.visualPrompt,
          badge: 'OFFLINE VISUAL CARD',
          aspectRatio: activeCampaign.aspectRatio,
        }),
        imageError:
          err instanceof Error
            ? `${err.message} — rendered offline preview card.`
            : 'Visual generation failed offline.',
      });
    } finally {
      setIsRegeneratingImage(false);
    }
  }

  function updateActiveField(patch: Partial<CampaignBundle>, immediate = false) {
    if (!activeCampaign) return;
    const updated = { ...activeCampaign, ...patch };
    onCampaignSaved(updated);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const persist = () => {
      void apiFetch('/api/campaigns/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    };
    if (immediate) {
      persist();
    } else {
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        persist();
      }, 450);
    }
  }

  function buildMarkdownExport(c: CampaignBundle): string {
    const subject = c.subjectLines[c.selectedSubjectIndex] ?? c.subjectLines[0] ?? '';
    return [
      `# ${c.headline}`,
      '',
      `**Subject Line:** ${subject}`,
      `**Preheader:** ${c.preheader}`,
      `**Channel:** ${c.channel} · **Audience:** ${c.audience}`,
      '',
      '---',
      '',
      c.bodyCopy,
      '',
      `**Call to Action:** [${c.ctaLabel}](${sanitizeHttpUrl(c.ctaUrl)})`,
      '',
      `> Visual Prompt (${c.imageSize} · ${c.aspectRatio}): ${c.visualPrompt}`,
    ].join('\n');
  }

  function buildHtmlExport(c: CampaignBundle): string {
    const subject = escapeHtml(
      c.subjectLines[c.selectedSubjectIndex] ?? c.subjectLines[0] ?? ''
    );
    const headlineSafe = escapeHtml(c.headline);
    const preheaderSafe = escapeHtml(c.preheader);
    const ctaLabelSafe = escapeHtml(c.ctaLabel);
    const ctaUrlSafe = escapeHtml(sanitizeHttpUrl(c.ctaUrl));
    const paragraphs = c.bodyCopy
      .split(/\n{2,}/)
      .map(
        (p) =>
          `<p style="margin:0 0 16px 0;line-height:1.6;color:#334155;">${escapeHtml(
            p
          ).replace(/\n/g, '<br/>')}</p>`
      )
      .join('\n');
    const safeImageAttr =
      c.imageUrl &&
      (c.imageUrl.startsWith('data:image/') ||
        c.imageUrl.startsWith('https://') ||
        c.imageUrl.startsWith('http://'))
        ? `<img src="${escapeHtml(c.imageUrl)}" alt="${headlineSafe}" style="width:100%;display:block;object-fit:cover;"/>`
        : '';
    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>${subject}</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    ${safeImageAttr}
    <div style="padding:32px;">
      <p style="margin:0 0 8px 0;font-size:12px;color:#64748b;">${preheaderSafe}</p>
      <h1 style="margin:0 0 20px 0;font-size:26px;line-height:1.25;color:#0f172a;">${headlineSafe}</h1>
      ${paragraphs}
      <div style="margin-top:24px;">
        <a href="${ctaUrlSafe}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">${ctaLabelSafe}</a>
      </div>
    </div>
  </div>
</body>
</html>`;
  }

  async function handleCopy(text: string, key: string) {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedId(key);
      onToast('Copied to clipboard.');
      window.setTimeout(() => setCopiedId(null), 1600);
    } else {
      onToast('Clipboard unavailable on this device.');
    }
  }

  async function handleDownloadFile(filename: string, content: string, mime: string) {
    const res = await downloadFileSafely({ filename, content, mimeType: mime });
    if (res === 'downloaded') onToast(`Exported ${filename}.`);
    else if (res === 'copied') onToast(`Copied ${filename} contents to clipboard.`);
    else onToast('Unable to export file on this device.');
  }

  const cardPadding = isPhone ? 'p-3' : 'p-4';
  const fieldGridClass = isPhone
    ? 'grid grid-cols-1 gap-3'
    : 'grid grid-cols-2 gap-3';

  const composeSection = (
    <form onSubmit={handleGenerateCampaign} className={`${cardPadding} space-y-4`}>
      <div className="space-y-1.5">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">
          Campaign Prompt
        </label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={4}
          placeholder="Describe the product, offer, announcement, or story..."
          className="w-full rounded-xl bg-[#090C10] border border-[#232C3B] p-3 text-[14px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#2563EB]"
        />
      </div>

      <div className={fieldGridClass}>
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Target Audience
          </label>
          <input
            type="text"
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Tone &amp; Voice
          </label>
          <input
            type="text"
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          />
        </div>
      </div>

      <div className={fieldGridClass}>
        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Channel Format
          </label>
          <select
            value={channel}
            onChange={(e) =>
              setChannel(e.target.value as CampaignBundle['channel'])
            }
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            {CHANNELS.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[13px] font-medium text-[#CBD5E1]">
            Copywriting Brain
          </label>
          <select
            value={selectedBrain}
            onChange={(e) => setSelectedBrain(e.target.value)}
            className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            <optgroup label="Hybrid Local AI (WebGPU · WASM · Localhost)">
              <option value="local-engine">
                Local AI: {activeModel.name} ({activeEngine === 'None' ? 'Auto-Boot' : activeEngine})
              </option>
            </optgroup>
            <optgroup label="Built-in Gemini Models">
              {GEMINI_CHAT_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} · {m.tierLabel}
                </option>
              ))}
            </optgroup>
            {connectors.length > 0 && (
              <optgroup label="Universal Connectors">
                {connectors.map((c) => (
                  <option key={c.id} value={`connector:${c.id}`}>
                    {c.name} · {c.modelName}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#090C10] border border-[#232C3B] text-[12px]">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className={`w-3.5 h-3.5 shrink-0 ${activeEngine !== 'None' ? 'text-[#16A34A]' : 'text-[#60A5FA]'}`} />
          <span className="text-[#CBD5E1] font-mono truncate">
            Local Engine: {activeModel.name} ({activeQuant}) · {getDisplayRamGb()} GB ·{' '}
            {activeEngine !== 'None' ? activeEngine : 'Standby'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setQuickSelectorOpen(true)}
          className="text-[11px] font-mono font-semibold text-[#60A5FA] hover:text-[#93C5FD] shrink-0"
        >
          {runtimeStatus === 'loading' ? `Loading ${loadProgressPct}%` : 'Switch Model'}
        </button>
      </div>
      {runtimeStatus === 'loading' && (
        <div className="px-3 py-2 rounded-xl bg-[#171E29] text-[12px] font-mono text-[#93C5FD] space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{loadStatusText}</span>
            <span>{loadProgressPct}%</span>
          </div>
          <div className="h-1 bg-[#090C10] rounded-full overflow-hidden">
            <div className="h-full bg-[#2563EB] transition-all" style={{ width: `${loadProgressPct}%` }} />
          </div>
        </div>
      )}

      <div className="pt-3 border-t border-[#232C3B] space-y-3">
        <div className="flex flex-col min-[600px]:flex-row min-[600px]:items-center justify-between gap-2">
          <div>
            <span className="text-[13px] font-medium text-[#CBD5E1]">
              Visual Output Resolution
            </span>
            <p className="text-[12px] text-[#64748B] font-mono">
              Model: gemini-3-pro-image
            </p>
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#090C10] rounded-xl">
            {IMAGE_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setImageSize(sz)}
                className={`min-h-[44px] min-[600px]:min-h-[36px] px-3 text-xs font-mono font-semibold rounded-lg transition-colors whitespace-nowrap ${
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

        <div className={fieldGridClass}>
          <div className="space-y-1.5">
            <label className="block text-[13px] font-medium text-[#CBD5E1]">
              Aspect Ratio
            </label>
            <select
              value={aspectRatio}
              onChange={(e) =>
                setAspectRatio(e.target.value as AspectRatioOption)
              }
              className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] font-mono text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
            >
              {ASPECT_RATIOS.map((ar) => (
                <option key={ar} value={ar}>
                  {ar}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-[13px] font-medium text-[#CBD5E1]">
              Art Direction Modifier
            </label>
            <input
              type="text"
              value={visualStylePrompt}
              onChange={(e) => setVisualStylePrompt(e.target.value)}
              className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#DC2626]/10 text-[13px] text-[#FCA5A5]">
          <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      )}

      <button
        type="submit"
        disabled={isGenerating || !prompt.trim()}
        className="w-full min-h-[48px] min-[600px]:min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-[14px] font-bold text-white transition-colors"
      >
        {isGenerating ? (
          <>
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            <span className="truncate">Generating Copy &amp; {imageSize} Visual...</span>
          </>
        ) : (
          <>
            <Send className="w-4 h-4 shrink-0" />
            <span>Generate Complete Campaign</span>
          </>
        )}
      </button>
    </form>
  );

  const savedSection = (
    <div className={cardPadding}>
      {campaigns.length === 0 ? (
        <div className="py-12 text-center space-y-2">
          <p className="text-sm font-medium text-[#CBD5E1]">
            No saved campaigns yet
          </p>
          <p className="text-xs text-[#94A3B8]">
            Switch to Compose Brief to generate your first campaign bundle.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#232C3B]">
          {campaigns.map((c) => {
            const isSelected = activeCampaign?.id === c.id;
            return (
              <div
                key={c.id}
                className={`min-h-[56px] py-3 px-2 rounded-lg flex items-center justify-between gap-3 transition-colors ${
                  isSelected ? 'bg-[#171E29]' : 'hover:bg-[#171E29]/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveCampaignId(c.id);
                    if (!isTwoColumn) setCompactTab('preview');
                  }}
                  className="text-left min-w-0 flex-1 min-h-[44px] flex flex-col justify-center"
                >
                  <p className="text-[14px] font-medium text-[#F1F5F9] truncate">
                    {c.subjectLines[c.selectedSubjectIndex] || c.headline}
                  </p>
                  <p className="text-[12px] text-[#64748B] truncate font-mono mt-0.5">
                    {c.channel} · {c.imageSize} · {c.textModel}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/campaigns/${c.id}`, {
                      method: 'DELETE',
                    });
                    onCampaignDeleted(c.id);
                  }}
                  title="Delete campaign"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#64748B] hover:text-[#DC2626] transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const deliverableSection = !activeCampaign ? (
    <div className="p-10 text-center space-y-3">
      <FileText className="w-8 h-8 text-[#64748B] mx-auto" />
      <h3 className="text-base font-semibold text-[#F1F5F9]">
        Campaign Deliverable Canvas
      </h3>
      <p className="text-[14px] text-[#94A3B8] max-w-md mx-auto">
        Describe your campaign goal in Compose Brief to produce ranked subject lines, preheader text, structured body copy, and a high-resolution visual.
      </p>
    </div>
  ) : (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#232C3B] bg-[#171E29]/40">
        <div className="flex items-center gap-1 p-1 bg-[#090C10] rounded-lg">
          <button
            type="button"
            onClick={() => setPreviewMode('desktop')}
            className={`min-h-[40px] flex items-center gap-1.5 px-3 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              previewMode === 'desktop'
                ? 'bg-[#2563EB] text-white'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Monitor className="w-4 h-4" />
            Desktop
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode('mobile')}
            className={`min-h-[40px] flex items-center gap-1.5 px-3 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              previewMode === 'mobile'
                ? 'bg-[#2563EB] text-white'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            Mobile
          </button>
        </div>

        <div className={`flex flex-wrap items-center gap-2 ${isPhone ? 'w-full' : ''}`}>
          <button
            type="button"
            onClick={() =>
              handleCopy(buildMarkdownExport(activeCampaign), 'md-copy')
            }
            className="min-h-[44px] min-[600px]:min-h-[38px] flex-1 min-[600px]:flex-initial flex items-center justify-center gap-1.5 px-3 rounded-lg border border-[#232C3B] bg-[#090C10] hover:border-[#334155] text-xs font-medium text-[#E2E8F0] whitespace-nowrap"
          >
            {copiedId === 'md-copy' ? (
              <Check className="w-3.5 h-3.5 text-[#16A34A]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            Copy Markdown
          </button>
          <button
            type="button"
            onClick={() =>
              handleDownloadFile(
                `campaign-${activeCampaign.id}.html`,
                buildHtmlExport(activeCampaign),
                'text/html'
              )
            }
            className="min-h-[44px] min-[600px]:min-h-[38px] flex-1 min-[600px]:flex-initial flex items-center justify-center gap-1.5 px-3 rounded-lg border border-[#232C3B] bg-[#090C10] hover:border-[#334155] text-xs font-medium text-[#E2E8F0] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export HTML
          </button>
          <button
            type="button"
            onClick={() =>
              onSaveToSandbox(
                `/LokalStudio/sandbox/campaign-${activeCampaign.id}.md`,
                buildMarkdownExport(activeCampaign)
              )
            }
            className="min-h-[44px] min-[600px]:min-h-[38px] w-full min-[600px]:w-auto flex items-center justify-center gap-1.5 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-xs font-semibold text-white whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Save to Sandbox
          </button>
        </div>
      </div>

      {/* Subject Lines Selector & Preheader */}
      <div className={`${cardPadding} border-b border-[#232C3B] space-y-2.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-[#CBD5E1]">
            Subject Line Variants
          </span>
          <span className="text-[12px] text-[#64748B]">
            Select option · Edit inline
          </span>
        </div>
        <div className="divide-y divide-[#232C3B]">
          {activeCampaign.subjectLines.map((subj, idx) => {
            const active = idx === activeCampaign.selectedSubjectIndex;
            return (
              <div
                key={idx}
                className={`flex items-center gap-2 py-2 ${
                  active ? 'text-[#F1F5F9]' : 'text-[#94A3B8]'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    updateActiveField({ selectedSubjectIndex: idx }, true)
                  }
                  className={`min-h-[36px] px-2.5 text-[11px] font-mono rounded whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#090C10] text-[#94A3B8]'
                  }`}
                >
                  #{idx + 1}
                </button>
                <input
                  type="text"
                  value={subj}
                  onChange={(e) => {
                    const next = [...activeCampaign.subjectLines];
                    next[idx] = e.target.value;
                    updateActiveField({ subjectLines: next });
                  }}
                  className="flex-1 min-h-[40px] bg-transparent text-[14px] text-[#F1F5F9] focus:outline-none min-w-0"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(subj, `subj-${idx}`)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#64748B] hover:text-[#F1F5F9] shrink-0"
                  title="Copy subject line"
                >
                  {copiedId === `subj-${idx}` ? (
                    <Check className="w-4 h-4 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col min-[600px]:flex-row min-[600px]:items-center gap-2 pt-1">
          <span className="text-[12px] text-[#64748B] shrink-0">Preheader:</span>
          <input
            type="text"
            value={activeCampaign.preheader}
            onChange={(e) =>
              updateActiveField({ preheader: e.target.value })
            }
            className="flex-1 min-h-[44px] bg-[#090C10] rounded-lg px-3 text-[13px] text-[#CBD5E1] focus:outline-none"
          />
        </div>
      </div>

      {/* Unified Email / Visual Body Surface */}
      <div
        className={`mx-auto transition-all ${
          previewMode === 'mobile'
            ? 'max-w-[400px] border-x border-[#232C3B]'
            : 'w-full'
        }`}
      >
        <div className="bg-[#090C10]">
          {activeCampaign.imageUrl ? (
            <>
              <img
                src={activeCampaign.imageUrl}
                alt={activeCampaign.headline}
                referrerPolicy="no-referrer"
                className="w-full max-h-[380px] object-cover block"
              />
              {activeCampaign.imageError && (
                <div className="px-4 py-2 bg-[#D97706]/10 border-t border-[#D97706]/30 text-[12px] text-[#FCD34D]">
                  {activeCampaign.imageError}
                </div>
              )}
            </>
          ) : (
            <div className="p-8 text-center space-y-2 border-b border-[#232C3B]">
              <ImageIcon className="w-7 h-7 text-[#64748B] mx-auto" />
              <p className="text-[13px] font-medium text-[#CBD5E1]">
                Visual could not be rendered
              </p>
              {activeCampaign.imageError && (
                <p className="text-[12px] text-[#FCA5A5] max-w-md mx-auto">
                  {activeCampaign.imageError}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#11161F] border-y border-[#232C3B]">
            <div className="text-[12px] text-[#94A3B8] font-mono tabular-nums">
              gemini-3-pro-image · {activeCampaign.imageSize} ·{' '}
              {activeCampaign.aspectRatio}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-0.5 bg-[#090C10] rounded-lg">
                {IMAGE_SIZES.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    disabled={isRegeneratingImage}
                    onClick={() => handleRegenerateVisual(sz)}
                    className={`min-h-[36px] px-2.5 text-[12px] font-mono rounded-md ${
                      activeCampaign.imageSize === sz
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={isRegeneratingImage}
                onClick={() => handleRegenerateVisual()}
                className="min-h-[36px] flex items-center gap-1.5 px-3 rounded-lg bg-[#090C10] hover:bg-[#171E29] text-xs text-[#E2E8F0] whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    isRegeneratingImage ? 'animate-spin' : ''
                  }`}
                />
                {isRegeneratingImage ? 'Rendering...' : 'Regenerate Visual'}
              </button>
              {activeCampaign.imageUrl && (
                <button
                  type="button"
                  onClick={() => {
                    const ext = activeCampaign.imageUrl?.startsWith('data:image/svg')
                      ? 'svg'
                      : 'png';
                    const ok = downloadDataUrlSafely(
                      activeCampaign.imageUrl!,
                      `campaign-visual-${activeCampaign.imageSize}.${ext}`
                    );
                    if (!ok) onToast('Unable to download image on this device.');
                  }}
                  className="min-h-[36px] flex items-center gap-1 px-2.5 rounded-lg bg-[#090C10] hover:bg-[#171E29] text-xs text-[#E2E8F0] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save Visual
                </button>
              )}
            </div>
          </div>
        </div>

        <div className={`${isPhone ? 'p-3' : 'p-5'} space-y-4`}>
          <input
            type="text"
            value={activeCampaign.headline}
            onChange={(e) => updateActiveField({ headline: e.target.value })}
            className="w-full bg-transparent text-[18px] min-[600px]:text-[20px] font-bold text-[#F1F5F9] focus:outline-none border-b border-transparent focus:border-[#232C3B] pb-1"
          />

          <textarea
            value={activeCampaign.bodyCopy}
            onChange={(e) => updateActiveField({ bodyCopy: e.target.value })}
            rows={8}
            className="w-full bg-[#090C10] rounded-xl p-3.5 text-[14px] min-[600px]:text-[15px] leading-relaxed text-[#E2E8F0] focus:outline-none"
          />

          <div className={fieldGridClass}>
            <div className="space-y-1.5">
              <span className="block text-[12px] text-[#64748B]">CTA Label</span>
              <input
                type="text"
                value={activeCampaign.ctaLabel}
                onChange={(e) =>
                  updateActiveField({ ctaLabel: e.target.value })
                }
                className="w-full min-h-[44px] rounded-xl bg-[#2563EB] px-4 text-[14px] font-semibold text-white focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <span className="block text-[12px] text-[#64748B]">Target URL</span>
              <input
                type="text"
                value={activeCampaign.ctaUrl}
                onChange={(e) =>
                  updateActiveField({ ctaUrl: e.target.value })
                }
                className="w-full min-h-[44px] rounded-xl bg-[#090C10] px-3 text-[13px] font-mono text-[#94A3B8] focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-t border-[#232C3B] bg-[#171E29]/30 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#94A3B8] font-mono tabular-nums">
        <span>
          Cross-Check: {activeCampaign.crossCheck.claimsVerified}/
          {activeCampaign.crossCheck.claimsChecked} claims verified · Confidence{' '}
          {activeCampaign.crossCheck.confidence}
        </span>
        <span>
          Brain: {activeCampaign.crossCheck.brainUsed} · Est. Cost $
          {activeCampaign.crossCheck.costUsd.toFixed(4)}
        </span>
      </div>
    </>
  );

  // < 1024px (XS, S, M, L): Strictly ONE single card with integrated tabs (never stack cards)
  if (!isTwoColumn) {
    return (
      <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 border-b border-[#232C3B] flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 p-1 bg-[#090C10] rounded-xl w-full">
            {(
              [
                ['compose', 'Compose'],
                ['preview', 'Deliverable'],
                ['saved', `Saved (${campaigns.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCompactTab(key)}
                className={`flex-1 min-h-[40px] px-2.5 text-[13px] font-semibold rounded-lg whitespace-nowrap transition-colors ${
                  compactTab === key
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {compactTab === 'compose' && composeSection}
        {compactTab === 'preview' && deliverableSection}
        {compactTab === 'saved' && savedSection}
      </div>
    );
  }

  // XL, XXL, XXXL (1024px+): Two side-by-side non-stacking cards
  const leftCols = breakpoint === 'XL' ? 'col-span-5' : 'col-span-5';
  const rightCols = breakpoint === 'XL' ? 'col-span-7' : 'col-span-7';

  return (
    <div className="grid grid-cols-12 gap-5 items-start">
      <div
        className={`${leftCols} bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden`}
      >
        <div className="px-4 py-3 border-b border-[#232C3B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#090C10] rounded-lg">
            <button
              type="button"
              onClick={() => setDesktopLeftTab('compose')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                desktopLeftTab === 'compose'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Compose Brief
            </button>
            <button
              type="button"
              onClick={() => setDesktopLeftTab('saved')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap tabular-nums transition-colors ${
                desktopLeftTab === 'saved'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Saved ({campaigns.length})
            </button>
          </div>
          <span className="text-[11px] font-mono text-[#64748B]">
            Copy + Visual
          </span>
        </div>

        {desktopLeftTab === 'compose' ? composeSection : savedSection}
      </div>

      <div
        className={`${rightCols} bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden`}
      >
        {deliverableSection}
      </div>
    </div>
  );
};
