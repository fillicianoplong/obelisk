import type { CanvasBlockBody, CanvasObject } from '../../../shared/canvas/model.js';
import { scaleDiagramCanvasBox } from '../../../shared/diagram/shape-model.js';
import { scaleStrokes } from '../../../shared/drawing/strokes.js';

function scaleObject(object: CanvasObject, sx: number, sy: number): CanvasObject {
  const x = Math.round(object.x * sx);
  const y = Math.round(object.y * sy);
  const width = Math.max(8, Math.round(object.width * sx));
  const height = Math.max(8, Math.round(object.height * sy));
  if (object.kind === 'ink') {
    return {
      ...object,
      x,
      y,
      width,
      height,
      strokes: scaleStrokes(object.strokes, object.width, object.height, width, height),
    };
  }
  if (object.kind === 'diagram') {
    return {
      ...object,
      x,
      y,
      width,
      height,
      canvas: scaleDiagramCanvasBox(object.canvas, width, height),
    };
  }
  return { ...object, x, y, width, height };
}

export function scaleCanvasBody(body: CanvasBlockBody, nextWidth: number, nextHeight: number): CanvasBlockBody {
  if (body.width === nextWidth && body.height === nextHeight) {
    return body;
  }
  const sx = body.width > 0 ? nextWidth / body.width : 1;
  const sy = body.height > 0 ? nextHeight / body.height : 1;
  return {
    ...body,
    width: nextWidth,
    height: nextHeight,
    objects: body.objects.map((object) => scaleObject(object, sx, sy)),
  };
}