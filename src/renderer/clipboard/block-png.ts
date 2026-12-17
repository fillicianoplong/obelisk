import type { JsonObject } from '../../shared/ipc/types.js';
import type { Block, DiagramCanvas } from '../../shared/schema/types.js';
import { renderStrokesSvg } from '../../shared/drawing/render.js';
import type { Stroke } from '../../shared/schema/types.js';
import type { CanvasStrokeObject } from '../../shared/canvas/model.js';
import { strokeExportColor } from '../../shared/drawing/colors.js';
import { drawShapeDiagram } from '../blocks/diagram/shape-draw.js';
import { renderFormulaLatex } from '../../shared/formula/render.js';
import katex from 'katex';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../shared/drawing/pad-size.js';
import { flattenCanvasObjects } from '../../shared/canvas/scene.js';
import { canvasSceneToSvg } from '../../shared/canvas/scene-svg.js';
import { activeImageStore } from '../blocks/image/assets.js';
import { isStoredSha256 } from '../../shared/images/asset.js';
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index] ?? 0);
  }
  return btoa(binary);
}

function drawCanvasStrokesOnContext(
  ctx: CanvasRenderingContext2D,
  strokes: CanvasStrokeObject[],
): void {
  for (const stroke of strokes) {
    if (stroke.points.length < 2) {
      continue;
    }
    ctx.strokeStyle = strokeExportColor(stroke.color);
    ctx.lineWidth = stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = stroke.highlighter === true ? 0.55 : 1;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let index = 1; index < stroke.points.length; index += 1) {
      const point = stroke.points[index];
      ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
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
    const raster = rasterSvgElement(svg);
    if (raster !== null) {
      return raster;
    }
  } finally {
    hidden.remove();
  }
  const surface = doc.createElement('canvas');
  surface.width = w;
  surface.height = h;
  const ctx = surface.getContext('2d');
  if (ctx === null) {
    return null;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  drawCanvasStrokesOnContext(ctx, strokes.map((stroke, index) => ({
    kind: 'stroke',
    id: String(index),
    points: stroke.points,
    width: stroke.width,
    color: stroke.color,
    ...(stroke.highlighter === true ? { highlighter: true } : {}),
  })));
  return dataUrlFromCanvas(surface);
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
  const flat = flattenCanvasObjects(block.objects, () => 'copy');
  const strokes = flat.filter((object): object is CanvasStrokeObject => object.kind === 'stroke');
  drawCanvasStrokesOnContext(ctx, strokes);
  const hrefs = new Map<string, string>();
  for (const object of flat) {
    if (object.kind !== 'image' && object.kind !== 'signature') {
      continue;
    }
    if (!isStoredSha256(object.sha256)) {
      continue;
    }
    const stored = activeImageStore().get(object.sha256);
    if (stored !== undefined) {
      hrefs.set(object.sha256, imageBytesToDataUrl(stored.type, stored.bytes));
    }
  }
  const host = doc.createElement('div');
  host.innerHTML = canvasSceneToSvg(width, height, flat, hrefs);
  const svg = host.querySelector('svg');
  if (svg !== null) {
    doc.body.append(svg);
    try {
      const raster = rasterSvgElement(svg, 1);
      if (raster !== null) {
        return raster;
      }
    } finally {
      svg.remove();
    }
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