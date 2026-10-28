import type { ImageBlock } from '../../../shared/schema/types.js';
import type { StoredImageAsset } from '../../blocks/image/assets.js';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

/** Raster stored bytes with rotation and flips, always as PNG (first GIF frame). */
export async function rasterizeStoredImageBlock(
  image: ImageBlock,
  asset: StoredImageAsset,
): Promise<string | null> {
  const mime = MIME[asset.type] ?? 'image/png';
  const blob = new Blob([new Uint8Array(asset.bytes)], { type: mime });
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  const rotation = image.rotation === 90 || image.rotation === 180 || image.rotation === 270
    ? image.rotation
    : 0;
  const swap = rotation === 90 || rotation === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? bitmap.height : bitmap.width;
  canvas.height = swap ? bitmap.width : bitmap.height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    bitmap.close();
    return null;
  }
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  if (image.flipHorizontal) {
    ctx.scale(-1, 1);
  }
  if (image.flipVertical) {
    ctx.scale(1, -1);
  }
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  bitmap.close();
  const out = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/png');
  });
  if (out === null) {
    return null;
  }
  return bytesToBase64(new Uint8Array(await out.arrayBuffer()));
}