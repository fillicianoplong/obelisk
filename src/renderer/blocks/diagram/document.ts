import { DEFAULT_DIAGRAM_SOURCE } from '../../../shared/diagram/default-source.js';
import {
  diagramCanvasToJson,
  diagramCanvasesEqual,
  DIAGRAM_CANVAS_WIDTH,
  emptyDiagramCanvas,
  parseDiagramCanvas,
  SHAPE_DIAGRAM_SOURCE,
  type DiagramCanvas,
} from '../../../shared/diagram/shape-model.js';
import type { Indents } from '../../../shared/schema/types.js';
import type { JsonObject } from '../../../shared/ipc/types.js';
import {
  mergeStructuredAlign,
  mergeStructuredIndents,
  structuredAlignFromRecord,
  structuredIndentsFromRecord,
} from '../structured/block-layout-payload.js';
import { parsePayload } from '../structured/payload.js';

export interface DiagramGridSettings {
  size: number;
  visible: boolean;
  snap: boolean;
}

export interface DiagramBlockPayload {
  source: string;
  canvas: DiagramCanvas | null;
  /** Display width of the diagram frame in pixels (for align and resize). */
  frameWidth?: number;
  /** Display height of the diagram frame in pixels (mermaid and canvas). */
  frameHeight?: number;
  grid?: DiagramGridSettings;
  align?: 'left' | 'center' | 'right';
  indents?: Indents;
}

export const DEFAULT_DIAGRAM_GRID: DiagramGridSettings = {
  size: 8,
  visible: false,
  snap: true,
};

function parseDiagramGrid(record: JsonObject): DiagramGridSettings {
  const raw = record.grid;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_DIAGRAM_GRID };
  }
  const grid = raw as Record<string, unknown>;
  const size = typeof grid.size === 'number' && grid.size >= 4 ? Math.round(grid.size) : DEFAULT_DIAGRAM_GRID.size;
  return {
    size,
    visible: grid.visible === true,
    snap: grid.snap !== false,
  };
}

export function diagramFrameWidthPx(payload: DiagramBlockPayload): number {
  const raw = payload.frameWidth;
  if (typeof raw === 'number' && raw > 0) {
    return raw;
  }
  if (payload.canvas !== null) {
    return payload.canvas.width;
  }
  return DIAGRAM_CANVAS_WIDTH;
}

export function diagramFrameHeightPx(payload: DiagramBlockPayload): number {
  const raw = payload.frameHeight;
  if (typeof raw === 'number' && raw > 0) {
    return raw;
  }
  if (payload.canvas !== null) {
    return payload.canvas.height;
  }
  return Math.round(diagramFrameWidthPx(payload) * 0.55);
}

export function defaultDiagramSource(): string {
  return DEFAULT_DIAGRAM_SOURCE;
}

export function newShapeDiagramPayload(): DiagramBlockPayload {
  return {
    source: SHAPE_DIAGRAM_SOURCE,
    canvas: emptyDiagramCanvas(),
    grid: { ...DEFAULT_DIAGRAM_GRID },
  };
}

export function diagramPayloadFromBlock(block: JsonObject): DiagramBlockPayload {
  const canvas = parseDiagramCanvas(block.canvas);
  const raw = typeof block.source === 'string' ? block.source.trim() : '';
  const align = structuredAlignFromRecord(block);
  const indents = structuredIndentsFromRecord(block);
  const frameWidth = typeof block.frameWidth === 'number' ? block.frameWidth : undefined;
  const frameHeight = typeof block.frameHeight === 'number' ? block.frameHeight : undefined;
  const base: DiagramBlockPayload = canvas !== null
    ? { source: raw.length > 0 ? raw : SHAPE_DIAGRAM_SOURCE, canvas }
    : { source: raw.length > 0 ? raw : defaultDiagramSource(), canvas: null };
  if (frameWidth !== undefined && frameWidth > 0) {
    base.frameWidth = frameWidth;
  }
  if (frameHeight !== undefined && frameHeight > 0) {
    base.frameHeight = frameHeight;
  }
  if (align !== undefined) {
    base.align = align;
  }
  if (indents !== undefined) {
    base.indents = indents;
  }
  base.grid = parseDiagramGrid(block);
  return base;
}

export function parseDiagramPayload(attrs: Record<string, unknown>): DiagramBlockPayload | null {
  const payload = parsePayload(attrs.payload);
  if (payload === null) {
    return { source: defaultDiagramSource(), canvas: null };
  }
  return diagramPayloadFromBlock(payload);
}

export function diagramPayloadJson(payload: DiagramBlockPayload): JsonObject {
  const json: JsonObject = { source: payload.source };
  if (payload.canvas !== null) {
    json.canvas = diagramCanvasToJson(payload.canvas);
  }
  if (payload.frameWidth !== undefined && payload.frameWidth > 0) {
    json.frameWidth = payload.frameWidth;
  }
  if (payload.frameHeight !== undefined && payload.frameHeight > 0) {
    json.frameHeight = payload.frameHeight;
  }
  if (payload.grid !== undefined) {
    json.grid = {
      size: payload.grid.size,
      visible: payload.grid.visible,
      snap: payload.grid.snap,
    };
  }
  mergeStructuredAlign(json, payload.align);
  mergeStructuredIndents(json, payload.indents);
  return json;
}

export function diagramPayloadString(block: JsonObject): string {
  return JSON.stringify(diagramPayloadJson(diagramPayloadFromBlock(block)));
}

function indentsEqual(left: Indents | undefined, right: Indents | undefined): boolean {
  if (left === undefined && right === undefined) {
    return true;
  }
  if (left === undefined || right === undefined) {
    return false;
  }
  return left.left === right.left
    && left.first === right.first
    && left.hanging === right.hanging
    && (left.right ?? 0) === (right.right ?? 0);
}

export function diagramPayloadEqual(left: DiagramBlockPayload, right: DiagramBlockPayload): boolean {
  return left.source === right.source
    && diagramCanvasesEqual(left.canvas, right.canvas)
    && (left.align ?? 'left') === (right.align ?? 'left')
    && indentsEqual(left.indents, right.indents);
}

export function isShapeDiagram(payload: DiagramBlockPayload | null): boolean {
  return payload?.canvas != null;
}
