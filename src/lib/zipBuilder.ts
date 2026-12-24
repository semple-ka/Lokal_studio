export interface ZipEntryInput {
  /** Forward-slash archive path, e.g. "docs/readmaps/00-master-index.md" */
  path: string;
  content: string | Uint8Array;
  modifiedAt?: Date;
}

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function crc32Hex(bytes: Uint8Array): string {
  return crc32(bytes).toString(16).padStart(8, '0');
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | ((seconds >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function normalizeArchivePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

/**
 * Pure TypeScript PKZIP (STORE, UTF-8) archive builder.
 * Zero external dependencies; works identically in Node.js, browsers, PWAs,
 * and Android 8.0+ (WebView/Capacitor) without requiring CompressionStream.
 */
export function buildZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const now = new Date();

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  let validCount = 0;

  for (const entry of entries) {
    const safePath = normalizeArchivePath(entry.path);
    if (!safePath) continue;

    const nameBytes = encoder.encode(safePath);
    const dataBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const checksum = crc32(dataBytes);
    const { dosTime, dosDate } = toDosDateTime(entry.modifiedAt ?? now);

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lh = new DataView(localHeader.buffer);
    lh.setUint32(0, 0x04034b50, true); // Local file header signature
    lh.setUint16(4, 20, true); // Version needed to extract (2.0)
    lh.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lh.setUint16(8, 0, true); // Compression method: STORE (0)
    lh.setUint16(10, dosTime, true);
    lh.setUint16(12, dosDate, true);
    lh.setUint32(14, checksum, true);
    lh.setUint32(18, dataBytes.length, true); // Compressed size
    lh.setUint32(22, dataBytes.length, true); // Uncompressed size
    lh.setUint16(26, nameBytes.length, true);
    lh.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const ch = new DataView(centralHeader.buffer);
    ch.setUint32(0, 0x02014b50, true); // Central directory signature
    ch.setUint16(4, 20, true); // Version made by (2.0)
    ch.setUint16(6, 20, true); // Version needed to extract (2.0)
    ch.setUint16(8, 0x0800, true); // UTF-8 filename flag
    ch.setUint16(10, 0, true); // Compression method: STORE (0)
    ch.setUint16(12, dosTime, true);
    ch.setUint16(14, dosDate, true);
    ch.setUint32(16, checksum, true);
    ch.setUint32(20, dataBytes.length, true); // Compressed size
    ch.setUint32(24, dataBytes.length, true); // Uncompressed size
    ch.setUint16(28, nameBytes.length, true);
    ch.setUint16(30, 0, true); // Extra field length
    ch.setUint16(32, 0, true); // File comment length
    ch.setUint16(34, 0, true); // Disk number start
    ch.setUint16(36, 0, true); // Internal file attributes
    ch.setUint32(38, 0, true); // External file attributes
    ch.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
    validCount++;
  }

  let centralDirSize = 0;
  for (const part of centralParts) {
    centralDirSize += part.length;
  }

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true); // Disk number
  ev.setUint16(6, 0, true); // Disk with start of central directory
  ev.setUint16(8, validCount, true);
  ev.setUint16(10, validCount, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true); // Comment length

  const totalLength = offset + centralDirSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;

  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);

  return output;
}
