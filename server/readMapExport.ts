import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEPLOYMENT_QUICKSTART_README,
  PWA_BLUEPRINT_FILES,
} from '../src/lib/blueprintTemplates.ts';
import { buildZipArchive, crc32Hex, type ZipEntryInput } from '../src/lib/zipBuilder.ts';

export const READMAP_ZIP_FILENAME = 'lokal-studio-readmaps-package.zip';
export const READMAP_ZIP_ROOT = 'lokal-studio-readmaps-package';

interface RepoBlueprintMapping {
  sourcePath: string;
  archivePath: string;
  category: 'readmap' | 'web-node' | 'android-capacitor';
}

const REPO_BLUEPRINT_FILES: RepoBlueprintMapping[] = [
  { sourcePath: 'READMAP.md', archivePath: 'READMAP.md', category: 'readmap' },

  // Self-hosted Web & Node server blueprints (no secrets or runtime data)
  { sourcePath: 'package.json', archivePath: 'blueprints/web-node/package.json', category: 'web-node' },
  { sourcePath: 'tsconfig.json', archivePath: 'blueprints/web-node/tsconfig.json', category: 'web-node' },
  { sourcePath: 'vite.config.ts', archivePath: 'blueprints/web-node/vite.config.ts', category: 'web-node' },
  { sourcePath: '.env.example', archivePath: 'blueprints/web-node/.env.example', category: 'web-node' },
  { sourcePath: 'metadata.json', archivePath: 'blueprints/web-node/metadata.json', category: 'web-node' },
  { sourcePath: 'index.html', archivePath: 'blueprints/web-node/index.html', category: 'web-node' },
  { sourcePath: 'README.md', archivePath: 'blueprints/web-node/README.md', category: 'web-node' },

  // Android 8.0+ Capacitor APK & CI/CD blueprints (no keystores or local.properties)
  {
    sourcePath: 'capacitor.config.json',
    archivePath: 'blueprints/android-capacitor/capacitor.config.json',
    category: 'android-capacitor',
  },
  {
    sourcePath: 'android/variables.gradle',
    archivePath: 'blueprints/android-capacitor/variables.gradle',
    category: 'android-capacitor',
  },
  {
    sourcePath: 'android/app/build.gradle',
    archivePath: 'blueprints/android-capacitor/app-build.gradle',
    category: 'android-capacitor',
  },
  {
    sourcePath: 'android/app/src/main/AndroidManifest.xml',
    archivePath: 'blueprints/android-capacitor/AndroidManifest.xml',
    category: 'android-capacitor',
  },
  {
    sourcePath: '.github/workflows/build-android-apk.yml',
    archivePath: 'blueprints/android-capacitor/build-android-apk.yml',
    category: 'android-capacitor',
  },
];

export interface ReadMapArchiveManifest {
  package: string;
  generatedAt: string;
  platforms: string[];
  totalFiles: number;
  totalUncompressedBytes: number;
  files: Array<{
    path: string;
    category: string;
    bytes: number;
    crc32: string;
    sha256: string;
  }>;
}

export function buildServerReadMapZip(rootDir = process.cwd()): {
  zipBytes: Uint8Array;
  manifest: ReadMapArchiveManifest;
} {
  const entries: ZipEntryInput[] = [];
  const manifestFiles: ReadMapArchiveManifest['files'] = [];
  let totalBytes = 0;

  const addFile = (relativePath: string, category: string, content: string, modifiedAt?: Date) => {
    const buf = Buffer.from(content, 'utf8');
    const fullArchivePath = `${READMAP_ZIP_ROOT}/${relativePath}`;
    entries.push({ path: fullArchivePath, content: buf, modifiedAt });
    manifestFiles.push({
      path: relativePath,
      category,
      bytes: buf.length,
      crc32: crc32Hex(buf),
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    });
    totalBytes += buf.length;
  };

  addFile('PACKAGE_README.md', 'overview', DEPLOYMENT_QUICKSTART_README);

  // Include all mapped repository root & platform blueprint files
  for (const mapping of REPO_BLUEPRINT_FILES) {
    const absPath = path.resolve(rootDir, mapping.sourcePath);
    if (!fs.existsSync(absPath)) continue;
    const stat = fs.statSync(absPath);
    const content = fs.readFileSync(absPath, 'utf8');
    addFile(mapping.archivePath, mapping.category, content, stat.mtime);
  }

  // Include every Read Map volume under docs/readmaps/
  const readmapsDir = path.resolve(rootDir, 'docs/readmaps');
  if (fs.existsSync(readmapsDir)) {
    const volumeFiles = fs
      .readdirSync(readmapsDir)
      .filter((name) => name.endsWith('.md'))
      .sort((a, b) => a.localeCompare(b));
    for (const filename of volumeFiles) {
      const absPath = path.join(readmapsDir, filename);
      const stat = fs.statSync(absPath);
      const content = fs.readFileSync(absPath, 'utf8');
      addFile(`docs/readmaps/${filename}`, 'readmap-volume', content, stat.mtime);
    }
  }

  // Include PWA deployment blueprint templates
  for (const pwaFile of PWA_BLUEPRINT_FILES) {
    addFile(pwaFile.archivePath, pwaFile.category, pwaFile.content);
  }

  const manifest: ReadMapArchiveManifest = {
    package: READMAP_ZIP_ROOT,
    generatedAt: new Date().toISOString(),
    platforms: ['Web/Node (Express + Vite 8)', 'Mobile Web PWA (Offline)', 'Android 8.0+ APK (Capacitor 6)'],
    totalFiles: manifestFiles.length + 1, // +1 for MANIFEST.json itself
    totalUncompressedBytes: totalBytes,
    files: manifestFiles,
  };

  entries.push({
    path: `${READMAP_ZIP_ROOT}/MANIFEST.json`,
    content: JSON.stringify(manifest, null, 2),
  });

  const zipBytes = buildZipArchive(entries);
  return { zipBytes, manifest };
}
