import type { DocumentMessage, JsonObject } from '../ipc/types.js';
import { plainTextFromBlock } from './wrap.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Plain text of every paragraph block in document order (for export completeness tests). */
export function paragraphPlainTextsFromDocument(document: DocumentMessage): string[] {
  const texts: string[] = [];
  for (const raw of document.blocks) {
    if (!isRecord(raw)) {
      continue;
    }
    if (raw.type !== 'paragraph') {
      continue;
    }
    const text = plainTextFromBlock(raw);
    if (text.length > 0) {
      texts.push(text);
    }
  }
  return texts;
}