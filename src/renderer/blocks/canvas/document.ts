import type { JsonObject } from '../../../shared/ipc/types.js';
import type { CanvasBlockBody, CanvasGridSettings } from '../../../shared/canvas/model.js';
import { DEFAULT_CANVAS_GRID } from '../../../shared/canvas/model.js';
import { flattenCanvasObjects } from '../../../shared/canvas/scene.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import {
  mergeStructuredAlign,
  mergeStructuredIndents,
  structuredAlignFromRecord,
  structuredIndentsFromRecord,
} from '../structured/block-layout-payload.js';
import { parsePayload, stringifyPayload } from '../structured/payload.js';
import { newBlockId } from '../../editor/block-id.js';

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

export function defaultCanvasBody(width = DEFAULT_DRAWING_WIDTH, height = DEFAULT_DRAWING_HEIGHT): CanvasBlockBody {
  return {
    width,
    height,
    grid: { ...DEFAULT_CANVAS_GRID },
    objects: [],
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
  const objects = flattenCanvasObjects(payload.objects, newBlockId);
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
  return {
    width: typeof block.width === 'number' ? block.width : DEFAULT_DRAWING_WIDTH,
    height: typeof block.height === 'number' ? block.height : DEFAULT_DRAWING_HEIGHT,
    grid: parseGrid(block.grid),
    objects: flattenCanvasObjects(block.objects, newBlockId),
  };
}