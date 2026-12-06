import type { JsonObject } from '../../shared/ipc/types.js';
import type { Stroke } from '../../shared/schema/types.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../shared/drawing/pad-size.js';
import { rasterizeStrokesPng } from './raster-png.js';

function drawingSize(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function rasterizeDrawingBlock(block: JsonObject): Buffer | null {
  if (block.type !== 'drawing') {
    return null;
  }
  const strokes = Array.isArray(block.strokes) ? block.strokes as unknown as Stroke[] : [];
  return rasterizeStrokesPng({
    width: drawingSize(block.width, DEFAULT_DRAWING_WIDTH),
    height: drawingSize(block.height, DEFAULT_DRAWING_HEIGHT),
    strokes,
  });
}
