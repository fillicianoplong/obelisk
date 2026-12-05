import {
  connectorGeometry,
  shapeOutline,
  type DiagramCanvas,
  type DiagramShape,
} from '../../../shared/diagram/shape-model.js';

/** Raster used when a shape diagram is exported and the page has no image to copy. */
export function drawShapeDiagram(ctx: CanvasRenderingContext2D, canvas: DiagramCanvas): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2;
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const connector of canvas.connectors) {
    const geometry = connectorGeometry(canvas, connector);
    if (geometry === null) {
      continue;
    }
    ctx.strokeStyle = connector.stroke;
    ctx.fillStyle = connector.stroke;
    ctx.beginPath();
    ctx.moveTo(geometry.x1, geometry.y1);
    ctx.lineTo(geometry.x2, geometry.y2);
    ctx.stroke();
    const angle = Math.atan2(geometry.y2 - geometry.y1, geometry.x2 - geometry.x1);
    ctx.beginPath();
    ctx.moveTo(geometry.x2, geometry.y2);
    ctx.lineTo(geometry.x2 - 10 * Math.cos(angle - 0.4), geometry.y2 - 10 * Math.sin(angle - 0.4));
    ctx.lineTo(geometry.x2 - 10 * Math.cos(angle + 0.4), geometry.y2 - 10 * Math.sin(angle + 0.4));
    ctx.closePath();
    ctx.fill();
    if (connector.label.length > 0) {
      ctx.fillText(connector.label, geometry.labelX, geometry.labelY);
    }
  }
  for (const shape of canvas.shapes) {
    drawShape(ctx, shape);
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

function drawShape(ctx: CanvasRenderingContext2D, shape: DiagramShape): void {
  ctx.fillStyle = shape.fill;
  ctx.strokeStyle = shape.stroke;
  const outline = shapeOutline(shape);
  ctx.beginPath();
  switch (outline.kind) {
    case 'rect':
      if (outline.radius > 0) {
        ctx.roundRect(outline.x, outline.y, outline.width, outline.height, outline.radius);
      } else {
        ctx.rect(outline.x, outline.y, outline.width, outline.height);
      }
      break;
    case 'ellipse':
      ctx.ellipse(outline.cx, outline.cy, outline.rx, outline.ry, 0, 0, Math.PI * 2);
      break;
    case 'polygon': {
      const [first, ...rest] = outline.points;
      if (first === undefined) {
        return;
      }
      ctx.moveTo(first.x, first.y);
      for (const point of rest) {
        ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
      break;
    }
    case 'cylinder':
      drawCylinder(ctx, outline, shape);
      return;
    default: {
      const unexpected: never = outline;
      throw new Error(unexpected);
    }
  }
  ctx.fill();
  ctx.stroke();
  if (shape.text.length > 0) {
    ctx.fillStyle = shape.textColor;
    ctx.fillText(shape.text, shape.x + shape.width / 2, shape.y + shape.height / 2);
  }
}

function drawCylinder(
  ctx: CanvasRenderingContext2D,
  outline: { x: number; y: number; width: number; height: number; cap: number },
  shape: DiagramShape,
): void {
  const { x, y, width, height, cap } = outline;
  const cx = x + width / 2;
  const bodyTop = y + cap;
  ctx.beginPath();
  ctx.rect(x, bodyTop, width, Math.max(0, height - cap * 2));
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, y + height - cap, width / 2, cap, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, bodyTop, width / 2, cap, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (shape.text.length > 0) {
    ctx.fillStyle = shape.textColor;
    ctx.fillText(shape.text, cx, y + height / 2);
  }
}
