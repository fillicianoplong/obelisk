import type { Transaction } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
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
  'divider',
  'pageBreak',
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

/** Put the caret in a plain paragraph immediately after `blockIndex`, adding one when the next block is not already a paragraph. */
export function withPlainParagraphAfter(
  tr: Transaction,
  blockIndex: number,
  mint: () => string,
): Transaction {
  const nextIndex = blockIndex + 1;
  const next = nextIndex < tr.doc.childCount ? tr.doc.child(nextIndex) : null;
  if (next !== null && next.type.name === 'paragraph') {
    return tr.setSelection(caretInsideBlock(tr.doc, nextIndex, 0)).scrollIntoView();
  }
  const withParagraph = insertTextBlock(tr, 'paragraph', mint, { after: blockIndex });
  return withParagraph.setSelection(caretInsideBlock(withParagraph.doc, blockIndex + 1, 0)).scrollIntoView();
}

function structuredBlockIndexAtInsertPos(tr: Transaction, insertPos: number): number {
  return tr.doc.resolve(Math.min(insertPos, tr.doc.content.size)).index(0);
}

function structuredBlockStartPos(tr: Transaction, blockIndex: number): number {
  let pos = 0;
  for (let index = 0; index < blockIndex; index += 1) {
    pos += tr.doc.child(index).nodeSize;
  }
  return pos;
}

/** After inserting or replacing with a structured block at `insertPos`, land the caret in a new paragraph. */
export function finishStructuredBlockInsert(
  tr: Transaction,
  insertPos: number,
  mint: () => string,
): Transaction {
  const blockIndex = structuredBlockIndexAtInsertPos(tr, insertPos);
  return withTrailingParagraphAfterStructured(tr, blockIndex, mint);
}

/** After inserting a structured block, keep a trailing paragraph but select the structured block. */
export function finishStructuredBlockInsertWithNodeSelection(
  tr: Transaction,
  insertPos: number,
  mint: () => string,
): Transaction {
  const blockIndex = structuredBlockIndexAtInsertPos(tr, insertPos);
  const nodePos = structuredBlockStartPos(tr, blockIndex);
  const withParagraph = insertTextBlock(tr, 'paragraph', mint, { after: blockIndex });
  return withParagraph.setSelection(NodeSelection.create(withParagraph.doc, nodePos)).scrollIntoView();
}