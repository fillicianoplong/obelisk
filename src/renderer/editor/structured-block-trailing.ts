import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection, TextSelection, type Transaction } from 'prosemirror-state';
import type { JsonObject } from '../../shared/ipc/types.js';
import { caretInsideBlock, insertTextBlock } from './block-commands.js';
import { blockPosAtIndex } from './block-handle-plugin.js';
import { isComplexBlockGapCaret } from './block-gap-caret.js';

/** Blocks that still need an empty paragraph after them (not the complex gap-caret set). */
export const STRUCTURED_TRAILING_PARAGRAPH_TYPES = new Set(['divider', 'pageBreak']);

export function blockTypeNeedsTrailingParagraph(blockType: string): boolean {
  return STRUCTURED_TRAILING_PARAGRAPH_TYPES.has(blockType);
}

/** An empty text block after a page break is only needed at document end. */
export function pageBreakNeedsTrailingParagraph(doc: ProseNode, insertAfterBlockIndex: number): boolean {
  return insertAfterBlockIndex >= doc.childCount - 1;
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

/** Select a complex block by node selection (no gap caret blink). */
export function selectInsertedComplexBlock(tr: Transaction, blockIndex: number): Transaction {
  const node = tr.doc.child(blockIndex);
  if (!isComplexBlockGapCaret(node)) {
    return tr;
  }
  const pos = blockPosAtIndex(tr.doc, blockIndex);
  return tr.setSelection(NodeSelection.create(tr.doc, pos));
}

/** After inserting or replacing with a structured block at `insertPos`, land the gap caret or trailing paragraph. */
export function finishStructuredBlockInsert(
  tr: Transaction,
  insertPos: number,
  mint: () => string,
): Transaction {
  const blockIndex = structuredBlockIndexAtInsertPos(tr, insertPos);
  const node = tr.doc.child(blockIndex);
  if (node.type.name === 'code_block') {
    const pos = blockPosAtIndex(tr.doc, blockIndex);
    return tr.setSelection(TextSelection.create(tr.doc, Math.min(pos + 1, pos + node.nodeSize - 1))).scrollIntoView();
  }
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
    return selectInsertedComplexBlock(tr, blockIndex).scrollIntoView();
  }
  return tr.scrollIntoView();
}
