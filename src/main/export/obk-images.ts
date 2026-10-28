import { decodeObk } from '../codec/decode.js';
import { packagedImageAsPng } from './image-bytes.js';

export async function preloadObkImages(filePath: string): Promise<Map<string, Buffer>> {
  const decoded = await decodeObk(filePath);
  if (!decoded.ok) {
    return new Map();
  }
  const map = new Map<string, Buffer>();
  for (const packed of decoded.packedImages) {
    const png = packagedImageAsPng(Buffer.from(packed.bytes));
    if (png !== null && png.length > 0) {
      map.set(packed.sha256, png);
    }
  }
  return map;
}

export function resolveImageFromMap(
  map: Map<string, Buffer>,
): (sha256: string) => Buffer | null {
  return (sha256: string) => map.get(sha256) ?? null;
}