import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { Node as ProseNode } from 'prosemirror-model';
import { newBlockId } from './block-id.js';
import {
  blockHandlePluginKey,
  blockIndexSpan,
  blockIndicesAreContiguous,
  blockPosAtIndex,
  caretBlockIndex,
  clearContextMenuBlockIndices,
  contextMenuBlockIndicesFor,
  emptyBlockHandleState,
  selectedBlockIndices,
  selectedBlockRange,
} from './block-handle-plugin.js';
import type { EditorView } from 'prosemirror-view';
import type { BlockHandleState } from './block-handle-plugin.js';

export function activeBlockIndices(state: EditorState): number[] {
  const indices = selectedBlockIndices(state);
  if (indices.length > 0) {
    return indices;
  }
  const { selection } = state;
  if (selection instanceof NodeSelection && selection.$anchor.depth === 0) {
    const index = selection.$anchor.index(0);
    if (index >= 0 && index < state.doc.childCount) {
      return [index];
    }
  }
  const index = caretBlockIndex(state);
  return [index];
}

export function activeBlockRange(state: EditorState): { from: number; to: number } {
  const indices = activeBlockIndices(state);
  const span = blockIndexSpan(indices);
  if (span === null) {
    const index = caretBlockIndex(state);
    return { from: index, to: index };
  }
  return span;
}

function blockNodesAtIndices(doc: ProseNode, indices: readonly number[]): ProseNode[] {
  return indices.map((index) => doc.child(index));
}

export function deleteBlockRange(tr: Transaction, from: number, to: number): Transaction {
  const start = blockPosAtIndex(tr.doc, from);
  const end = blockPosAtIndex(tr.doc, to) + tr.doc.child(to).nodeSize;
  return tr.delete(start, end);
}

export function deleteBlocksAtIndices(tr: Transaction, indices: readonly number[]): Transaction {
  let next = tr;
  const sorted = [...indices].sort((left, right) => right - left);
  for (const index of sorted) {
    next = deleteBlockRange(next, index, index);
  }
  return next;
}

function swapAdjacentBlocks(tr: Transaction, upperIndex: number): Transaction {
  const left = tr.doc.child(upperIndex);
  const right = tr.doc.child(upperIndex + 1);
  const start = blockPosAtIndex(tr.doc, upperIndex);
  const end = start + left.nodeSize + right.nodeSize;
  return tr.replaceWith(start, end, [right, left]);
}

export function moveBlocksAtIndicesUp(
  tr: Transaction,
  indices: readonly number[],
): { tr: Transaction; indices: number[] } | null {
  const selected = new Set(indices);
  const nextIndices = [...indices];
  const sorted = [...indices].sort((left, right) => left - right);
  let next = tr;
  let changed = false;
  for (const index of sorted) {
    if (index > 0 && !selected.has(index - 1)) {
      next = swapAdjacentBlocks(next, index - 1);
      for (let offset = 0; offset < nextIndices.length; offset += 1) {
        if (nextIndices[offset] === index) {
          nextIndices[offset] = index - 1;
        }
      }
      selected.delete(index);
      selected.add(index - 1);
      changed = true;
    }
  }
  return changed ? { tr: next, indices: nextIndices.sort((left, right) => left - right) } : null;
}

export function moveBlocksAtIndicesDown(
  tr: Transaction,
  indices: readonly number[],
): { tr: Transaction; indices: number[] } | null {
  const selected = new Set(indices);
  const nextIndices = [...indices];
  const sorted = [...indices].sort((left, right) => right - left);
  let next = tr;
  let changed = false;
  for (const index of sorted) {
    if (index < next.doc.childCount - 1 && !selected.has(index + 1)) {
      next = swapAdjacentBlocks(next, index);
      for (let offset = 0; offset < nextIndices.length; offset += 1) {
        if (nextIndices[offset] === index) {
          nextIndices[offset] = index + 1;
        }
      }
      selected.delete(index);
      selected.add(index + 1);
      changed = true;
    }
  }
  return changed ? { tr: next, indices: nextIndices.sort((left, right) => left - right) } : null;
}

/** Insert blocks at document block index `insertIndex`. */
export function insertBlocksAtIndex(
  tr: Transaction,
  insertIndex: number,
  nodes: readonly ProseNode[],
): Transaction {
  const clamped = Math.max(0, Math.min(insertIndex, tr.doc.childCount));
  const pos = clamped >= tr.doc.childCount
    ? tr.doc.content.size
    : blockPosAtIndex(tr.doc, clamped);
  return tr.insert(pos, nodes);
}

/**
 * Move a contiguous block range to `dropIndex` (0..childCount).
 * Returns null when the range would not move.
 */
export function moveBlockRangeTo(
  tr: Transaction,
  from: number,
  to: number,
  dropIndex: number,
): Transaction | null {
  return moveBlocksAtIndicesTo(tr, contiguousIndices(from, to), dropIndex);
}

export function moveBlocksAtIndicesTo(
  tr: Transaction,
  indices: readonly number[],
  dropIndex: number,
): Transaction | null {
  const sorted = [...indices].sort((left, right) => left - right);
  if (sorted.length === 0) {
    return null;
  }
  const { doc } = tr;
  if (dropIndex < 0 || dropIndex > doc.childCount) {
    return null;
  }
  const from = sorted[0];
  const to = sorted[sorted.length - 1];
  if (blockIndicesAreContiguous(sorted)) {
    if (dropIndex >= from && dropIndex <= to + 1) {
      return null;
    }
  } else {
    if (sorted.some((index) => dropIndex > index && dropIndex <= index + 1)) {
      return null;
    }
  }
  const nodes = blockNodesAtIndices(doc, sorted);
  let next = deleteBlocksAtIndices(tr, sorted);
  let insertIndex = dropIndex;
  for (const index of sorted) {
    if (index < dropIndex) {
      insertIndex -= 1;
    }
  }
  insertIndex = Math.max(0, Math.min(insertIndex, next.doc.childCount));
  next = insertBlocksAtIndex(next, insertIndex, nodes);
  return next;
}

function contiguousIndices(from: number, to: number): number[] {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const indices: number[] = [];
  for (let index = start; index <= end; index += 1) {
    indices.push(index);
  }
  return indices;
}

export function moveBlocksUp(tr: Transaction, from: number, to: number): Transaction | null {
  if (from <= 0) {
    return null;
  }
  return moveBlockRangeTo(tr, from, to, from - 1);
}

export function moveBlocksDown(tr: Transaction, from: number, to: number): Transaction | null {
  if (to >= tr.doc.childCount - 1) {
    return null;
  }
  return moveBlockRangeTo(tr, from, to, to + 2);
}

export function selectionAfterMove(
  indices: readonly number[],
  dropIndex: number,
): number[] {
  const sorted = [...indices].sort((left, right) => left - right);
  const count = sorted.length;
  let insertIndex = dropIndex;
  for (const index of sorted) {
    if (index < dropIndex) {
      insertIndex -= 1;
    }
  }
  const start = Math.max(0, insertIndex);
  const moved: number[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    moved.push(start + offset);
  }
  return moved;
}

export function finishBlockRangeTransaction(
  tr: Transaction,
  from: number,
  to: number,
): Transaction {
  return finishBlockIndicesTransaction(tr, contiguousIndices(from, to));
}

export function finishBlockIndicesTransaction(
  tr: Transaction,
  indices: readonly number[],
): Transaction {
  const sorted = [...indices].sort((left, right) => left - right);
  if (sorted.length === 0) {
    return tr;
  }
  const span = blockIndexSpan(sorted);
  if (span === null) {
    return tr;
  }
  const nodePos = blockPosAtIndex(tr.doc, span.from);
  const handleState: BlockHandleState = {
    ...emptyBlockHandleState(),
    anchor: span.from,
    selected: sorted,
    from: span.from,
    to: span.to,
    drag: null,
  };
  return tr
    .setSelection(NodeSelection.create(tr.doc, nodePos))
    .setMeta('blockHandleKeep', true)
    .setMeta(blockHandlePluginKey, handleState);
}

export function duplicateBlocksInRange(
  tr: Transaction,
  from: number,
  to: number,
  mint: () => string,
): Transaction {
  return duplicateBlocksAtIndices(tr, contiguousIndices(from, to), mint);
}

export function duplicateBlocksAtIndices(
  tr: Transaction,
  indices: readonly number[],
  mint: () => string,
): Transaction {
  const sorted = [...indices].sort((left, right) => left - right);
  const nodes: ProseNode[] = [];
  for (const index of sorted) {
    const node = tr.doc.child(index);
    const json = node.toJSON() as { type: string; attrs?: Record<string, unknown> };
    json.attrs = { ...(json.attrs ?? {}), blockId: mint() };
    nodes.push(ProseNode.fromJSON(tr.doc.type.schema, json));
  }
  let pos = 0;
  const lastIndex = sorted[sorted.length - 1];
  for (let index = 0; index <= lastIndex; index += 1) {
    pos += tr.doc.child(index).nodeSize;
  }
  const next = tr.insert(pos, nodes);
  const copyIndices = nodes.map((_, offset) => lastIndex + 1 + offset);
  return finishBlockIndicesTransaction(next, copyIndices);
}

function runBlockMove(
  state: EditorState,
  direction: 'up' | 'down',
  dispatch: ((tr: Transaction) => void) | undefined,
): boolean {
  const indices = activeBlockIndices(state);
  const contiguous = selectedBlockRange(state);
  if (contiguous !== null) {
    const moved = direction === 'up'
      ? moveBlocksUp(state.tr, contiguous.from, contiguous.to)
      : moveBlocksDown(state.tr, contiguous.from, contiguous.to);
    if (moved === null) {
      return false;
    }
    if (dispatch === undefined) {
      return true;
    }
    const dropIndex = direction === 'up' ? contiguous.from - 1 : contiguous.to + 2;
    const nextIndices = selectionAfterMove(indices, dropIndex);
    dispatch(finishBlockIndicesTransaction(moved, nextIndices));
    return true;
  }
  const moved = direction === 'up'
    ? moveBlocksAtIndicesUp(state.tr, indices)
    : moveBlocksAtIndicesDown(state.tr, indices);
  if (moved === null) {
    return false;
  }
  if (dispatch === undefined) {
    return true;
  }
  dispatch(finishBlockIndicesTransaction(moved.tr, moved.indices));
  return true;
}

export function moveBlocksUpCommand(): Command {
  return (state, dispatch) => runBlockMove(state, 'up', dispatch);
}

export function moveBlocksDownCommand(): Command {
  return (state, dispatch) => runBlockMove(state, 'down', dispatch);
}

export function deleteSelectedBlocksCommand(): Command {
  return (state, dispatch, view?: EditorView) => {
    const atomSelection = state.selection instanceof NodeSelection && state.selection.$anchor.depth === 0
      ? state.selection.$anchor.index(0)
      : null;
    const atomNode = state.selection instanceof NodeSelection ? state.selection.node : null;
    const menuIndices = view !== undefined ? contextMenuBlockIndicesFor(view) : null;
    const indices = atomSelection !== null
      && atomNode !== null
      && (atomNode.type.name === 'page_break' || atomNode.type.name === 'horizontal_rule')
      ? [atomSelection]
      : menuIndices !== null && menuIndices.length > 0
        ? [...menuIndices]
        : activeBlockIndices(state);
    if (indices.some((index) => index < 0 || index >= state.doc.childCount)) {
      return false;
    }
    if (state.doc.childCount === 1 && indices.length === 1 && indices[0] === 0) {
      return false;
    }
    if (dispatch === undefined) {
      return true;
    }
    let tr = deleteBlocksAtIndices(state.tr, indices);
    if (tr.doc.childCount === 0) {
      return false;
    }
    tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
    const nextIndex = Math.min(indices[0], tr.doc.childCount - 1);
    const inner = blockPosAtIndex(tr.doc, nextIndex) + 1;
    try {
      tr = tr.setSelection(TextSelection.create(tr.doc, inner));
    } catch {
      const pos = Math.max(0, Math.min(inner, tr.doc.content.size));
      tr = tr.setSelection(TextSelection.near(tr.doc.resolve(pos), -1));
    }
    if (view !== undefined) {
      clearContextMenuBlockIndices(view);
    }
    dispatch(tr);
    return true;
  };
}

export function duplicateBlocksCommand(): Command {
  return (state, dispatch) => {
    const indices = activeBlockIndices(state);
    if (indices.some((index) => index < 0 || index >= state.doc.childCount)) {
      return false;
    }
    if (dispatch === undefined) {
      return true;
    }
    const tr = duplicateBlocksAtIndices(state.tr, indices, newBlockId);
    dispatch(tr);
    return true;
  };
}

export function moveBlockRangeToDropCommand(
  from: number,
  to: number,
  dropIndex: number,
): Command {
  return moveBlockIndicesToDropCommand(contiguousIndices(from, to), dropIndex);
}

export function moveBlockIndicesToDropCommand(
  indices: readonly number[],
  dropIndex: number,
): Command {
  return (state, dispatch) => {
    const moved = moveBlocksAtIndicesTo(state.tr, indices, dropIndex);
    if (moved === null) {
      return false;
    }
    const nextIndices = selectionAfterMove(indices, dropIndex);
    const tr = finishBlockIndicesTransaction(moved, nextIndices);
    if (dispatch === undefined) {
      return true;
    }
    dispatch(tr);
    return true;
  };
}

export function blockMoveKeymap(): Record<string, Command> {
  return {
    'Alt-Shift-ArrowUp': moveBlocksUpCommand(),
    'Alt-Shift-ArrowDown': moveBlocksDownCommand(),
    'Mod-Shift-d': duplicateBlocksCommand(),
  };
}