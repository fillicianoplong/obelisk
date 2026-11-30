import { nativeImage } from 'electron';
import type { JsonObject } from '../../shared/ipc/types.js';
import type { DrawingBlock, Stroke } from '../../shared/schema/types.js';
import { drawingBlockToSvg } from '../../shared/drawing/svg-export.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../shared/drawing/pad-size.js';

function drawingFromJson(block: JsonObject): DrawingBlock | null {
  if (block.type !== 'drawing') {
    return null;
  }
  const strokes = Array.isArray(block.strokes) ? block.strokes as unknown as Stroke[] : [];
  const width = typeof block.width === 'number' ? Math.round(block.width) : DEFAULT_DRAWING_WIDTH;
  const height = typeof block.height === 'number' ? Math.round(block.height) : DEFAULT_DRAWING_HEIGHT;
  const id = typeof block.id === 'string' ? block.id : '';
  return { type: 'drawing', id, width, height, strokes };
}

export function rasterizeDrawingBlock(block: JsonObject): Buffer | null {
  const drawing = drawingFromJson(block);
  if (drawing === null) {
    return null;
  }
  const svg = drawingBlockToSvg(drawing);
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  try {
    const image = nativeImage.createFromDataURL(dataUrl);
    if (image.isEmpty()) {
      return null;
    }
    return image.toPNG();
  } catch {
    return null;
  }
}