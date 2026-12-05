import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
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
  keyboard: boolean;
  selectionAnchor: number;
  selectionHead: number;
  /** Upper half of the nearest block inserts above it. Lower half inserts below. */
  insertSide: InsertBlockSide;
}

const FOREIGN_KIND: Record<string, ContextTargetKind> = {
  table: 'table-cell',
  image: 'image',
  equation: 'equation-block',
  column: 'column-row',
  columns: 'column-row',
  drawing: 'drawing-pad',
  diagram: 'diagram',
  signature: 'signature',
};

const TEXT_CONTENT_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, pre, li';

export function pointerInTextContent(domTarget: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(domTarget instanceof HTMLElement)) {
    return false;
  }
  return domTarget.closest(TEXT_CONTENT_SELECTOR) !== null;
}

function foreignKind(blockType: string): ContextTargetKind {
  return FOREIGN_KIND[blockType] ?? 'block';
}

function inlineKindFromDom(target: EventTarget | null): ContextTargetKind | null {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return null;
  }
  if (target.closest('[data-link], a[data-href]') !== null) {
    return 'link';
  }
  if (target.closest('[data-inline-equation]') !== null) {
    return 'inline-equation';
  }
  if (target.closest('[data-date-time]') !== null) {
    return 'date-time';
  }
  if (target.closest('[data-table-cell]') !== null) {
    return 'table-cell';
  }
  return null;
}

export function pointerOpensBlockMenu(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  if (target.closest('.block-handle') !== null) {
    return true;
  }
  if (target.closest('[data-region="page-editor"]') === null) {
    return false;
  }
  if (target.closest(TEXT_CONTENT_SELECTOR) !== null) {
    return false;
  }
  if (target.closest('[data-table-cell]') !== null) {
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
  if (typeof domTarget === 'object' && domTarget !== null && 'closest' in domTarget) {
    const el = domTarget as HTMLElement;
    if (typeof el.closest === 'function' && el.closest('[data-table-cell]') !== null) {
      return 'table-cell';
    }
  }
  if (blockType === 'table') {
    return 'table-cell';
  }
  if (FOREIGN_KIND[blockType] !== undefined) {
    return foreignKind(blockType);
  }
  return 'block';
}

export function resolveMenuKind(
  state: EditorState,
  blockType: ContextBlockType,
  domTarget: EventTarget | null,
  keyboard = false,
): ContextTargetKind {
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

export function resolveContextTarget(
  view: EditorView,
  clientX: number,
  clientY: number,
  domTarget: EventTarget | null,
  keyboard: boolean,
): ContextMenuTarget {
  const selection = selectionBounds(view.state);
  const blockIndex = keyboard
    ? (blockSelectionActive(view.state)
      ? view.state.selection.$anchor.index(0)
      : view.state.selection.$head.index(0))
    : blockIndexAtPointer(view, clientX, clientY);
  const insertSide = insertSideForBlock(view, blockIndex, clientY);
  const node = view.state.doc.child(blockIndex);
  const blockType = proseBlockType(node);
  if (node.type.name === 'foreign_block' || node.type.name === 'structured_block') {
    const kind = resolveMenuKind(view.state, blockType, keyboard ? null : domTarget, keyboard);
    if (kind !== foreignKind(String(node.attrs.blockType))) {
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
    return targetForForeign(String(node.attrs.blockType), blockIndex, { clientX, clientY, keyboard }, selection, insertSide);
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