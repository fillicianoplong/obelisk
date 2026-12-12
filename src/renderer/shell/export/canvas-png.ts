import type { JsonObject } from '../../../shared/ipc/types.js';
import { flattenCanvasObjects } from '../../../shared/canvas/scene.js';
import type { CanvasObject } from '../../../shared/canvas/model.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import { activeImageStore } from '../../blocks/image/assets.js';
import { drawCanvasVector } from '../../blocks/canvas/paint-2d.js';
import { rasterizeStoredImageBlock } from './image-raster.js';
import type { ImageBlock } from '../../../shared/schema/types.js';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index] ?? 0);
  }
  return btoa(binary);
}

async function blobToBase64(canvas: HTMLCanvasElement): Promise<string> {
  const out = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/png');
  });
  if (out === null) {
    return '';
  }
  return bytesToBase64(new Uint8Array(await out.arrayBuffer()));
}

async function drawStoredImage(
  ctx: CanvasRenderingContext2D,
  object: CanvasObject,
): Promise<void> {
  if (object.kind !== 'image' && object.kind !== 'signature') {
    return;
  }
  if (object.sha256.length === 0) {
    return;
  }
  const stored = activeImageStore().get(object.sha256);
  if (stored === undefined) {
    return;
  }
  try {
    const block: ImageBlock = {
      type: 'image',
      id: 'export',
      sha256: object.sha256,
      width: 4,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: object.kind === 'image' ? (object.alt ?? '') : '',
    };
    const encoded = await rasterizeStoredImageBlock(block, stored);
    if (encoded === null || encoded.length === 0) {
      return;
    }
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'image/png' });
    const bitmap = await createImageBitmap(blob);
    ctx.drawImage(bitmap, object.x, object.y, object.width, object.height);
  } catch {
    // skip missing image bytes
  }
}

/** Composite a saved canvas block into one PNG (base64). */
export async function canvasBlockExportPng(block: JsonObject): Promise<string> {
  const width = typeof block.width === 'number' && block.width > 0
    ? Math.round(block.width)
    : DEFAULT_DRAWING_WIDTH;
  const height = typeof block.height === 'number' && block.height > 0
    ? Math.round(block.height)
    : DEFAULT_DRAWING_HEIGHT;
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = height;
  const ctx = surface.getContext('2d');
  if (ctx === null) {
    return '';
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const objects = flattenCanvasObjects(block.objects, () => 'export');
  for (const object of objects) {
    if (!drawCanvasVector(ctx, object)) {
      await drawStoredImage(ctx, object);
    }
  }
  return blobToBase64(surface);
}