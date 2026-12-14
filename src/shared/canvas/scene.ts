import {
  connectorGeometry,
  parseDiagramCanvas,
  type DiagramCanvas,
  type DiagramShape,
} from '../diagram/shape-model.js';
import { isStoredSha256 } from '../images/asset.js';
import type { Stroke } from '../schema/types.js';
import type {
  CanvasConnectorObject,
  CanvasImageObject,
  CanvasObject,
  CanvasShapeObject,
  CanvasSignatureObject,
  CanvasStrokeObject,
  CanvasTextObject,
} from './model.js';

const SHAPE_KINDS = new Set([
  'rectangle',
  'rounded-rect',
  'ellipse',
  'diamond',
  'parallelogram',
  'cylinder',
  'text',
]);

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function intBox(value: number, min = 0, max = 8000): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(8000, Math.max(0, value));
}

function textOf(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function colorOf(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value) ? value : fallback;
}

function idOf(value: unknown, mint: () => string): string {
  return typeof value === 'string' && value.length > 0 && value.length <= 40 ? value : mint();
}

function parsePoints(raw: unknown): { x: number; y: number }[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const points: { x: number; y: number }[] = [];
  for (const entry of raw) {
    const point = record(entry);
    if (point !== null && typeof point.x === 'number' && typeof point.y === 'number') {
      points.push({ x: point.x, y: point.y });
    }
  }
  return points;
}

function parseStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const strokes: Stroke[] = [];
  for (const entry of raw) {
    const row = record(entry);
    if (row === null) {
      continue;
    }
    const points = parsePoints(row.points);
    const width = num(row.width);
    const color = colorOf(row.color, '#000000');
    if (points.length > 0 && width > 0) {
      strokes.push({
        points,
        width,
        color,
        ...(row.highlighter === true ? { highlighter: true } : {}),
      });
    }
  }
  return strokes;
}

function shapeFromDiagram(
  shape: DiagramShape,
  originX: number,
  originY: number,
  scaleX: number,
  scaleY: number,
  mint: () => string,
): CanvasShapeObject {
  return {
    kind: 'shape',
    id: idOf(shape.id, mint),
    shape: shape.kind,
    x: intBox(originX + shape.x * scaleX),
    y: intBox(originY + shape.y * scaleY),
    width: intBox(shape.width * scaleX, 8),
    height: intBox(shape.height * scaleY, 8),
    text: textOf(shape.text, 500),
    fill: colorOf(shape.fill, '#FFFFFF'),
    stroke: colorOf(shape.stroke, '#1F2630'),
    textColor: colorOf(shape.textColor, '#1F2630'),
  };
}

function connectorsFromDiagram(
  canvas: DiagramCanvas,
  originX: number,
  originY: number,
  scaleX: number,
  scaleY: number,
  mint: () => string,
): CanvasConnectorObject[] {
  const connectors: CanvasConnectorObject[] = [];
  for (const connector of canvas.connectors) {
    const geometry = connectorGeometry(canvas, connector);
    if (geometry === null) {
      continue;
    }
    connectors.push({
      kind: 'connector',
      id: idOf(connector.id, mint),
      x1: clampAxis(originX + geometry.x1 * scaleX),
      y1: clampAxis(originY + geometry.y1 * scaleY),
      x2: clampAxis(originX + geometry.x2 * scaleX),
      y2: clampAxis(originY + geometry.y2 * scaleY),
      label: textOf(connector.label, 200),
      stroke: colorOf(connector.stroke, '#1F2630'),
      strokeWidth: Math.min(64, Math.max(0.5, connector.strokeWidth ?? 2)),
      arrow: connector.arrow ?? 'end',
    });
  }
  return connectors;
}

function parseFlat(rec: Record<string, unknown>, mint: () => string): CanvasObject | null {
  const kind = rec.kind;
  const id = idOf(rec.id, mint);
  if (kind === 'stroke') {
    const points = parsePoints(rec.points);
    const width = num(rec.width);
    if (points.length === 0 || width <= 0) {
      return null;
    }
    const stroke: CanvasStrokeObject = {
      kind: 'stroke',
      id,
      points,
      width,
      color: colorOf(rec.color, '#000000'),
      ...(rec.highlighter === true ? { highlighter: true } : {}),
    };
    return stroke;
  }
  if (kind === 'shape' || kind === 'text') {
    const shapeName = kind === 'text' ? 'text' : rec.shape;
    if (typeof shapeName !== 'string' || !SHAPE_KINDS.has(shapeName)) {
      if (kind === 'shape') {
        return null;
      }
    }
    const box = {
      x: intBox(num(rec.x)),
      y: intBox(num(rec.y)),
      width: intBox(num(rec.width, 80), 8),
      height: intBox(num(rec.height, 48), 8),
    };
    if (kind === 'text') {
      const text: CanvasTextObject = {
        kind: 'text',
        id,
        ...box,
        text: textOf(rec.text, 500),
        fill: colorOf(rec.fill, '#FFFFFF'),
        textColor: colorOf(rec.textColor, '#1F2630'),
      };
      return text;
    }
    const shape: CanvasShapeObject = {
      kind: 'shape',
      id,
      shape: shapeName as CanvasShapeObject['shape'],
      ...box,
      text: textOf(rec.text, 500),
      fill: colorOf(rec.fill, '#FFFFFF'),
      stroke: colorOf(rec.stroke, '#1F2630'),
      textColor: colorOf(rec.textColor, '#1F2630'),
    };
    return shape;
  }
  if (kind === 'connector') {
    const connector: CanvasConnectorObject = {
      kind: 'connector',
      id,
      x1: num(rec.x1),
      y1: num(rec.y1),
      x2: num(rec.x2),
      y2: num(rec.y2),
      label: textOf(rec.label, 200),
      stroke: colorOf(rec.stroke, '#1F2630'),
      strokeWidth: Math.max(0.5, num(rec.strokeWidth, 2)),
      arrow: rec.arrow === 'start' || rec.arrow === 'both' || rec.arrow === 'none' ? rec.arrow : 'end',
    };
    return connector;
  }
  if (kind === 'image' || kind === 'signature') {
    const sha256 = typeof rec.sha256 === 'string' ? rec.sha256 : '';
    if (!isStoredSha256(sha256)) {
      return null;
    }
    if (kind === 'image') {
      const image: CanvasImageObject = {
        kind: 'image',
        id,
        x: intBox(num(rec.x)),
        y: intBox(num(rec.y)),
        width: intBox(num(rec.width, 120), 8),
        height: intBox(num(rec.height, 80), 8),
        sha256,
        alt: textOf(rec.alt, 500),
        ...(rec.rotation === 90 || rec.rotation === 180 || rec.rotation === 270 ? { rotation: rec.rotation } : {}),
      };
      return image;
    }
    const signature: CanvasSignatureObject = {
      kind: 'signature',
      id,
      x: intBox(num(rec.x)),
      y: intBox(num(rec.y)),
      width: intBox(num(rec.width, 180), 8),
      height: intBox(num(rec.height, 64), 8),
      sha256,
      ...(rec.rotation === 90 || rec.rotation === 180 || rec.rotation === 270 ? { rotation: rec.rotation } : {}),
    };
    return signature;
  }
  return null;
}

/** Turn a layered canvas (ink pads and nested diagrams) into one object list in canvas coordinates. */
export function flattenCanvasObjects(rawObjects: unknown, mint: () => string): CanvasObject[] {
  if (!Array.isArray(rawObjects)) {
    return [];
  }
  const objects: CanvasObject[] = [];
  for (const raw of rawObjects) {
    const rec = record(raw);
    if (rec === null) {
      continue;
    }
    if (rec.kind === 'ink') {
      const originX = num(rec.x);
      const originY = num(rec.y);
      for (const stroke of parseStrokes(rec.strokes)) {
        objects.push({
          kind: 'stroke',
          id: mint(),
          points: stroke.points.map((point) => ({ x: point.x + originX, y: point.y + originY })),
          width: stroke.width,
          color: stroke.color,
          ...(stroke.highlighter === true ? { highlighter: true } : {}),
        });
      }
      continue;
    }
    if (rec.kind === 'diagram') {
      const canvas = parseDiagramCanvas(rec.canvas);
      if (canvas === null) {
        continue;
      }
      const originX = num(rec.x);
      const originY = num(rec.y);
      const boxW = num(rec.width, canvas.width);
      const boxH = num(rec.height, canvas.height);
      const scaleX = canvas.width > 0 ? boxW / canvas.width : 1;
      const scaleY = canvas.height > 0 ? boxH / canvas.height : 1;
      for (const shape of canvas.shapes) {
        const next = shapeFromDiagram(shape, originX, originY, scaleX, scaleY, mint);
        objects.push(next.shape === 'text'
          ? {
            kind: 'text',
            id: next.id,
            x: next.x,
            y: next.y,
            width: next.width,
            height: next.height,
            text: next.text,
            fill: next.fill,
            textColor: next.textColor,
          }
          : next);
      }
      objects.push(...connectorsFromDiagram(canvas, originX, originY, scaleX, scaleY, mint));
      continue;
    }
    const flat = parseFlat(rec, mint);
    if (flat !== null) {
      objects.push(flat);
    }
  }
  return objects;
}

export function canvasObjectsUseLayers(rawObjects: unknown): boolean {
  if (!Array.isArray(rawObjects)) {
    return false;
  }
  return rawObjects.some((raw) => {
    const rec = record(raw);
    return rec?.kind === 'ink' || rec?.kind === 'diagram';
  });
}
