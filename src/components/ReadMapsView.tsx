import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileCode2,
  FolderPlus,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  buildClientReadMapZipBytes,
  buildCombinedReadMapBundle,
  READMAP_MASTER_DOC,
  READMAP_VOLUMES,
  READMAP_ZIP_FILENAME,
  type ReadMapPlatform,
  type ReadMapVolume,
} from '../lib/readMapsData';
import { useBreakpoint } from '../lib/useBreakpoint';
import { apiFetch, isStandaloneOfflineMode } from '../lib/standaloneWorkspace';
import { copyTextSafely, downloadFileSafely } from '../lib/browserUtils';

interface ReadMapsViewProps {
  onSaveToSandbox: (filePath: string, content: string) => Promise<void>;
  onToast: (message: string) => void;
}

type PlatformFilter = 'All' | ReadMapPlatform;
type SpecMode = 'full' | 'parity' | 'upgrade';
type RenderMode = 'formatted' | 'raw';

const PLATFORM_FILTERS: PlatformFilter[] = ['All', 'Web/Node', 'PWA', 'Android APK'];

export const ReadMapsView: React.FC<ReadMapsViewProps> = ({
  onSaveToSandbox,
  onToast,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const [compactTab, setCompactTab] = useState<'volumes' | 'reader'>('volumes');
  const [selectedId, setSelectedId] = useState<string>(
    READMAP_VOLUMES[0]?.id ?? '00-master-index'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('All');
  const [specMode, setSpecMode] = useState<SpecMode>('full');
  const [renderMode, setRenderMode] = useState<RenderMode>('formatted');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isSavingSandbox, setIsSavingSandbox] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);

  const filteredVolumes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return READMAP_VOLUMES.filter((vol) => {
      if (platformFilter !== 'All' && !vol.platforms.includes(platformFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        vol.title.toLowerCase().includes(q) ||
        vol.summary.toLowerCase().includes(q) ||
        vol.repoPath.toLowerCase().includes(q) ||
        vol.markdown.toLowerCase().includes(q)
      );
    });
  }, [platformFilter, searchQuery]);

  const activeVolume: ReadMapVolume =
    filteredVolumes.find((v) => v.id === selectedId) ??
    READMAP_VOLUMES.find((v) => v.id === selectedId) ??
    filteredVolumes[0] ??
    READMAP_VOLUMES[0];

  const displayedMarkdown = useMemo(() => {
    if (!activeVolume) return '';
    if (specMode === 'parity') {
      return (
        activeVolume.parityMarkdown ||
        '_This volume focuses purely on Higher-Spec v2 architecture and QA verification._'
      );
    }
    if (specMode === 'upgrade') {
      return (
        activeVolume.upgradeMarkdown ||
        '_No separate v2 upgrade delta recorded for this volume._'
      );
    }
    return activeVolume.markdown;
  }, [activeVolume, specMode]);

  const totalLines = useMemo(
    () => READMAP_VOLUMES.reduce((acc, v) => acc + v.lineCount, 0),
    []
  );
  const totalWords = useMemo(
    () => READMAP_VOLUMES.reduce((acc, v) => acc + v.wordCount, 0),
    []
  );

  async function handleCopy(key: string, text: string, label: string) {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
      onToast(`Copied ${label} to clipboard.`);
    } else {
      onToast('Clipboard unavailable — use Download .md instead.');
    }
  }

  async function handleDownloadVolume(vol: ReadMapVolume) {
    const result = await downloadFileSafely({
      filename: vol.filename,
      content: vol.markdown,
      mimeType: 'text/markdown;charset=utf-8',
    });
    if (result === 'downloaded') {
      onToast(`Downloaded ${vol.filename}`);
    } else if (result === 'copied') {
      onToast(`Copied ${vol.filename} contents to clipboard.`);
    } else {
      onToast('Export failed on this device.');
    }
  }

  async function handleDownloadAllBundle() {
    const result = await downloadFileSafely({
      filename: 'LOKAL_STUDIO_FULL_READMAP_BUNDLE.md',
      content: buildCombinedReadMapBundle(),
      mimeType: 'text/markdown;charset=utf-8',
    });
    if (result === 'downloaded') {
      onToast('Downloaded complete 11-volume Read Map bundle.');
    } else if (result === 'copied') {
      onToast('Copied complete Read Map bundle to clipboard.');
    } else {
      onToast('Bundle export failed on this device.');
    }
  }

  async function handleDownloadZipPackage() {
    if (isExportingZip) return;
    setIsExportingZip(true);
    try {
      let zipBlob: Blob | null = null;
      let sourceLabel = 'complete package';

      if (!isStandaloneOfflineMode()) {
        try {
          const res = await apiFetch('/api/readmaps/export.zip');
          if (res.ok && res.headers.get('content-type')?.includes('zip')) {
            zipBlob = await res.blob();
          }
        } catch {
          // Fall through to static archive or offline client packager
        }
      }

      if (!zipBlob) {
        try {
          const staticRes = await fetch(`/downloads/${READMAP_ZIP_FILENAME}`);
          if (staticRes.ok && staticRes.headers.get('content-type')?.includes('zip')) {
            zipBlob = await staticRes.blob();
            sourceLabel = 'packaged archive';
          }
        } catch {
          // Fall through to in-memory ZIP generation
        }
      }

      if (!zipBlob) {
        const bytes = buildClientReadMapZipBytes();
        zipBlob = new Blob([bytes as unknown as BlobPart], {
          type: 'application/zip',
        });
        sourceLabel = 'offline Read Map ZIP';
      }

      const result = await downloadFileSafely({
        filename: READMAP_ZIP_FILENAME,
        content: zipBlob,
        mimeType: 'application/zip',
      });
      if (result === 'downloaded') {
        onToast(`Downloaded ${READMAP_ZIP_FILENAME} (${sourceLabel}).`);
      } else {
        onToast('ZIP download unavailable on this device.');
      }
    } catch {
      onToast('Failed to export Read Map ZIP archive.');
    } finally {
      setIsExportingZip(false);
    }
  }

  async function handleSaveVolumeToSandbox(vol: ReadMapVolume) {
    if (isSavingSandbox) return;
    setIsSavingSandbox(true);
    try {
      await onSaveToSandbox(`/LokalStudio/readmaps/${vol.filename}`, vol.markdown);
    } finally {
      setIsSavingSandbox(false);
    }
  }

  function selectVolume(id: string) {
    setSelectedId(id);
    if (!isDesktop) {
      setCompactTab('reader');
    }
  }

  const volumeCatalogPanel = (
    <section className="bg-[#11161F] border border-[#232C3B] rounded-2xl p-4 space-y-3">
      <div className="space-y-2.5">
        <div className="min-w-0">
          <h2 className="font-display text-[15px] font-bold text-[#F1F5F9]">
            Specification Volumes
          </h2>
          <p className="text-[12px] font-mono tabular-nums text-[#94A3B8]">
            {READMAP_VOLUMES.length} files · {totalLines} lines · {totalWords.toLocaleString()} words
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isExportingZip}
            onClick={() => void handleDownloadZipPackage()}
            className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] font-semibold text-white flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60"
          >
            {isExportingZip ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Archive className="w-3.5 h-3.5" />
            )}
            {isExportingZip ? 'Building ZIP...' : 'Download ZIP'}
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadAllBundle()}
            className="min-h-[38px] px-3 rounded-lg bg-[#090C10] border border-[#232C3B] hover:border-[#334155] text-[12px] font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Bundle .md
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search endpoints, schemas, PWA, APK..."
          aria-label="Search Read Map volumes"
          className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#090C10] border border-[#232C3B] focus:border-[#2563EB] focus:outline-none text-[13px] text-[#F1F5F9] placeholder-[#64748B]"
        />
      </div>

      {/* Platform Segmented Filter */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[#090C10] border border-[#232C3B]">
        {PLATFORM_FILTERS.map((plat) => {
          const active = platformFilter === plat;
          return (
            <button
              key={plat}
              type="button"
              onClick={() => setPlatformFilter(plat)}
              className={`flex-1 min-h-[34px] px-2 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {plat}
            </button>
          );
        })}
      </div>

      {/* Root Index Quick Actions */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#090C10] border border-[#232C3B] text-[12px]">
        <span className="font-mono text-[#CBD5E1] truncate">READMAP.md (Root Index)</span>
        <button
          type="button"
          onClick={() => void handleCopy('root', READMAP_MASTER_DOC, 'READMAP.md')}
          className="min-h-[30px] px-2.5 rounded-md border border-[#232C3B] hover:border-[#334155] text-[#CBD5E1] hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          {copiedKey === 'root' ? (
            <Check className="w-3.5 h-3.5 text-[#16A34A]" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          Copy Index
        </button>
      </div>

      {/* Volume List */}
      <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-0.5">
        {filteredVolumes.length === 0 ? (
          <div className="p-4 text-center text-[13px] text-[#94A3B8] border border-[#232C3B] rounded-xl bg-[#090C10]">
            No Read Map volumes match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          filteredVolumes.map((vol) => {
            const active = activeVolume?.id === vol.id;
            return (
              <button
                key={vol.id}
                type="button"
                onClick={() => selectVolume(vol.id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${
                  active
                    ? 'bg-[#171E29] border-[#2563EB]'
                    : 'bg-[#090C10] border-[#232C3B] hover:border-[#334155] hover:bg-[#171E29]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#F1F5F9] truncate">
                    {vol.order}. {vol.title}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#64748B] shrink-0">
                    {vol.lineCount}L
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-[#94A3B8] line-clamp-2">
                  {vol.summary}
                </p>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-mono text-[#64748B] truncate">
                  <span>{vol.platforms.join(' · ')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{vol.repoPath}</span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );

  const readerPanel = activeVolume ? (
    <section className="bg-[#11161F] border border-[#232C3B] rounded-2xl p-4 min-[1024px]:p-5 space-y-4">
      {/* Reader Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#232C3B]">
        <div className="min-w-0 space-y-1">
          {!isDesktop && (
            <button
              type="button"
              onClick={() => setCompactTab('volumes')}
              className="mb-1 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#60A5FA] min-h-[36px]"
            >
              <ArrowLeft className="w-4 h-4" />
              All Volumes
            </button>
          )}
          <h2 className="font-display text-[18px] font-bold text-[#F1F5F9]">
            {activeVolume.order}. {activeVolume.title}
          </h2>
          <p className="text-[12px] font-mono tabular-nums text-[#94A3B8]">
            {activeVolume.repoPath} · {activeVolume.platforms.join(' · ')} ·{' '}
            {activeVolume.lineCount} lines
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              void handleCopy(activeVolume.id, displayedMarkdown, activeVolume.filename)
            }
            className="min-h-[38px] px-3 rounded-lg bg-[#090C10] border border-[#232C3B] hover:border-[#334155] text-[12px] font-medium text-[#E2E8F0] flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedKey === activeVolume.id ? (
              <Check className="w-3.5 h-3.5 text-[#16A34A]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            Copy
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadVolume(activeVolume)}
            className="min-h-[38px] px-3 rounded-lg bg-[#090C10] border border-[#232C3B] hover:border-[#334155] text-[12px] font-medium text-[#E2E8F0] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Save .md
          </button>

          <button
            type="button"
            disabled={isSavingSandbox}
            onClick={() => void handleSaveVolumeToSandbox(activeVolume)}
            className="min-h-[38px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] font-semibold text-white flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            {isSavingSandbox ? 'Saving...' : 'Save to Sandbox'}
          </button>
        </div>
      </div>

      {/* Mode & Format Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Specification scope"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#090C10] border border-[#232C3B]"
        >
          {(
            [
              ['full', 'Full Spec'],
              ['parity', '1-to-1 Parity'],
              ['upgrade', 'v2 Upgrades'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSpecMode(id)}
              className={`min-h-[34px] px-3 rounded-lg text-[12px] font-medium whitespace-nowrap transition-colors ${
                specMode === id
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="View format"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#090C10] border border-[#232C3B]"
        >
          <button
            type="button"
            onClick={() => setRenderMode('formatted')}
            className={`min-h-[34px] px-3 rounded-lg text-[12px] font-medium whitespace-nowrap ${
              renderMode === 'formatted'
                ? 'bg-[#171E29] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            Structured
          </button>
          <button
            type="button"
            onClick={() => setRenderMode('raw')}
            className={`min-h-[34px] px-3 rounded-lg text-[12px] font-medium flex items-center gap-1.5 whitespace-nowrap ${
              renderMode === 'raw'
                ? 'bg-[#171E29] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Raw Markdown
          </button>
        </div>
      </div>

      {/* Rendered Spec Content */}
      {renderMode === 'raw' ? (
        <pre className="p-4 rounded-xl bg-[#090C10] border border-[#232C3B] text-[12.5px] leading-relaxed font-mono text-[#E2E8F0] overflow-x-auto whitespace-pre-wrap break-words">
          {displayedMarkdown}
        </pre>
      ) : (
        <MarkdownDocumentRenderer
          markdown={displayedMarkdown}
          onCopyCode={(code, idx) =>
            void handleCopy(`code-${activeVolume.id}-${idx}`, code, 'code snippet')
          }
          copiedKey={copiedKey}
          volumeId={activeVolume.id}
        />
      )}
    </section>
  ) : null;

  return (
    <div className="space-y-4">
      {/* Compact Sub-View Tabs (<1024px) */}
      {!isDesktop && (
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#11161F] border border-[#232C3B]">
          <button
            type="button"
            onClick={() => setCompactTab('volumes')}
            className={`flex-1 min-h-[40px] rounded-lg text-[13px] font-semibold whitespace-nowrap ${
              compactTab === 'volumes'
                ? 'bg-[#2563EB] text-white'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            Volumes ({filteredVolumes.length})
          </button>
          <button
            type="button"
            onClick={() => setCompactTab('reader')}
            className={`flex-1 min-h-[40px] rounded-lg text-[13px] font-semibold whitespace-nowrap ${
              compactTab === 'reader'
                ? 'bg-[#2563EB] text-white'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {isPhone ? 'Read Spec' : `Spec Reader · ${activeVolume?.order ?? '00'}`}
          </button>
        </div>
      )}

      {isDesktop ? (
        <div className="grid grid-cols-[320px_minmax(0,1fr)] gap-5 items-start">
          <div className="sticky top-0">{volumeCatalogPanel}</div>
          <div className="min-w-0">{readerPanel}</div>
        </div>
      ) : compactTab === 'volumes' ? (
        volumeCatalogPanel
      ) : (
        readerPanel
      )}
    </div>
  );
};

interface MarkdownDocumentRendererProps {
  markdown: string;
  volumeId: string;
  copiedKey: string | null;
  onCopyCode: (code: string, blockIdx: number) => void;
}

type MdBlock =
  | { kind: 'h1' | 'h2' | 'h3'; text: string }
  | { kind: 'hr' }
  | { kind: 'code'; lang: string; code: string }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'paragraph'; text: string };

function parseMarkdownBlocks(markdown: string): MdBlock[] {
  const lines = markdown.split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed === '---') {
      blocks.push({ kind: 'hr' });
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push({ kind: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push({
        kind: level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3',
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\|[\s:|-]+\|/.test(lines[i + 1].trim())
    ) {
      const parseRow = (rowLine: string) =>
        rowLine
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    // Lists (- / * or 1.)
    if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const ordered = /^\d+\.\s+/.test(trimmed);
      const items: string[] = [];
      while (
        i < lines.length &&
        (ordered
          ? /^\s*\d+\.\s+/.test(lines[i])
          : /^\s*[-*]\s+/.test(lines[i]))
      ) {
        items.push(lines[i].trim().replace(/^([-*]|\d+\.)\s+/, ''));
        i++;
      }
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }

    // Paragraph (gather contiguous non-special lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      lines[i].trim() !== '---' &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith('|') &&
      !/^([-*]|\d+\.)\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-[#090C10] border border-[#232C3B] font-mono text-[12px] text-[#93C5FD]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-[#F1F5F9]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const MarkdownDocumentRenderer: React.FC<MarkdownDocumentRendererProps> = ({
  markdown,
  volumeId,
  copiedKey,
  onCopyCode,
}) => {
  const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);

  return (
    <div className="space-y-3.5 text-[14px] leading-relaxed text-[#CBD5E1]">
      {blocks.map((block, idx) => {
        if (block.kind === 'hr') {
          return <hr key={idx} className="border-[#232C3B] my-4" />;
        }
        if (block.kind === 'h1') {
          return (
            <h1
              key={idx}
              className="font-display text-[20px] font-bold text-[#F1F5F9] pt-1"
            >
              {block.text}
            </h1>
          );
        }
        if (block.kind === 'h2') {
          return (
            <h2
              key={idx}
              className="font-display text-[16px] font-bold text-[#F1F5F9] pt-3 pb-1 border-b border-[#232C3B]"
            >
              {block.text}
            </h2>
          );
        }
        if (block.kind === 'h3') {
          return (
            <h3
              key={idx}
              className="font-display text-[14.5px] font-semibold text-[#E2E8F0] pt-2"
            >
              {block.text}
            </h3>
          );
        }
        if (block.kind === 'code') {
          const snippetKey = `code-${volumeId}-${idx}`;
          return (
            <div
              key={idx}
              className="rounded-xl bg-[#090C10] border border-[#232C3B] overflow-hidden"
            >
              <div className="px-3 py-1.5 border-b border-[#232C3B] flex items-center justify-between text-[11px] font-mono text-[#94A3B8]">
                <span>{block.lang || 'spec'}</span>
                <button
                  type="button"
                  onClick={() => onCopyCode(block.code, idx)}
                  className="inline-flex items-center gap-1 hover:text-[#F1F5F9]"
                >
                  {copiedKey === snippetKey ? (
                    <Check className="w-3 h-3 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  Copy
                </button>
              </div>
              <pre className="p-3 text-[12px] leading-relaxed font-mono text-[#E2E8F0] overflow-x-auto">
                {block.code}
              </pre>
            </div>
          );
        }
        if (block.kind === 'table') {
          return (
            <div
              key={idx}
              className="rounded-xl border border-[#232C3B] bg-[#090C10] overflow-x-auto"
            >
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-[#232C3B] bg-[#171E29]/60">
                    {block.headers.map((h, hIdx) => (
                      <th
                        key={hIdx}
                        className="px-3 py-2 font-semibold text-[#F1F5F9] whitespace-nowrap"
                      >
                        {renderInlineFormatting(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232C3B]">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[#171E29]/40">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className="px-3 py-2 align-top text-[#CBD5E1] tabular-nums"
                        >
                          {renderInlineFormatting(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={idx}
              className={`space-y-1.5 pl-5 ${
                block.ordered ? 'list-decimal' : 'list-disc'
              }`}
            >
              {block.items.map((item, iIdx) => (
                <li key={iIdx} className="text-[#CBD5E1]">
                  {renderInlineFormatting(item)}
                </li>
              ))}
            </Tag>
          );
        }
        return <p key={idx}>{renderInlineFormatting(block.text)}</p>;
      })}
    </div>
  );
};
