import type { Node as ProseNode } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import type { JsonObject } from '../../shared/ipc/types.js';
import { caretInsideBlock, insertTextBlock } from './block-commands.js';
import { isComplexBlockGapCaret, setBlockGapCaretAfter } from './block-gap-caret.js';

/** Blocks that still need an empty paragraph after them (not the complex gap-caret set). */
export const STRUCTURED_TRAILING_PARAGRAPH_TYPES = new Set(['divider', 'pageBreak']);

export function blockTypeNeedsTrailingParagraph(blockType: string): boolean {
  return STRUCTURED_TRAILING_PARAGRAPH_TYPES.has(blockType);
}

/** An empty text block after a page break is only needed when there is no block to continue on. */
export function pageBreakNeedsTrailingParagraph(doc: ProseNode, breakIndex: number): boolean {
  const nextIndex = breakIndex + 1;
  if (nextIndex >= doc.childCount) {
    return true;
  }
  const next = doc.child(nextIndex);
  return next.isTextblock && next.content.size === 0;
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

function structuredBlockIndexAtInsertPos(tr: Transaction, insertPos: number): number {
  return tr.doc.resolve(Math.min(insertPos, tr.doc.content.size)).index(0);
}

/** After inserting or replacing with a structured block at `insertPos`, land the gap caret or trailing paragraph. */
export function finishStructuredBlockInsert(
  tr: Transaction,
  insertPos: number,
  mint: () => string,
): Transaction {
  const blockIndex = structuredBlockIndexAtInsertPos(tr, insertPos);
  const node = tr.doc.child(blockIndex);
  const blockType = node.type.name === 'structured_block'
    ? String(node.attrs.blockType ?? '')
    : node.type.name;
  if (blockTypeNeedsTrailingParagraph(blockType)) {
    const needsTrailing = blockType === 'page_break' || blockType === 'pageBreak'
      ? pageBreakNeedsTrailingParagraph(tr.doc, blockIndex)
      : true;
    if (needsTrailing) {
      return withTrailingParagraphAfterStructured(tr, blockIndex, mint);
    }
    return tr.scrollIntoView();
  }
  if (isComplexBlockGapCaret(node)) {
    return setBlockGapCaretAfter(tr, blockIndex).scrollIntoView();
  }
  return tr.scrollIntoView();
}