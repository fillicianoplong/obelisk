import type { Node as ProseNode, ResolvedPos } from 'prosemirror-model';
import type { Command, EditorState, Selection, Transaction } from 'prosemirror-state';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { resetPageFocusToPointer } from '../shell/page-focus.js';
import { caretInsideBlock, insertTextBlock } from './block-commands.js';
import { blockIndexAtPos, blockPosAtIndex } from './block-handle-plugin.js';
import { newBlockId } from './block-id.js';
import { insertParagraphAfterGapBlock, isComplexBlockGapCaret, setBlockGapCaretAfter } from './block-gap-caret.js';

/** Structured blocks the caret must skip when moving vertically or clicking below. */
export const CARET_EXIT_BLOCK_TYPES = new Set([
  'table',
  'drawing',
  'diagram',
  'image',
  'signature',
  'canvas',
  'columns',
  'formula',
]);

const GAP_CLICK_BLOCK_TYPES = new Set([
  'ordered_list',
  'bullet_list',
  'checklist',
  'horizontal_rule',
  'page_break',
]);

/** Clicks on the lower half land beside the block, not inside the first list item. */
export function isGapCaretBlock(node: ProseNode): boolean {
  if (GAP_CLICK_BLOCK_TYPES.has(node.type.name)) {
    return true;
  }
  return isCaretExitBlock(node);
}

export function pointerPosInListItem(doc: ProseNode, blockIndex: number, pos: number): boolean {
  const node = doc.child(blockIndex);
  if (node.type.name !== 'ordered_list' && node.type.name !== 'bullet_list' && node.type.name !== 'checklist') {
    return false;
  }
  const blockPos = blockPosAtIndex(doc, blockIndex);
  if (pos <= blockPos || pos >= blockPos + node.nodeSize) {
    return false;
  }
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const name = $pos.node(depth).type.name;
    if (name === 'list_item' || name === 'checklist_item') {
      return true;
    }
  }
  return false;
}

/** Blocks the caret must skip when moving vertically or leaving a nested editor. */
export function isCaretExitBlock(node: ProseNode): boolean {
  if (node.type.name === 'horizontal_rule' || node.type.name === 'page_break') {
    return true;
  }
  return node.type.name === 'structured_block'
    && CARET_EXIT_BLOCK_TYPES.has(String(node.attrs.blockType ?? ''));
}

function textCaretInBlock(doc: ProseNode, blockIndex: number, offset: number): TextSelection {
  return caretInsideBlock(doc, blockIndex, offset);
}

/** Nearest text block at or after `blockIndex` (skipping exit blocks only when scanning forward). */
export function nextTextBlockIndex(doc: ProseNode, blockIndex: number): number | null {
  for (let index = blockIndex + 1; index < doc.childCount; index += 1) {
    if (doc.child(index).isTextblock) {
      return index;
    }
    if (!isGapCaretBlock(doc.child(index))) {
      return null;
    }
  }
  return null;
}

export function previousTextBlockIndex(doc: ProseNode, blockIndex: number): number | null {
  for (let index = blockIndex - 1; index >= 0; index -= 1) {
    if (doc.child(index).isTextblock) {
      return index;
    }
    if (!isGapCaretBlock(doc.child(index))) {
      return null;
    }
  }
  return null;
}

export function textCaretBesideExitBlock(
  doc: ProseNode,
  blockIndex: number,
  side: 'before' | 'after',
): number | null {
  if (!isGapCaretBlock(doc.child(blockIndex))) {
    return null;
  }
  if (side === 'before') {
    const prev = previousTextBlockIndex(doc, blockIndex);
    if (prev === null) {
      return null;
    }
    const node = doc.child(prev);
    return blockPosAtIndex(doc, prev) + 1 + node.content.size;
  }
  const next = nextTextBlockIndex(doc, blockIndex);
  if (next !== null) {
    return blockPosAtIndex(doc, next) + 1;
  }
  return null;
}

function landInTextBlock(
  state: EditorState,
  blockIndex: number,
  offset: number,
): Transaction {
  return state.tr.setSelection(textCaretInBlock(state.doc, blockIndex, offset)).scrollIntoView();
}

function insertParagraphAfterExit(
  state: EditorState,
  exitIndex: number,
): Transaction {
  const tr = insertTextBlock(state.tr, 'paragraph', newBlockId, { after: exitIndex });
  const blockIndex = exitIndex + 1;
  return tr.setSelection(textCaretInBlock(tr.doc, blockIndex, 0)).scrollIntoView();
}

export function landCaretBesideExitBlockCommand(
  exitIndex: number,
  side: 'before' | 'after',
): Command {
  return (state, dispatch) => {
    const node = state.doc.child(exitIndex);
  if (!isGapCaretBlock(node)) {
    return false;
  }
  if (side === 'before') {
      const prevIndex = exitIndex - 1;
      if (prevIndex >= 0 && isComplexBlockGapCaret(state.doc.child(prevIndex))) {
        if (dispatch) {
          dispatch(setBlockGapCaretAfter(state.tr, prevIndex).scrollIntoView());
        }
        return true;
      }
      const prev = previousTextBlockIndex(state.doc, exitIndex);
      if (prev === null) {
        return false;
      }
      const text = state.doc.child(prev);
      dispatch?.(landInTextBlock(state, prev, text.content.size));
      return true;
    }
    const nextIndex = exitIndex + 1;
    if (nextIndex < state.doc.childCount) {
      const nextNode = state.doc.child(nextIndex);
      if (isComplexBlockGapCaret(nextNode)) {
        if (dispatch) {
          dispatch(setBlockGapCaretAfter(state.tr, nextIndex).scrollIntoView());
        }
        return true;
      }
    }
    const next = nextTextBlockIndex(state.doc, exitIndex);
    if (next !== null) {
      dispatch?.(landInTextBlock(state, next, 0));
      return true;
    }
    if (isComplexBlockGapCaret(node)) {
      if (dispatch) {
        dispatch(setBlockGapCaretAfter(state.tr, exitIndex).scrollIntoView());
      }
      return true;
    }
    if (dispatch) {
      dispatch(insertParagraphAfterExit(state, exitIndex));
    }
    return true;
  };
}

function listGapExitIndex($head: ResolvedPos, doc: ProseNode, forward: boolean): number | null {
  if (!$head.parent.isTextblock) {
    return null;
  }
  if (forward) {
    if ($head.parentOffset < $head.parent.content.size) {
      return null;
    }
  } else if ($head.parentOffset > 0) {
    return null;
  }
  for (let depth = $head.depth; depth > 0; depth -= 1) {
    const node = $head.node(depth);
    if (!GAP_CLICK_BLOCK_TYPES.has(node.type.name)) {
      continue;
    }
    const childIndex = $head.index(depth);
    if (forward && childIndex < node.childCount - 1) {
      return null;
    }
    if (!forward && childIndex > 0) {
      return null;
    }
    const blockIndex = $head.index(0);
    if (blockIndex < 0 || blockIndex >= doc.childCount) {
      return null;
    }
    if (doc.child(blockIndex) === node || isGapCaretBlock(doc.child(blockIndex))) {
      return blockIndex;
    }
  }
  return null;
}

function movePastExitVertically(direction: 1 | -1): Command {
  return (state, dispatch) => {
    const { doc, selection } = state;
    if (selection instanceof NodeSelection && selection.$anchor.depth === 0) {
      const index = selection.$anchor.index(0);
      if (!isGapCaretBlock(doc.child(index))) {
        return false;
      }
      return landCaretBesideExitBlockCommand(index, direction > 0 ? 'after' : 'before')(state, dispatch);
    }
    if (!(selection instanceof TextSelection) || !selection.empty) {
      return false;
    }
    const $head = selection.$head;
    const exitFromList = listGapExitIndex($head, doc, direction > 0);
    if (exitFromList !== null) {
      return landCaretBesideExitBlockCommand(exitFromList, direction > 0 ? 'after' : 'before')(state, dispatch);
    }
    const index = $head.index(0);
    const node = doc.child(index);
    if (!node.isTextblock) {
      return false;
    }
    if (direction > 0) {
      if ($head.parentOffset < node.content.size) {
        return false;
      }
      const next = index + 1;
      if (next >= doc.childCount || !isGapCaretBlock(doc.child(next))) {
        return false;
      }
      return landCaretBesideExitBlockCommand(next, 'after')(state, dispatch);
    }
    if ($head.parentOffset > 0) {
      return false;
    }
    const prev = index - 1;
    if (prev < 0 || !isGapCaretBlock(doc.child(prev))) {
      return false;
    }
    return landCaretBesideExitBlockCommand(prev, 'before')(state, dispatch);
  };
}

function movePastExitHorizontally(direction: 1 | -1): Command {
  return (state, dispatch) => {
    const { doc, selection } = state;
    if (!(selection instanceof TextSelection) || !selection.empty) {
      return false;
    }
    const $head = selection.$head;
    const index = $head.index(0);
    const node = doc.child(index);
    if (!node.isTextblock) {
      return false;
    }
    if (direction > 0) {
      if ($head.parentOffset < node.content.size) {
        return false;
      }
      const next = index + 1;
      if (next >= doc.childCount || !isGapCaretBlock(doc.child(next))) {
        return false;
      }
      return landCaretBesideExitBlockCommand(next, 'after')(state, dispatch);
    }
    if ($head.parentOffset > 0) {
      return false;
    }
    const prev = index - 1;
    if (prev < 0 || !isGapCaretBlock(doc.child(prev))) {
      return false;
    }
    return landCaretBesideExitBlockCommand(prev, 'before')(state, dispatch);
  };
}

function nestedColumnFieldIsActive(view?: EditorView): boolean {
  if (view === undefined) {
    return false;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (!(active instanceof HTMLElement)) {
    return false;
  }
  const field = active.closest('[data-nested-editable]');
  return field !== null && view.dom.contains(field);
}

function enterAfterSelectedBlock(): Command {
  return (state, dispatch, view) => {
    if (nestedColumnFieldIsActive(view)) {
      return false;
    }
    const domSel = view?.dom.ownerDocument.getSelection() ?? null;
    if (domSel === null) {
      // Fall through to ProseMirror selection checks.
    } else if (domSel.rangeCount > 0 && !domSel.isCollapsed) {
      return false;
    } else if (domSel.rangeCount > 0 && view !== undefined) {
      const range = domSel.getRangeAt(0);
      const textHost = range.startContainer instanceof Text
        ? range.startContainer.parentElement
        : range.startContainer instanceof Element
          ? range.startContainer
          : null;
      if (textHost instanceof HTMLElement) {
        const block = textHost.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, td');
        if (block !== null && view.dom.contains(block)) {
          const found = view.posAtDOM(block, 0);
          if (typeof found === 'number') {
            const clickedIndex = view.state.doc.resolve(found).index(0);
            if (
              state.selection instanceof NodeSelection
              && state.selection.$anchor.index(0) !== clickedIndex
            ) {
              return false;
            }
          }
        }
      }
    }
    if (!(state.selection instanceof NodeSelection) || state.selection.$anchor.depth !== 0) {
      return false;
    }
    const index = state.selection.$anchor.index(0);
    const node = state.doc.child(index);
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'columns') {
      if (dispatch) {
        dispatch(insertParagraphAfterGapBlock(state, index));
        if (view !== undefined) {
          resetPageFocusToPointer(view.dom);
          view.focus();
        }
      }
      return true;
    }
    if (isComplexBlockGapCaret(node)) {
      if (dispatch) {
        dispatch(insertParagraphAfterGapBlock(state, index));
        if (view !== undefined) {
          resetPageFocusToPointer(view.dom);
          view.focus();
        }
      }
      return true;
    }
    const eligible = isGapCaretBlock(node) || isCaretExitBlock(node);
    if (!eligible) {
      return false;
    }
    if (dispatch) {
      dispatch(insertParagraphAfterExit(state, index));
      if (view !== undefined) {
        resetPageFocusToPointer(view.dom);
        view.focus();
      }
    }
    return true;
  };
}

export function enterAfterSelectedBlockCommand(): Command {
  return enterAfterSelectedBlock();
}

export function structuredBlockCaretKeymap(): Record<string, Command> {
  return {
    ArrowDown: movePastExitVertically(1),
    ArrowUp: movePastExitVertically(-1),
    ArrowRight: movePastExitHorizontally(1),
    ArrowLeft: movePastExitHorizontally(-1),
  };
}

export function landCaretAfterExitBlock(view: EditorView, exitIndex: number): void {
  const { state } = view;
  if (exitIndex < 0 || exitIndex >= state.doc.childCount) {
    return;
  }
  if (!isCaretExitBlock(state.doc.child(exitIndex))) {
    return;
  }
  const cmd = landCaretBesideExitBlockCommand(exitIndex, 'after');
  cmd(state, (tr) => {
    view.dispatch(tr);
    view.focus();
  });
}

export function resolveExitBlockClick(
  state: EditorState,
  pos: number,
  clientY: number,
  view: EditorView,
): boolean {
  const index = blockIndexAtPos(state.doc, pos);
  const node = state.doc.child(index);
  if (!isGapCaretBlock(node)) {
    return false;
  }
  if (pointerPosInListItem(state.doc, index, pos)) {
    return false;
  }
  const blockEl = view.nodeDOM(blockPosAtIndex(state.doc, index));
  let side: 'before' | 'after' = 'after';
  if (blockEl instanceof HTMLElement) {
    const rect = blockEl.getBoundingClientRect();
    const mid = rect.top + rect.height / 2;
    side = clientY <= mid ? 'before' : 'after';
  }
  const cmd = landCaretBesideExitBlockCommand(index, side);
  return cmd(state, (tr) => {
    view.dispatch(tr.setMeta('pointer', true));
    view.focus();
  });
}

export function isSpuriousBlockEdgeDomSelection(
  stored: Selection,
  live: TextSelection,
): boolean {
  if (!(stored instanceof TextSelection) || !stored.empty || !live.empty) {
    return false;
  }
  const $stored = stored.$head;
  const $live = live.$head;
  if ($stored.parent !== $live.parent) {
    return false;
  }
  const size = $stored.parent.content.size;
  if ($stored.parentOffset === 0 && $live.parentOffset === size) {
    return true;
  }
  return $stored.parentOffset === size && $live.parentOffset === 0;
}
