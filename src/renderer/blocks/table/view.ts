import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { evaluateTable } from '../../../shared/table/math/index.js';
import { cellPlainText, inlinesFromHtml, inlinesToHtml } from './cell-text.js';
import { parseTablePayload, tablePayloadFromBlock } from './document.js';
import { setCellInlines } from './format.js';
import { tableFormatMenuCommand } from './format-commands.js';
import { setCellText } from './model.js';
import { blockStartPos } from './position.js';
import {
  clearTableBubbleOutsideSuppression,
  paintTableSelectionInDom,
  tableProgrammaticFocusKey,
  moveSelectionOutsideTableFromDoc,
  setTableSelection,
  tableRangeIsMultiCell,
  tableSelectionState,
} from './selection.js';
import { EquationBlockView } from '../equation/view.js';
import { DiagramBlockView } from '../diagram/view.js';
import { stringifyPayload } from '../structured/payload.js';
import { ColumnsBlockView } from '../columns/view.js';
import { CanvasBlockView } from '../canvas/view.js';
import { DrawingBlockView } from '../drawing/view.js';
import { TableBubble } from './table-bubble.js';
import { syncPortaledBubbles } from '../bubble/bubble-portal.js';
import { syncBlockFocusRing, bubbleInteractionTarget } from '../bubble/block-focus.js';
import {
  blockGripSelectionActive,
  blockHandlePluginKey,
  blockSelectionIsActive,
  emptyBlockHandleState,
} from '../../editor/block-handle-plugin.js';
import { resetPageFocusToPointer, suppressPageFocusRing } from '../../shell/page-focus.js';
import { caretInsideBlock, insertTextBlock } from '../../editor/block-commands.js';
import { newBlockId } from '../../editor/block-id.js';
import '../bubble/bubble.css';

function domEventElement(target: EventTarget | null): HTMLElement | null {
  if (target instanceof HTMLElement) {
    return target;
  }
  if (target instanceof Node) {
    return target.parentElement;
  }
  return null;
}

function columnWidthPercent(columnWidths: number[], col: number): string {
  const total = columnWidths.reduce((sum, width) => sum + (width > 0 ? width : 0), 0);
  const basis = total > 0 ? total : columnWidths.length;
  const part = columnWidths[col];
  const unit = typeof part === 'number' && part > 0 ? part : 1;
  return `${(unit / basis) * 100}%`;
}

export class TableBlockView implements NodeView {
  dom: HTMLElement;

  table: HTMLTableElement;

  private readonly scrollWrap: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  private editing: { row: number; col: number } | null = null;

  private dragAnchor: { row: number; col: number } | null = null;

  private dragSelecting = false;

  private dragPointerId: number | null = null;

  private dragStartX = 0;

  private dragStartY = 0;

  private static readonly DRAG_THRESHOLD_PX = 4;

  /** Set while Tab moves the caret so the cell we leave does not blur away the cell we enter. */
  private suppressCellBlur = false;

  /** Cell Tab is moving to. Focus events on other cells must not steal the selection. */
  private tabTarget: { row: number; col: number } | null = null;

  private focusingCell = false;

  /** Avoid handling the same programmatic cell-focus meta on every node view update. */
  private consumedProgrammaticFocusKey: string | null = null;

  private readonly endRangeDrag: () => void;

  private readonly bubble: TableBubble;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'table-block';
    this.dom.dataset.blockType = 'table';
    this.scrollWrap = document.createElement('div');
    this.scrollWrap.className = 'table-block-scroll';
    this.table = document.createElement('table');
    this.table.className = 'obelisk-table';
    this.scrollWrap.append(this.table);
    this.dom.append(this.scrollWrap);
    this.bubble = new TableBubble({
      view: this.view,
      dom: this.dom,
      blockIndex: () => this.blockIndex(),
    });
    const cellAddressFromPointer = (clientX: number, clientY: number): { row: number; col: number } | null => {
      const cell = this.view.dom.ownerDocument.elementFromPoint(clientX, clientY)?.closest('[data-table-cell]');
      if (!(cell instanceof HTMLElement) || !this.table.contains(cell)) {
        return null;
      }
      const row = Number(cell.dataset.row);
      const col = Number(cell.dataset.col);
      if (!Number.isInteger(row) || !Number.isInteger(col)) {
        return null;
      }
      return { row, col };
    };
    const endDrag = () => {
      this.dragAnchor = null;
      this.dragSelecting = false;
      this.dragPointerId = null;
      this.dom.classList.remove('table-block--range-drag');
    };
    const releasePointerCapture = (event: PointerEvent) => {
      if (this.dom.hasPointerCapture(event.pointerId)) {
        this.dom.releasePointerCapture(event.pointerId);
      }
    };
    const dispatchRangeToCell = (blockIndex: number, headRow: number, headCol: number) => {
      if (this.dragAnchor === null) {
        return;
      }
      const head = { blockIndex, row: headRow, col: headCol };
      const anchor = { blockIndex, ...this.dragAnchor };
      this.view.dispatch(setTableSelection(this.view.state.tr, {
        active: head,
        anchor,
        head,
      }).setMeta('tablePointer', true));
      paintTableSelectionInDom(this.view.dom, this.view.state);
      syncPortaledBubbles(this.view);
    };
    const updateDrag = (clientX: number, clientY: number, event?: Event) => {
      if (this.dragAnchor === null) {
        return;
      }
      const blockIndex = this.blockIndex();
      if (blockIndex === null) {
        return;
      }
      const dx = clientX - this.dragStartX;
      const dy = clientY - this.dragStartY;
      if (!this.dragSelecting) {
        if ((dx * dx) + (dy * dy) < TableBlockView.DRAG_THRESHOLD_PX * TableBlockView.DRAG_THRESHOLD_PX) {
          return;
        }
        this.dragSelecting = true;
        this.editing = null;
        this.dom.classList.add('table-block--range-drag');
        const active = document.activeElement;
        if (active instanceof HTMLElement && this.table.contains(active)) {
          active.blur();
        }
        this.view.dom.ownerDocument.getSelection()?.removeAllRanges();
      }
      event?.preventDefault();
      const hit = cellAddressFromPointer(clientX, clientY) ?? this.dragAnchor;
      dispatchRangeToCell(blockIndex, hit.row, hit.col);
    };
    const finishDrag = (clientX: number, clientY: number, releaseEvent?: PointerEvent) => {
      if (this.dragAnchor === null && this.dragPointerId === null) {
        return;
      }
      const wasDrag = this.dragSelecting;
      const anchorCell = this.dragAnchor;
      if (releaseEvent !== undefined) {
        releasePointerCapture(releaseEvent);
      }
      if (wasDrag) {
        this.view.dom.ownerDocument.getSelection()?.removeAllRanges();
        paintTableSelectionInDom(this.view.dom, this.view.state);
        syncPortaledBubbles(this.view);
        this.view.focus();
      } else if (anchorCell !== null) {
        this.focusCell(anchorCell.row, anchorCell.col, false, { clientX, clientY });
      }
      endDrag();
    };
    const dragButtonHeld = (event: PointerEvent | MouseEvent) => (event.buttons & 1) !== 0;
    const onPointerMove = (event: PointerEvent) => {
      if (this.dragAnchor === null || !dragButtonHeld(event)) {
        return;
      }
      if (
        this.dragPointerId !== null
        && event.pointerId !== this.dragPointerId
        && !this.dragSelecting
        && !this.dom.hasPointerCapture(this.dragPointerId)
      ) {
        return;
      }
      updateDrag(event.clientX, event.clientY, event);
    };
    const onMouseMove = (event: MouseEvent) => {
      if (this.dragAnchor === null || !dragButtonHeld(event)) {
        return;
      }
      updateDrag(event.clientX, event.clientY, event);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (this.dragAnchor === null && this.dragPointerId === null) {
        return;
      }
      if (
        this.dragPointerId !== null
        && event.pointerId !== this.dragPointerId
        && !this.dom.hasPointerCapture(this.dragPointerId)
      ) {
        return;
      }
      if (event.button !== 0) {
        return;
      }
      finishDrag(event.clientX, event.clientY, event);
    };
    const onMouseUp = (event: MouseEvent) => {
      if (this.dragAnchor === null || event.button !== 0) {
        return;
      }
      finishDrag(event.clientX, event.clientY);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!(event instanceof PointerEvent) || event.button !== 0) {
        return;
      }
      const hostRect = this.dom.getBoundingClientRect();
      if (
        event.clientX < hostRect.left
        || event.clientX > hostRect.right
        || event.clientY < hostRect.top
        || event.clientY > hostRect.bottom
      ) {
        return;
      }
      const target = domEventElement(event.target);
      if (target === null || bubbleInteractionTarget(target)) {
        return;
      }
      const cell = target.closest('[data-table-cell]');
      if (!(cell instanceof HTMLElement) || !this.table.contains(cell)) {
        return;
      }
      const blockIndex = this.blockIndex();
      if (blockIndex === null) {
        return;
      }
      const row = Number(cell.dataset.row);
      const col = Number(cell.dataset.col);
      if (!Number.isInteger(row) || !Number.isInteger(col)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (blockSelectionIsActive(this.view.state)) {
        this.view.dispatch(
          this.view.state.tr.setMeta(blockHandlePluginKey, emptyBlockHandleState()),
        );
        syncBlockFocusRing(this.dom, { selected: false });
        this.dom.classList.remove('ProseMirror-selectednode');
      }
      if (event.shiftKey) {
        const current = tableSelectionState(this.view.state);
        const anchor = current.anchor ?? { blockIndex, row, col };
        const head = { blockIndex, row, col };
        clearTableBubbleOutsideSuppression(this.view);
        this.view.dispatch(setTableSelection(this.view.state.tr, {
          active: head,
          anchor,
          head,
        }).setMeta('tablePointer', true));
        paintTableSelectionInDom(this.view.dom, this.view.state);
        syncPortaledBubbles(this.view);
        this.focusCell(row, col, false, { clientX: event.clientX, clientY: event.clientY });
        return;
      }
      this.dragAnchor = { row, col };
      this.dragSelecting = false;
      this.dragPointerId = event.pointerId;
      this.dragStartX = event.clientX;
      this.dragStartY = event.clientY;
      clearTableBubbleOutsideSuppression(this.view);
      syncBlockFocusRing(this.dom, { selected: false });
      this.dom.classList.remove('ProseMirror-selectednode');
      const address = { blockIndex, row, col };
      this.view.dispatch(
        setTableSelection(this.view.state.tr, {
          active: address,
          anchor: address,
          head: address,
        }).setMeta('tablePointer', true),
      );
      this.focusCell(row, col, false, { clientX: event.clientX, clientY: event.clientY });
      try {
        this.dom.setPointerCapture(event.pointerId);
      } catch {
        // Some test DOMs omit pointer capture.
      }
    };
    const resetDragStateOutside = (event: Event) => {
      const target = domEventElement(event.target);
      if (target !== null && target.closest('.table-block') === this.dom) {
        return;
      }
      if (event instanceof PointerEvent && this.dragPointerId === event.pointerId) {
        releasePointerCapture(event);
      }
      endDrag();
    };
    this.dom.addEventListener('pointerdown', onPointerDown, true);
    this.dom.addEventListener('pointermove', onPointerMove, true);
    this.dom.addEventListener('pointerup', onPointerUp, true);
    this.dom.addEventListener('pointercancel', onPointerUp, true);
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseup', onMouseUp, true);
    document.addEventListener('pointerdown', resetDragStateOutside, true);
    document.addEventListener('mousedown', resetDragStateOutside, true);
    const onDocKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      const sel = tableSelectionState(this.view.state);
      const blockIndex = this.blockIndex();
      if (sel.active === null || blockIndex === null || sel.active.blockIndex !== blockIndex) {
        return;
      }
      const target = event.target;
      if (target instanceof Node) {
        const element = target instanceof HTMLElement ? target : target.parentElement;
        if (element?.closest('.table-cell-input') !== null && this.table.contains(element)) {
          return;
        }
      }
      const next = this.neighborCell(sel.active.row, sel.active.col, event.shiftKey);
      if (next === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const input = this.cellInput(sel.active.row, sel.active.col);
      if (input !== undefined && input !== null) {
        this.advanceCell(sel.active.row, sel.active.col, input, next.row, next.col);
        return;
      }
      this.tabTarget = next;
      this.focusCell(next.row, next.col, true);
    };
    view.dom.addEventListener('keydown', onDocKeyDown, true);
    this.endRangeDrag = () => {
      this.dom.removeEventListener('pointerdown', onPointerDown, true);
      this.dom.removeEventListener('pointermove', onPointerMove, true);
      this.dom.removeEventListener('pointerup', onPointerUp, true);
      this.dom.removeEventListener('pointercancel', onPointerUp, true);
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('mouseup', onMouseUp, true);
      document.removeEventListener('pointerdown', resetDragStateOutside, true);
      document.removeEventListener('mousedown', resetDragStateOutside, true);
      view.dom.removeEventListener('keydown', onDocKeyDown, true);
    };
    this.render(node);
  }

  destroy(): void {
    this.endRangeDrag();
    this.bubble.destroy();
  }

  private blockIndex(): number | null {
    const pos = this.getPos();
    const resolved = pos ?? this.view.posAtDOM(this.dom, 0);
    if (resolved < 0) {
      return null;
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private commitCellFromInput(
    row: number,
    col: number,
    input: HTMLElement,
    keep?: { row: number; col: number },
  ): void {
    const blockIndex = this.blockIndex();
    if (blockIndex === null) {
      return;
    }
    const table = parseTablePayload(this.node.attrs);
    if (table === null) {
      return;
    }
    const plain = (input.textContent ?? '').trim();
    const next = plain.startsWith('=')
      ? (setCellText(table, row, col, plain) ?? table)
      : (setCellInlines(table, row, col, inlinesFromHtml(input.innerHTML)) ?? table);
    this.commitTable(blockIndex, keep?.row ?? row, keep?.col ?? col, next);
  }

  private commitTable(
    blockIndex: number,
    row: number,
    col: number,
    next: NonNullable<ReturnType<typeof parseTablePayload>>,
  ): void {
    const pos = blockStartPos(this.view.state.doc, blockIndex);
    const payload = stringifyPayload(tablePayloadFromBlock(next as never));
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      payload,
    }).setMeta('tableCellCommit', true);
    const address = { blockIndex, row, col };
    const tableSel = tableSelectionState(this.view.state);
    if (tableRangeIsMultiCell(this.view.state) && tableSel.anchor !== null && tableSel.head !== null) {
      this.view.dispatch(
        setTableSelection(tr, {
          active: tableSel.active ?? address,
          anchor: tableSel.anchor,
          head: tableSel.head,
        }),
      );
      return;
    }
    this.view.dispatch(setTableSelection(tr, { active: address, anchor: address, head: address }));
  }

  private neighborCell(row: number, col: number, backward: boolean): { row: number; col: number } | null {
    const table = parseTablePayload(this.node.attrs);
    if (table === null) {
      return null;
    }
    const cols = table.rows[row]?.cells.length ?? 0;
    if (!backward) {
      if (col + 1 < cols) {
        return { row, col: col + 1 };
      }
      if (row + 1 < table.rows.length) {
        return { row: row + 1, col: 0 };
      }
      return null;
    }
    if (col > 0) {
      return { row, col: col - 1 };
    }
    if (row > 0) {
      const prevCols = table.rows[row - 1]?.cells.length ?? 1;
      return { row: row - 1, col: Math.max(0, prevCols - 1) };
    }
    return null;
  }

  private cellInput(row: number, col: number): HTMLElement | null {
    return this.table.querySelector<HTMLElement>(
      `[data-table-cell][data-row="${row}"][data-col="${col}"] .table-cell-input`,
    );
  }

  /**
   * Tab into a cell selects the whole cell (Word-style) so the next key replaces it.
   * A click places the caret at the pointer; a double-click selects one word.
   */
  private placeCaretInCell(
    row: number,
    col: number,
    options: { selectAll?: boolean; clientX?: number; clientY?: number } = {},
  ): void {
    const editable = this.cellInput(row, col);
    if (editable == null) {
      return;
    }
    const { selectAll = false, clientX, clientY } = options;
    this.focusingCell = true;
    try {
      if (editable.ownerDocument.activeElement !== editable) {
        const page = editable.closest('.page-sheet');
        if (page instanceof HTMLElement && editable.ownerDocument.activeElement === page) {
          page.blur();
        }
        editable.focus({ preventScroll: true });
      }
      const range = editable.ownerDocument.createRange();
      const text = editable.textContent ?? '';
      const selection = editable.ownerDocument.getSelection?.();
      if (selectAll && text.length > 0) {
        range.selectNodeContents(editable);
      } else if (clientX !== undefined && clientY !== undefined) {
        const hit = editable.ownerDocument.caretRangeFromPoint?.(clientX, clientY)
          ?? (() => {
            const pos = editable.ownerDocument.caretPositionFromPoint?.(clientX, clientY);
            if (pos === null || pos.offsetNode === null) {
              return null;
            }
            const fromPoint = editable.ownerDocument.createRange();
            fromPoint.setStart(pos.offsetNode, pos.offset);
            fromPoint.collapse(true);
            return fromPoint;
          })();
        if (hit !== null && hit.startContainer !== null && editable.contains(hit.startContainer)) {
          range.setStart(hit.startContainer, hit.startOffset);
          range.collapse(true);
        } else {
          range.selectNodeContents(editable);
          range.collapse(true);
        }
      } else {
        range.selectNodeContents(editable);
        range.collapse(true);
      }
      selection?.removeAllRanges();
      selection?.addRange(range);
    } catch {
      editable.focus();
    } finally {
      this.focusingCell = false;
    }
  }

  private selectWordInCellInput(input: HTMLElement, event: MouseEvent): void {
    const doc = input.ownerDocument;
    const range = doc.caretRangeFromPoint?.(event.clientX, event.clientY)
      ?? (() => {
        const pos = doc.caretPositionFromPoint?.(event.clientX, event.clientY);
        if (pos === null || pos.offsetNode === null) {
          return null;
        }
        const fromPoint = doc.createRange();
        fromPoint.setStart(pos.offsetNode, pos.offset);
        fromPoint.collapse(true);
        return fromPoint;
      })();
    if (range === null || range.startContainer === null || !input.contains(range.startContainer)) {
      return;
    }
    const textNode = range.startContainer;
    const text = textNode.textContent ?? input.textContent ?? '';
    let offset = range.startOffset;
    if (textNode.nodeType !== Node.TEXT_NODE) {
      offset = 0;
    }
    const word = /[\p{L}\p{N}\p{M}_]/u;
    let start = offset;
    let end = offset;
    while (start > 0 && word.test(text.charAt(start - 1))) {
      start -= 1;
    }
    while (end < text.length && word.test(text.charAt(end))) {
      end += 1;
    }
    if (end <= start) {
      return;
    }
    const selection = doc.getSelection?.();
    const wordRange = doc.createRange();
    if (textNode.nodeType === Node.TEXT_NODE) {
      wordRange.setStart(textNode, start);
      wordRange.setEnd(textNode, end);
    } else {
      wordRange.selectNodeContents(input);
    }
    selection?.removeAllRanges();
    selection?.addRange(wordRange);
  }

  private advanceCell(
    fromRow: number,
    fromCol: number,
    input: HTMLElement,
    toRow: number,
    toCol: number,
  ): void {
    this.tabTarget = { row: toRow, col: toCol };
    this.editing = { row: toRow, col: toCol };
    this.suppressCellBlur = true;
    try {
      this.commitCellFromInput(fromRow, fromCol, input, { row: toRow, col: toCol });
    } finally {
      this.suppressCellBlur = false;
    }
    this.placeCaretInCell(toRow, toCol, { selectAll: true });
    const target = this.tabTarget;
    queueMicrotask(() => {
      if (this.tabTarget !== target) {
        return;
      }
      this.placeCaretInCell(toRow, toCol, { selectAll: true });
      this.tabTarget = null;
      syncPortaledBubbles(this.view);
    });
  }

  private focusCell(
    row: number,
    col: number,
    selectAll = false,
    pointer?: { clientX: number; clientY: number },
  ): void {
    const blockIndex = this.blockIndex();
    if (blockIndex === null) {
      return;
    }
    this.editing = { row, col };
    const address = { blockIndex, row, col };
    this.view.dispatch(
      setTableSelection(this.view.state.tr, {
        active: address,
        anchor: address,
        head: address,
      }).setMeta('tableFocusCell', true),
    );
    this.placeCaretInCell(row, col, {
      selectAll,
      clientX: pointer?.clientX,
      clientY: pointer?.clientY,
    });
    queueMicrotask(() => {
      syncPortaledBubbles(this.view);
    });
  }

  private focusedCellAddress(): { row: number; col: number } | null {
    if (this.editing !== null) {
      return this.editing;
    }
    if (this.tabTarget !== null) {
      return this.tabTarget;
    }
    const active = this.table.ownerDocument.activeElement;
    if (!(active instanceof HTMLElement) || !this.table.contains(active)) {
      return null;
    }
    const cell = active.closest('[data-table-cell]');
    if (!(cell instanceof HTMLElement)) {
      return null;
    }
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    if (!Number.isInteger(row) || !Number.isInteger(col)) {
      return null;
    }
    return { row, col };
  }

  private tableGeometryUnchanged(
    before: NonNullable<ReturnType<typeof parseTablePayload>>,
    after: NonNullable<ReturnType<typeof parseTablePayload>>,
  ): boolean {
    if (before.headerRow !== after.headerRow || before.rows.length !== after.rows.length) {
      return false;
    }
    for (let row = 0; row < before.rows.length; row += 1) {
      if ((before.rows[row]?.cells?.length ?? 0) !== (after.rows[row]?.cells?.length ?? 0)) {
        return false;
      }
    }
    let expectedCells = 0;
    for (const row of after.rows) {
      expectedCells += row.cells.length;
    }
    return this.table.querySelectorAll('[data-table-cell]').length === expectedCells;
  }

  private wireCellInput(
    input: HTMLElement,
    td: HTMLElement,
    row: number,
    col: number,
    rowCount: number,
    colCount: number,
  ): void {
    const rowLength = rowCount;
    input.addEventListener('dblclick', (event) => {
      if (!(event instanceof MouseEvent)) {
        return;
      }
      event.preventDefault();
      this.editing = { row, col };
      this.selectWordInCellInput(input, event);
    });
    input.addEventListener('focus', () => {
      if (this.focusingCell) {
        return;
      }
      if (this.tabTarget !== null && (this.tabTarget.row !== row || this.tabTarget.col !== col)) {
        return;
      }
      const blockIndex = this.blockIndex();
      if (this.editing?.row !== row || this.editing?.col !== col) {
        this.editing = { row, col };
        const payload = parseTablePayload(this.node.attrs);
        const source = payload?.rows[row]?.cells[col];
        if (source !== undefined) {
          let editText = cellPlainText(source);
          if (source.kind === 'formula') {
            editText = source.source;
          }
          if ((input.textContent ?? '') !== editText) {
            input.textContent = editText;
          }
        }
      }
      if (blockIndex === null) {
        return;
      }
      const current = tableSelectionState(this.view.state);
      const active = current.active;
      if (active?.blockIndex === blockIndex && active.row === row && active.col === col) {
        return;
      }
      const address = { blockIndex, row, col };
      const anchor = current.anchor;
      const head = current.head;
      const keepsRange = anchor !== null
        && head !== null
        && anchor.blockIndex === blockIndex
        && head.blockIndex === blockIndex
        && (anchor.row !== head.row || anchor.col !== head.col)
        && row >= Math.min(anchor.row, head.row)
        && row <= Math.max(anchor.row, head.row)
        && col >= Math.min(anchor.col, head.col)
        && col <= Math.max(anchor.col, head.col);
      this.view.dispatch(setTableSelection(this.view.state.tr, keepsRange
        ? { active: address, anchor, head }
        : { active: address, anchor: address, head: address }).setMeta('tableFocusCell', true));
      const pageSheet = this.view.dom.closest('.page-sheet');
      if (pageSheet instanceof HTMLElement) {
        resetPageFocusToPointer(pageSheet);
      }
    });
    input.addEventListener('blur', () => {
      if (this.suppressCellBlur || !input.isConnected) {
        return;
      }
      this.commitCellFromInput(row, col, input);
      if (this.editing?.row === row && this.editing?.col === col) {
        this.editing = null;
      }
    });
    input.addEventListener('keydown', (event) => {
      const blockIndex = this.blockIndex();
      if (blockIndex === null) {
        return;
      }
      if (
        event.shiftKey
        && (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      ) {
        event.preventDefault();
        const current = tableSelectionState(this.view.state);
        const anchor = current.anchor ?? { blockIndex, row, col };
        let nextRow = row;
        let nextCol = col;
        if (event.key === 'ArrowUp') {
          nextRow = Math.max(0, row - 1);
        } else if (event.key === 'ArrowDown') {
          nextRow = Math.min(rowLength - 1, row + 1);
        } else if (event.key === 'ArrowLeft') {
          nextCol = Math.max(0, col - 1);
        } else if (event.key === 'ArrowRight') {
          nextCol = Math.min(colCount - 1, col + 1);
        }
        const head = { blockIndex, row: nextRow, col: nextCol };
        this.editing = null;
        input.blur();
        this.view.dispatch(setTableSelection(this.view.state.tr, { active: head, anchor, head }));
        paintTableSelectionInDom(this.view.dom, this.view.state);
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.altKey) {
        const formatId = {
          b: 'format-bold',
          i: 'format-italic',
          u: 'format-underline',
        }[event.key.toLowerCase()];
        if (formatId !== undefined) {
          event.preventDefault();
          tableFormatMenuCommand(formatId)?.(this.view.state, (tr) => {
            this.view.dispatch(tr);
          });
          return;
        }
      }
      if (event.key === 'Enter' && !event.altKey && !event.shiftKey) {
        if (mod) {
          event.preventDefault();
          event.stopPropagation();
          input.focus();
          const doc = input.ownerDocument;
          const selection = doc.getSelection();
          if (selection !== null && selection.rangeCount > 0) {
            doc.execCommand('insertLineBreak');
          } else {
            input.textContent = `${input.textContent ?? ''}\n`;
          }
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const belowRow = row + 1;
        if (belowRow < rowLength) {
          this.advanceCell(row, col, input, belowRow, col);
          return;
        }
        this.suppressCellBlur = true;
        this.commitCellFromInput(row, col, input);
        this.editing = null;
        this.suppressCellBlur = false;
        let tr = insertTextBlock(this.view.state.tr, 'paragraph', newBlockId, { after: blockIndex });
        const nextIndex = blockIndex + 1;
        tr = setTableSelection(tr, null);
        tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
        tr = tr.setSelection(caretInsideBlock(tr.doc, nextIndex, 0)).scrollIntoView();
        this.view.dispatch(tr);
        this.view.focus();
        suppressPageFocusRing();
        const pageSheet = this.view.dom.closest('.page-sheet');
        if (pageSheet instanceof HTMLElement) {
          resetPageFocusToPointer(pageSheet);
        }
        return;
      }
      if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        const next = this.neighborCell(row, col, event.shiftKey);
        if (next !== null) {
          this.advanceCell(row, col, input, next.row, next.col);
          return;
        }
        this.suppressCellBlur = true;
        this.commitCellFromInput(row, col, input);
        this.editing = null;
        this.suppressCellBlur = false;
        let tr = this.view.state.tr;
        tr = moveSelectionOutsideTableFromDoc(tr.doc, blockIndex, tr);
        tr = setTableSelection(tr, null);
        tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState()).scrollIntoView();
        this.view.dispatch(tr);
        this.view.focus();
        suppressPageFocusRing();
        const pageSheet = this.view.dom.closest('.page-sheet');
        if (pageSheet instanceof HTMLElement) {
          resetPageFocusToPointer(pageSheet);
        }
      }
    });
    td.append(input);
  }

  private fillCellElement(
    input: HTMLElement,
    row: number,
    col: number,
    source: NonNullable<ReturnType<typeof parseTablePayload>>['rows'][number]['cells'][number],
    ev: ReturnType<typeof evaluateTable>[number][number] | undefined,
    options: { preserveFocusedTyping?: boolean } = {},
  ): void {
    const isEditing = this.editing?.row === row && this.editing?.col === col;
    if (
      options.preserveFocusedTyping === true
      && isEditing
      && input.ownerDocument.activeElement === input
    ) {
      return;
    }
    let show = cellPlainText(source);
    if (!isEditing && source.kind === 'formula' && ev) {
      show = ev.display;
    } else if (isEditing && source.kind === 'formula') {
      show = source.source;
    } else if (!isEditing && ev && show === '' && ev.display.length > 0) {
      show = ev.display;
    }
    if (source.kind === 'text') {
      if (source.align !== undefined) {
        input.style.textAlign = source.align;
      } else {
        input.style.removeProperty('text-align');
      }
      if (!isEditing) {
        input.innerHTML = inlinesToHtml(source.content);
      } else {
        input.textContent = show;
      }
    } else {
      input.textContent = show;
    }
    input.classList.toggle('table-cell-error-underline', ev?.underline === true && !isEditing);
    input.classList.toggle('table-cell-error', ev?.error !== null && ev?.error !== undefined && !isEditing);
  }

  private render(node: ProseNode): void {
    const previousTable = parseTablePayload(this.node.attrs);
    this.node = node;
    const table = parseTablePayload(node.attrs);
    if (table === null) {
      return;
    }
    const grid = table.rows.map((row) => row.cells);
    const evaluated = evaluateTable(grid);
    if (
      previousTable !== null
      && this.tableGeometryUnchanged(previousTable, table)
      && this.table.querySelector('[data-table-cell]') !== null
    ) {
      let patched = true;
      for (let row = 0; row < grid.length; row += 1) {
        const rowCells = grid[row] ?? [];
        for (let col = 0; col < rowCells.length; col += 1) {
          const td = this.table.querySelector<HTMLElement>(
            `[data-table-cell][data-row="${row}"][data-col="${col}"]`,
          );
          const input = td?.querySelector<HTMLElement>('.table-cell-input');
          if (td === undefined || td === null || input === undefined || input === null) {
            patched = false;
            break;
          }
          td.style.width = columnWidthPercent(table.columnWidths, col);
          this.fillCellElement(
            input,
            row,
            col,
            rowCells[col]!,
            evaluated[row]?.[col],
            { preserveFocusedTyping: true },
          );
        }
        if (!patched) {
          break;
        }
      }
      if (patched) {
        paintTableSelectionInDom(this.view.dom, this.view.state);
        return;
      }
    }
    this.table.replaceChildren();
    for (let row = 0; row < grid.length; row += 1) {
      const tr = document.createElement('tr');
      const rowCells = grid[row] ?? [];
      const headerRow = table.headerRow && row === 0;
      for (let col = 0; col < rowCells.length; col += 1) {
        const td = document.createElement(headerRow ? 'th' : 'td');
        if (headerRow) {
          td.setAttribute('scope', 'col');
        }
        td.dataset.tableCell = 'true';
        td.dataset.row = String(row);
        td.dataset.col = String(col);
        const input = document.createElement('div');
        input.className = 'table-cell-input';
        input.contentEditable = 'true';
        input.spellcheck = false;
        this.fillCellElement(input, row, col, rowCells[col]!, evaluated[row]?.[col]);
        this.wireCellInput(input, td, row, col, grid.length, rowCells.length);
        td.style.width = columnWidthPercent(table.columnWidths, col);
        tr.append(td);
      }
      this.table.append(tr);
    }
    paintTableSelectionInDom(this.view.dom, this.view.state);
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'table') {
      return false;
    }
    const payloadChanged = node.attrs.payload !== this.node.attrs.payload;
    const focused = this.focusedCellAddress();
    if (payloadChanged && this.tabTarget === null && !this.suppressCellBlur) {
      if (focused === null) {
        this.editing = null;
      } else {
        this.editing = focused;
      }
    }
    this.render(node);
    if (this.tabTarget !== null) {
      this.placeCaretInCell(this.tabTarget.row, this.tabTarget.col, { selectAll: true });
    }
    const pendingFocus = tableProgrammaticFocusKey.getState(this.view.state) ?? null;
    const blockIndex = this.blockIndex();
    if (pendingFocus !== null && blockIndex !== null && pendingFocus.blockIndex === blockIndex) {
      const { row, col } = pendingFocus;
      const focusKey = `${blockIndex}:${row}:${col}`;
      if (this.consumedProgrammaticFocusKey !== focusKey) {
        this.consumedProgrammaticFocusKey = focusKey;
        this.editing = { row, col };
        this.dom.classList.remove('ProseMirror-selectednode');
        syncBlockFocusRing(this.dom, { selected: false });
        suppressPageFocusRing();
        this.placeCaretInCell(row, col, { selectAll: false });
        const win = this.view.dom.ownerDocument.defaultView;
        win?.setTimeout(() => {
          if (!this.view.isDestroyed) {
            this.placeCaretInCell(row, col, { selectAll: false });
          }
        }, 0);
        queueMicrotask(() => {
          if (!this.view.isDestroyed && tableProgrammaticFocusKey.getState(this.view.state) !== null) {
            this.view.dispatch(this.view.state.tr.setMeta(tableProgrammaticFocusKey, null));
          }
        });
      }
    }
    requestAnimationFrame(() => {
      this.bubble.relayout();
      syncPortaledBubbles(this.view);
    });
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = domEventElement(event.target);
    if (target !== null && bubbleInteractionTarget(target)) {
      return true;
    }
    if (target === null) {
      return false;
    }
    if (target.closest('.table-cell-input') !== null) {
      return true;
    }
    if (
      (event.type === 'mousedown'
        || event.type === 'mouseup'
        || event.type === 'click'
        || event.type === 'pointerdown'
        || event.type === 'pointerup')
      && target.closest('[data-table-cell]') !== null
    ) {
      return true;
    }
    return false;
  }

  ignoreMutation(): boolean {
    return true;
  }

  selectNode(): void {
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    requestAnimationFrame(() => {
      this.bubble.relayout();
      syncPortaledBubbles(this.view);
    });
  }

  deselectNode(): void {
    syncBlockFocusRing(this.dom, { selected: false });
    syncPortaledBubbles(this.view);
  }
}

export function tableNodeViews(): Record<string, (node: ProseNode, view: EditorView, getPos: () => number | undefined) => NodeView> {
  return structuredNodeViews();
}

export function structuredNodeViews(): Record<string, (node: ProseNode, view: EditorView, getPos: () => number | undefined) => NodeView> {
  return {
    structured_block(node, view, getPos) {
      if (node.attrs.blockType === 'table') {
        return new TableBlockView(node, view, getPos);
      }
      if (node.attrs.blockType === 'formula') {
        return new EquationBlockView(node, view, getPos);
      }
      if (node.attrs.blockType === 'diagram') {
        return new DiagramBlockView(node, view, getPos);
      }
      if (node.attrs.blockType === 'columns') {
        return new ColumnsBlockView(node, view, getPos);
      }
      if (node.attrs.blockType === 'drawing') {
        return new DrawingBlockView(node, view, getPos);
      }
      if (node.attrs.blockType === 'canvas') {
        return new CanvasBlockView(node, view, getPos);
      }
      return new (class implements NodeView {
        dom = document.createElement('div');
        constructor() {
          this.dom.className = 'structured-block';
          this.dom.textContent = String(node.attrs.blockType);
        }
        update() {
          return false;
        }
      })();
    },
  };
}