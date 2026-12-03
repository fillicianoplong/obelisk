import type { JsonObject } from '../../../shared/ipc/types.js';
import type { CanvasBlockBody, CanvasGridSettings, CanvasObject } from '../../../shared/canvas/model.js';
import { DEFAULT_CANVAS_GRID } from '../../../shared/canvas/model.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import { parseDiagramCanvas } from '../../../shared/diagram/shape-model.js';
import {
  mergeStructuredAlign,
  mergeStructuredIndents,
  structuredAlignFromRecord,
  structuredIndentsFromRecord,
} from '../structured/block-layout-payload.js';
import { parsePayload, stringifyPayload } from '../structured/payload.js';
import { newBlockId } from '../../editor/block-id.js';
import type { Stroke } from '../../../shared/schema/types.js';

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
        if (typeof point === 'object' && point !== null && !Array.isArray(point)) {
          const px = point as Record<string, unknown>;
          if (typeof px.x === 'number' && typeof px.y === 'number') {
            points.push({ x: px.x, y: px.y });
          }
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

function parseGrid(value: unknown): CanvasGridSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_CANVAS_GRID };
  }
  const rec = value as Record<string, unknown>;
  const size = typeof rec.size === 'number' && rec.size >= 4 ? Math.round(rec.size) : DEFAULT_CANVAS_GRID.size;
  return {
    size,
    visible: rec.visible === true,
    snap: rec.snap !== false,
  };
}

function parseObject(raw: unknown): CanvasObject | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const kind = rec.kind;
  const id = typeof rec.id === 'string' && rec.id.length > 0 ? rec.id : newBlockId();
  const x = typeof rec.x === 'number' ? rec.x : 0;
  const y = typeof rec.y === 'number' ? rec.y : 0;
  const width = typeof rec.width === 'number' ? rec.width : DEFAULT_DRAWING_WIDTH;
  const height = typeof rec.height === 'number' ? rec.height : DEFAULT_DRAWING_HEIGHT;
  const rotation = rec.rotation === 90 || rec.rotation === 180 || rec.rotation === 270 ? rec.rotation : undefined;
  if (kind === 'ink') {
    return {
      kind: 'ink',
      id,
      x,
      y,
      width,
      height,
      strokes: parseStrokes(rec.strokes),
      ...(rotation !== undefined ? { rotation } : {}),
    };
  }
  if (kind === 'diagram') {
    const canvas = parseDiagramCanvas(rec.canvas);
    if (canvas === null) {
      return null;
    }
    return {
      kind: 'diagram',
      id,
      x,
      y,
      width,
      height,
      canvas,
      source: typeof rec.source === 'string' ? rec.source : undefined,
      ...(rotation !== undefined ? { rotation } : {}),
    };
  }
  if (kind === 'image') {
    return {
      kind: 'image',
      id,
      x,
      y,
      width,
      height,
      sha256: typeof rec.sha256 === 'string' ? rec.sha256 : '',
      alt: typeof rec.alt === 'string' ? rec.alt : '',
      ...(rotation !== undefined ? { rotation } : {}),
    };
  }
  if (kind === 'signature') {
    return {
      kind: 'signature',
      id,
      x,
      y,
      width,
      height,
      sha256: typeof rec.sha256 === 'string' ? rec.sha256 : '',
      ...(rotation !== undefined ? { rotation } : {}),
    };
  }
  return null;
}

export function defaultCanvasBody(width = DEFAULT_DRAWING_WIDTH, height = DEFAULT_DRAWING_HEIGHT): CanvasBlockBody {
  const id = newBlockId();
  return {
    width,
    height,
    grid: { ...DEFAULT_CANVAS_GRID },
    objects: [{
      kind: 'ink',
      id,
      x: 0,
      y: 0,
      width,
      height,
      strokes: [],
    }],
  };
}

export function canvasPayloadFromBlock(block: JsonObject): JsonObject {
  const payload: JsonObject = {
    width: typeof block.width === 'number' ? block.width : DEFAULT_DRAWING_WIDTH,
    height: typeof block.height === 'number' ? block.height : DEFAULT_DRAWING_HEIGHT,
    grid: (() => {
      const parsed = parseGrid(block.grid);
      return { size: parsed.size, visible: parsed.visible, snap: parsed.snap };
    })(),
    objects: Array.isArray(block.objects) ? block.objects : [],
  };
  mergeStructuredAlign(payload, structuredAlignFromRecord(block));
  mergeStructuredIndents(payload, structuredIndentsFromRecord(block));
  return payload;
}

export function parseCanvasPayload(attrs: { payload?: unknown; blockId?: unknown }): (CanvasBlockBody & { id: string }) | null {
  const payload = parsePayload(attrs.payload);
  if (payload === null) {
    return null;
  }
  const blockId = typeof attrs.blockId === 'string' ? attrs.blockId : '';
  const objects: CanvasObject[] = [];
  if (Array.isArray(payload.objects)) {
    for (const raw of payload.objects) {
      const object = parseObject(raw);
      if (object !== null) {
        objects.push(object);
      }
    }
  }
  if (objects.length === 0) {
    objects.push(...defaultCanvasBody().objects);
  }
  return {
    id: blockId,
    width: typeof payload.width === 'number' ? payload.width : DEFAULT_DRAWING_WIDTH,
    height: typeof payload.height === 'number' ? payload.height : DEFAULT_DRAWING_HEIGHT,
    grid: parseGrid(payload.grid),
    objects,
  };
}

export function canvasPayloadString(body: CanvasBlockBody): string {
  return stringifyPayload(canvasPayloadFromBlock(body as unknown as JsonObject));
}

export function canvasBlockFromDocument(block: JsonObject): CanvasBlockBody {
  const parsed = parseCanvasPayload({ payload: block, blockId: block.id });
  if (parsed === null) {
    return defaultCanvasBody();
  }
  const { id: _omit, ...body } = parsed;
  return body;
}