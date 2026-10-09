import { DEFAULT_DIAGRAM_SOURCE } from '../../../shared/diagram/default-source.js';
import {
  diagramCanvasToJson,
  diagramCanvasesEqual,
  emptyDiagramCanvas,
  parseDiagramCanvas,
  SHAPE_DIAGRAM_SOURCE,
  type DiagramCanvas,
} from '../../../shared/diagram/shape-model.js';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { parsePayload } from '../structured/payload.js';

export interface DiagramBlockPayload {
  source: string;
  canvas: DiagramCanvas | null;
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
  if (canvas !== null) {
    return { source: raw.length > 0 ? raw : SHAPE_DIAGRAM_SOURCE, canvas };
  }
  return { source: raw.length > 0 ? raw : defaultDiagramSource(), canvas: null };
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
  return json;
}

export function diagramPayloadString(block: JsonObject): string {
  return JSON.stringify(diagramPayloadJson(diagramPayloadFromBlock(block)));
}

export function diagramPayloadEqual(left: DiagramBlockPayload, right: DiagramBlockPayload): boolean {
  return left.source === right.source && diagramCanvasesEqual(left.canvas, right.canvas);
}

export function isShapeDiagram(payload: DiagramBlockPayload | null): boolean {
  return payload?.canvas != null;
}
