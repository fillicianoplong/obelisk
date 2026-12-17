import type { DiagramConnectorArrow, ShapeKind } from '../diagram/shape-model.js';
import type { Sha256 } from '../schema/types.js';

export type CanvasObjectKind = 'stroke' | 'shape' | 'connector' | 'image' | 'text' | 'signature';

export interface CanvasGridSettings {
  size: number;
  visible: boolean;
  snap: boolean;
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasStrokeObject {
  kind: 'stroke';
  id: string;
  points: CanvasPoint[];
  width: number;
  color: string;
  highlighter?: boolean;
}

export interface CanvasShapeObject {
  kind: 'shape';
  id: string;
  shape: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fill: string;
  stroke: string;
  textColor: string;
}

export interface CanvasConnectorObject {
  kind: 'connector';
  id: string;
  /** When set with `to`, endpoints anchor to shape boundaries and move with shapes. */
  from?: string;
  to?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  stroke: string;
  strokeWidth: number;
  arrow: DiagramConnectorArrow;
}

export interface CanvasImageObject {
  kind: 'image';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: 0 | 90 | 180 | 270;
  sha256: Sha256;
  alt?: string;
}

export interface CanvasTextObject {
  kind: 'text';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fill: string;
  textColor: string;
}

export interface CanvasSignatureObject {
  kind: 'signature';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: 0 | 90 | 180 | 270;
  sha256: Sha256;
}

export type CanvasObject =
  | CanvasStrokeObject
  | CanvasShapeObject
  | CanvasConnectorObject
  | CanvasImageObject
  | CanvasTextObject
  | CanvasSignatureObject;

export interface CanvasBlockBody {
  width: number;
  height: number;
  grid: CanvasGridSettings;
  objects: CanvasObject[];
}

export const DEFAULT_CANVAS_GRID: CanvasGridSettings = {
  size: 8,
  visible: false,
  snap: true,
};

export interface CanvasItemBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function canvasItemBounds(object: CanvasObject): CanvasItemBounds {
  if (object.kind === 'stroke') {
    let minX = object.points[0]?.x ?? 0;
    let minY = object.points[0]?.y ?? 0;
    let maxX = minX;
    let maxY = minY;
    for (const point of object.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    const pad = object.width;
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(8, maxX - minX + pad * 2),
      height: Math.max(8, maxY - minY + pad * 2),
    };
  }
  if (object.kind === 'connector') {
    const x = Math.min(object.x1, object.x2);
    const y = Math.min(object.y1, object.y2);
    return {
      x,
      y,
      width: Math.max(8, Math.abs(object.x2 - object.x1)),
      height: Math.max(8, Math.abs(object.y2 - object.y1)),
    };
  }
  return { x: object.x, y: object.y, width: object.width, height: object.height };
}
