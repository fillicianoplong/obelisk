import { canvasItemBounds, type CanvasBlockBody, type CanvasObject } from '../../../shared/canvas/model.js';

function scaleObject(object: CanvasObject, sx: number, sy: number): CanvasObject {
  if (object.kind === 'stroke') {
    return {
      ...object,
      points: object.points.map((point) => ({
        x: point.x * sx,
        y: point.y * sy,
      })),
      width: Math.max(0.5, object.width * ((sx + sy) / 2)),
    };
  }
  if (object.kind === 'connector') {
    return {
      ...object,
      x1: object.x1 * sx,
      y1: object.y1 * sy,
      x2: object.x2 * sx,
      y2: object.y2 * sy,
    };
  }
  return {
    ...object,
    x: Math.round(object.x * sx),
    y: Math.round(object.y * sy),
    width: Math.max(8, Math.round(object.width * sx)),
    height: Math.max(8, Math.round(object.height * sy)),
  };
}

/** Change canvas frame dimensions without scaling objects (Word-style crop/expand). */
export function resizeCanvasFrame(body: CanvasBlockBody, nextWidth: number, nextHeight: number): CanvasBlockBody {
  if (body.width === nextWidth && body.height === nextHeight) {
    return body;
  }
  return {
    ...body,
    width: nextWidth,
    height: nextHeight,
  };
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

export function canvasContentSize(body: CanvasBlockBody): { width: number; height: number } {
  let width = body.width;
  let height = body.height;
  for (const object of body.objects) {
    const bounds = canvasItemBounds(object);
    width = Math.max(width, bounds.x + bounds.width);
    height = Math.max(height, bounds.y + bounds.height);
  }
  return { width, height };
}
