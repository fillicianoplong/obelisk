import type { JsonObject } from '../../../shared/ipc/types.js';
import type { DrawingLayer, ImageBlock, Stroke } from '../../../shared/schema/types.js';
import { parsePayload, stringifyPayload } from '../structured/payload.js';
import { clampImageHeightInches, clampImageWidthInches } from './layout.js';

function normalizeRotation(value: unknown): 0 | 90 | 180 | 270 {
  return value === 90 || value === 180 || value === 270 ? value : 0;
}

function parseStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const strokes: Stroke[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const pointsRaw = record.points;
    const points: { x: number; y: number }[] = [];
    if (Array.isArray(pointsRaw)) {
      for (const point of pointsRaw) {
        if (typeof point !== 'object' || point === null || Array.isArray(point)) {
          continue;
        }
        const px = point as Record<string, unknown>;
        if (typeof px.x === 'number' && typeof px.y === 'number') {
          points.push({ x: px.x, y: px.y });
        }
      }
    }
    const width = typeof record.width === 'number' ? record.width : 0;
    const color = typeof record.color === 'string' ? record.color : '#000000';
    if (points.length > 0 && width > 0) {
      strokes.push({ points, width, color });
    }
  }
  return strokes;
}

export function drawingLayerFromPayload(value: unknown): DrawingLayer | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const width = typeof record.width === 'number' ? Math.round(record.width) : 0;
  const height = typeof record.height === 'number' ? Math.round(record.height) : 0;
  const strokes = parseStrokes(record.strokes);
  if (width < 1 || height < 1) {
    return undefined;
  }
  return { width, height, strokes };
}

export function drawingLayerToPayload(layer: DrawingLayer): JsonObject {
  return JSON.parse(JSON.stringify(layer)) as JsonObject;
}

export function imagePayloadFromBlock(block: JsonObject): JsonObject {
  const rawWidth = typeof block.width === 'number' ? block.width : 1;
  const payload: JsonObject = {
    sha256: typeof block.sha256 === 'string' ? block.sha256 : '',
    width: clampImageWidthInches(rawWidth),
    rotation: normalizeRotation(block.rotation),
    flipHorizontal: block.flipHorizontal === true,
    flipVertical: block.flipVertical === true,
    alt: typeof block.alt === 'string' ? block.alt : '',
  };
  if (typeof block.height === 'number' && block.height > 0) {
    payload.height = clampImageHeightInches(block.height);
  }
  if (typeof block.align === 'string' && block.align !== 'left') {
    payload.align = block.align;
  }
  const indents = block.indents;
  if (indents && typeof indents === 'object' && !Array.isArray(indents)) {
    const rec = indents as JsonObject;
    const left = Number(rec.left ?? 0);
    const first = Number(rec.first ?? 0);
    const hanging = Number(rec.hanging ?? 0);
    const right = Number(rec.right ?? 0);
    if (left !== 0 || first !== 0 || hanging !== 0 || right !== 0) {
      payload.indents = {
        left,
        first,
        hanging,
        ...(right !== 0 ? { right } : {}),
      };
    }
  }
  const drawing = drawingLayerFromPayload(block.drawing);
  if (drawing !== undefined) {
    payload.drawing = drawingLayerToPayload(drawing);
  }
  if (block.drawingHidden === true) {
    payload.drawingHidden = true;
  }
  return payload;
}

export function imageBlockFromPayload(blockId: string, payload: JsonObject): ImageBlock {
  const drawing = drawingLayerFromPayload(payload.drawing);
  return {
    type: 'image',
    id: blockId,
    sha256: typeof payload.sha256 === 'string' ? payload.sha256 : '',
    width: typeof payload.width === 'number' && payload.width > 0 ? payload.width : 1,
    height: typeof payload.height === 'number' && payload.height > 0
      ? clampImageHeightInches(payload.height)
      : undefined,
    rotation: payload.rotation === 90 || payload.rotation === 180 || payload.rotation === 270
      ? payload.rotation
      : 0,
    flipHorizontal: payload.flipHorizontal === true,
    flipVertical: payload.flipVertical === true,
    alt: typeof payload.alt === 'string' ? payload.alt : '',
    drawing,
    drawingHidden: payload.drawingHidden === true,
    align: payload.align === 'center' || payload.align === 'right' ? payload.align : undefined,
    indents: imageIndentsFromPayload(payload.indents),
  };
}

function imageIndentsFromPayload(value: unknown): ImageBlock['indents'] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const rec = value as JsonObject;
  const left = Number(rec.left ?? 0);
  const first = Number(rec.first ?? 0);
  const hanging = Number(rec.hanging ?? 0);
  const right = Number(rec.right ?? 0);
  if (left === 0 && first === 0 && hanging === 0 && right === 0) {
    return undefined;
  }
  return {
    left,
    first,
    hanging,
    ...(right !== 0 ? { right } : {}),
  };
}

export function defaultImageDrawingLayer(pixelWidth: number, pixelHeight: number): DrawingLayer {
  const width = Math.max(1, Math.min(8000, pixelWidth));
  const height = Math.max(1, Math.min(8000, pixelHeight));
  return { width, height, strokes: [] };
}

export function imagePayloadString(block: JsonObject): string {
  return stringifyPayload(imagePayloadFromBlock(block));
}

export function parseImagePayload(attrs: { blockId?: unknown; payload?: unknown }): ImageBlock | null {
  const payload = parsePayload(attrs.payload);
  if (payload === null) {
    return null;
  }
  const blockId = typeof attrs.blockId === 'string' ? attrs.blockId : '';
  if (blockId.length === 0) {
    return null;
  }
  return imageBlockFromPayload(blockId, payload);
}