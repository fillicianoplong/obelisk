import type { JsonObject } from '../../../shared/ipc/types.js';
import { parseDiagramCanvas } from '../../../shared/diagram/shape-model.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import { renderStrokesSvg } from '../../../shared/drawing/render.js';
import type { Stroke } from '../../../shared/schema/types.js';
import { drawShapeDiagram } from '../../blocks/diagram/shape-draw.js';
import { activeImageStore } from '../../blocks/image/assets.js';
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

async function rasterSvgMarkup(svgMarkup: string, width: number, height: number): Promise<HTMLCanvasElement | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }
  try {
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('svg'));
      image.src = url;
    });
    ctx.drawImage(img, 0, 0, width, height);
  } catch {
    return null;
  }
  return canvas;
}

async function drawObjectLayer(
  ctx: CanvasRenderingContext2D,
  object: JsonObject,
): Promise<void> {
  const x = typeof object.x === 'number' ? object.x : 0;
  const y = typeof object.y === 'number' ? object.y : 0;
  const width = typeof object.width === 'number' ? object.width : DEFAULT_DRAWING_WIDTH;
  const height = typeof object.height === 'number' ? object.height : DEFAULT_DRAWING_HEIGHT;
  const kind = object.kind;
  if (kind === 'ink') {
    const strokes = Array.isArray(object.strokes) ? object.strokes as unknown as Stroke[] : [];
    const svg = renderStrokesSvg(document, width, height, strokes, { forExport: true });
    const layer = await rasterSvgMarkup(new XMLSerializer().serializeToString(svg), width, height);
    if (layer !== null) {
      ctx.drawImage(layer, x, y, width, height);
    }
    return;
  }
  if (kind === 'diagram') {
    const canvas = parseDiagramCanvas(object.canvas);
    if (canvas !== null) {
      const layer = document.createElement('canvas');
      layer.width = width;
      layer.height = height;
      const layerCtx = layer.getContext('2d');
      if (layerCtx !== null) {
        drawShapeDiagram(layerCtx, canvas);
        ctx.drawImage(layer, x, y, width, height);
      }
    }
    return;
  }
  if (kind === 'image' || kind === 'signature') {
    const sha256 = typeof object.sha256 === 'string' ? object.sha256 : '';
    if (sha256.length === 0) {
      return;
    }
    const stored = activeImageStore().get(sha256);
    if (stored === undefined) {
      return;
    }
    try {
      const block: ImageBlock = {
        type: 'image',
        id: 'export',
        sha256,
        width: 4,
        rotation: 0,
        flipHorizontal: false,
        flipVertical: false,
        alt: '',
      };
      const encoded = await rasterizeStoredImageBlock(block, stored);
      if (encoded === null || encoded.length === 0) {
        return;
      }
      const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      ctx.drawImage(bitmap, x, y, width, height);
    } catch {
      // skip missing image bytes
    }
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
  const objects = Array.isArray(block.objects) ? block.objects : [];
  for (const raw of objects) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      continue;
    }
    await drawObjectLayer(ctx, raw as JsonObject);
  }
  return blobToBase64(surface);
}