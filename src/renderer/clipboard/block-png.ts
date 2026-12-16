import type { JsonObject } from '../../shared/ipc/types.js';
import type { Block, DiagramCanvas } from '../../shared/schema/types.js';
import { renderStrokesSvg } from '../../shared/drawing/render.js';
import type { Stroke } from '../../shared/schema/types.js';
import { drawShapeDiagram } from '../blocks/diagram/shape-draw.js';
import { renderFormulaLatex } from '../../shared/formula/render.js';
import katex from 'katex';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../shared/drawing/pad-size.js';
import { parseDiagramCanvas } from '../../shared/diagram/shape-model.js';
import { activeImageStore } from '../blocks/image/assets.js';
import { isStoredSha256 } from '../../shared/images/asset.js';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index] ?? 0);
  }
  return btoa(binary);
}

function dataUrlFromCanvas(canvas: HTMLCanvasElement): string | null {
  try {
    const url = canvas.toDataURL('image/png');
    return url.startsWith('data:image/png') ? url : null;
  } catch {
    return null;
  }
}

function rasterSvgElement(svg: SVGSVGElement, scale = 2): string | null {
  const box = svg.getBoundingClientRect();
  const attrWidth = Number(String(svg.getAttribute('width') ?? '').replace(/px$/, ''));
  const attrHeight = Number(String(svg.getAttribute('height') ?? '').replace(/px$/, ''));
  let width = Number.isFinite(attrWidth) && attrWidth > 1 ? attrWidth : box.width;
  let height = Number.isFinite(attrHeight) && attrHeight > 1 ? attrHeight : box.height;
  if (width < 2 || height < 2) {
    const viewBox = svg.viewBox.baseVal;
    if (viewBox.width > 1 && viewBox.height > 1) {
      width = viewBox.width;
      height = viewBox.height;
    }
  }
  if (width < 2 || height < 2) {
    return null;
  }
  let pixelScale = scale;
  if (width * pixelScale > 1600) {
    pixelScale = 1600 / width;
  }
  const outWidth = Math.max(1, Math.round(width * pixelScale));
  const outHeight = Math.max(1, Math.round(height * pixelScale));
  const canvas = svg.ownerDocument.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outWidth, outHeight);
  try {
    ctx.drawImage(svg as unknown as CanvasImageSource, 0, 0, outWidth, outHeight);
  } catch {
    return null;
  }
  return dataUrlFromCanvas(canvas);
}

function rasterImageElement(img: HTMLImageElement): string | null {
  const width = img.naturalWidth > 0 ? img.naturalWidth : img.width;
  const height = img.naturalHeight > 0 ? img.naturalHeight : img.height;
  if (width < 1 || height < 1) {
    return null;
  }
  const canvas = img.ownerDocument.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }
  try {
    ctx.drawImage(img, 0, 0, width, height);
  } catch {
    return null;
  }
  return dataUrlFromCanvas(canvas);
}

function drawingPngFromStrokes(doc: Document, block: JsonObject): string | null {
  const width = typeof block.width === 'number' ? block.width : 0;
  const height = typeof block.height === 'number' ? block.height : 0;
  const strokes = Array.isArray(block.strokes) ? block.strokes as unknown as Stroke[] : [];
  if (width < 1 || height < 1 || strokes.length === 0) {
    return null;
  }
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const svg = renderStrokesSvg(doc, w, h, strokes, { forExport: true });
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  const mount = doc.body;
  const hidden = doc.createElement('div');
  hidden.setAttribute('aria-hidden', 'true');
  hidden.style.position = 'fixed';
  hidden.style.left = '-10000px';
  hidden.style.top = '0';
  hidden.style.width = '0';
  hidden.style.height = '0';
  hidden.style.overflow = 'hidden';
  hidden.append(svg);
  mount.append(hidden);
  try {
    return rasterSvgElement(svg);
  } finally {
    hidden.remove();
  }
}

/** Synchronous PNG data URL for a visible block node, or null when it cannot be rasterized. */
export function blockPngDataUrlFromDom(doc: Document, blockId: string): string | null {
  if (blockId.length === 0) {
    return null;
  }
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(blockId)
    : blockId.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
  const selector = `[data-block-id="${escaped}"]`;
  for (const node of doc.querySelectorAll(selector)) {
    const drawingSvg = node.querySelector('.drawing-surface svg, .drawing-pad-cell svg');
    if (drawingSvg instanceof SVGSVGElement) {
      const raster = rasterSvgElement(drawingSvg);
      if (raster !== null) {
        return raster;
      }
    }
    const signatureImg = node.querySelector('img.signature-block-img');
    if (signatureImg instanceof HTMLImageElement) {
      const raster = rasterImageElement(signatureImg);
      if (raster !== null) {
        return raster;
      }
    }
    const diagramSvg = node.querySelector('.diagram-preview svg, .diagram-canvas-host svg, .canvas-diagram-preview svg');
    if (diagramSvg instanceof SVGSVGElement) {
      const raster = rasterSvgElement(diagramSvg);
      if (raster !== null) {
        return raster;
      }
    }
    const blockImg = node.querySelector('.image-block-view img, .image-frame img');
    if (blockImg instanceof HTMLImageElement) {
      const raster = rasterImageElement(blockImg);
      if (raster !== null) {
        return raster;
      }
    }
    const canvasSurface = node.querySelector('.canvas-block canvas, .canvas-stage canvas');
    if (canvasSurface instanceof HTMLCanvasElement) {
      const raster = dataUrlFromCanvas(canvasSurface);
      if (raster !== null) {
        return raster;
      }
    }
  }
  return null;
}

function blitDataUrl(
  ctx: CanvasRenderingContext2D,
  doc: Document,
  dataUrl: string,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const img = doc.createElement('img');
  img.src = dataUrl;
  if (img.complete && img.naturalWidth > 0) {
    ctx.drawImage(img, x, y, width, height);
  }
}

function drawCanvasObjectOnContext(
  ctx: CanvasRenderingContext2D,
  doc: Document,
  object: JsonObject,
): void {
  const x = typeof object.x === 'number' ? object.x : 0;
  const y = typeof object.y === 'number' ? object.y : 0;
  const width = typeof object.width === 'number' ? object.width : DEFAULT_DRAWING_WIDTH;
  const height = typeof object.height === 'number' ? object.height : DEFAULT_DRAWING_HEIGHT;
  const kind = object.kind;
  if (kind === 'ink') {
    const strokes = Array.isArray(object.strokes) ? object.strokes as unknown as Stroke[] : [];
    const layer = drawingPngFromStrokes(doc, {
      width,
      height,
      strokes: strokes as unknown as JsonObject['strokes'],
    } as JsonObject);
    if (layer !== null) {
      blitDataUrl(ctx, doc, layer, x, y, width, height);
    }
    return;
  }
  if (kind === 'diagram') {
    const diagramCanvas = parseDiagramCanvas(object.canvas);
    if (diagramCanvas !== null) {
      const layer = diagramPngFromCanvas(doc, diagramCanvas as unknown as DiagramCanvas);
      if (layer !== null) {
        blitDataUrl(ctx, doc, layer, x, y, width, height);
      }
    }
    return;
  }
  if (kind === 'image' || kind === 'signature') {
    const sha256 = typeof object.sha256 === 'string' ? object.sha256 : '';
    if (!isStoredSha256(sha256)) {
      return;
    }
    const stored = activeImageStore().get(sha256);
    if (stored === undefined) {
      return;
    }
    const img = doc.createElement('img');
    img.src = imageBytesToDataUrl(stored.type, stored.bytes);
    doc.body.append(img);
    try {
      const raster = rasterImageElement(img);
      if (raster !== null) {
        blitDataUrl(ctx, doc, raster, x, y, width, height);
      }
    } finally {
      img.remove();
    }
  }
}

function canvasPngFromPayload(doc: Document, block: JsonObject): string | null {
  const width = typeof block.width === 'number' && block.width > 0
    ? Math.round(block.width)
    : DEFAULT_DRAWING_WIDTH;
  const height = typeof block.height === 'number' && block.height > 0
    ? Math.round(block.height)
    : DEFAULT_DRAWING_HEIGHT;
  if (width < 1 || height < 1) {
    return null;
  }
  const surface = doc.createElement('canvas');
  surface.width = width;
  surface.height = height;
  const ctx = surface.getContext('2d');
  if (ctx === null) {
    return null;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const objects = Array.isArray(block.objects) ? block.objects : [];
  for (const raw of objects) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      continue;
    }
    drawCanvasObjectOnContext(ctx, doc, raw as JsonObject);
  }
  return dataUrlFromCanvas(surface);
}

function diagramPngFromCanvas(doc: Document, canvas: DiagramCanvas): string | null {
  if (canvas.width < 1 || canvas.height < 1) {
    return null;
  }
  const surface = doc.createElement('canvas');
  surface.width = Math.max(1, Math.round(canvas.width));
  surface.height = Math.max(1, Math.round(canvas.height));
  const ctx = surface.getContext('2d');
  if (ctx === null) {
    return null;
  }
  drawShapeDiagram(ctx, canvas);
  return dataUrlFromCanvas(surface);
}

function formulaPngFromLatex(doc: Document, latex: string): string | null {
  const trimmed = latex.trim();
  if (trimmed.length === 0) {
    return null;
  }
  let html: string;
  try {
    html = katex.renderToString(trimmed, { output: 'html', throwOnError: false, displayMode: true });
  } catch {
    return null;
  }
  const host = doc.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff;color:#1a1a1a;padding:8px';
  host.innerHTML = html;
  doc.body.append(host);
  const width = Math.ceil(host.getBoundingClientRect().width) + 8;
  const height = Math.ceil(host.getBoundingClientRect().height) + 8;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  const foreign = doc.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  foreign.setAttribute('width', '100%');
  foreign.setAttribute('height', '100%');
  foreign.append(host.cloneNode(true));
  svg.append(foreign);
  const mount = doc.createElement('div');
  mount.append(svg);
  doc.body.append(mount);
  try {
    return rasterSvgElement(svg);
  } finally {
    host.remove();
    mount.remove();
  }
}

export function blockPngDataUrl(block: Block | JsonObject, doc: Document): string | null {
  const id = typeof block.id === 'string' ? block.id : '';
  const fromDom = id.length > 0 ? blockPngDataUrlFromDom(doc, id) : null;
  if (fromDom !== null) {
    return fromDom;
  }
  if (block.type === 'drawing') {
    return drawingPngFromStrokes(doc, block as JsonObject);
  }
  if (block.type === 'diagram') {
    const canvas = block.canvas as DiagramCanvas | undefined;
    if (canvas !== undefined) {
      return diagramPngFromCanvas(doc, canvas);
    }
  }
  if (block.type === 'canvas') {
    return canvasPngFromPayload(doc, block as JsonObject);
  }
  if (block.type === 'formula' && typeof block.latex === 'string') {
    const rendered = renderFormulaLatex(block.latex, true);
    if (rendered.ok) {
      return formulaPngFromLatex(doc, block.latex);
    }
  }
  return null;
}

export function imageBytesToDataUrl(type: string, bytes: Uint8Array): string {
  const mime = type === 'jpeg' ? 'image/jpeg' : type === 'gif' ? 'image/gif' : type === 'webp' ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}