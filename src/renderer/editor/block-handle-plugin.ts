import { Decoration, DecorationSet } from 'prosemirror-view';
import type { EditorView } from 'prosemirror-view';
import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection, Selection, TextSelection } from 'prosemirror-state';
import { Plugin, PluginKey } from 'prosemirror-state';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { effectiveLineSpacing, isLineSpacing } from '../../shared/schema/line-spacing.js';
import { blockMoveKeymap, deleteSelectedBlocksCommand, moveBlockIndicesToDropCommand } from './block-move-commands.js';
import {
  blockOverlapsPageFrame,
  nearestBlockOnPage,
  pageNumberAtClientY,
  pagesViewActive,
  pageTextBandForFrame,
  posAtCoordsForEditor,
} from './layout/page-pointer.js';
import {
  blockPointerBandRect,
  pageBreakChromeHeightPx,
  pageBreakIndexAtClientPoint,
} from './page-break-pointer.js';
import { markPreventEditorScrollToSelection } from './selection-scroll.js';
import {
  BLOCK_HANDLE_FOCUS_BINDING,
  blockHandleKeyboardApi,
  registerBlockHandleKeyboard,
  unregisterBlockHandleKeyboard,
} from './keymap/block-handle-keyboard.js';
import { resetPageFocusToPointer, commitPageKeyboardFocus } from '../shell/page-focus.js';
import {
  OPEN_GRIP_CONTEXT_MENU,
  requestContextMenuDismiss,
  type OpenGripContextMenuDetail,
} from '../shell/contextmenu/events.js';
import { scheduleFrame } from '../blocks/bubble/schedule-frame.js';
import { watchOutsidePress } from '../shell/outside-press.js';
import {
  applyBlockMenuAction,
  blockMenuOptionIds,
  createBlockMenu,
  clearBlockGripTooltipLayout,
  createGripTooltip,
  createGutterButton,
  emptyBlockHintDecoration,
  GRIP_TOOLTIP_HOVER_MS,
  layoutBlockGripTooltip,
  insertEmptyBlockWithSlashMenu,
  paintBlockMenu,
  slashMenuOpenWithoutSlash,
} from './block-gutter.js';
import { slashMenuState } from './slash/slash-menu-plugin.js';
import { isNodeSelection } from './selection-kind.js';
import { editorViewLive } from './editor-view-live.js';

export interface BlockDragState {
  sourceFrom: number;
  sourceTo: number;
  sourceIndices: number[];
  dropIndex: number | null;
}

export interface BlockHandleState {
  /** Last block handle clicked; Shift+click extends a range from here. */
  anchor: number | null;
  /** Sorted block indices in the grip selection; contiguous legacy states may leave this empty. */
  selected: number[];
  from: number | null;
  to: number | null;
  drag: BlockDragState | null;
  /** Top-level block index showing the hover handle, if any. */
  hoverBlock: number | null;
  /** Keep the hover handle visible while the pointer is on the handle grip. */
  hoverPinned: boolean;
  /** Keep multi-block selection chrome while the Paragraph dialog is open. */
  retainForParagraphDialog: boolean;
}

export const blockHandlePluginKey = new PluginKey<BlockHandleState>('blockHandle');

export function emptyBlockHandleState(): BlockHandleState {
  return {
    anchor: null,
    selected: [],
    from: null,
    to: null,
    drag: null,
    hoverBlock: null,
    hoverPinned: false,
    retainForParagraphDialog: false,
  };
}

export function holdBlockSelectionForParagraphDialog(view: EditorView): void {
  view.dispatch(view.state.tr.setMeta('paragraphDialogHoldBlocks', true).setMeta('blockHandleKeep', true));
}

export function releaseBlockSelectionForParagraphDialog(view: EditorView): void {
  view.dispatch(
    setBlockHandleState(view.state.tr.setMeta('paragraphDialogHoldBlocks', false), emptyBlockHandleState()),
  );
}

export function blockHoverIndex(state: EditorState): number | null {
  return blockHandleState(state).hoverBlock;
}

export function blockHandleState(state: EditorState): BlockHandleState {
  return blockHandlePluginKey.getState(state) ?? emptyBlockHandleState();
}

export function blockIndexAtPos(doc: ProseNode, pos: number): number {
  const resolved = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  return resolved.index(0);
}

export function caretBlockIndex(state: EditorState): number {
  if (isNodeSelection(state.selection) && state.selection.$anchor.depth === 0) {
    return state.selection.$anchor.index(0);
  }
  return state.selection.$from.index(0);
}

export function blockPosAtIndex(doc: ProseNode, blockIndex: number): number {
  let pos = 0;
  for (let index = 0; index < blockIndex; index += 1) {
    pos += doc.child(index).nodeSize;
  }
  return pos;
}

export function blockIndexSpan(indices: readonly number[]): { from: number; to: number } | null {
  if (indices.length === 0) {
    return null;
  }
  return { from: indices[0], to: indices[indices.length - 1] };
}

export function blockIndicesAreContiguous(indices: readonly number[]): boolean {
  if (indices.length <= 1) {
    return true;
  }
  for (let index = 1; index < indices.length; index += 1) {
    if (indices[index] !== indices[index - 1] + 1) {
      return false;
    }
  }
  return true;
}

function contiguousBlockIndices(from: number, to: number): number[] {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const indices: number[] = [];
  for (let index = start; index <= end; index += 1) {
    indices.push(index);
  }
  return indices;
}

/** Sorted unique indices for the active grip selection; empty when inactive. */
export function gripSelectedBlockIndices(handle: BlockHandleState): number[] {
  if (handle.from === null || handle.to === null) {
    return [];
  }
  if (handle.selected !== undefined && handle.selected.length > 0) {
    return handle.selected;
  }
  return contiguousBlockIndices(handle.from, handle.to);
}

function multiBlockSelectionIncludes(state: EditorState, blockIndex: number): boolean {
  const indices = selectedBlockIndices(state);
  return indices.length > 1 && indices.includes(blockIndex);
}

function clearNativeTextSelection(view: EditorView): void {
  view.dom.ownerDocument.getSelection()?.removeAllRanges();
}

export function selectedBlockIndices(state: EditorState): number[] {
  return gripSelectedBlockIndices(blockHandleState(state));
}

export function selectedBlockRange(state: EditorState): { from: number; to: number } | null {
  const indices = selectedBlockIndices(state);
  if (indices.length === 0) {
    return null;
  }
  if (!blockIndicesAreContiguous(indices)) {
    return null;
  }
  return blockIndexSpan(indices);
}

export function selectedBlockCount(state: EditorState): number {
  return selectedBlockIndices(state).length;
}

function setBlockHandleState(
  tr: Transaction,
  next: BlockHandleState,
): Transaction {
  return tr.setMeta(blockHandlePluginKey, next);
}

function clampHoverBlock(doc: ProseNode, hoverBlock: number | null): number | null {
  if (hoverBlock === null) {
    return null;
  }
  if (hoverBlock < 0 || hoverBlock >= doc.childCount) {
    return null;
  }
  return hoverBlock;
}

function caretInHoveredBlock(state: EditorState): boolean {
  const handle = blockHandleState(state);
  if (handle.hoverBlock === null) {
    return false;
  }
  return caretBlockIndex(state) === handle.hoverBlock;
}

function clearBlockHoverUnlessCaretInside(view: EditorView): void {
  if (caretInHoveredBlock(view.state)) {
    return;
  }
  dispatchHover(view, null, false);
}

function dispatchHover(
  view: EditorView,
  hoverBlock: number | null,
  hoverPinned: boolean,
): void {
  const current = blockHandleState(view.state);
  const nextHover = hoverBlock === null ? null : clampHoverBlock(view.state.doc, hoverBlock);
  if (current.hoverBlock === nextHover && current.hoverPinned === hoverPinned) {
    return;
  }
  view.dispatch(setBlockHandleState(view.state.tr, {
    ...current,
    hoverBlock: nextHover,
    hoverPinned,
  }));
}

export function setBlockHandleHover(view: EditorView, blockIndex: number | null): void {
  dispatchHover(view, blockIndex, blockIndex !== null);
  blockMenuSyncs.get(view)?.(view);
}

/**
 * While a block menu is open, the add and grip controls stay on its block.
 * The pointer moving over other blocks or off the page does not move or hide them.
 */
const blockMenuLocks = new WeakMap<EditorView, number>();
/** Block indices captured when a context menu opens, so Delete still targets a multi-grip selection. */
const contextMenuBlockIndices = new WeakMap<EditorView, number[]>();

export function stashContextMenuBlockIndices(
  view: EditorView,
  indices: readonly number[] | undefined,
): void {
  if (indices === undefined || indices.length === 0) {
    contextMenuBlockIndices.delete(view);
    return;
  }
  contextMenuBlockIndices.set(view, [...indices]);
}

export function contextMenuBlockIndicesFor(view: EditorView): readonly number[] | null {
  return contextMenuBlockIndices.get(view) ?? null;
}

export function clearContextMenuBlockIndices(view: EditorView): void {
  contextMenuBlockIndices.delete(view);
}
/** Which menu holds the lock: the grip menu, a right-click menu, or the slash menu opened from +. */
export type BlockMenuLockOwner = 'grip' | 'context' | 'slash';
interface BlockMenuLockInfo {
  owner: BlockMenuLockOwner;
  /** The control that opened the menu keeps its pressed look: grip or add. */
  control: 'grip' | 'add' | null;
}
const blockMenuLockInfo = new WeakMap<EditorView, BlockMenuLockInfo>();
const blockMenuSyncs = new WeakMap<EditorView, (view: EditorView) => void>();
const blockHandleOverlays = new WeakMap<EditorView, BlockHandleOverlay>();

export function blockMenuLockIndex(view: EditorView): number | null {
  const index = blockMenuLocks.get(view);
  return index === undefined ? null : index;
}

export function blockMenuLockOwner(view: EditorView): BlockMenuLockOwner | null {
  return blockMenuLockInfo.get(view)?.owner ?? null;
}

function clearBlockMenuLock(view: EditorView): void {
  blockMenuLocks.delete(view);
  blockMenuLockInfo.delete(view);
}

export function lockBlockMenuGutter(
  view: EditorView,
  blockIndex: number | null,
  owner: BlockMenuLockOwner = 'grip',
  control: 'grip' | 'add' | null = owner === 'slash' ? 'add' : 'grip',
): void {
  if (view.isDestroyed) {
    return;
  }
  const current = blockMenuLockInfo.get(view);
  if (blockIndex === null) {
    // Only the menu that took the lock can release it.
    if (!blockMenuLocks.has(view) || current?.owner !== owner) {
      return;
    }
    if (owner === 'context') {
      clearContextMenuBlockIndices(view);
    }
    clearBlockMenuLock(view);
    dispatchHover(view, null, false);
    blockMenuSyncs.get(view)?.(view);
    return;
  }
  const index = clampHoverBlock(view.state.doc, blockIndex);
  if (index === null) {
    return;
  }
  blockMenuLocks.set(view, index);
  blockMenuLockInfo.set(view, { owner, control });
  dispatchHover(view, index, true);
  blockMenuSyncs.get(view)?.(view);
}

const STRUCTURED_BLOCK_HOST =
  '.diagram-block, .image-block, .drawing-block, .table-block';

export function blockIndexFromStructuredDomTarget(view: EditorView, target: EventTarget | null): number | null {
  if (!(target instanceof HTMLElement)) {
    return null;
  }
  const host = target.closest(STRUCTURED_BLOCK_HOST);
  if (!(host instanceof HTMLElement) || !view.dom.contains(host)) {
    return null;
  }
  const pos = view.posAtDOM(host, 0);
  if (pos < 0) {
    return null;
  }
  return blockIndexAtPos(view.state.doc, pos);
}

function blockGutterWidthPx(view: EditorView, layer: HTMLElement): number {
  const rootStyle = getComputedStyle(view.dom.ownerDocument.documentElement);
  return (parseFloat(rootStyle.getPropertyValue('--size-block-gutter')) || 52) * pageZoomFactor(layer);
}

function gutterBlockBand(
  view: EditorView,
  blockIndex: number,
  blockEl: HTMLElement,
): { top: number; bottom: number } | null {
  const node = view.state.doc.child(blockIndex);
  if (node.type.name === 'page_break' && pagesViewActive(view)) {
    const band = blockPointerBandRect(view, blockIndex);
    if (band === null) {
      return null;
    }
    return { top: band.top, bottom: band.bottom };
  }
  const blockRect = blockEl.getBoundingClientRect();
  return { top: blockRect.top, bottom: blockRect.bottom };
}

function gutterHitAtIndex(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
  gutterWidth: number,
): boolean {
  const blockEl = blockContentElement(view, blockIndex);
  if (blockEl === null) {
    return false;
  }
  const band = gutterBlockBand(view, blockIndex, blockEl);
  if (band === null || clientY < band.top || clientY > band.bottom) {
    return false;
  }
  const blockRect = blockEl.getBoundingClientRect();
  const gutterLeft = blockRect.left - gutterWidth;
  return clientX >= gutterLeft && clientX < blockRect.left;
}

export function blockIndexFromGutterColumn(
  view: EditorView,
  clientX: number,
  clientY: number,
): number | null {
  const { doc } = view.state;
  if (doc.childCount === 0) {
    return null;
  }
  const layer = view.dom.ownerDocument.querySelector('.block-handle-layer');
  if (!(layer instanceof HTMLElement)) {
    return null;
  }
  const gutterWidth = blockGutterWidthPx(view, layer);
  if (pagesViewActive(view)) {
    for (let blockIndex = 0; blockIndex < doc.childCount; blockIndex += 1) {
      if (doc.child(blockIndex).type.name !== 'page_break') {
        continue;
      }
      if (gutterHitAtIndex(view, blockIndex, clientX, clientY, gutterWidth)) {
        return blockIndex;
      }
    }
  }
  for (let blockIndex = 0; blockIndex < doc.childCount; blockIndex += 1) {
    if (pagesViewActive(view) && doc.child(blockIndex).type.name === 'page_break') {
      continue;
    }
    if (gutterHitAtIndex(view, blockIndex, clientX, clientY, gutterWidth)) {
      return blockIndex;
    }
  }
  return null;
}

export function pointerOverBlockContentBox(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
): boolean {
  const band = blockPointerBandRect(view, blockIndex);
  if (band === null) {
    return false;
  }
  const blockEl = blockContentElement(view, blockIndex);
  const isTable = blockEl?.classList.contains('table-block') === true;
  const isBreak = view.state.doc.child(blockIndex).type.name === 'page_break';
  const slack = isTable || isBreak ? 0 : 16;
  if (band.height <= 0 && !isBreak) {
    return false;
  }
  return clientX >= band.left - slack
    && clientX <= band.right + slack
    && clientY >= band.top - slack
    && clientY <= band.bottom + slack;
}

/** Block index whose content box contains the pointer, regardless of ProseMirror hit testing. */
export function blockIndexAtClientPoint(
  view: EditorView,
  clientX: number,
  clientY: number,
): number | null {
  const { doc } = view.state;
  if (pagesViewActive(view)) {
    for (let index = 0; index < doc.childCount; index += 1) {
      if (doc.child(index).type.name === 'page_break'
        && pointerOverBlockContentBox(view, index, clientX, clientY)) {
        return index;
      }
    }
  }
  for (let index = 0; index < doc.childCount; index += 1) {
    if (doc.child(index).type.name === 'page_break') {
      continue;
    }
    if (pointerOverBlockContentBox(view, index, clientX, clientY)) {
      return index;
    }
  }
  return null;
}

function pointerInBlockHandleHit(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
): boolean {
  const layer = view.dom.ownerDocument.querySelector('.block-handle-layer');
  if (!(layer instanceof HTMLElement)) {
    return false;
  }
  const handle = layer.querySelector(`.block-handle[data-block-index="${blockIndex}"]`);
  if (!(handle instanceof HTMLElement) || handle.hidden) {
    return false;
  }
  const rect = handle.getBoundingClientRect();
  return clientX >= rect.left
    && clientX <= rect.right
    && clientY >= rect.top
    && clientY <= rect.bottom;
}

function hoverBlockForPagesView(
  view: EditorView,
  clientX: number,
  clientY: number,
  blockIndex: number | null,
): number | null {
  if (blockIndex === null || !pagesViewActive(view)) {
    return blockIndex;
  }
  const page = pageNumberAtClientY(view, clientY);
  if (page === null) {
    return blockIndex;
  }
  const band = pageTextBandForFrame(view, page);
  if (band !== null && (clientY < band.top || clientY > band.bottom)) {
    const near = nearestBlockOnPage(view, clientY, page);
    if (near !== null) {
      return near;
    }
  }
  if (!blockOverlapsPageFrame(view, blockIndex, page)) {
    return nearestBlockOnPage(view, clientY, page) ?? blockIndex;
  }
  if (!pointerOverBlockContentBox(view, blockIndex, clientX, clientY) && band !== null) {
    if (clientY < band.top || clientY > band.bottom) {
      return nearestBlockOnPage(view, clientY, page) ?? blockIndex;
    }
  }
  return blockIndex;
}

function hoverBlockIndexFromPointer(view: EditorView, event: MouseEvent): number | null {
  if (event.target instanceof HTMLElement) {
    const tableHost = event.target.closest('.table-block');
    if (tableHost instanceof HTMLElement) {
      const tableIndex = blockIndexFromStructuredDomTarget(view, tableHost);
      if (tableIndex !== null) {
        return tableIndex;
      }
    }
    if (event.target.closest('.table-cell-input') !== null || event.target.closest('[data-table-cell]') !== null) {
      const active = view.dom.ownerDocument.activeElement;
      if (active instanceof HTMLElement && active.closest('.table-block') instanceof HTMLElement) {
        const tableIndex = blockIndexFromStructuredDomTarget(view, active.closest('.table-block') as HTMLElement);
        if (tableIndex !== null) {
          return tableIndex;
        }
      }
    }
  }
  const gutterIndex = hoverBlockForPagesView(
    view,
    event.clientX,
    event.clientY,
    blockIndexFromGutterColumn(view, event.clientX, event.clientY),
  );
  if (gutterIndex !== null) {
    return gutterIndex;
  }
  const boxIndex = hoverBlockForPagesView(
    view,
    event.clientX,
    event.clientY,
    blockIndexAtClientPoint(view, event.clientX, event.clientY),
  );
  if (boxIndex !== null) {
    return boxIndex;
  }
  const index = hoverBlockForPagesView(
    view,
    event.clientX,
    event.clientY,
    blockIndexFromPointer(view, event),
  );
  if (index !== null && pointerOverBlockContentBox(view, index, event.clientX, event.clientY)) {
    return index;
  }
  const current = blockHandleState(view.state).hoverBlock;
  if (current !== null && pointerInBlockHandleHit(view, current, event.clientX, event.clientY)) {
    return current;
  }
  return null;
}

function blockIndexFromPointer(view: EditorView, event: MouseEvent): number | null {
  if (!(event.target instanceof HTMLElement)) {
    return null;
  }
  if (event.target.closest('.block-handle') !== null) {
    return null;
  }
  if (!view.dom.contains(event.target)) {
    return null;
  }
  const structuredIndex = blockIndexFromStructuredDomTarget(view, event.target);
  if (structuredIndex !== null) {
    return structuredIndex;
  }
  const { doc } = view.state;
  if (doc.childCount === 0) {
    return null;
  }
  try {
    const hit = posAtCoordsForEditor(view, event.clientX, event.clientY);
    if (hit !== null) {
      const index = blockIndexAtPos(doc, hit.pos);
      if (index >= doc.childCount) {
        return doc.childCount - 1;
      }
      return index;
    }
  } catch {
    // Fall through to geometry.
  }
  const drop = dropIndexFromClientY(view, event.clientY);
  return drop >= doc.childCount ? doc.childCount - 1 : drop;
}

function sortedUniqueBlockIndices(indices: readonly number[]): number[] {
  return [...new Set(indices)].sort((left, right) => left - right);
}

function clampBlockIndices(doc: ProseNode, indices: readonly number[]): number[] {
  const last = doc.childCount - 1;
  return sortedUniqueBlockIndices(indices).filter((index) => index >= 0 && index <= last);
}

export function applyGripBlockSelection(
  tr: Transaction,
  selected: readonly number[],
  anchor: number | null,
  prior: BlockHandleState,
): Transaction {
  const indices = clampBlockIndices(tr.doc, selected);
  if (indices.length === 0) {
    return setBlockHandleState(tr, {
      ...prior,
      anchor: null,
      selected: [],
      from: null,
      to: null,
      drag: null,
    });
  }
  const span = blockIndexSpan(indices);
  if (span === null) {
    return tr;
  }
  const nodePos = blockPosAtIndex(tr.doc, indices[0]);
  const extentFrom = Math.min(...indices);
  const extentTo = Math.max(...indices);
  return setBlockHandleState(
    tr.setSelection(NodeSelection.create(tr.doc, nodePos)).setMeta('blockHandleKeep', true),
    {
      ...prior,
      anchor,
      selected: indices,
      from: extentFrom,
      to: extentTo,
      drag: null,
    },
  );
}

export interface SelectBlockByIndexOptions {
  shiftKey?: boolean;
  modKey?: boolean;
}

function selectBlockByIndexOptions(
  extend: boolean | SelectBlockByIndexOptions,
): SelectBlockByIndexOptions {
  if (typeof extend === 'boolean') {
    return { shiftKey: extend, modKey: false };
  }
  return extend;
}

export function selectAllBlocksCommand(): Command {
  return (state, dispatch) => {
    const count = state.doc.childCount;
    if (count === 0) {
      return false;
    }
    const indices = Array.from({ length: count }, (_, index) => index);
    const tr = applyGripBlockSelection(state.tr, indices, 0, blockHandleState(state));
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function selectBlockByIndex(
  state: EditorState,
  blockIndex: number,
  extend: boolean | SelectBlockByIndexOptions = false,
): Transaction | null {
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return null;
  }
  const { shiftKey = false, modKey = false } = selectBlockByIndexOptions(extend);
  const current = blockHandleState(state);
  const currentSelected = gripSelectedBlockIndices(current);
  const anchor = current.anchor ?? blockIndex;

  if (shiftKey && modKey) {
    const range = contiguousBlockIndices(anchor, blockIndex);
    return applyGripBlockSelection(
      state.tr,
      sortedUniqueBlockIndices([...currentSelected, ...range]),
      blockIndex,
      current,
    );
  }
  if (shiftKey) {
    const range = contiguousBlockIndices(anchor, blockIndex);
    const merged = currentSelected.length === 0
      ? range
      : sortedUniqueBlockIndices([...currentSelected, ...range]);
    return applyGripBlockSelection(
      state.tr,
      merged,
      anchor,
      current,
    );
  }
  if (modKey) {
    const nextSelected = currentSelected.includes(blockIndex)
      ? currentSelected.filter((index) => index !== blockIndex)
      : [...currentSelected, blockIndex];
    if (nextSelected.length === 0) {
      const caretPos = blockPosAtIndex(state.doc, blockIndex) + 1;
      const clamped = Math.max(1, Math.min(caretPos, state.doc.content.size));
      return setBlockHandleState(
        state.tr
          .setSelection(TextSelection.create(state.doc, clamped))
          .setMeta('blockHandleKeep', true),
        { ...current, anchor: null, selected: [], from: null, to: null, drag: null },
      );
    }
    return applyGripBlockSelection(state.tr, nextSelected, blockIndex, current);
  }
  return applyGripBlockSelection(state.tr, [blockIndex], blockIndex, current);
}

function editorContentHasFocus(view: EditorView): boolean {
  if (view.hasFocus()) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active === view.dom || (active != null && view.dom.contains(active))) {
    return true;
  }
  const host = view.dom.parentElement;
  if (host != null && active != null && (active === host || host.contains(active))) {
    return true;
  }
  const { body } = view.dom.ownerDocument;
  if ((active == null || active === body) && view.dom.isConnected) {
    return true;
  }
  return false;
}

export function escapeSelectsCaretBlock(state: EditorState, view?: EditorView): boolean {
  if (view !== undefined && !editorContentHasFocus(view)) {
    return false;
  }
  if (!(state.selection instanceof TextSelection)) {
    return false;
  }
  if (!state.selection.empty) {
    return false;
  }
  return state.selection.$from.parent.isTextblock;
}

export function selectCaretBlockCommand(): Command {
  return (state, dispatch, view) => {
    if (!escapeSelectsCaretBlock(state, view)) {
      return false;
    }
    const index = state.selection.$from.index(0);
    const tr = selectBlockByIndex(state, index, false);
    if (tr === null || dispatch === undefined) {
      return tr !== null;
    }
    dispatch(tr);
    return true;
  };
}

export function focusBlockHandleCommand(): Command {
  return (state, _dispatch, view) => {
    if (view === undefined) {
      return false;
    }
    if (slashMenuOpenWithoutSlash(state) || slashMenuState(state).open) {
      return false;
    }
    const { selection } = state;
    if (!(selection instanceof TextSelection) || !selection.empty) {
      return false;
    }
    if (!selection.$from.parent.isTextblock) {
      return false;
    }
    const active = view.dom.ownerDocument.activeElement;
    if (active instanceof HTMLElement && active.closest('.block-handle') !== null) {
      return false;
    }
    const api = blockHandleKeyboardApi(view);
    if (api === undefined) {
      return false;
    }
    const index = caretBlockIndex(state);
    api.focusFromCommand(index, selection.from);
    return true;
  };
}

function blockIsSelected(state: BlockHandleState, index: number): boolean {
  return gripSelectedBlockIndices(state).includes(index);
}

export function blockHandleKindForNode(node: ProseNode): string {
  if (node.type.name === 'heading') {
    return 'heading';
  }
  if (node.type.name === 'paragraph') {
    return 'paragraph';
  }
  if (node.type.name === 'structured_block' && typeof node.attrs.blockType === 'string' && node.attrs.blockType.length > 0) {
    return node.attrs.blockType;
  }
  return node.type.name;
}

function applyHandleBlockAttrs(gutter: HTMLElement, node: ProseNode, view: EditorView): void {
  const kind = blockHandleKindForNode(node);
  gutter.setAttribute('data-block-kind', kind);
  if (typeof node.attrs.blockId === 'string' && node.attrs.blockId.length > 0) {
    gutter.setAttribute('data-block-id', node.attrs.blockId);
  }
  if (node.type.name === 'paragraph') {
    const sheetDefault = view.dom.getAttribute('data-default-line-spacing');
    const spacing = effectiveLineSpacing(node.attrs.lineSpacing, {
      defaultLineSpacing: isLineSpacing(sheetDefault) ? sheetDefault : undefined,
    });
    gutter.setAttribute('data-line-spacing', spacing);
    gutter.setAttribute('data-space-before', String(node.attrs.spaceBefore ?? 0));
  }
  if (node.type.name === 'heading') {
    gutter.setAttribute('data-heading-level', String(node.attrs.level ?? 1));
  }
}

/** Block chrome from the grip (handle range), not bare NodeSelection on structured blocks. */
export function blockGripSelectionActive(state: EditorState): boolean {
  return blockHandleState(state).from !== null;
}

export function blockSelectionIsActive(state: EditorState): boolean {
  if (blockGripSelectionActive(state)) {
    return true;
  }
  return isNodeSelection(state.selection) && state.selection.$anchor.depth === 0;
}

function selectionFromEditorGeometry(
  tr: Transaction,
  view: EditorView,
  event: MouseEvent,
  doc: ProseNode,
): Transaction {
  const rect = view.dom.getBoundingClientRect();
  if (rect.height <= 0) {
    return tr.setSelection(
      event.clientY <= rect.top ? TextSelection.atStart(doc) : TextSelection.atEnd(doc),
    );
  }
  if (event.clientY <= rect.top + rect.height / 2) {
    return tr.setSelection(TextSelection.atStart(doc));
  }
  return tr.setSelection(TextSelection.atEnd(doc));
}

const BLOCK_CONTENT_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre, hr';

const DRAG_START_PX = 4;

const BLOCK_ROOT_TYPES = new Set([
  'ordered_list',
  'bullet_list',
  'checklist',
  'blockquote',
  'code_block',
  'structured_block',
]);

export function blockContentElement(view: EditorView, blockIndex: number): HTMLElement | null {
  const blockPos = blockPosAtIndex(view.state.doc, blockIndex);
  const node = view.state.doc.child(blockIndex);
  if (node.isAtom || BLOCK_ROOT_TYPES.has(node.type.name)) {
    const blockDom = view.nodeDOM(blockPos);
    if (blockDom instanceof HTMLElement) {
      return blockDom;
    }
  }
  const pos = blockPos + 1;
  const dom = view.nodeDOM(pos);
  if (dom instanceof HTMLElement) {
    return dom;
  }
  let seen = 0;
  for (const child of view.dom.children) {
    if (!(child instanceof HTMLElement)) {
      continue;
    }
    if (child.classList.contains('block-handle')) {
      continue;
    }
    if (seen === blockIndex) {
      return child;
    }
    seen += 1;
  }
  return null;
}

export function gapCenterY(view: EditorView, dropIndex: number): number | null {
  const { doc } = view.state;
  try {
    if (dropIndex <= 0) {
      const coords = view.coordsAtPos(Math.min(1, doc.content.size));
      return coords.top;
    }
    if (dropIndex >= doc.childCount) {
      const coords = view.coordsAtPos(doc.content.size);
      return coords.bottom;
    }
    const abovePos = blockPosAtIndex(doc, dropIndex - 1) + 1;
    const belowPos = blockPosAtIndex(doc, dropIndex) + 1;
    const above = view.coordsAtPos(abovePos);
    const below = view.coordsAtPos(belowPos);
    return (above.bottom + below.top) / 2;
  } catch {
    // Fall back to DOM measurements when coords are unavailable.
  }
  if (dropIndex <= 0) {
    const first = blockContentElement(view, 0);
    if (first === null) {
      return null;
    }
    return first.getBoundingClientRect().top;
  }
  if (dropIndex >= doc.childCount) {
    const last = blockContentElement(view, doc.childCount - 1);
    if (last === null) {
      return null;
    }
    return last.getBoundingClientRect().bottom;
  }
  const above = blockContentElement(view, dropIndex - 1);
  const below = blockContentElement(view, dropIndex);
  if (above === null || below === null) {
    return null;
  }
  const aboveRect = above.getBoundingClientRect();
  const belowRect = below.getBoundingClientRect();
  return (aboveRect.bottom + belowRect.top) / 2;
}

const DROP_INDEX_HYSTERESIS_PX = 8;

export function dropIndexFromClientY(
  view: EditorView,
  clientY: number,
  stickyIndex: number | null = null,
): number {
  const { doc } = view.state;
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index <= doc.childCount; index += 1) {
    const center = gapCenterY(view, index);
    if (center === null) {
      continue;
    }
    const distance = Math.abs(clientY - center);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  if (
    stickyIndex !== null
    && stickyIndex >= 0
    && stickyIndex <= doc.childCount
    && stickyIndex !== bestIndex
  ) {
    const low = Math.min(stickyIndex, bestIndex);
    const high = Math.max(stickyIndex, bestIndex);
  const lowerCenter = gapCenterY(view, low);
    const upperCenter = gapCenterY(view, high);
    if (lowerCenter !== null && upperCenter !== null) {
      const boundary = (lowerCenter + upperCenter) / 2;
      if (bestIndex > stickyIndex && clientY < boundary + DROP_INDEX_HYSTERESIS_PX) {
        return stickyIndex;
      }
      if (bestIndex < stickyIndex && clientY > boundary - DROP_INDEX_HYSTERESIS_PX) {
        return stickyIndex;
      }
    }
  }
  return bestIndex;
}

function setBlockDragState(
  view: EditorView,
  drag: BlockDragState | null,
): void {
  const current = blockHandleState(view.state);
  view.dispatch(view.state.tr.setMeta(blockHandlePluginKey, { ...current, drag }));
}

function endBlockDrag(view: EditorView, drag: BlockDragState | null): void {
  view.dom.removeAttribute('data-block-drag');
  if (drag !== null) {
    setBlockDragState(view, null);
  }
}

function startBlockDragListeners(
  view: EditorView,
  sourceIndices: readonly number[],
  startX: number,
  startY: number,
  onClick: (() => void) | null,
): void {
  const sorted = sortedUniqueBlockIndices(sourceIndices);
  if (sorted.length === 0) {
    return;
  }
  const sourceFrom = sorted[0];
  const sourceTo = sorted[sorted.length - 1];
  const doc = view.dom.ownerDocument;
  let pointerX = startX;
  let pointerY = startY;
  let dragging = false;
  let dragState: BlockDragState | null = null;

  function cleanup(): void {
    doc.removeEventListener('mousemove', onMove);
    doc.removeEventListener('mouseup', onUp);
    doc.removeEventListener('keydown', onKey);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape') {
      return;
    }
    event.preventDefault();
    cleanup();
    endBlockDrag(view, dragState);
  }

  function onMove(event: MouseEvent): void {
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (!dragging) {
      const dx = pointerX - startX;
      const dy = pointerY - startY;
      if (dx * dx + dy * dy < DRAG_START_PX * DRAG_START_PX) {
        return;
      }
      dragging = true;
      view.dom.setAttribute('data-block-drag', 'true');
      dragState = { sourceFrom, sourceTo, sourceIndices: sorted, dropIndex: null };
      dispatchHover(view, null, false);
    }
    const dropIndex = dropIndexFromClientY(view, pointerY, dragState?.dropIndex ?? null);
    dragState = { sourceFrom, sourceTo, sourceIndices: sorted, dropIndex };
    setBlockDragState(view, dragState);
  }

  function onUp(event: MouseEvent): void {
    cleanup();
    if (!dragging || dragState === null || dragState.dropIndex === null) {
      endBlockDrag(view, dragState);
      if (!dragging) {
        onClick?.();
      }
      return;
    }
    const command = moveBlockIndicesToDropCommand(
      dragState.sourceIndices,
      dragState.dropIndex,
    );
    endBlockDrag(view, dragState);
    command(view.state, view.dispatch.bind(view));
    event.preventDefault();
  }

  doc.addEventListener('mousemove', onMove);
  doc.addEventListener('mouseup', onUp);
  doc.addEventListener('keydown', onKey);
}

function pointerTargetsBlockContent(view: EditorView, event: MouseEvent): boolean {
  if (!(event.target instanceof HTMLElement)) {
    return false;
  }
  if (!view.dom.contains(event.target)) {
    return false;
  }
  return event.target.closest(BLOCK_CONTENT_SELECTOR) !== null;
}

function textSelectionForBlockSelectionClear(
  view: EditorView,
  event: MouseEvent,
  base: Transaction,
): Transaction {
  if (pointerTargetsBlockContent(view, event)) {
    return textSelectionForEditorPointer(view, event, base);
  }
  return selectionFromEditorGeometry(base, view, event, base.doc);
}

function textSelectionAtResolved(tr: Transaction, doc: ProseNode, pos: number): Transaction {
  try {
    const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
    return tr.setSelection(TextSelection.near($pos, 1));
  } catch {
    return tr;
  }
}

function markPointerSelection(tr: Transaction): Transaction {
  return markPreventEditorScrollToSelection(
    tr.setMeta('pointer', true).setMeta('uiEvent', 'contextmenu'),
  );
}

export function textSelectionForEditorPointer(
  view: EditorView,
  event: MouseEvent,
  base?: Transaction,
): Transaction {
  const tr = base ?? view.state.tr;
  const { doc } = tr;
  const hit = (() => {
    try {
      return posAtCoordsForEditor(view, event.clientX, event.clientY);
    } catch {
      return null;
    }
  })();
  if (hit) {
    try {
      return markPointerSelection(tr.setSelection(TextSelection.create(doc, hit.pos)));
    } catch {
      return markPointerSelection(textSelectionAtResolved(tr, doc, hit.pos));
    }
  }
  return markPointerSelection(selectionFromEditorGeometry(tr, view, event, doc));
}

export function textSelectionFromDocumentCoords(doc: ProseNode, anchor: number, head: number): Selection {
  try {
    return TextSelection.create(doc, anchor, head);
  } catch {
    const pos = Math.max(0, Math.min(head, doc.content.size));
    const near = TextSelection.near(doc.resolve(pos), -1);
    if (near instanceof TextSelection) {
      return near;
    }
    return TextSelection.atEnd(doc);
  }
}

function pageBreakIndexFromSpacer(view: EditorView, spacer: Element | null): number | null {
  if (!(spacer instanceof HTMLElement) || !view.dom.contains(spacer)) {
    return null;
  }
  let previous: Element | null = spacer.previousElementSibling;
  while (previous instanceof HTMLElement && previous.classList.contains('page-flow-spacer')) {
    previous = previous.previousElementSibling;
  }
  if (!(previous instanceof HTMLElement) || !previous.classList.contains('page-break')) {
    return null;
  }
  // posAtDOM on an atom lands after the node, so match the break element itself.
  for (let index = 0; index < view.state.doc.childCount; index += 1) {
    if (view.state.doc.child(index).type.name !== 'page_break') {
      continue;
    }
    const nodeDom = view.nodeDOM(blockPosAtIndex(view.state.doc, index));
    if (nodeDom === previous) {
      return index;
    }
  }
  return null;
}

/** A click in the gap drawn after a page break selects that break. */
export function pageBreakIndexBesideGap(
  view: EditorView,
  target: EventTarget | null,
  clientX = Number.NaN,
  clientY = Number.NaN,
): number | null {
  if (target instanceof Element) {
    const direct = pageBreakIndexFromSpacer(view, target.closest('.page-flow-spacer'));
    if (direct !== null) {
      return direct;
    }
  }
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return null;
  }
  for (const spacer of view.dom.querySelectorAll('.page-break + .page-flow-spacer')) {
    if (!(spacer instanceof HTMLElement)) {
      continue;
    }
    const rect = spacer.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      continue;
    }
    const index = pageBreakIndexFromSpacer(view, spacer);
    if (index !== null) {
      return index;
    }
  }
  return null;
}

export function clearBlockSelectionForPointerClick(view: EditorView, event: MouseEvent): boolean {
  if (!(event.target instanceof HTMLElement)) {
    return false;
  }
  if (event.target.closest('.block-handle') !== null) {
    return false;
  }
  if (pageBreakIndexAtClientPoint(view, event.clientX, event.clientY) !== null
    || pageBreakIndexBesideGap(view, event.target, event.clientX, event.clientY) !== null) {
    return false;
  }
  if (!blockSelectionIsActive(view.state)) {
    return false;
  }
  const tr = setBlockHandleState(view.state.tr, emptyBlockHandleState());
  if (event.target.closest(STRUCTURED_BLOCK_HOST) !== null) {
    view.dispatch(tr);
    return true;
  }
  view.dispatch(textSelectionForBlockSelectionClear(view, event, tr));
  return true;
}

function blockHandleMouseDown(
  view: EditorView,
  event: MouseEvent,
  blockIndex: number,
  onClick: (() => void) | null,
): void {
  event.preventDefault();
  event.stopPropagation();
  dispatchHover(view, blockIndex, true);
  const tr = selectBlockByIndex(view.state, blockIndex, {
    shiftKey: event.shiftKey,
    modKey: event.ctrlKey || event.metaKey,
  });
  if (tr === null) {
    return;
  }
  view.dispatch(tr.setMeta('pointer', true).setMeta('blockHandleKeep', true));
  view.focus();
  const indices = selectedBlockIndices(view.state);
  if (indices.length === 0) {
    return;
  }
  startBlockDragListeners(view, indices, event.clientX, event.clientY, onClick);
}

export function activeBlockHandleIndex(state: EditorState): number | null {
  const pluginState = blockHandleState(state);
  if (pluginState.drag !== null) {
    return null;
  }
  return pluginState.hoverBlock;
}

function blockDecorations(state: EditorState): DecorationSet {
  const pluginState = blockHandleState(state);
  const decorations: Decoration[] = [];
  const hint = emptyBlockHintDecoration(state);
  if (hint !== null) {
    decorations.push(hint);
  }
  const drag = pluginState.drag;
  const showBlockChrome = drag === null || drag.dropIndex === null;
  if (showBlockChrome) {
    let pos = 0;
    for (let index = 0; index < state.doc.childCount; index += 1) {
      const node = state.doc.child(index);
      const blockStart = pos;
      if (pluginState.hoverBlock === index) {
        decorations.push(
          Decoration.node(blockStart, blockStart + node.nodeSize, {
            class: 'block-is-hovered',
            'data-block-hovered': 'true',
          }),
        );
      }
      if (blockIsSelected(pluginState, index)) {
        decorations.push(
          Decoration.node(blockStart, blockStart + node.nodeSize, {
            class: 'block-is-selected',
            'data-block-selected': 'true',
          }),
        );
      }
      pos += node.nodeSize;
    }
  }
  if (drag !== null && drag.dropIndex !== null) {
    const dropIndex = drag.dropIndex;
    const dropPos = dropIndex >= state.doc.childCount
      ? state.doc.content.size
      : blockPosAtIndex(state.doc, dropIndex);
    decorations.push(
      Decoration.widget(dropPos, () => {
        const indicator = document.createElement('div');
        indicator.className = 'block-drop-indicator';
        indicator.setAttribute('data-drop-index', String(dropIndex));
        return indicator;
      }, {
        key: `block-drop-${dropIndex}`,
        side: dropIndex >= state.doc.childCount ? 1 : -1,
      }),
    );
  }
  return DecorationSet.create(state.doc, decorations);
}

interface BlockHandleOverlay {
  sync(view: EditorView): void;
  destroy(): void;
  /** Legacy search menu opener; grip uses the block context menu instead. */
  openSearchMenu(blockIndex: number, inputMode?: 'pointer' | 'keyboard'): void;
}

function blockHandleLayerHost(view: EditorView): HTMLElement {
  const region = view.dom.closest('.page-region');
  if (region instanceof HTMLElement) {
    return region;
  }
  return view.dom.parentElement ?? view.dom;
}

export type BlockHandleLayout = { top: number; left: number; height: number };

export function blockHandleLayoutsForBlock(
  view: EditorView,
  blockIndex: number,
  layerEl?: HTMLElement,
): BlockHandleLayout[] | null {
  const blockEl = blockContentElement(view, blockIndex);
  if (blockEl === null) {
    return null;
  }
  const layer = layerEl ?? view.dom.ownerDocument.querySelector('.block-handle-layer');
  if (!(layer instanceof HTMLElement)) {
    return null;
  }
  const blockRect = blockEl.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  let blockHeight = blockRect.height;
  if (view.state.doc.child(blockIndex).type.name === 'page_break' && pagesViewActive(view)) {
    blockHeight = pageBreakChromeHeightPx(blockEl);
  }
  if (blockEl.classList.contains('table-block')) {
    const table = blockEl.querySelector('.obelisk-table');
    if (table instanceof HTMLElement) {
      const tableRect = table.getBoundingClientRect();
      blockHeight = Math.max(blockHeight, tableRect.height);
    }
  }
  if (blockHeight <= 0) {
    return null;
  }
  const rootStyle = getComputedStyle(view.dom.ownerDocument.documentElement);
  const gutterWidth = (parseFloat(rootStyle.getPropertyValue('--size-block-gutter')) || 52) * pageZoomFactor(layer);
  const gutterGap = (parseFloat(rootStyle.getPropertyValue('--size-block-handle-gap')) || 8) * pageZoomFactor(layer);
  const left = blockRect.left - layerRect.left - gutterWidth - gutterGap;
  const fullLayout = (): BlockHandleLayout => ({
    top: blockRect.top - layerRect.top,
    left,
    height: blockHeight,
  });
  if (!pagesViewActive(view)) {
    return [fullLayout()];
  }
  const blockBottom = blockRect.top + blockHeight;
  const fragments: BlockHandleLayout[] = [];
  const frames = view.dom.ownerDocument.querySelectorAll('.page-frame[data-page]');
  for (const frame of frames) {
    if (!(frame instanceof HTMLElement)) {
      continue;
    }
    const page = Number(frame.dataset.page);
    if (!Number.isFinite(page) || page <= 0) {
      continue;
    }
    const band = pageTextBandForFrame(view, page);
    if (band === null) {
      continue;
    }
    const clipTop = Math.max(blockRect.top, band.top);
    const clipBottom = Math.min(blockBottom, band.bottom);
    if (clipBottom > clipTop + 0.5) {
      fragments.push({
        top: clipTop - layerRect.top,
        left,
        height: clipBottom - clipTop,
      });
    }
  }
  return fragments.length > 0 ? fragments : [fullLayout()];
}

export function blockHandleLayoutForBlock(
  view: EditorView,
  blockIndex: number,
  layerEl?: HTMLElement,
): BlockHandleLayout | null {
  const layouts = blockHandleLayoutsForBlock(view, blockIndex, layerEl);
  return layouts?.[0] ?? null;
}

function pageZoomFactor(element: HTMLElement): number {
  const view = element.ownerDocument.defaultView;
  if (view === null || typeof view.getComputedStyle !== 'function') {
    return 1;
  }
  try {
    const raw = view.getComputedStyle(element).getPropertyValue('--page-zoom');
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value) || value <= 0) {
      return 1;
    }
    return value;
  } catch {
    return 1;
  }
}

function applyBlockHandleLayout(
  gutter: HTMLElement,
  layout: { top: number; left: number; height: number },
): void {
  gutter.style.setProperty('--block-handle-top', `${layout.top}px`);
  gutter.style.setProperty('--block-handle-left', `${layout.left}px`);
  gutter.style.setProperty('--block-handle-height', `${layout.height}px`);
}

function scrollableAncestors(element: HTMLElement): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  const stack: HTMLElement[] = [element];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) {
      continue;
    }
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    if (style !== undefined) {
      const overflow = `${style.overflow} ${style.overflowX} ${style.overflowY}`;
      if (/auto|scroll|overlay/.test(overflow)) {
        seen.add(node);
      }
    }
    if (node.parentElement !== null) {
      stack.push(node.parentElement);
    }
  }
  return [...seen];
}

function eventElement(target: EventTarget | null): Element | null {
  if (!(target instanceof Node)) {
    return null;
  }
  if (target.nodeType === Node.ELEMENT_NODE) {
    return target as Element;
  }
  return target.parentElement;
}

function mountBlockHandleOverlay(view: EditorView): BlockHandleOverlay {
  const doc = view.dom.ownerDocument;
  const layer = doc.createElement('div');
  layer.className = 'block-handle-layer';
  layer.setAttribute('data-region', 'block-handle-layer');
  const gutter = doc.createElement('div');
  gutter.className = 'block-handle';
  gutter.dataset.input = 'pointer';
  gutter.hidden = true;
  const add = createGutterButton(doc, 'add');
  const grip = createGutterButton(doc, 'grip');
  const tooltip = createGripTooltip(doc);
  grip.setAttribute('aria-describedby', tooltip.id);
  grip.append(tooltip);
  gutter.append(add, grip);
  const menu = createBlockMenu(doc);
  const host = blockHandleLayerHost(view);
  host.append(layer);
  layer.append(gutter);
  const fragmentGutters: HTMLElement[] = [];

  let layoutFrame: number | null = null;
  let destroyed = false;
  let menuOpen = false;
  let focusedAction: string | null = null;
  let tooltipTimer: number | null = null;
  let keyboardReturnCaret: number | null = null;

  const resetGutterChrome = (handleGutter: HTMLElement): void => {
    handleGutter.hidden = true;
    handleGutter.removeAttribute('data-block-index');
    handleGutter.removeAttribute('data-hover-active');
    handleGutter.removeAttribute('data-block-selected');
    handleGutter.style.removeProperty('--block-handle-top');
    handleGutter.style.removeProperty('--block-handle-left');
    handleGutter.style.removeProperty('--block-handle-height');
  };

  const clearGutterLayout = (): void => {
    resetGutterChrome(gutter);
    for (const extra of fragmentGutters) {
      resetGutterChrome(extra);
    }
  };

  const copyGutterBlockAttrs = (
    fromGutter: HTMLElement,
    editorView: EditorView,
    blockIndex: number,
  ): void => {
    const node = editorView.state.doc.child(blockIndex);
    fromGutter.hidden = false;
    fromGutter.setAttribute('data-block-index', String(blockIndex));
    fromGutter.setAttribute('data-hover-active', 'true');
    if (blockIsSelected(blockHandleState(editorView.state), blockIndex)) {
      fromGutter.setAttribute('data-block-selected', 'true');
    } else {
      fromGutter.removeAttribute('data-block-selected');
    }
    applyHandleBlockAttrs(fromGutter, node, editorView);
  };

  const wireFragmentGutter = (handleGutter: HTMLElement): void => {
    handleGutter.addEventListener('mouseenter', () => {
      if (blockMenuLocks.has(view)) {
        return;
      }
      const index = activeBlockHandleIndex(view.state);
      if (index !== null) {
        dispatchHover(view, index, true);
      }
    });
    handleGutter.addEventListener('mouseleave', (event) => {
      if (menuOpen || blockMenuLocks.has(view)) {
        return;
      }
      const index = activeBlockHandleIndex(view.state);
      const blockEl = index === null ? null : blockContentElement(view, index);
      const related = event.relatedTarget;
      if (related instanceof Node && blockEl !== null) {
        if (blockEl === related || blockEl.contains(related)) {
          return;
        }
      }
      if (related instanceof Node) {
        const layerTarget = related instanceof Element ? related.closest('.block-handle-layer') : null;
        if (layerTarget === layer && related instanceof Element && related.closest('.block-handle') !== null) {
          return;
        }
        if (menu.root.contains(related)) {
          return;
        }
      }
      if (blockHandleState(view.state).drag === null) {
        clearBlockHoverUnlessCaretInside(view);
      }
    });
    handleGutter.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }
      handleGutter.dataset.input = 'pointer';
      const blockIndex = Number(handleGutter.getAttribute('data-block-index'));
      if (!Number.isInteger(blockIndex)) {
        return;
      }
      if (menuOpen) {
        closeMenu(false);
      }
      blockHandleMouseDown(view, event, blockIndex, null);
    });
  };

  const fragmentGutterAt = (fragmentIndex: number): HTMLElement => {
    const poolIndex = fragmentIndex - 1;
    while (fragmentGutters.length <= poolIndex) {
      const extra = doc.createElement('div');
      extra.className = 'block-handle block-handle-fragment';
      extra.hidden = true;
      extra.dataset.input = 'pointer';
      const extraGrip = createGutterButton(doc, 'grip');
      extra.append(extraGrip);
      layer.append(extra);
      wireFragmentGutter(extra);
      fragmentGutters.push(extra);
    }
    return fragmentGutters[poolIndex];
  };

  const relayout = (): void => {
    if (destroyed || gutter.hidden) {
      return;
    }
    const blockIndex = Number(gutter.getAttribute('data-block-index'));
    if (!Number.isInteger(blockIndex)) {
      return;
    }
    const layouts = blockHandleLayoutsForBlock(view, blockIndex, layer);
    if (layouts === null || layouts.length === 0 || layouts[0].height <= 0) {
      clearGutterLayout();
      return;
    }
    copyGutterBlockAttrs(gutter, view, blockIndex);
    applyBlockHandleLayout(gutter, layouts[0]);
    for (let fragment = 1; fragment < layouts.length; fragment += 1) {
      const extra = fragmentGutterAt(fragment);
      copyGutterBlockAttrs(extra, view, blockIndex);
      applyBlockHandleLayout(extra, layouts[fragment]);
    }
    for (let index = layouts.length - 1; index < fragmentGutters.length; index += 1) {
      resetGutterChrome(fragmentGutters[index]);
    }
  };
  const scheduleLayout = (): void => {
    if (destroyed) {
      return;
    }
    scheduleFrame(view.dom.ownerDocument, () => {
      if (destroyed || !editorViewLive(view)) {
        return;
      }
      layoutFrame = null;
      relayout();
    });
  };

  const scrollTargets = new Set<HTMLElement>([
    ...scrollableAncestors(view.dom),
    ...scrollableAncestors(host),
  ]);
  const onScrollOrResize = (): void => {
    scheduleLayout();
    layoutTooltip();
  };
  const win = view.dom.ownerDocument.defaultView;
  for (const target of scrollTargets) {
    target.addEventListener('scroll', onScrollOrResize, { passive: true });
  }
  win?.addEventListener('resize', onScrollOrResize, { passive: true });

  const layoutTooltip = (): void => {
    if (tooltip.dataset.open !== 'true') {
      return;
    }
    const raw = Number(gutter.getAttribute('data-block-index'));
    const blockIndex = Number.isInteger(raw) ? raw : -1;
    const blockEl = blockIndex >= 0 ? blockContentElement(view, blockIndex) : null;
    const textLeft = blockEl instanceof HTMLElement ? blockEl.getBoundingClientRect().left : null;
    layoutBlockGripTooltip(grip, tooltip, textLeft, win);
  };

  const hideTooltip = (): void => {
    if (tooltipTimer !== null) {
      win?.clearTimeout(tooltipTimer);
      tooltipTimer = null;
    }
    tooltip.dataset.open = 'false';
    clearBlockGripTooltipLayout(tooltip);
  };
  const showTooltip = (immediate: boolean): void => {
    if (view.dom.ownerDocument.querySelector('[data-region="context-menu"]') !== null) {
      hideTooltip();
      return;
    }
    hideTooltip();
    const reveal = (): void => {
      tooltipTimer = null;
      tooltip.dataset.open = 'true';
      layoutTooltip();
      scheduleFrame(view.dom.ownerDocument, () => layoutTooltip());
    };
    if (immediate || win === null) {
      reveal();
      return;
    }
    tooltipTimer = win.setTimeout(reveal, GRIP_TOOLTIP_HOVER_MS);
  };

  const markGutterMenu = (open: boolean): void => {
    if (open) {
      gutter.setAttribute('data-menu-open', 'true');
      gutter.setAttribute('data-menu-control', 'grip');
      grip.setAttribute('aria-expanded', 'true');
    } else {
      gutter.removeAttribute('data-menu-open');
      gutter.removeAttribute('data-menu-control');
      grip.removeAttribute('aria-expanded');
    }
  };

  const closeMenu = (restoreFocus: boolean, unlock = true, caretToText = false): void => {
    const wasOpen = menuOpen;
    const blockIndex = Number(menu.root.dataset.blockIndex);
    menuOpen = false;
    menu.root.hidden = true;
    menu.root.remove();
    menu.search.value = '';
    focusedAction = null;
    menu.search.removeAttribute('aria-activedescendant');
    markGutterMenu(false);
    if (wasOpen && unlock) {
      lockBlockMenuGutter(view, null);
    }
    if (!restoreFocus || view.isDestroyed) {
      return;
    }
    const page = view.dom.closest('.page-sheet');
    if (page instanceof HTMLElement) {
      resetPageFocusToPointer(page);
    }
    // Esc puts the caret back in the block's text, not on the whole block.
    if (caretToText) {
      if (keyboardReturnCaret !== null) {
        const saved = keyboardReturnCaret;
        keyboardReturnCaret = null;
        const pos = Math.max(0, Math.min(saved, view.state.doc.content.size));
        let tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, pos));
        tr = setBlockHandleState(tr, { ...blockHandleState(view.state), anchor: null, from: null, to: null });
        view.dispatch(tr);
        dispatchHover(view, null, false);
      } else if (Number.isInteger(blockIndex) && blockIndex >= 0 && blockIndex < view.state.doc.childCount) {
        const { selection } = view.state;
        const caretInBlock = selection instanceof TextSelection
          && selection.empty
          && selection.$from.index(0) === blockIndex;
        if (!caretInBlock) {
          const pos = blockPosAtIndex(view.state.doc, blockIndex);
          const node = view.state.doc.child(blockIndex);
          const caret = Selection.near(view.state.doc.resolve(Math.min(pos + 1, pos + node.nodeSize - 1)));
          let tr = view.state.tr.setSelection(caret);
          tr = setBlockHandleState(tr, { ...blockHandleState(view.state), anchor: null, from: null, to: null });
          view.dispatch(tr);
        }
      }
    }
    view.focus();
  };

  const paintMenu = (blockIndex: number): void => {
    const mode = menu.root.dataset.input === 'keyboard' ? 'keyboard' : 'pointer';
    focusedAction = paintBlockMenu(
      menu,
      view.state,
      blockIndex,
      menu.search.value,
      mode,
      focusedAction,
    );
  };

  const returnFocusToCaret = (): void => {
    const pos = keyboardReturnCaret;
    keyboardReturnCaret = null;
    dispatchHover(view, null, false);
    if (pos === null || view.isDestroyed) {
      return;
    }
    const { doc } = view.state;
    const clamped = Math.max(0, Math.min(pos, doc.content.size));
    let tr = view.state.tr.setSelection(TextSelection.create(doc, clamped));
    tr = setBlockHandleState(tr, { ...blockHandleState(view.state), anchor: null, from: null, to: null });
    view.dispatch(tr);
    view.focus();
    if (view.dom instanceof HTMLElement) {
      commitPageKeyboardFocus(view.dom);
    }
  };

  const openMenu = (blockIndex: number, inputMode: 'pointer' | 'keyboard' = 'pointer'): void => {
    if (blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
      return;
    }
    menuOpen = true;
    focusedAction = null;
    menu.search.value = '';
    menu.root.dataset.input = inputMode;
    paintBlockMenu(menu, view.state, blockIndex, '', inputMode, null);
    if (!menu.root.isConnected) {
      layer.append(menu.root);
    }
    menu.root.hidden = false;
    const gripRect = grip.getBoundingClientRect();
    const menuRect = menu.root.getBoundingClientRect();
    const gap = 8;
    const width = menuRect.width > 0 ? menuRect.width : 280;
    const height = menuRect.height > 0 ? menuRect.height : 240;
    const viewWidth = win?.innerWidth ?? gripRect.right + width;
    const viewHeight = win?.innerHeight ?? gripRect.bottom + height;
    let left = gripRect.right + gap;
    let top = gripRect.top;
    if (left + width > viewWidth) {
      left = Math.max(gap, gripRect.left - width - gap);
    }
    if (top + height > viewHeight) {
      top = Math.max(gap, viewHeight - height - gap);
    }
    menu.root.style.setProperty('--block-menu-left', `${left}px`);
    menu.root.style.setProperty('--block-menu-top', `${top}px`);
    markGutterMenu(true);
    lockBlockMenuGutter(view, blockIndex);
    menu.search.focus();
  };

  const runAction = (actionId: string): void => {
    const blockIndex = Number(menu.root.dataset.blockIndex);
    if (!Number.isInteger(blockIndex)) {
      closeMenu(true);
      return;
    }
    const select = selectBlockByIndex(view.state, blockIndex, false);
    if (select !== null) {
      view.dispatch(select);
    }
    applyBlockMenuAction(view.state, blockIndex, actionId, (tr) => {
      view.dispatch(tr);
    }, view);
    closeMenu(true);
  };

  gutter.addEventListener('mouseenter', () => {
    if (blockMenuLocks.has(view)) {
      return;
    }
    const index = activeBlockHandleIndex(view.state);
    if (index !== null) {
      dispatchHover(view, index, true);
    }
  });
  gutter.addEventListener('mouseleave', (event) => {
    if (menuOpen || blockMenuLocks.has(view)) {
      return;
    }
    const index = activeBlockHandleIndex(view.state);
    const blockEl = index === null ? null : blockContentElement(view, index);
    const related = event.relatedTarget;
    if (related instanceof Node && blockEl !== null) {
      if (blockEl === related || blockEl.contains(related)) {
        return;
      }
    }
    if (related instanceof Node && (gutter.contains(related) || menu.root.contains(related))) {
      return;
    }
    if (blockHandleState(view.state).drag === null) {
      clearBlockHoverUnlessCaretInside(view);
    }
  });
  add.addEventListener('mousedown', (event) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    gutter.dataset.input = 'pointer';
    const blockIndex = Number(gutter.getAttribute('data-block-index'));
    if (!Number.isInteger(blockIndex)) {
      return;
    }
    closeMenu(false);
    const tr = insertEmptyBlockWithSlashMenu(view.state, blockIndex, 'below');
    if (tr === null) {
      return;
    }
    view.dispatch(tr);
    view.focus();
    // The insert resets hover, so without a lock the controls vanish as the menu opens.
    // Keep them on the new block, with + pressed, until that slash menu closes.
    if (slashMenuOpenWithoutSlash(view.state)) {
      lockBlockMenuGutter(view, blockIndex + 1, 'slash', 'add');
    }
  });
  gutter.addEventListener('mousedown', (event) => {
    if (event.button !== 0) {
      return;
    }
    const target = eventElement(event.target);
    if (target === null) {
      return;
    }
    if (target.closest('.block-gutter-add') !== null) {
      return;
    }
    gutter.dataset.input = 'pointer';
    const blockIndex = Number(gutter.getAttribute('data-block-index'));
    if (!Number.isInteger(blockIndex)) {
      return;
    }
    if (menuOpen) {
      closeMenu(false);
    }
    blockHandleMouseDown(view, event, blockIndex, null);
  });

  const gutterBlockIndex = (): number => {
    const raw = Number(gutter.getAttribute('data-block-index'));
    return Number.isInteger(raw) ? raw : -1;
  };

  const openAddBelowFromKeyboard = (blockIndex: number): void => {
    if (blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
      return;
    }
    gutter.dataset.input = 'keyboard';
    closeMenu(false);
    const tr = insertEmptyBlockWithSlashMenu(view.state, blockIndex, 'below');
    if (tr === null) {
      return;
    }
    view.dispatch(tr);
    view.focus();
    keyboardReturnCaret = null;
    if (slashMenuOpenWithoutSlash(view.state)) {
      lockBlockMenuGutter(view, blockIndex + 1, 'slash', 'add');
    }
  };

  const handleGutterButtonKeydown = (event: KeyboardEvent, control: HTMLButtonElement): void => {
    if (menuOpen && control === grip) {
      return;
    }
    const blockIndex = gutterBlockIndex();
    if (blockIndex < 0) {
      return;
    }
    gutter.dataset.input = 'keyboard';
    if (event.key === 'Escape' && !menuOpen) {
      const contextOpen = view.dom.ownerDocument.querySelector('[data-region="context-menu"]') !== null;
      if (contextOpen) {
        event.preventDefault();
        event.stopPropagation();
        requestContextMenuDismiss();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      returnFocusToCaret();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (control === grip) {
        const tr = selectBlockByIndex(view.state, blockIndex, false);
        if (tr !== null) {
          view.dispatch(tr);
        }
        view.focus();
      } else {
        openAddBelowFromKeyboard(blockIndex);
      }
      return;
    }
    if (!menuOpen) {
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        if (control === grip) {
          event.preventDefault();
          add.focus();
        }
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        if (control === add) {
          event.preventDefault();
          grip.focus();
        }
      }
    }
  };

  add.addEventListener('keydown', (event) => {
    if (event.currentTarget === add) {
      handleGutterButtonKeydown(event, add);
    }
  });
  grip.addEventListener('keydown', (event) => {
    if (event.currentTarget === grip) {
      handleGutterButtonKeydown(event, grip);
    }
  });
  const onGutterContextMenu = (event: Event) => {
    if (!(event instanceof MouseEvent) || destroyed || view.isDestroyed) {
      return;
    }
    hideTooltip();
    const target = eventElement(event.target);
    if (target === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (menuOpen) {
      closeMenu(false);
    }
    let blockIndex = gutterBlockIndex();
    if (blockIndex < 0) {
      const handle = target.closest('[data-block-index]');
      if (handle instanceof HTMLElement) {
        const raw = Number(handle.dataset.blockIndex);
        if (Number.isInteger(raw)) {
          blockIndex = raw;
        }
      }
    }
    if (blockIndex < 0) {
      const hit = blockIndexAtClientPoint(view, event.clientX, event.clientY);
      if (hit !== null) {
        blockIndex = hit;
      }
    }
    if (blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
      return;
    }
    const gripBeforeOpen = selectedBlockIndices(view.state);
    if (
      gripBeforeOpen.length <= 1
      && !multiBlockSelectionIncludes(view.state, blockIndex)
    ) {
      const tr = selectBlockByIndex(view.state, blockIndex, false);
      if (tr !== null) {
        view.dispatch(markPreventEditorScrollToSelection(tr.setMeta('pointer', true)).setMeta('uiEvent', 'contextmenu'));
        clearNativeTextSelection(view);
      }
    }
    const detail: OpenGripContextMenuDetail = {
      blockIndex,
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
      keyboard: false,
      selectionAnchor: view.state.selection.anchor,
      selectionHead: view.state.selection.head,
    };
    view.dom.dispatchEvent(new CustomEvent(OPEN_GRIP_CONTEXT_MENU, { detail, bubbles: true }));
  };
  gutter.addEventListener('contextmenu', onGutterContextMenu);
  layer.addEventListener('contextmenu', onGutterContextMenu);

  const focusFromCommand = (blockIndex: number, caretPos: number): void => {
    keyboardReturnCaret = caretPos;
    dispatchHover(view, blockIndex, true);
    const focusGrip = (): void => {
      gutter.dataset.input = 'keyboard';
      grip.focus();
    };
    relayout();
    scheduleFrame(view.dom.ownerDocument, focusGrip);
  };

  registerBlockHandleKeyboard(view, { focusFromCommand });

  for (const control of [add, grip]) {
    control.addEventListener('focus', () => {
      gutter.dataset.input = 'keyboard';
    });
    control.addEventListener('pointerdown', () => {
      gutter.dataset.input = 'pointer';
    });
  }
  grip.addEventListener('mousedown', () => {
    hideTooltip();
  });
  grip.addEventListener('mouseenter', () => {
    showTooltip(false);
  });
  grip.addEventListener('mouseleave', hideTooltip);
  grip.addEventListener('focus', () => {
    showTooltip(true);
  });
  grip.addEventListener('blur', hideTooltip);

  menu.search.addEventListener('input', () => {
    const blockIndex = Number(menu.root.dataset.blockIndex);
    if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
      return;
    }
    focusedAction = null;
    paintMenu(blockIndex);
  });
  menu.search.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      menu.root.dataset.input = 'keyboard';
      const ids = blockMenuOptionIds(menu.list);
      if (ids.length === 0) {
        return;
      }
      const current = focusedAction === null ? -1 : ids.indexOf(focusedAction);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = current === -1
        ? (delta > 0 ? 0 : ids.length - 1)
        : (current + delta + ids.length) % ids.length;
      focusedAction = ids[next] ?? null;
      const blockIndex = Number(menu.root.dataset.blockIndex);
      if (Number.isInteger(blockIndex)) {
        paintMenu(blockIndex);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const ids = blockMenuOptionIds(menu.list);
      const chosen = focusedAction !== null && ids.includes(focusedAction) ? focusedAction : ids[0];
      if (chosen !== undefined) {
        runAction(chosen);
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true, true, true);
    }
  });
  menu.list.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });
  menu.list.addEventListener('click', (event) => {
    const target = eventElement(event.target);
    if (target === null) {
      return;
    }
    const row = target.closest('.block-menu-action');
    if (!(row instanceof HTMLElement)) {
      return;
    }
    if (row.getAttribute('aria-disabled') === 'true') {
      return;
    }
    const actionId = row.dataset.action;
    if (actionId === undefined) {
      return;
    }
    runAction(actionId);
  });
  menu.list.addEventListener('mousemove', (event) => {
    const target = eventElement(event.target);
    if (target === null || target.closest('.block-menu-action') === null) {
      return;
    }
    if (menu.root.dataset.input === 'pointer' && focusedAction === null) {
      return;
    }
    menu.root.dataset.input = 'pointer';
    focusedAction = null;
    const blockIndex = Number(menu.root.dataset.blockIndex);
    if (Number.isInteger(blockIndex) && blockIndex >= 0 && blockIndex < view.state.doc.childCount) {
      paintMenu(blockIndex);
    }
  });
  // Same rule as the context menu and the slash menu: any press or right-click
  // outside the menu closes it, and so does the window losing focus.
  // A left press on this gutter's own buttons is left to their handlers.
  const stopOutsidePress = watchOutsidePress(win ?? doc, {
    isOpen: () => menuOpen,
    isInside(target, event) {
      if (target !== null && menu.root.contains(target)) {
        return true;
      }
      const button = event instanceof MouseEvent ? event.button : 0;
      return event.type !== 'contextmenu' && button === 0 && target instanceof Element
        && target.closest('.block-gutter-button') !== null && gutter.contains(target);
    },
    onOutside() {
      closeMenu(false);
    },
  });

  const sync = (editorView: EditorView): void => {
    if (destroyed) {
      return;
    }
    const pluginState = blockHandleState(editorView.state);
    const dragActive = pluginState.drag !== null || editorView.dom.hasAttribute('data-block-drag');
    if (dragActive) {
      if (menuOpen) {
        closeMenu(false, false);
        clearBlockMenuLock(editorView);
      }
      layer.hidden = true;
      layer.setAttribute('data-block-drag', 'true');
      clearGutterLayout();
      return;
    }
    layer.hidden = false;
    layer.removeAttribute('data-block-drag');
    let locked = blockMenuLockIndex(editorView);
    if (locked !== null && locked >= editorView.state.doc.childCount) {
      clearBlockMenuLock(editorView);
      locked = null;
    }
    const index = locked ?? activeBlockHandleIndex(editorView.state);
    if (index === null || index < 0 || index >= editorView.state.doc.childCount) {
      if (menuOpen) {
        closeMenu(false, false);
        clearBlockMenuLock(editorView);
      }
      gutter.removeAttribute('data-menu-open');
      gutter.removeAttribute('data-menu-control');
      clearGutterLayout();
      return;
    }
    const control = locked === null ? null : blockMenuLockInfo.get(editorView)?.control ?? null;
    if (locked === null && !menuOpen) {
      gutter.removeAttribute('data-menu-open');
      gutter.removeAttribute('data-menu-control');
    } else if (locked !== null && control !== null) {
      gutter.setAttribute('data-menu-open', 'true');
      gutter.setAttribute('data-menu-control', control);
    } else if (locked !== null) {
      const info = blockMenuLockInfo.get(editorView);
      if (info?.owner === 'context') {
        gutter.setAttribute('data-menu-open', 'context');
        gutter.removeAttribute('data-menu-control');
      } else {
        gutter.removeAttribute('data-menu-open');
        gutter.removeAttribute('data-menu-control');
      }
    }
    const node = editorView.state.doc.child(index);
    gutter.hidden = false;
    gutter.setAttribute('data-block-index', String(index));
    gutter.setAttribute('data-hover-active', 'true');
    if (blockIsSelected(blockHandleState(editorView.state), index)) {
      gutter.setAttribute('data-block-selected', 'true');
    } else {
      gutter.removeAttribute('data-block-selected');
    }
    applyHandleBlockAttrs(gutter, node, editorView);
    if (menuOpen) {
      const menuIndex = Number(menu.root.dataset.blockIndex);
      if (menuIndex === index) {
        paintMenu(index);
      }
    }
    scheduleLayout();
  };

  blockMenuSyncs.set(view, sync);
  const overlay: BlockHandleOverlay = {
    sync,
    openSearchMenu: openMenu,
    destroy(): void {
      destroyed = true;
      hideTooltip();
      unregisterBlockHandleKeyboard(view);
      blockMenuSyncs.delete(view);
      clearBlockMenuLock(view);
      stopOutsidePress();
      if (layoutFrame !== null) {
        win?.cancelAnimationFrame(layoutFrame);
      }
      for (const target of scrollTargets) {
        target.removeEventListener('scroll', onScrollOrResize);
      }
      win?.removeEventListener('resize', onScrollOrResize);
      gutter.removeEventListener('contextmenu', onGutterContextMenu);
      layer.removeEventListener('contextmenu', onGutterContextMenu);
      layer.remove();
      blockHandleOverlays.delete(view);
    },
  };
  blockHandleOverlays.set(view, overlay);
  return overlay;
}

/** Opens the legacy searchable grip menu (tests and migration only). */
export function openLegacyBlockSearchMenu(
  view: EditorView,
  blockIndex: number,
  inputMode: 'pointer' | 'keyboard' = 'pointer',
): void {
  blockHandleOverlays.get(view)?.openSearchMenu(blockIndex, inputMode);
}

export function blockHandleKeymap(): Record<string, Command> {
  return {
    Escape: selectCaretBlockCommand(),
    [BLOCK_HANDLE_FOCUS_BINDING]: focusBlockHandleCommand(),
    ...blockMoveKeymap(),
  };
}

export { BLOCK_HANDLE_FOCUS_BINDING } from './keymap/block-handle-keyboard.js';

const GRIP_MODIFIER_KEYS = new Set(['Control', 'Shift', 'Meta', 'Alt']);

function gripModifierSelectHeld(doc: Document): boolean {
  return doc.documentElement.dataset.gripModifierSelect === 'true';
}

function setGripModifierSelectHeld(doc: Document, held: boolean): void {
  if (held) {
    doc.documentElement.dataset.gripModifierSelect = 'true';
  } else {
    delete doc.documentElement.dataset.gripModifierSelect;
  }
}

function refreshGripModifierSelect(doc: Document, event: KeyboardEvent): void {
  setGripModifierSelectHeld(doc, event.ctrlKey || event.metaKey || event.shiftKey);
}

export function blockHandlePlugin(): Plugin {
  let overlay: BlockHandleOverlay | null = null;
  return new Plugin({
    key: blockHandlePluginKey,
    state: {
      init() {
        return emptyBlockHandleState();
      },
      apply(tr, value) {
        const meta = tr.getMeta(blockHandlePluginKey);
        if (meta !== undefined) {
          return meta as BlockHandleState;
        }
        const hold = tr.getMeta('paragraphDialogHoldBlocks');
        if (hold === true) {
          return { ...value, retainForParagraphDialog: true };
        }
        if (hold === false) {
          return emptyBlockHandleState();
        }
        if (tr.docChanged) {
          const drag = value.drag;
          return {
            ...emptyBlockHandleState(),
            drag,
            retainForParagraphDialog: false,
          };
        }
        if (tr.selectionSet && !tr.getMeta('blockHandleKeep') && !value.retainForParagraphDialog) {
          return {
            ...emptyBlockHandleState(),
            drag: value.drag,
          };
        }
        return value;
      },
    },
    props: {
      decorations(state) {
        return blockDecorations(state);
      },
      handleKeyDown(view, event) {
        if (event.key !== 'Backspace' && event.key !== 'Delete') {
          return false;
        }
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
          return false;
        }
        if (view.dom.ownerDocument.querySelector('[data-equation-dialog]') !== null) {
          return false;
        }
        let indices = selectedBlockIndices(view.state);
        if (isNodeSelection(view.state.selection)) {
          const node = view.state.selection.node;
          if (node.type.name === 'page_break' || node.type.name === 'horizontal_rule') {
            const index = view.state.selection.$from.index(0);
            if (index >= 0 && index < view.state.doc.childCount) {
              indices = [index];
            }
          }
        }
        if (indices.length === 0 && isNodeSelection(view.state.selection)) {
          const node = view.state.selection.node;
          if (node.type.name === 'structured_block'
            || node.type.name === 'foreign_block'
            || node.type.name === 'page_break'
            || node.type.name === 'horizontal_rule') {
            const index = view.state.selection.$from.index(0);
            if (index >= 0 && index < view.state.doc.childCount) {
              indices = [index];
            }
          }
        }
        if (indices.length === 0) {
          return false;
        }
        if (!deleteSelectedBlocksCommand()(view.state, view.dispatch)) {
          return false;
        }
        event.preventDefault();
        return true;
      },
      handleDOMEvents: {
        mousemove(view, event) {
          if (blockMenuLockOwner(view) === 'context'
            && view.dom.ownerDocument.querySelector('[data-region="context-menu"]') === null) {
            // The context menu closed without telling the editor. Let hover follow the pointer again.
            lockBlockMenuGutter(view, null, 'context');
          }
          if (!(event.target instanceof HTMLElement) || blockMenuLocks.has(view)) {
            return false;
          }
          if (event.target.closest('.block-handle') !== null) {
            return false;
          }
          const index = hoverBlockIndexFromPointer(view, event);
          const handleState = blockHandleState(view.state);
          if (index !== null) {
            dispatchHover(view, index, false);
          } else if (
            !handleState.hoverPinned
            && handleState.drag === null
            && !gripModifierSelectHeld(view.dom.ownerDocument)
          ) {
            clearBlockHoverUnlessCaretInside(view);
          }
          return false;
        },
        mouseleave(view, event) {
          const current = blockHandleState(view.state);
          if (current.drag !== null || current.hoverPinned || blockMenuLocks.has(view)) {
            return false;
          }
          const related = event.relatedTarget;
          if (related instanceof Node) {
            if (view.dom.contains(related)) {
              return false;
            }
            if (related instanceof HTMLElement && related.closest('.block-handle-layer') !== null) {
              return false;
            }
          }
          clearBlockHoverUnlessCaretInside(view);
          return false;
        },
        mousedown(view, event) {
          if (!(event.target instanceof HTMLElement)) {
            return false;
          }
          if (event.target.closest('.block-handle') !== null) {
            return true;
          }
          if (event.button === 2) {
            return false;
          }
          if (event.target.closest('[data-global-toolbar-row], [data-region="band-toolbar"]') !== null) {
            return false;
          }
          if (event.button === 0 && !event.altKey) {
            const breakIndex = pageBreakIndexAtClientPoint(view, event.clientX, event.clientY)
              ?? pageBreakIndexBesideGap(view, event.target, event.clientX, event.clientY);
            if (breakIndex !== null) {
              blockHandleMouseDown(view, event, breakIndex, null);
              return true;
            }
            const modKey = event.ctrlKey || event.metaKey;
            const rangeKey = event.shiftKey;
            const chromeIndex = blockIndexAtClientPoint(view, event.clientX, event.clientY);
            if (chromeIndex !== null) {
              if (modKey || rangeKey) {
                blockHandleMouseDown(view, event, chromeIndex, null);
                return true;
              }
              if (event.target instanceof HTMLElement) {
                const inText = event.target.closest(
                  'p, h1, h2, h3, h4, h5, h6, blockquote, pre, li, .table-cell-input, [data-nested-editable]',
                ) !== null;
                if (!inText) {
                  // Column padding and the gap under a column keep a text caret.
                  // Selecting the column here would steal that click.
                  if (event.target.closest('.columns-block') !== null) {
                    return false;
                  }
                  const columnsNode = view.state.doc.child(chromeIndex);
                  if (
                    columnsNode.type.name === 'structured_block'
                    && columnsNode.attrs.blockType === 'columns'
                  ) {
                    const columnContent = blockContentElement(view, chromeIndex);
                    const columnRect = columnContent?.getBoundingClientRect();
                    if (columnRect !== undefined && event.clientY > columnRect.bottom + 2) {
                      return false;
                    }
                  }
                  blockHandleMouseDown(view, event, chromeIndex, null);
                  return true;
                }
              }
            }
          }
          if (pageBreakIndexAtClientPoint(view, event.clientX, event.clientY) !== null
            || pageBreakIndexBesideGap(view, event.target, event.clientX, event.clientY) !== null) {
            return false;
          }
          if (
            blockSelectionIsActive(view.state)
            && !event.ctrlKey
            && !event.metaKey
            && !event.shiftKey
          ) {
            clearBlockSelectionForPointerClick(view, event);
          }
          return false;
        },
        keydown(view, event) {
          refreshGripModifierSelect(view.dom.ownerDocument, event);
          if (blockHandleState(view.state).drag !== null || blockMenuLocks.has(view)) {
            return false;
          }
          if (GRIP_MODIFIER_KEYS.has(event.key)) {
            return false;
          }
          if (!(event.target instanceof HTMLElement)) {
            return false;
          }
          if (event.target.closest('.block-handle') !== null) {
            return false;
          }
          if (!gripModifierSelectHeld(view.dom.ownerDocument)) {
            dispatchHover(view, null, false);
          }
          return false;
        },
      },
    },
    view(editorView) {
      overlay = mountBlockHandleOverlay(editorView);
      overlay.sync(editorView);
      const doc = editorView.dom.ownerDocument;
      const onModifierKey = (event: KeyboardEvent) => {
        refreshGripModifierSelect(doc, event);
      };
      doc.addEventListener('keydown', onModifierKey, true);
      doc.addEventListener('keyup', onModifierKey, true);
      return {
        update(view, prevState) {
          const handleSame = blockHandleState(view.state).hoverBlock === blockHandleState(prevState).hoverBlock
            && blockHandleState(view.state).hoverPinned === blockHandleState(prevState).hoverPinned
            && blockHandleState(view.state).drag === blockHandleState(prevState).drag;
          if (view.state.doc.eq(prevState.doc)
            && view.state.selection.eq(prevState.selection)
            && handleSame) {
            return;
          }
          overlay?.sync(view);
        },
        destroy() {
          doc.removeEventListener('keydown', onModifierKey, true);
          doc.removeEventListener('keyup', onModifierKey, true);
          setGripModifierSelectHeld(doc, false);
          overlay?.destroy();
          overlay = null;
        },
      };
    },
  });
}
