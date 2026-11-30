import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
import { setTableSelection } from '../blocks/table/selection.js';
import { blockPosAtIndex } from './block-handle-plugin.js';
import { resetPageFocusToPointer } from '../shell/page-focus.js';
import { caretInsideBlock, insertTextBlock } from './block-commands.js';
import { newBlockId } from './block-id.js';
import { isCaretExitBlock, landCaretBesideExitBlockCommand } from './structured-block-caret.js';
import {
  blockGapCaretPluginKey,
  type BlockGapCaretSide,
  type BlockGapCaretState,
} from './block-gap-caret-key.js';

export type { BlockGapCaretSide, BlockGapCaretState };
export { blockGapCaretPluginKey };

/** Structured / code blocks that land a gap caret after insert instead of a trailing paragraph. */
export function isComplexBlockGapCaret(node: ProseNode): boolean {
  if (node.type.name === 'page_break' || node.type.name === 'horizontal_rule') {
    return false;
  }
  if (node.type.name === 'code_block') {
    return true;
  }
  return isCaretExitBlock(node);
}

export function blockGapCaretState(state: EditorState): BlockGapCaretState {
  return blockGapCaretPluginKey.getState(state) ?? null;
}

export function blockGapCaretTargetsBlock(state: EditorState, blockIndex?: number): boolean {
  const gap = blockGapCaretState(state);
  if (gap === null) {
    return false;
  }
  if (blockIndex === undefined) {
    return true;
  }
  return gap.blockIndex === blockIndex;
}

export { blockGapCaretAfterBlock } from './block-gap-caret-key.js';

export function clearBlockGapCaret(tr: Transaction): Transaction {
  return tr.setMeta(blockGapCaretPluginKey, null);
}

export function setBlockGapCaret(
  tr: Transaction,
  blockIndex: number,
  side: BlockGapCaretSide,
): Transaction {
  const node = tr.doc.child(blockIndex);
  if (!isComplexBlockGapCaret(node)) {
    return tr;
  }
  const pos = blockPosAtIndex(tr.doc, blockIndex);
  let next = clearBlockGapCaret(tr);
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'table') {
    next = setTableSelection(next, null);
  }
  return next
    .setSelection(NodeSelection.create(next.doc, pos))
    .setMeta(blockGapCaretPluginKey, { blockIndex, side })
    .setMeta('gapCaretAfter', side === 'after');
}

export function setBlockGapCaretAfter(tr: Transaction, blockIndex: number): Transaction {
  return setBlockGapCaret(tr, blockIndex, 'after');
}

export function insertParagraphAfterGapBlock(state: EditorState, blockIndex: number): Transaction {
  const tr = insertTextBlock(state.tr, 'paragraph', newBlockId, { after: blockIndex });
  const nextIndex = blockIndex + 1;
  return clearBlockGapCaret(tr)
    .setSelection(caretInsideBlock(tr.doc, nextIndex, 0))
    .scrollIntoView();
}

export function moveBlockGapCaretVerticallyCommand(direction: 1 | -1): import('prosemirror-state').Command {
  return (state, dispatch) => {
    const gap = blockGapCaretState(state);
    if (gap === null) {
      return false;
    }
    const target = gap.blockIndex + direction;
    if (target < 0 || target >= state.doc.childCount) {
      return landCaretBesideExitBlockCommand(gap.blockIndex, direction > 0 ? 'after' : 'before')(state, dispatch);
    }
    const node = state.doc.child(target);
    if (isComplexBlockGapCaret(node)) {
      if (dispatch) {
        dispatch(setBlockGapCaretAfter(state.tr, target).scrollIntoView());
      }
      return true;
    }
    return landCaretBesideExitBlockCommand(gap.blockIndex, direction > 0 ? 'after' : 'before')(state, dispatch);
  };
}

export function enterFromBlockGapCaretCommand(): import('prosemirror-state').Command {
  return (state, dispatch, view) => {
    const gap = blockGapCaretState(state);
    if (gap === null || gap.side !== 'after') {
      return false;
    }
    if (dispatch) {
      dispatch(insertParagraphAfterGapBlock(state, gap.blockIndex));
      if (view?.dom instanceof HTMLElement) {
        resetPageFocusToPointer(view.dom);
      }
    }
    return true;
  };
}