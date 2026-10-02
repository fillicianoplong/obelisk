import type { Transaction } from 'prosemirror-state';
import type { JsonObject } from '../../shared/ipc/types.js';
import { caretInsideBlock, insertTextBlock } from './block-commands.js';

export const STRUCTURED_CARET_EXIT_TYPES = new Set([
  'table',
  'drawing',
  'diagram',
  'image',
  'signature',
  'columns',
  'formula',
]);

export function blockTypeNeedsTrailingParagraph(blockType: string): boolean {
  return STRUCTURED_CARET_EXIT_TYPES.has(blockType);
}

export function blockTypeNeedsTrailingParagraphFromJson(block: JsonObject): boolean {
  return typeof block.type === 'string' && blockTypeNeedsTrailingParagraph(block.type);
}

/** Empty paragraph after a structured block, with the caret at its start. */
export function withTrailingParagraphAfterStructured(
  tr: Transaction,
  structuredBlockIndex: number,
  mint: () => string,
): Transaction {
  const next = insertTextBlock(tr, 'paragraph', mint, { after: structuredBlockIndex });
  return next.setSelection(caretInsideBlock(next.doc, structuredBlockIndex + 1, 0));
}

/** After inserting or replacing with a structured block at `insertPos`, land the caret in a new paragraph. */
export function finishStructuredBlockInsert(
  tr: Transaction,
  insertPos: number,
  mint: () => string,
): Transaction {
  const blockIndex = tr.doc.resolve(Math.min(insertPos, tr.doc.content.size)).index(0);
  return withTrailingParagraphAfterStructured(tr, blockIndex, mint);
}