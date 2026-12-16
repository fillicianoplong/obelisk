import type { JsonObject } from '../../../shared/ipc/types.js';
import { emptyDiagramCanvas, parseDiagramCanvas } from '../../../shared/diagram/shape-model.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import { DEFAULT_SIGNATURE_WIDTH } from '../signature/document.js';
import { newBlockId } from '../../editor/block-id.js';
import type { CanvasBlockBody, CanvasObject } from '../../../shared/canvas/model.js';
import { canvasItemBounds, DEFAULT_CANVAS_GRID } from '../../../shared/canvas/model.js';
import { flattenCanvasObjects } from '../../../shared/canvas/scene.js';
import type { Stroke } from '../../../shared/schema/types.js';

function strokesFromBlock(block: JsonObject): Stroke[] {
  if (!Array.isArray(block.strokes)) {
    return [];
  }
  return block.strokes as unknown as Stroke[];
}

export function canvasBodyFromLegacyDrawing(block: JsonObject): CanvasBlockBody {
  const width = typeof block.width === 'number' ? Math.round(block.width) : DEFAULT_DRAWING_WIDTH;
  const height = typeof block.height === 'number' ? Math.round(block.height) : DEFAULT_DRAWING_HEIGHT;
  return {
    width,
    height,
    grid: { ...DEFAULT_CANVAS_GRID },
    objects: flattenCanvasObjects([{
      kind: 'ink',
      id: newBlockId(),
      x: 0,
      y: 0,
      width,
      height,
      strokes: strokesFromBlock(block),
    }], newBlockId),
  };
}

export function canvasBodyFromLegacyDiagram(block: JsonObject): CanvasBlockBody {
  const canvas = parseDiagramCanvas(block.canvas) ?? emptyDiagramCanvas();
  const frameW = typeof block.frameWidth === 'number' && block.frameWidth > 0
    ? Math.round(block.frameWidth)
    : canvas.width;
  const frameH = typeof block.frameHeight === 'number' && block.frameHeight > 0
    ? Math.round(block.frameHeight)
    : canvas.height;
  return {
    width: Math.max(frameW, canvas.width),
    height: Math.max(frameH, canvas.height),
    grid: { ...DEFAULT_CANVAS_GRID },
    objects: flattenCanvasObjects([{
      kind: 'diagram',
      id: newBlockId(),
      x: 0,
      y: 0,
      width: canvas.width,
      height: canvas.height,
      canvas,
      source: typeof block.source === 'string' ? block.source : undefined,
    }], newBlockId),
  };
}

export function canvasBodyFromLegacyImage(block: JsonObject): CanvasBlockBody {
  const widthIn = typeof block.width === 'number' ? block.width : 4;
  const widthPx = Math.round(widthIn * 96);
  const heightPx = typeof block.height === 'number'
    ? Math.round(block.height * 96)
    : Math.round(widthPx * 0.6);
  return {
    width: Math.max(DEFAULT_DRAWING_WIDTH, widthPx),
    height: Math.max(DEFAULT_DRAWING_HEIGHT, heightPx),
    grid: { ...DEFAULT_CANVAS_GRID },
    objects: [{
      kind: 'image',
      id: newBlockId(),
      x: 0,
      y: 0,
      width: widthPx,
      height: heightPx,
      sha256: typeof block.sha256 === 'string' ? block.sha256 : '',
      alt: typeof block.alt === 'string' ? block.alt : '',
    }],
  };
}

export function canvasBodyFromLegacySignature(block: JsonObject): CanvasBlockBody {
  const widthIn = typeof block.width === 'number' ? block.width : DEFAULT_SIGNATURE_WIDTH;
  const widthPx = Math.round(widthIn * 96);
  const heightPx = typeof block.height === 'number'
    ? Math.round(block.height * 96)
    : Math.round(widthPx * 0.35);
  return {
    width: Math.max(DEFAULT_DRAWING_WIDTH, widthPx),
    height: Math.max(DEFAULT_DRAWING_HEIGHT, heightPx),
    grid: { ...DEFAULT_CANVAS_GRID },
    objects: [{
      kind: 'signature',
      id: newBlockId(),
      x: 0,
      y: 0,
      width: widthPx,
      height: heightPx,
      sha256: typeof block.sha256 === 'string' ? block.sha256 : '',
    }],
  };
}

export function canvasBodyFromLegacyBlock(block: JsonObject): CanvasBlockBody | null {
  const type = block.type;
  if (type === 'drawing') {
    return canvasBodyFromLegacyDrawing(block);
  }
  if (type === 'diagram') {
    return canvasBodyFromLegacyDiagram(block);
  }
  if (type === 'image') {
    return canvasBodyFromLegacyImage(block);
  }
  if (type === 'signature') {
    return canvasBodyFromLegacySignature(block);
  }
  return null;
}

export function mergeLegacyIntoCanvas(body: CanvasBlockBody, object: CanvasObject): CanvasBlockBody {
  const objects = [...body.objects, object];
  let width = body.width;
  let height = body.height;
  for (const entry of objects) {
    const bounds = canvasItemBounds(entry);
    width = Math.max(width, Math.ceil(bounds.x + bounds.width));
    height = Math.max(height, Math.ceil(bounds.y + bounds.height));
  }
  return { ...body, width, height, objects };
}