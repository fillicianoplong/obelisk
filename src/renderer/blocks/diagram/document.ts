import { DEFAULT_DIAGRAM_SOURCE } from '../../../shared/diagram/default-source.js';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { parsePayload } from '../structured/payload.js';

export interface DiagramBlockPayload {
  source: string;
}

export function defaultDiagramSource(): string {
  return DEFAULT_DIAGRAM_SOURCE;
}

export function diagramPayloadFromBlock(block: JsonObject): DiagramBlockPayload {
  return {
    source: typeof block.source === 'string' ? block.source : defaultDiagramSource(),
  };
}

export function parseDiagramPayload(attrs: Record<string, unknown>): DiagramBlockPayload | null {
  const payload = parsePayload(attrs.payload);
  if (payload === null) {
    return { source: defaultDiagramSource() };
  }
  if (typeof payload.source !== 'string') {
    return { source: defaultDiagramSource() };
  }
  return { source: payload.source };
}

export function diagramPayloadString(block: JsonObject): string {
  return JSON.stringify(diagramPayloadFromBlock(block));
}