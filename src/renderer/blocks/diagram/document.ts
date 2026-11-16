import { DEFAULT_DIAGRAM_SOURCE } from '../../../shared/diagram/default-source.js';
import {
  diagramCanvasToJson,
  diagramCanvasesEqual,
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

export interface DiagramBlockPayload {
  source: string;
  canvas: DiagramCanvas | null;
  align?: 'left' | 'center' | 'right';
  indents?: Indents;
}

export function defaultDiagramSource(): string {
  return DEFAULT_DIAGRAM_SOURCE;
}

export function newShapeDiagramPayload(): DiagramBlockPayload {
  return { source: SHAPE_DIAGRAM_SOURCE, canvas: emptyDiagramCanvas() };
}

export function diagramPayloadFromBlock(block: JsonObject): DiagramBlockPayload {
  const canvas = parseDiagramCanvas(block.canvas);
  const raw = typeof block.source === 'string' ? block.source.trim() : '';
  const align = structuredAlignFromRecord(block);
  const indents = structuredIndentsFromRecord(block);
  const base: DiagramBlockPayload = canvas !== null
    ? { source: raw.length > 0 ? raw : SHAPE_DIAGRAM_SOURCE, canvas }
    : { source: raw.length > 0 ? raw : defaultDiagramSource(), canvas: null };
  if (align !== undefined) {
    base.align = align;
  }
  if (indents !== undefined) {
    base.indents = indents;
  }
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
