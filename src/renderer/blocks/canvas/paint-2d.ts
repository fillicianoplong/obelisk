import { shapeOutline, type DiagramShape } from '../../../shared/diagram/shape-model.js';
import type { CanvasObject } from '../../../shared/canvas/model.js';

function traceShape(ctx: CanvasRenderingContext2D, shape: DiagramShape): void {
  const outline = shapeOutline(shape);
  ctx.beginPath();
  switch (outline.kind) {
    case 'rect':
      ctx.rect(outline.x, outline.y, outline.width, outline.height);
      break;
    case 'ellipse':
      ctx.ellipse(outline.cx, outline.cy, outline.rx, outline.ry, 0, 0, Math.PI * 2);
      break;
    case 'polygon':
      outline.points.forEach((point, index) => {
        if (index === 0) {
          ctx.moveTo(point.x, point.y);
        } else {
          ctx.lineTo(point.x, point.y);
        }
      });
      ctx.closePath();
      break;
    case 'cylinder':
      ctx.rect(outline.x, outline.y + outline.cap, outline.width, Math.max(0, outline.height - outline.cap * 2));
      break;
    default: {
      const unexpected: never = outline;
      throw new Error(unexpected);
    }
  }
  ctx.fillStyle = shape.fill;
  ctx.strokeStyle = shape.stroke;
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  if (shape.text.length > 0) {
    ctx.fillStyle = shape.textColor;
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shape.text, shape.x + shape.width / 2, shape.y + shape.height / 2);
  }
}

/** Paint one scene item. Images and signatures are left to the caller that has the bytes. */
export function drawCanvasVector(ctx: CanvasRenderingContext2D, object: CanvasObject): boolean {
  if (object.kind === 'image' || object.kind === 'signature') {
    return false;
  }
  if (object.kind === 'stroke') {
    const [first, ...rest] = object.points;
    if (first === undefined) {
      return true;
    }
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (const point of rest) {
      ctx.lineTo(point.x, point.y);
    }
    ctx.strokeStyle = object.color;
    ctx.lineWidth = object.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = object.highlighter === true ? 0.45 : 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
    return true;
  }
  if (object.kind === 'connector') {
    ctx.beginPath();
    ctx.moveTo(object.x1, object.y1);
    ctx.lineTo(object.x2, object.y2);
    ctx.strokeStyle = object.stroke;
    ctx.lineWidth = object.strokeWidth;
    ctx.stroke();
    if (object.label.length > 0) {
      ctx.fillStyle = object.stroke;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(object.label, (object.x1 + object.x2) / 2, (object.y1 + object.y2) / 2);
    }
    return true;
  }
  traceShape(ctx, {
    id: object.id,
    kind: object.kind === 'text' ? 'text' : object.shape,
    x: object.x,
    y: object.y,
    width: object.width,
    height: object.height,
    text: object.text,
    fill: object.fill,
    stroke: object.kind === 'text' ? object.textColor : object.stroke,
    textColor: object.textColor,
  });
  return true;
}
