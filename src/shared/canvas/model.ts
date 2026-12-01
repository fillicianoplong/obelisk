import type { DiagramCanvas } from '../diagram/shape-model.js';
import type { Sha256, Stroke } from '../schema/types.js';

export type CanvasObjectKind = 'ink' | 'diagram' | 'image' | 'signature';

export interface CanvasGridSettings {
  size: number;
  visible: boolean;
  snap: boolean;
}

export interface CanvasObjectBase {
  id: string;
  kind: CanvasObjectKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: 0 | 90 | 180 | 270;
}

export interface CanvasInkObject extends CanvasObjectBase {
  kind: 'ink';
  strokes: Stroke[];
}

export interface CanvasDiagramObject extends CanvasObjectBase {
  kind: 'diagram';
  canvas: DiagramCanvas;
  source?: string;
}

export interface CanvasImageObject extends CanvasObjectBase {
  kind: 'image';
  sha256: Sha256;
  alt?: string;
}

export interface CanvasSignatureObject extends CanvasObjectBase {
  kind: 'signature';
  sha256: Sha256;
}

export type CanvasObject =
  | CanvasInkObject
  | CanvasDiagramObject
  | CanvasImageObject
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