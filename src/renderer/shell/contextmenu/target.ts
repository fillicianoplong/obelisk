import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { blockHandleState, blockIndexAtPos, blockPosAtIndex, dropIndexFromClientY } from '../../editor/block-handle-plugin.js';
import { posAtCoordsForEditor } from '../../editor/layout/page-pointer.js';
import { linkAround } from '../../editor/link/commands.js';
import type { ContextTargetKind } from './model.js';

export type ContextBlockType =
  | 'paragraph'
  | 'heading'
  | 'bulleted-list'
  | 'numbered-list'
  | 'checklist'
  | 'quote'
  | 'code'
  | 'divider'
  | 'page-break'
  | string;

export type InsertBlockSide = 'above' | 'below';

export interface ContextMenuTarget {
  kind: ContextTargetKind;
  blockType: ContextBlockType;
  blockIndex: number | null;
  clientX: number;
  clientY: number;
  screenX?: number;
  screenY?: number;
  keyboard: boolean;
  selectionAnchor: number;
  selectionHead: number;
  /** Active grip-selected block indices when the menu opened. */
  gripBlockIndices?: readonly number[];
  /** Upper half of the nearest block inserts above it. Lower half inserts below. */
  insertSide: InsertBlockSide;
}

const FOREIGN_KIND: Record<string, ContextTargetKind> = {
  table: 'table-cell',
  image: 'image',
  equation: 'equation-block',
  formula: 'equation-block',
  column: 'column-row',
  columns: 'column-row',
  drawing: 'drawing-pad',
  diagram: 'diagram',
  signature: 'signature',
};

const TEXT_CONTENT_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, pre, li';

const TEXT_MENU_BLOCKS = new Set<ContextBlockType>([
  'paragraph',
  'heading',
  'bulleted-list',
  'numbered-list',
  'checklist',
  'quote',
  'code',
]);

function elementFromTarget(target: EventTarget | null): HTMLElement | null {
  if (typeof HTMLElement === 'undefined') {
    return null;
  }
  if (target instanceof HTMLElement) {
    return target;
  }
  if (target instanceof Node && target.parentElement instanceof HTMLElement) {
    return target.parentElement;
  }
  return null;
}

export function pointerInTextContent(domTarget: EventTarget | null): boolean {
  const element = elementFromTarget(domTarget);
  if (element === null) {
    return false;
  }
  return element.closest(TEXT_CONTENT_SELECTOR) !== null;
}

function foreignKind(blockType: string): ContextTargetKind {
  return FOREIGN_KIND[blockType] ?? 'block';
}

function inlineKindFromDom(target: EventTarget | null): ContextTargetKind | null {
  const element = elementFromTarget(target);
  if (element === null) {
    return null;
  }
  if (element.closest('[data-link], a[data-href]') !== null) {
    return 'link';
  }
  if (element.closest('[data-inline-equation]') !== null) {
    return 'inline-equation';
  }
  if (element.closest('[data-date-time]') !== null) {
    return 'date-time';
  }
  if (element.closest('[data-table-cell]') !== null) {
    return 'table-cell';
  }
  return null;
}

export function pointerOpensBlockMenu(target: EventTarget | null): boolean {
  const element = elementFromTarget(target);
  if (element === null) {
    return false;
  }
  if (element.closest('.block-handle') !== null) {
    return true;
  }
  if (element.closest('[data-region="page-editor"]') === null) {
    return false;
  }
  if (element.closest(TEXT_CONTENT_SELECTOR) !== null) {
    return false;
  }
  if (element.closest('[data-table-cell]') !== null || element.closest('.table-block') !== null) {
    return false;
  }
  return true;
}

export function proseBlockType(node: ProseNode): ContextBlockType {
  switch (node.type.name) {
    case 'paragraph':
      return 'paragraph';
    case 'heading':
      return 'heading';
    case 'bullet_list':
      return 'bulleted-list';
    case 'ordered_list':
      return 'numbered-list';
    case 'checklist':
      return 'checklist';
    case 'blockquote':
      return 'quote';
    case 'code_block':
      return 'code';
    case 'horizontal_rule':
      return 'divider';
    case 'page_break':
      return 'page-break';
    case 'foreign_block':
      return typeof node.attrs.blockType === 'string' ? node.attrs.blockType : 'unknown';
    case 'structured_block':
      return typeof node.attrs.blockType === 'string' ? node.attrs.blockType : 'unknown';
    default:
      return 'paragraph';
  }
}

function blockSelectionActive(state: EditorState): boolean {
  return state.selection instanceof NodeSelection && state.selection.$anchor.depth === 0;
}

function clampTopLevelBlockIndex(doc: ProseNode, index: number): number {
  if (doc.childCount === 0) {
    return 0;
  }
  return Math.max(0, Math.min(index, doc.childCount - 1));
}

function blockIndexAtPointer(view: EditorView, clientX: number, clientY: number): number {
  const { doc } = view.state;
  const hit = (() => {
    try {
      return posAtCoordsForEditor(view, clientX, clientY);
    } catch {
      return null;
    }
  })();
  if (hit !== null) {
    return clampTopLevelBlockIndex(doc, blockIndexAtPos(doc, hit.pos));
  }
  const hover = blockHandleState(view.state).hoverBlock;
  if (hover !== null) {
    return clampTopLevelBlockIndex(doc, hover);
  }
  if (doc.childCount === 0) {
    return 0;
  }
  const drop = dropIndexFromClientY(view, clientY);
  return clampTopLevelBlockIndex(doc, drop >= doc.childCount ? doc.childCount - 1 : drop);
}

export function insertSideForClientY(blockTop: number, blockHeight: number, clientY: number): InsertBlockSide {
  if (blockHeight <= 0) {
    return clientY < blockTop ? 'above' : 'below';
  }
  const mid = blockTop + blockHeight / 2;
  return clientY < mid ? 'above' : 'below';
}

export function insertSideForBlock(view: EditorView, blockIndex: number, clientY: number): InsertBlockSide {
  if (blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
    return 'below';
  }
  const dom = view.nodeDOM(blockPosAtIndex(view.state.doc, blockIndex));
  if (!(dom instanceof HTMLElement)) {
    return 'below';
  }
  const rect = dom.getBoundingClientRect();
  return insertSideForClientY(rect.top, rect.height, clientY);
}

function selectionBounds(state: EditorState): Pick<ContextMenuTarget, 'selectionAnchor' | 'selectionHead'> {
  return { selectionAnchor: state.selection.anchor, selectionHead: state.selection.head };
}

function targetForForeign(blockType: string, blockIndex: number, coords: {
  clientX: number;
  clientY: number;
  keyboard: boolean;
}, selection: Pick<ContextMenuTarget, 'selectionAnchor' | 'selectionHead'>, insertSide: InsertBlockSide): ContextMenuTarget {
  return {
    kind: foreignKind(blockType),
    blockType,
    blockIndex,
    clientX: coords.clientX,
    clientY: coords.clientY,
    keyboard: coords.keyboard,
    insertSide,
    ...selection,
  };
}

function kindForBlockType(blockType: ContextBlockType, domTarget: EventTarget | null): ContextTargetKind {
  const element = elementFromTarget(domTarget);
  if (element !== null && element.closest('[data-table-cell]') !== null) {
    return 'table-cell';
  }
  if (blockType === 'table') {
    if (element === null || element.closest('.table-block, .block-handle, .block-gutter') !== null) {
      return 'table-cell';
    }
    return 'block';
  }
  if (FOREIGN_KIND[blockType] !== undefined) {
    return foreignKind(blockType);
  }
  return 'block';
}

function textSelectionMenu(
  state: EditorState,
  blockType: ContextBlockType,
  domTarget: EventTarget | null,
): boolean {
  if (blockSelectionActive(state)) {
    return false;
  }
  if (!(state.selection instanceof TextSelection)) {
    return false;
  }
  if (pointerOpensBlockMenu(domTarget) || inlineKindFromDom(domTarget) !== null) {
    return false;
  }
  if (!TEXT_MENU_BLOCKS.has(blockType)) {
    return false;
  }
  if (!state.selection.empty) {
    return true;
  }
  return pointerInTextContent(domTarget);
}

export function resolveMenuKind(
  state: EditorState,
  blockType: ContextBlockType,
  domTarget: EventTarget | null,
  keyboard = false,
): ContextTargetKind {
  if (textSelectionMenu(state, blockType, domTarget)) {
    return 'text';
  }
  if (keyboard) {
    const link = linkAround(state);
    if (link !== null) {
      return 'link';
    }
    if (blockSelectionActive(state)) {
      return kindForBlockType(blockType, domTarget);
    }
    const index = state.selection.$head.index(0);
    const node = state.doc.child(index);
  const atBlockType = proseBlockType(node);
    return kindForBlockType(atBlockType, domTarget);
  }
  const inline = inlineKindFromDom(domTarget);
  if (inline !== null) {
    return inline;
  }
  if (blockSelectionActive(state)) {
    return kindForBlockType(blockType, domTarget);
  }
  return kindForBlockType(blockType, domTarget);
}

/** The top-level index of the image block under the pointer, read from the DOM so a layout gap can't pick the block above. */
export function imageBlockIndexFromDom(view: EditorView, domTarget: EventTarget | null): number | null {
  const element = elementFromTarget(domTarget);
  const shell = element?.closest('.canvas-object-shell');
  const imageEl = element?.closest('.image-block, .canvas-object-image')
    ?? (shell instanceof HTMLElement && shell.querySelector('.canvas-object-image') !== null ? shell : null);
  if (!(imageEl instanceof HTMLElement) || !view.dom.contains(imageEl)) {
    return null;
  }
  const host = imageEl.closest('.image-block, .canvas-block');
  if (!(host instanceof HTMLElement) || !view.dom.contains(host)) {
    return null;
  }
  try {
    const pos = view.posAtDOM(host, 0);
    if (pos < 0) {
      return null;
    }
    const index = view.state.doc.resolve(pos).index(0);
    const node = view.state.doc.maybeChild(index);
    if (node === null || node.type.name !== 'structured_block') {
      return null;
    }
    const blockType = String(node.attrs.blockType ?? '');
    if (blockType === 'image') {
      return index;
    }
    const onCanvasImage = imageEl.classList.contains('canvas-object-image')
      || imageEl.querySelector('.canvas-object-image') !== null;
    return blockType === 'canvas' && onCanvasImage ? index : null;
  } catch {
    return null;
  }
}

function tableBlockIndexFromDom(view: EditorView, domTarget: EventTarget | null): number | null {
  const element = elementFromTarget(domTarget);
  const host = element?.closest('.table-block');
  if (!(host instanceof HTMLElement) || !view.dom.contains(host)) {
    return null;
  }
  try {
    const pos = view.posAtDOM(host, 0);
    if (pos < 0) {
      return null;
    }
    return view.state.doc.resolve(pos).index(0);
  } catch {
    return null;
  }
}

export function resolveContextTarget(
  view: EditorView,
  clientX: number,
  clientY: number,
  domTarget: EventTarget | null,
  keyboard: boolean,
): ContextMenuTarget {
  const selection = selectionBounds(view.state);
  if (!keyboard) {
    const tableIndex = tableBlockIndexFromDom(view, domTarget);
    if (tableIndex !== null) {
      const tableNode = view.state.doc.child(tableIndex);
      return {
        kind: 'table-cell',
        blockType: proseBlockType(tableNode),
        blockIndex: tableIndex,
        clientX,
        clientY,
        keyboard,
        insertSide: insertSideForBlock(view, tableIndex, clientY),
        ...selection,
      };
    }
  }
  const imageIndex = keyboard ? null : imageBlockIndexFromDom(view, domTarget);
  if (imageIndex !== null) {
    return targetForForeign(
      'image',
      imageIndex,
      { clientX, clientY, keyboard },
      selection,
      insertSideForBlock(view, imageIndex, clientY),
    );
  }
  const blockIndex = keyboard
    ? (blockSelectionActive(view.state)
      ? view.state.selection.$anchor.index(0)
      : view.state.selection.$head.index(0))
    : (imageIndex ?? blockIndexAtPointer(view, clientX, clientY));
  const insertSide = insertSideForBlock(view, blockIndex, clientY);
  const node = view.state.doc.child(blockIndex);
  const blockType = proseBlockType(node);
  if (node.type.name === 'foreign_block' || node.type.name === 'structured_block') {
    const foreignType = String(node.attrs.blockType);
    if (FOREIGN_KIND[foreignType] !== undefined) {
      return targetForForeign(foreignType, blockIndex, { clientX, clientY, keyboard }, selection, insertSide);
    }
    const kind = resolveMenuKind(view.state, blockType, keyboard ? null : domTarget, keyboard);
    return {
      kind,
      blockType,
      blockIndex,
      clientX,
      clientY,
      keyboard,
      insertSide,
      ...selection,
    };
  }
  const kind = resolveMenuKind(view.state, blockType, keyboard ? null : domTarget, keyboard);
  return {
    kind,
    blockType,
    blockIndex,
    clientX,
    clientY,
    keyboard,
    insertSide,
    ...selection,
  };
}