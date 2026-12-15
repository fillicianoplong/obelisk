import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  blockIndexAtPos,
  blockContentElement,
  blockPosAtIndex,
  dropIndexFromClientY,
  gapCenterY,
} from '../block-handle-plugin.js';
import {
  isGapCaretBlock,
  landCaretBesideExitBlockCommand,
  pointerPosInListItem,
  textCaretBesideExitBlock,
} from '../structured-block-caret.js';
import { insertParagraphAfterGapBlock } from '../block-gap-caret.js';
import { clickTargetsChecklistMarker } from '../checklist-click-plugin.js';
import { pointerOverBlockPointerBand } from '../page-break-pointer.js';
import { pointerHitsTextInk } from './text-ink-pointer.js';

const LIST_ITEM_SELECTOR = 'li[data-list-item], li[data-checklist-item]';

function landAfterBlock(view: EditorView, blockIndex: number): boolean {
  const doc = view.state.doc;
  let followingText = false;
  for (let index = blockIndex + 1; index < doc.childCount; index += 1) {
    if (doc.child(index).isTextblock) {
      followingText = true;
      break;
    }
  }
  // A click under a column at the end of the page needs a paragraph caret.
  // The gap-caret command would node-select the column instead.
  if (!followingText) {
    view.dispatch(insertParagraphAfterGapBlock(view.state, blockIndex).setMeta('pointer', true));
    view.focus();
    return true;
  }
  return landCaretBesideExitBlockCommand(blockIndex, 'after')(view.state, (tr) => {
    view.dispatch(tr.setMeta('pointer', true));
    view.focus();
  });
}

function columnBlockIndex(view: EditorView, host: HTMLElement): number | null {
  let pos: number;
  try {
    pos = view.posAtDOM(host, 0);
  } catch {
    return null;
  }
  const index = blockIndexAtPos(view.state.doc, pos);
  if (index < 0 || index >= view.state.doc.childCount) {
    return null;
  }
  const node = view.state.doc.child(index);
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'columns') {
    return index;
  }
  return null;
}

/** The list item whose line contains the pointer, including the marker gutter beside the text. */
export function listItemElementAtClientPoint(
  view: EditorView,
  clientX: number,
  clientY: number,
): HTMLElement | null {
  const doc = view.dom.ownerDocument;
  const directTarget = typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(clientX, clientY) : null;
  if (directTarget instanceof Element) {
    const direct = directTarget.closest(LIST_ITEM_SELECTOR);
    if (direct instanceof HTMLElement && view.dom.contains(direct)) {
      return direct;
    }
  }
  const items = view.dom.querySelectorAll(LIST_ITEM_SELECTOR);
  let best: HTMLElement | null = null;
  let bestDx = 28;
  for (const node of items) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    const rect = node.getBoundingClientRect();
    if (rect.height < 1 || clientY < rect.top - 1 || clientY > rect.bottom + 1) {
      continue;
    }
    const list = node.parentElement;
    const listRect = list instanceof HTMLElement ? list.getBoundingClientRect() : rect;
    const left = Math.min(rect.left, listRect.left) - 8;
    const right = Math.max(rect.right, listRect.right) + 8;
    if (clientX < left || clientX > right) {
      continue;
    }
    const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
    if (dx <= bestDx) {
      bestDx = dx;
      best = node;
    }
  }
  return best;
}

function posInsideListItem(view: EditorView, pos: number): boolean {
  const size = view.state.doc.content.size;
  const clamped = Math.max(0, Math.min(pos, size));
  const $pos = view.state.doc.resolve(clamped);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const name = $pos.node(depth).type.name;
    if (name === 'list_item' || name === 'checklist_item') {
      return true;
    }
  }
  return false;
}

export function caretPosInListItemElement(
  view: EditorView,
  item: HTMLElement,
  clientX: number,
  clientY: number,
): number | null {
  const rect = item.getBoundingClientRect();
  if (rect.width > 2 && rect.height > 2) {
    const x = Math.min(Math.max(clientX, rect.left + 1), rect.right - 1);
    const y = Math.min(Math.max(clientY, rect.top + 1), rect.bottom - 1);
    try {
      const hit = view.posAtCoords({ left: x, top: y });
      if (hit !== null && posInsideListItem(view, hit.pos)) {
        return hit.pos;
      }
    } catch {
      // Coordinate mapping missed the item. Fall through to its start.
    }
  }
  try {
    const pos = view.posAtDOM(item, 0);
    if (posInsideListItem(view, pos)) {
      return pos;
    }
  } catch {
    return null;
  }
  return null;
}

/** Place the caret on the clicked list line, including a click on the number or bullet. */
export function placeListItemCaret(view: EditorView, clientX: number, clientY: number): boolean {
  const item = listItemElementAtClientPoint(view, clientX, clientY);
  if (item === null) {
    return false;
  }
  if (clickTargetsChecklistMarker(item, clientX)) {
    return false;
  }
  const pos = caretPosInListItemElement(view, item, clientX, clientY);
  if (pos === null) {
    return false;
  }
  let selection: TextSelection;
  try {
    selection = TextSelection.create(view.state.doc, pos);
  } catch {
    try {
      const near = TextSelection.near(view.state.doc.resolve(pos), 1);
      if (!(near instanceof TextSelection)) {
        return false;
      }
      selection = near;
    } catch {
      return false;
    }
  }
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView().setMeta('pointer', true));
  view.focus();
  return true;
}

function focusNestedField(field: HTMLElement): void {
  field.focus();
  const range = field.ownerDocument.createRange();
  range.selectNodeContents(field);
  range.collapse(false);
  const selection = field.ownerDocument.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/**
 * A click on column padding, or in the gap under a column, must not select the
 * whole column. Land in the column text, or on the paragraph under the column.
 */
export function placeCaretAroundColumn(view: EditorView, event: MouseEvent): boolean {
  const target = event.target;
  if (!(target instanceof Element) || !view.dom.contains(target)) {
    return false;
  }
  const nestedField = target.closest('[data-nested-editable]');
  if (nestedField instanceof HTMLElement) {
    focusNestedField(nestedField);
    return true;
  }
  if (target.closest('.column-resize-gutter, .block-handle') !== null) {
    return false;
  }
  const host = target.closest('.columns-block');
  if (host instanceof HTMLElement) {
    const index = columnBlockIndex(view, host);
    if (index === null) {
      return false;
    }
    const fields = host.querySelectorAll('[data-nested-editable]');
    let contentBottom = host.getBoundingClientRect().top;
    fields.forEach((node) => {
      if (node instanceof HTMLElement) {
        contentBottom = Math.max(contentBottom, node.getBoundingClientRect().bottom);
      }
    });
    if (event.clientY >= contentBottom - 1) {
      return landAfterBlock(view, index);
    }
    const shells = host.querySelectorAll('.column-shell');
    for (const shell of shells) {
      if (!(shell instanceof HTMLElement)) {
        continue;
      }
      const rect = shell.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
        continue;
      }
      const nested = shell.querySelectorAll('[data-nested-editable]');
      const field = nested[nested.length - 1];
      if (field instanceof HTMLElement) {
        focusNestedField(field);
        return true;
      }
    }
    return landAfterBlock(view, index);
  }
  if (target.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, hr') !== null) {
    return false;
  }
  const clickPage = pagesViewActive(view) ? pageNumberAtClientY(view, event.clientY) : null;
  const index = blockIndexForGapClick(view, event.clientY, clickPage);
  const node = view.state.doc.child(index);
  if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'columns') {
    return false;
  }
  const content = blockContentElement(view, index);
  if (content === null) {
    return false;
  }
  const rect = content.getBoundingClientRect();
  if (event.clientY <= rect.bottom + 2 || event.clientY > rect.bottom + 80) {
    return false;
  }
  if (event.clientX < rect.left - 24 || event.clientX > rect.right + 24) {
    return false;
  }
  return landAfterBlock(view, index);
}

export function pagesViewActive(view: EditorView): boolean {
  return view.dom.closest('.page-canvas')?.getAttribute('data-page-view') === 'pages';
}

/** 1-based page index for a viewport Y, or null when page frames are absent. */
export function pageNumberAtClientY(view: EditorView, clientY: number): number | null {
  const frames = view.dom.ownerDocument.querySelectorAll('.page-frame[data-page]');
  for (const frame of frames) {
    if (!(frame instanceof HTMLElement)) {
      continue;
    }
    const rect = frame.getBoundingClientRect();
    if (clientY >= rect.top && clientY <= rect.bottom) {
      const page = Number(frame.dataset.page);
      return Number.isFinite(page) && page > 0 ? page : null;
    }
  }
  return null;
}

/** Header/footer margin click (inside the page frame, outside the body text band). */
export function pageBandMarginAtPoint(
  view: EditorView,
  clientX: number,
  clientY: number,
): { part: 'header' | 'footer'; page: number } | null {
  if (!pagesViewActive(view)) {
    return null;
  }
  const page = pageNumberAtClientY(view, clientY);
  if (page === null) {
    return null;
  }
  const frame = view.dom.ownerDocument.querySelector(`.page-frame[data-page="${page}"]`);
  if (!(frame instanceof HTMLElement)) {
    return null;
  }
  const frameRect = frame.getBoundingClientRect();
  if (clientX < frameRect.left + 1 || clientX > frameRect.right - 1) {
    return null;
  }
  const band = pageTextBandForFrame(view, page);
  if (band === null) {
    return null;
  }
  if (clientY >= frameRect.top && clientY < band.top - 2) {
    return { part: 'header', page };
  }
  if (clientY > band.bottom + 2 && clientY <= frameRect.bottom) {
    return { part: 'footer', page };
  }
  return null;
}

export function pageTextBandForFrame(
  view: EditorView,
  pageNumber: number,
): { top: number; bottom: number } | null {
  const frame = view.dom.ownerDocument.querySelector(`.page-frame[data-page="${pageNumber}"]`);
  const canvas = view.dom.closest('.page-canvas');
  if (!(frame instanceof HTMLElement) || !(canvas instanceof HTMLElement)) {
    return null;
  }
  const style = canvas.ownerDocument.defaultView?.getComputedStyle(canvas);
  const padTop = style === undefined ? 0 : Number.parseFloat(style.getPropertyValue('--page-pad-top')) || 0;
  const padBottom = style === undefined ? 0 : Number.parseFloat(style.getPropertyValue('--page-pad-bottom')) || 0;
  const frameRect = frame.getBoundingClientRect();
  return {
    top: frameRect.top + padTop,
    bottom: frameRect.bottom - padBottom,
  };
}

export function blockOverlapsPageFrame(view: EditorView, blockIndex: number, pageNumber: number): boolean {
  const frame = view.dom.ownerDocument.querySelector(`.page-frame[data-page="${pageNumber}"]`);
  const block = blockContentElement(view, blockIndex);
  if (!(frame instanceof HTMLElement) || block === null) {
    return false;
  }
  const frameRect = frame.getBoundingClientRect();
  const blockRect = block.getBoundingClientRect();
  return blockRect.bottom > frameRect.top + 1 && blockRect.top < frameRect.bottom - 1;
}

export function nearestBlockOnPage(view: EditorView, clientY: number, pageNumber: number): number | null {
  const { doc } = view.state;
  let best: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < doc.childCount; index += 1) {
    if (!blockOverlapsPageFrame(view, index, pageNumber)) {
      continue;
    }
    const block = blockContentElement(view, index);
    if (block === null) {
      continue;
    }
    const rect = block.getBoundingClientRect();
    const distance = clientY < rect.top
      ? rect.top - clientY
      : clientY > rect.bottom
        ? clientY - rect.bottom
        : 0;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

export function pointerOverBlockContentBox(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
): boolean {
  return pointerOverBlockPointerBand(view, blockIndex, clientX, clientY, true);
}

export { blockPointerBandRect } from '../page-break-pointer.js';

function blockIndexForPointerBand(
  view: EditorView,
  clientX: number,
  clientY: number,
  clickPage: number | null,
): number | null {
  const { doc } = view.state;
  let bestIndex: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < doc.childCount; index += 1) {
    if (clickPage !== null && !blockOverlapsPageFrame(view, index, clickPage)) {
      continue;
    }
    const content = blockContentElement(view, index);
    if (content === null) {
      continue;
    }
    const rect = content.getBoundingClientRect();
    const slackTop = doc.child(index).isTextblock ? 4 : 4;
    const slackBottom = doc.child(index).isTextblock ? 4 : 4;
    const slackX = doc.child(index).isTextblock ? 16 : 4;
    const inBand = clientX >= rect.left - slackX
      && clientX <= rect.right + slackX
      && clientY >= rect.top - slackTop
      && clientY <= rect.bottom + slackBottom;
    if (!inBand) {
      continue;
    }
    const distance = clientY < rect.top
      ? rect.top - clientY
      : clientY > rect.bottom
        ? clientY - rect.bottom
        : 0;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}

export function blockIndexForGapClick(view: EditorView, clientY: number, clickPage: number | null): number {
  const { doc } = view.state;
  if (doc.childCount === 0) {
    return 0;
  }
  for (let index = 0; index < doc.childCount; index += 1) {
    if (clickPage !== null && !blockOverlapsPageFrame(view, index, clickPage)) {
      continue;
    }
    const content = blockContentElement(view, index);
    if (content === null) {
      continue;
    }
    const rect = content.getBoundingClientRect();
    const slack = doc.child(index).isTextblock ? 12 : 4;
    if (clientY >= rect.top - slack && clientY <= rect.bottom + slack) {
      return index;
    }
  }
  const drop = dropIndexFromClientY(view, clientY);
  const center = gapCenterY(view, drop);
  let index = center !== null && clientY < center
    ? Math.max(0, drop - 1)
    : Math.min(doc.childCount - 1, drop);
  if (clickPage !== null && !blockOverlapsPageFrame(view, index, clickPage)) {
    const near = nearestBlockOnPage(view, clientY, clickPage);
    if (near !== null) {
      index = near;
    }
  }
  let belowGap: number | null = null;
  let belowDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < doc.childCount; i += 1) {
    if (!isGapCaretBlock(doc.child(i))) {
      continue;
    }
    const content = blockContentElement(view, i);
    if (content === null) {
      continue;
    }
    const rect = content.getBoundingClientRect();
    if (clientY >= rect.bottom) {
      const distance = clientY - rect.bottom;
      if (distance < belowDistance) {
        belowDistance = distance;
        belowGap = i;
      }
    }
  }
  if (belowGap !== null && belowDistance <= 120) {
    return belowGap;
  }
  return index;
}

const VISUAL_LINE_SLACK_PX = 2;

function visualLineRectsForBlockContent(content: HTMLElement): DOMRect[] {
  const rects: DOMRect[] = [];
  const doc = content.ownerDocument;
  const range = doc.createRange();
  const walker = doc.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (text.textContent === null || text.textContent.length === 0) {
      continue;
    }
    if (text.parentElement?.closest('.page-flow-spacer, .bubble, .drawing-toolbar, .bubble-layer') !== null) {
      continue;
    }
    range.selectNodeContents(text);
    for (const rect of range.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) {
        continue;
      }
      const previous = rects[rects.length - 1];
      if (previous !== undefined && Math.abs(previous.top - rect.top) < 1) {
        const left = Math.min(previous.left, rect.left);
        const top = Math.min(previous.top, rect.top);
        const right = Math.max(previous.right, rect.right);
        const bottom = Math.max(previous.bottom, rect.bottom);
        rects[rects.length - 1] = new DOMRect(left, top, right - left, bottom - top);
      } else {
        rects.push(new DOMRect(rect.left, rect.top, rect.width, rect.height));
      }
    }
  }
  if (rects.length > 0) {
    return rects;
  }
  const box = content.getBoundingClientRect();
  if (box.height > 0) {
    return [new DOMRect(box.left, box.top, box.width, box.height)];
  }
  return [];
}

function posAtCoordsInsideBlock(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
): number | null {
  try {
    const hit = view.posAtCoords({ left: clientX, top: clientY });
    if (hit === null) {
      return null;
    }
    const $pos = view.state.doc.resolve(hit.pos);
    if ($pos.index(0) !== blockIndex) {
      return null;
    }
    return hit.pos;
  } catch {
    return null;
  }
}

/** Caret on the visual line nearest clientY, at line end for padding and trailing clicks. */
export function caretPosForTextblockBlank(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
): number {
  const { doc } = view.state;
  const node = doc.child(blockIndex);
  const blockPos = blockPosAtIndex(doc, blockIndex);
  const from = blockPos + 1;
  const to = blockPos + node.nodeSize - 1;
  if (!node.isTextblock) {
    return from;
  }
  if (to < from) {
    return from;
  }

  const content = blockContentElement(view, blockIndex);
  const lineRects = content !== null ? visualLineRectsForBlockContent(content) : [];
  if (lineRects.length === 0) {
    return from;
  }

  const first = lineRects[0]!;
  const last = lineRects[lineRects.length - 1]!;
  if (clientY < first.top - VISUAL_LINE_SLACK_PX) {
    return from;
  }
  if (clientY > last.bottom + VISUAL_LINE_SLACK_PX) {
    return to;
  }

  let bestLine = first;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const rect of lineRects) {
    const distance = clientY < rect.top
      ? rect.top - clientY
      : clientY > rect.bottom
        ? clientY - rect.bottom
        : 0;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestLine = rect;
    }
  }

  const probeY = Math.min(
    Math.max(clientY, bestLine.top + VISUAL_LINE_SLACK_PX),
    bestLine.bottom - VISUAL_LINE_SLACK_PX,
  );
  const endX = Math.max(bestLine.left + 1, bestLine.right - VISUAL_LINE_SLACK_PX);
  const endPos = posAtCoordsInsideBlock(view, blockIndex, endX, probeY);
  if (endPos !== null) {
    return endPos;
  }
  const startX = Math.min(bestLine.right - 1, bestLine.left + VISUAL_LINE_SLACK_PX);
  const startPos = posAtCoordsInsideBlock(view, blockIndex, startX, probeY);
  if (startPos !== null && clientX < bestLine.left + 8) {
    return startPos;
  }
  return clientY > last.bottom ? to : from;
}

function textblockIndexForPointerClick(
  view: EditorView,
  clientX: number,
  clientY: number,
  hitPos: number,
): number {
  const { doc } = view.state;
  const clickPage = pagesViewActive(view) ? pageNumberAtClientY(view, clientY) : null;
  const bandIndex = blockIndexForPointerBand(view, clientX, clientY, clickPage);
  if (bandIndex !== null && doc.child(bandIndex).isTextblock) {
    return bandIndex;
  }
  return blockIndexAtPos(doc, hitPos);
}

/** Blank textblock caret for a pointer press, or null when the press is on ink. */
export function textblockBlankCaretPos(
  view: EditorView,
  clientX: number,
  clientY: number,
  hitPos: number,
): number | null {
  const { doc } = view.state;
  const index = textblockIndexForPointerClick(view, clientX, clientY, hitPos);
  const node = doc.child(index);
  if (!node.isTextblock) {
    return null;
  }
  const blockPos = blockPosAtIndex(doc, index);
  const innerFrom = blockPos + 1;
  const innerTo = blockPos + node.nodeSize - 1;
  const probePos = Math.max(innerFrom, Math.min(hitPos, innerTo));
  if (pointerHitsTextInk(view, clientX, clientY, probePos)) {
    return null;
  }
  return caretPosForTextblockBlank(view, index, clientX, clientY);
}

export function dispatchCollapsedTextSelection(view: EditorView, pos: number): boolean {
  const { doc } = view.state;
  let selection: TextSelection;
  try {
    selection = TextSelection.create(doc, pos);
  } catch {
    try {
      const near = TextSelection.near(doc.resolve(pos), 1);
      if (!(near instanceof TextSelection)) {
        return false;
      }
      selection = near;
    } catch {
      return false;
    }
  }
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView().setMeta('pointer', true));
  view.focus();
  const commands = (view.dom as HTMLElement & {
    editorCommands?: { setSelection: (anchor: number, head: number) => void };
  }).editorCommands;
  commands?.setSelection(selection.anchor, selection.head);
  return true;
}

export function dispatchTextblockBlankCaret(
  view: EditorView,
  clientX: number,
  clientY: number,
  hitPos: number,
): boolean {
  const pos = textblockBlankCaretPos(view, clientX, clientY, hitPos);
  if (pos === null) {
    return false;
  }
  return dispatchCollapsedTextSelection(view, pos);
}

function caretPosForBlock(
  view: EditorView,
  blockIndex: number,
  clientY: number,
  clientX?: number,
): number {
  const { doc } = view.state;
  const node = doc.child(blockIndex);
  if (node.isTextblock && clientX !== undefined) {
    return caretPosForTextblockBlank(view, blockIndex, clientX, clientY);
  }
  const blockPos = blockPosAtIndex(doc, blockIndex);
  const content = blockContentElement(view, blockIndex);
  let clickBelowMid = false;
  if (content !== null) {
    const rect = content.getBoundingClientRect();
    const mid = rect.top + rect.height / 2;
    clickBelowMid = clientY > mid;
  }
  if (isGapCaretBlock(node)) {
    const side = clickBelowMid ? 'after' : 'before';
    const textPos = textCaretBesideExitBlock(doc, blockIndex, side);
    if (textPos !== null) {
      return textPos;
    }
    if (side === 'after' && blockIndex === doc.childCount - 1) {
      return doc.content.size;
    }
    return blockPos;
  }
  if (content !== null) {
    const rect = content.getBoundingClientRect();
    const mid = rect.top + rect.height / 2;
    if (clientY <= mid || !node.isTextblock) {
      return node.isTextblock ? blockPos + 1 : blockPos;
    }
    return blockPos + node.nodeSize - (node.isTextblock ? 1 : 0);
  }
  return node.isTextblock ? blockPos + 1 : blockPos;
}

export type CoordsHit = { pos: number; inside: number };

/**
 * In Pages view, clicks on page gaps must not resolve through a pagination spacer
 * to a block on the next page.
 */
export function posAtCoordsForEditor(
  view: EditorView,
  clientX: number,
  clientY: number,
): CoordsHit | null {
  const listItem = listItemElementAtClientPoint(view, clientX, clientY);
  if (listItem !== null) {
    const listPos = caretPosInListItemElement(view, listItem, clientX, clientY);
    if (listPos !== null) {
      return { pos: listPos, inside: -1 };
    }
  }
  let raw: CoordsHit | null = null;
  try {
    raw = view.posAtCoords({ left: clientX, top: clientY });
  } catch {
  // ProseMirror could not map the pointer. Fall back to gap geometry below.
  }
  const pages = pagesViewActive(view);
  const clickPage = pages ? pageNumberAtClientY(view, clientY) : null;
  const bandIndex = blockIndexForPointerBand(view, clientX, clientY, clickPage);
  if (raw !== null) {
    let index = blockIndexAtPos(view.state.doc, raw.pos);
    if (bandIndex !== null) {
      index = bandIndex;
    }
    const node = view.state.doc.child(index);
    const onBox = pointerOverBlockContentBox(view, index, clientX, clientY);
    const onPage = !pages || clickPage === null || blockOverlapsPageFrame(view, index, clickPage);
    if (onPage && onBox && node.isTextblock) {
      const blockPos = blockPosAtIndex(view.state.doc, index);
      const innerFrom = blockPos + 1;
      const innerTo = blockPos + node.nodeSize - 1;
      const probePos = Math.max(innerFrom, Math.min(raw.pos, innerTo));
      if (pointerHitsTextInk(view, clientX, clientY, probePos)) {
        return { pos: probePos, inside: raw.inside };
      }
      return { pos: caretPosForBlock(view, index, clientY, clientX), inside: -1 };
    }
    if (onPage && onBox && pointerPosInListItem(view.state.doc, index, raw.pos)) {
      return raw;
    }
    if (onPage && onBox && !node.isTextblock && !isGapCaretBlock(node)) {
      return raw;
    }
  }
  const blockIndex = bandIndex ?? blockIndexForGapClick(view, clientY, clickPage);
  return { pos: caretPosForBlock(view, blockIndex, clientY, clientX), inside: -1 };
}

/** Gap clicks below (or above) a list or exit block land beside it, not inside a neighbor. */
export function applyGapCaretPointerClick(view: EditorView, clientX: number, clientY: number): boolean {
  if (listItemElementAtClientPoint(view, clientX, clientY) !== null) {
    return false;
  }
  const clickPage = pagesViewActive(view) ? pageNumberAtClientY(view, clientY) : null;
  const blockIndex = blockIndexForGapClick(view, clientY, clickPage);
  const node = view.state.doc.child(blockIndex);
  if (!isGapCaretBlock(node)) {
    return false;
  }
  const content = blockContentElement(view, blockIndex);
  if (content === null) {
    return false;
  }
  const rect = content.getBoundingClientRect();
  if (clientY > rect.bottom) {
    return landCaretBesideExitBlockCommand(blockIndex, 'after')(view.state, (tr) => {
      view.dispatch(tr.setMeta('pointer', true));
      view.focus();
    });
  }
  if (clientX < rect.left - 8 || clientX > rect.right + 8) {
    return false;
  }
  const mid = rect.top + rect.height / 2;
  if (clientY < rect.top - 4 && blockIndex > 0) {
    return false;
  }
  if (clientY <= mid + 4 && clientY >= rect.top) {
    return false;
  }
  const side = clientY > mid ? 'after' : 'before';
  return landCaretBesideExitBlockCommand(blockIndex, side)(view.state, (tr) => {
    view.dispatch(tr.setMeta('pointer', true));
    view.focus();
  });
}

export function pointerSelectionNeedsPageClamp(view: EditorView, clientX: number, clientY: number): boolean {
  if (!pagesViewActive(view)) {
    return false;
  }
  let raw: CoordsHit | null;
  try {
    raw = view.posAtCoords({ left: clientX, top: clientY });
  } catch {
    return false;
  }
  if (raw === null) {
    return false;
  }
  const resolved = posAtCoordsForEditor(view, clientX, clientY);
  return resolved !== null && resolved.pos !== raw.pos;
}