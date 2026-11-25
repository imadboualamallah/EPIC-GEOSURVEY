/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Drone image pre-flight QC (before photogrammetry):
 * JPEG signature, EXIF presence, GPS tags presence, duplicates, size.
 */

export interface ImageQcItem {
  name: string;
  sizeBytes: number;
  isJpeg: boolean;
  hasExif: boolean;
  hasGps: boolean;
  duplicate: boolean;
  reason?: string;
}

/** Scans the first 128 kB of a JPEG for an EXIF APP1 segment and a GPS IFD pointer (tag 0x8825). */
export function inspectJpegHeader(bytes: Uint8Array): { isJpeg: boolean; hasExif: boolean; hasGps: boolean } {
  const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg) return { isJpeg, hasExif: false, hasGps: false };
  let hasExif = false;
  let hasGps = false;
  for (let i = 2; i + 10 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xe1 && bytes[i + 4] === 0x45 && bytes[i + 5] === 0x78 && bytes[i + 6] === 0x69 && bytes[i + 7] === 0x66) {
      hasExif = true;
      const end = Math.min(bytes.length - 1, i + 4 + ((bytes[i + 2] << 8) | bytes[i + 3]));
      for (let k = i + 10; k + 1 < end; k++) {
        if ((bytes[k] === 0x88 && bytes[k + 1] === 0x25) || (bytes[k] === 0x25 && bytes[k + 1] === 0x88)) {
          hasGps = true;
          break;
        }
      }
      break;
    }
  }
  return { isJpeg, hasExif, hasGps };
}

export async function runImageQc(files: File[]): Promise<{ items: ImageQcItem[]; accepted: File[]; totalBytes: number }> {
  const seen = new Set<string>();
  const items: ImageQcItem[] = [];
  const accepted: File[] = [];
  let total = 0;
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, 131072).arrayBuffer());
    const h = inspectJpegHeader(head);
    const key = `${f.name}|${f.size}`;
    const duplicate = seen.has(key);
    seen.add(key);
    let reason: string | undefined;
    if (!h.isJpeg) reason = 'not a JPEG image';
    else if (duplicate) reason = 'duplicate file';
    else if (f.size < 50 * 1024) reason = 'image too small (< 50 kB)';
    items.push({ name: f.name, sizeBytes: f.size, ...h, duplicate, reason });
    if (!reason) {
      accepted.push(f);
      total += f.size;
    }
  }
  return { items, accepted, totalBytes: total };
}
