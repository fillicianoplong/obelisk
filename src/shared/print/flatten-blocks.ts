import type { DocumentMessage, JsonObject } from '../ipc/types.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Top-level blocks for print/export, with column nests expanded in document order. */
export function flattenBlocksForPrint(document: DocumentMessage): JsonObject[] {
  const out: JsonObject[] = [];
  for (const raw of document.blocks) {
    if (!isRecord(raw)) {
      continue;
    }
    if (raw.type === 'columns' && Array.isArray(raw.columns)) {
      for (const column of raw.columns) {
        if (!isRecord(column) || !Array.isArray(column.blocks)) {
          continue;
        }
        for (const nested of column.blocks) {
          if (isRecord(nested)) {
            out.push(nested);
          }
        }
      }
      continue;
    }
    out.push(raw);
  }
  return out;
}

export function printBlockAt(document: DocumentMessage, blockIndex: number): JsonObject | undefined {
  return flattenBlocksForPrint(document)[blockIndex];
}