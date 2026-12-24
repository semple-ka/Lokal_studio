import rootReadMap from '../../READMAP.md?raw';
import {
  DEPLOYMENT_QUICKSTART_README,
  PWA_BLUEPRINT_FILES,
} from './blueprintTemplates';
import { buildZipArchive, crc32Hex, type ZipEntryInput } from './zipBuilder';

export const READMAP_ZIP_FILENAME = 'lokal-studio-readmaps-package.zip';
export const READMAP_ZIP_ROOT = 'lokal-studio-readmaps-package';

export type ReadMapPlatform = 'Web/Node' | 'PWA' | 'Android APK';

export interface ReadMapSection {
  id: string;
  level: 2 | 3;
  title: string;
  isUpgradeSection: boolean;
}

export interface ReadMapVolume {
  id: string;
  order: string;
  filename: string;
  repoPath: string;
  title: string;
  summary: string;
  platforms: ReadMapPlatform[];
  markdown: string;
  parityMarkdown: string;
  upgradeMarkdown: string;
  sections: ReadMapSection[];
  lineCount: number;
  wordCount: number;
}

const rawModules = import.meta.glob<string>('../../docs/readmaps/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function detectPlatforms(markdown: string): ReadMapPlatform[] {
  const appliesLine =
    markdown.match(/\*\*Applies To\*\*:\s*([^\n]+)/i)?.[1] ?? markdown.slice(0, 320);
  const found: ReadMapPlatform[] = [];
  if (/web|node|all/i.test(appliesLine)) found.push('Web/Node');
  if (/pwa|all/i.test(appliesLine)) found.push('PWA');
  if (/android|apk|capacitor|all/i.test(appliesLine)) found.push('Android APK');
  return found.length ? found : ['Web/Node', 'PWA', 'Android APK'];
}

function splitParityAndUpgrade(markdown: string): {
  parityMarkdown: string;
  upgradeMarkdown: string;
} {
  const upgradeHeadingMatch = markdown.match(/\n##\s+\d+\.\s+Higher-Spec v2[^\n]*/i);
  if (!upgradeHeadingMatch || upgradeHeadingMatch.index === undefined) {
    const isAllUpgrade = /^#\s+10\./.test(markdown.trim());
    return {
      parityMarkdown: isAllUpgrade ? '' : markdown,
      upgradeMarkdown: isAllUpgrade ? markdown : '',
    };
  }
  const idx = upgradeHeadingMatch.index;
  return {
    parityMarkdown: markdown.slice(0, idx).trim(),
    upgradeMarkdown: markdown.slice(idx).trim(),
  };
}

function extractSections(markdown: string): ReadMapSection[] {
  const lines = markdown.split('\n');
  const sections: ReadMapSection[] = [];
  let inCodeFence = false;
  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    const m = line.match(/^(#{2,3})\s+(.+)$/);
    if (!m) continue;
    const level = m[1].length as 2 | 3;
    const title = m[2].trim();
    sections.push({
      id: title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, ''),
      level,
      title,
      isUpgradeSection: /higher-spec|v2\s+upgrade|v2\s+roadmap/i.test(title),
    });
  }
  return sections;
}

function extractSummary(markdown: string): string {
  const lines = markdown
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.startsWith('#') &&
        !l.startsWith('**Applies To**') &&
        !l.startsWith('**Depth**') &&
        !l.startsWith('**1-to-1 Source') &&
        !l.startsWith('**Target Stack') &&
        !l.startsWith('**Purpose**') &&
        l !== '---'
    );
  return (lines[0] || 'Detailed specification blueprint.').slice(0, 180);
}

function buildVolumes(): ReadMapVolume[] {
  const entries = Object.entries(rawModules).map(([modulePath, markdown]) => {
    const filename = modulePath.split('/').pop() || 'readmap.md';
    const orderMatch = filename.match(/^(\d+)-/);
    const order = orderMatch?.[1] ?? '99';
    const rawTitle =
      markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() || filename.replace(/\.md$/, '');
    const title = rawTitle.replace(/^\d+\.\s*/, '');
    const { parityMarkdown, upgradeMarkdown } = splitParityAndUpgrade(markdown);
    return {
      id: filename.replace(/\.md$/, ''),
      order,
      filename,
      repoPath: `docs/readmaps/${filename}`,
      title,
      summary: extractSummary(markdown),
      platforms: detectPlatforms(markdown),
      markdown,
      parityMarkdown,
      upgradeMarkdown,
      sections: extractSections(markdown),
      lineCount: markdown.split('\n').length,
      wordCount: markdown.split(/\s+/).filter(Boolean).length,
    };
  });

  entries.sort((a, b) => a.order.localeCompare(b.order));
  return entries;
}

export const READMAP_MASTER_DOC = rootReadMap;
export const READMAP_VOLUMES: ReadMapVolume[] = buildVolumes();

export function buildCombinedReadMapBundle(): string {
  const header = [
    '# LOKAL STUDIO — COMPLETE REPOSITORY READ MAP BUNDLE',
    `Generated: ${new Date().toISOString()}`,
    `Volumes Included: ${READMAP_VOLUMES.length}`,
    'Targets: Self-Hosted Web/Node · Offline Installable PWA · Android 8.0+ Capacitor APK',
    '',
    READMAP_MASTER_DOC.trim(),
    '',
  ].join('\n');

  const body = READMAP_VOLUMES.map(
    (vol) =>
      `\n================================================================================\nFILE: ${vol.repoPath}\n================================================================================\n\n${vol.markdown.trim()}\n`
  ).join('\n');

  return `${header}\n${body}`;
}

export function buildClientReadMapZipBytes(): Uint8Array {
  const encoder = new TextEncoder();
  const entries: ZipEntryInput[] = [];
  const manifestFiles: Array<{
    path: string;
    category: string;
    bytes: number;
    crc32: string;
  }> = [];
  let totalUncompressedBytes = 0;

  const addTextFile = (relativePath: string, category: string, content: string) => {
    const bytes = encoder.encode(content);
    entries.push({
      path: `${READMAP_ZIP_ROOT}/${relativePath}`,
      content: bytes,
    });
    manifestFiles.push({
      path: relativePath,
      category,
      bytes: bytes.byteLength,
      crc32: crc32Hex(bytes),
    });
    totalUncompressedBytes += bytes.byteLength;
  };

  addTextFile('PACKAGE_README.md', 'overview', DEPLOYMENT_QUICKSTART_README);
  addTextFile('READMAP.md', 'readmap', READMAP_MASTER_DOC);

  for (const vol of READMAP_VOLUMES) {
    addTextFile(vol.repoPath, 'readmap-volume', vol.markdown);
  }

  for (const pwaFile of PWA_BLUEPRINT_FILES) {
    addTextFile(pwaFile.archivePath, pwaFile.category, pwaFile.content);
  }

  const manifest = {
    package: READMAP_ZIP_ROOT,
    generatedAt: new Date().toISOString(),
    source: 'client-offline-fallback',
    platforms: ['Web/Node (Express + Vite 8)', 'Mobile Web PWA (Offline)', 'Android 8.0+ APK (Capacitor 6)'],
    totalFiles: manifestFiles.length + 1,
    totalUncompressedBytes,
    files: manifestFiles,
  };

  entries.push({
    path: `${READMAP_ZIP_ROOT}/MANIFEST.json`,
    content: JSON.stringify(manifest, null, 2),
  });

  return buildZipArchive(entries);
}
