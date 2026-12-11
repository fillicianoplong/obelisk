import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import type { ColumnsBlock, NestedBlock } from '../../../shared/schema/types.js';
import { COLUMN_GAP_IN } from '../../../shared/schema/limits.js';
import { cssPixelsAt96Dpi } from '../../editor/layout/page.js';
import { blockHandleState } from '../../editor/block-handle-plugin.js';
import { newBlockId } from '../../editor/block-id.js';
import { stringifyPayload } from '../structured/payload.js';
import {
  commitNestedColumnChange,
  moveTopLevelBlocksIntoColumn,
} from './commands.js';
import { columnsPayloadFromBlock, emptyParagraph, parseColumnsPayload } from './document.js';
import { extractNestedFromElement, nestedBlockFromPlain, nestedWithAppendedText, renderNestedBlock } from './nested.js';
import { nestedBlockPlainText } from './text.js';
import { resizePair } from './model.js';

const GAP_PX = cssPixelsAt96Dpi(COLUMN_GAP_IN);

/** Block ids whose guide outline was turned on in the DOM and must survive a redraw. */
const columnGuidePreview = new Set<string>();

function columnBlockId(node: ProseNode): string {
  return typeof node.attrs.blockId === 'string' ? node.attrs.blockId : '';
}

export class ColumnsBlockView implements NodeView {
  dom: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  private row: HTMLElement;

  private resizing = false;

  private pendingResize: ColumnsBlock | null = null;

  private focusedEditor: HTMLElement | null = null;

  private suppressRender = false;

  private guideObserver: MutationObserver | null = null;

  private structuralEdit = false;

  private readonly onDocumentKeyDown: (event: KeyboardEvent) => void;

  private readonly onPointerDown: (event: Event) => void;

  private readonly onBeforeInput: (event: Event) => void;

  /** The column field a pointer chose, until a pointer lands outside the columns. */
  private armedField: HTMLElement | null = null;

  /** Ignore a focusout caused by the click that armed the field. */
  private armUntil = 0;

  private readonly fieldBindings = new WeakMap<HTMLElement, { columnIndex: number; block: NestedBlock }>();

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'columns-block';
    this.dom.dataset.blockType = 'columns';
    // The page sheet is contenteditable. This island keeps a nested field as
    // its own editing host, so a click and the following keystrokes stay in
    // the column instead of the page.
    this.dom.contentEditable = 'false';
    const blockId = columnBlockId(node);
    if (blockId.length > 0 && columnGuidePreview.has(blockId)) {
      this.dom.classList.add('columns-guide-preview');
    }
    if (typeof MutationObserver !== 'undefined') {
      this.guideObserver = new MutationObserver(() => {
        this.rememberGuidePreview();
      });
      this.guideObserver.observe(this.dom, { attributes: true, attributeFilter: ['class'] });
    }
    queueMicrotask(() => {
      if (!this.dom.isConnected) {
        return;
      }
      if (blockId.length > 0 && columnGuidePreview.has(blockId)) {
        this.dom.classList.add('columns-guide-preview');
      }
      this.rememberGuidePreview();
    });
    this.row = document.createElement('div');
    this.row.className = 'columns-row';
    this.row.style.gap = `${GAP_PX}px`;
    this.dom.append(this.row);
    this.dom.addEventListener('focusin', (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('[data-nested-editable]') !== null) {
        this.focusedEditor = target.closest('[data-nested-editable]');
      }
    });
    this.dom.addEventListener('focusout', (event) => {
      if (this.structuralEdit || Date.now() < this.armUntil) {
        return;
      }
      const next = event.relatedTarget;
      if (next instanceof HTMLElement && this.dom.contains(next)) {
        return;
      }
      this.focusedEditor = null;
      this.flushEdits();
    });
    this.bindDrop();
    this.onDocumentKeyDown = (event: KeyboardEvent) => {
      this.handleDocumentNestedKey(event);
    };
    this.onPointerDown = (event: Event) => {
      this.armNestedField(event);
    };
    this.onBeforeInput = (event: Event) => {
      this.redirectFieldInput(event);
    };
    const owner = view.dom.ownerDocument;
    owner.addEventListener('keydown', this.onDocumentKeyDown, true);
    owner.addEventListener('pointerdown', this.onPointerDown, true);
    owner.addEventListener('beforeinput', this.onBeforeInput, true);
    this.render(node);
  }

  private rememberGuidePreview(): void {
    const blockId = columnBlockId(this.node);
    if (blockId.length === 0) {
      return;
    }
    if (this.dom.classList.contains('columns-guide-preview')) {
      columnGuidePreview.add(blockId);
      return;
    }
    columnGuidePreview.delete(blockId);
  }

  private blockIndex(): number | null {
    const pos = this.getPos();
    if (pos === undefined) {
      return null;
    }
    return this.view.state.doc.resolve(pos).index(0);
  }

  private currentColumns(): ColumnsBlock | null {
    return parseColumnsPayload(this.node.attrs);
  }

  private commit(columns: ColumnsBlock, history = true): void {
    const blockIndex = this.blockIndex();
    if (blockIndex === null) {
      return;
    }
    const payload = stringifyPayload(columnsPayloadFromBlock(columns as never));
    const pos = this.getPos();
    if (pos === undefined) {
      return;
    }
    let tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      blockId: columns.id,
      blockType: 'columns',
      payload,
    });
    if (!history) {
      tr = tr.setMeta('addToHistory', false);
    }
    this.suppressRender = this.focusedEditor !== null;
    this.view.dispatch(tr);
    if (!this.suppressRender) {
      this.node = this.view.state.doc.nodeAt(pos) ?? this.node;
    }
  }

  private collectColumnBlocks(columnEl: HTMLElement): NestedBlock[] {
    const blocks: NestedBlock[] = [];
    const items = columnEl.querySelectorAll<HTMLElement>('.columns-nested-block');
    items.forEach((element) => {
      const type = element.dataset.nestedType ?? 'paragraph';
      const id = element.dataset.blockId ?? newBlockId();
      const base = nestedBlockFromPlain(id, type as NestedBlock['type'], '');
      const extracted = extractNestedFromElement(element, { ...base, id });
      if (extracted !== null) {
        blocks.push(extracted);
      }
    });
    return blocks;
  }

  private flushEdits(history = true): void {
    const columns = this.currentColumns();
    if (columns === null) {
      return;
    }
    const stacks = this.row.querySelectorAll<HTMLElement>('.column-stack');
    const next = columns.columns.map((column, index) => {
      const stack = stacks[index];
      if (stack === undefined) {
        return column;
      }
      return { ...column, blocks: this.collectColumnBlocks(stack) };
    });
    this.commit({ ...columns, columns: next }, history);
    const field = this.focusedEditor;
    if (field !== null && field.isConnected && field.ownerDocument.activeElement !== field) {
      field.focus();
    }
  }

  private bindDrop(): void {
    this.dom.addEventListener('mouseup', (event) => {
      if (this.view.dom.getAttribute('data-block-drag') !== 'true') {
        return;
      }
      const drag = blockHandleState(this.view.state).drag;
      if (drag === null) {
        return;
      }
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      const columnEl = target.closest<HTMLElement>('[data-column-index]');
      if (columnEl === null || !this.dom.contains(columnEl)) {
        return;
      }
      const blockIndex = this.blockIndex();
      if (blockIndex === null) {
        return;
      }
      const columnIndex = Number(columnEl.dataset.columnIndex);
      if (!Number.isFinite(columnIndex)) {
        return;
      }
      const tr = moveTopLevelBlocksIntoColumn(
        this.view.state,
        drag.sourceFrom,
        drag.sourceTo,
        blockIndex,
        columnIndex,
      );
      if (tr !== null) {
        this.flushEdits();
        this.view.dispatch(tr);
        event.preventDefault();
      }
    });
  }

  private startResize(leftIndex: number, gutter: HTMLElement, event: PointerEvent): void {
    event.preventDefault();
    const columns = this.currentColumns();
    const blockIndex = this.blockIndex();
    if (columns === null || blockIndex === null) {
      return;
    }
    const rowRect = this.row.getBoundingClientRect();
    const gapTotal = GAP_PX * (columns.columns.length - 1);
    const innerWidth = rowRect.width - gapTotal;
    const startX = event.clientX;
    const left = columns.columns[leftIndex]!;
    const right = columns.columns[leftIndex + 1]!;
    const startLeft = left.share;
    const startRight = right.share;

    const shells = () => this.row.querySelectorAll<HTMLElement>('.column-shell');

    const onMove = (moveEvent: PointerEvent) => {
      const delta = (moveEvent.clientX - startX) / innerWidth;
      const next = resizePair(columns, leftIndex, startLeft + delta, startRight - delta);
      if (next === null) {
        return;
      }
      const leftShell = shells()[leftIndex];
      const rightShell = shells()[leftIndex + 1];
      if (leftShell !== undefined) {
        leftShell.style.flex = `${next.columns[leftIndex]!.share} 1 0`;
      }
      if (rightShell !== undefined) {
        rightShell.style.flex = `${next.columns[leftIndex + 1]!.share} 1 0`;
      }
      this.pendingResize = next;
    };

    const onUp = () => {
      gutter.releasePointerCapture(event.pointerId);
      gutter.removeEventListener('pointermove', onMove);
      gutter.removeEventListener('pointerup', onUp);
      this.resizing = false;
      this.flushEdits(false);
      if (this.pendingResize !== null) {
        this.commit(this.pendingResize);
        this.pendingResize = null;
      }
    };

    this.resizing = true;
    gutter.setPointerCapture(event.pointerId);
    gutter.addEventListener('pointermove', onMove);
    gutter.addEventListener('pointerup', onUp);
  }

  private caretOffsets(editable: HTMLElement): { start: number; end: number } | null {
    const selection = editable.ownerDocument.getSelection?.() ?? null;
    if (selection === null || selection.rangeCount === 0) {
      if ((editable.textContent ?? '').length === 0) {
        return { start: 0, end: 0 };
      }
      return null;
    }
    let range: Range;
    try {
      range = selection.getRangeAt(0);
    } catch {
      return (editable.textContent ?? '').length === 0 ? { start: 0, end: 0 } : null;
    }
    if (!editable.contains(range.startContainer) || !editable.contains(range.endContainer)) {
      return (editable.textContent ?? '').length === 0 ? { start: 0, end: 0 } : null;
    }
    const before = editable.ownerDocument.createRange();
    before.selectNodeContents(editable);
    before.setEnd(range.startContainer, range.startOffset);
    const start = before.toString().length;
    before.setEnd(range.endContainer, range.endOffset);
    return { start, end: before.toString().length };
  }

  private placeCaretInField(field: HTMLElement, offset: number): void {
    field.focus();
    const doc = field.ownerDocument;
    if (typeof doc.createRange !== 'function') {
      return;
    }
    const range = doc.createRange();
    if (typeof range.collapse !== 'function' || typeof range.setStart !== 'function') {
      return;
    }
    const text = field.firstChild;
    if (text !== null && text.nodeType === 3) {
      const length = text.textContent?.length ?? 0;
      const at = Math.max(0, Math.min(offset, length));
      range.setStart(text, at);
      range.collapse(true);
    } else if (typeof range.selectNodeContents === 'function') {
      range.selectNodeContents(field);
      range.collapse(true);
    } else {
      return;
    }
    const selection = doc.getSelection?.();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  private focusNestedField(columnIndex: number, fieldIndex: number, offset: number): void {
    const stacks = this.row.querySelectorAll<HTMLElement>('.column-stack');
    const field = stacks[columnIndex]?.querySelectorAll<HTMLElement>('[data-nested-editable]')[fieldIndex];
    if (field === undefined) {
      return;
    }
    this.focusedEditor = field;
    this.placeCaretInField(field, offset);
  }

  /** Remove an Enter-created line, or join it with the neighbor, at the caret boundary. */
  private joinNestedLine(columnIndex: number, block: NestedBlock, direction: 'backward' | 'forward'): void {
    const columnsNow = this.currentColumns();
    const blockIndex = this.blockIndex();
    if (columnsNow === null || blockIndex === null) {
      return;
    }
    this.structuralEdit = true;
    try {
      this.flushEdits(false);
      const fresh = this.currentColumns();
      if (fresh === null) {
        return;
      }
      const blocks = [...(fresh.columns[columnIndex]?.blocks ?? [])];
      const at = blocks.findIndex((entry) => entry.id === block.id);
      if (at < 0) {
        return;
      }
      const current = blocks[at];
      if (current === undefined) {
        return;
      }
      const currentText = nestedBlockPlainText(current);
      if (currentText.length === 0 && blocks.length > 1) {
        const backward = direction === 'backward' || at === blocks.length - 1;
        const focusIndex = backward ? at - 1 : at;
        if (focusIndex < 0) {
          return;
        }
        blocks.splice(at, 1);
        const focusBlock = blocks[focusIndex];
        const offset = backward && focusBlock !== undefined ? nestedBlockPlainText(focusBlock).length : 0;
        this.focusedEditor = null;
        this.suppressRender = false;
        this.commit(commitNestedColumnChange(fresh, columnIndex, blocks));
        this.focusNestedField(columnIndex, focusIndex, offset);
        return;
      }
      if (direction === 'backward') {
        if (at === 0) {
          return;
        }
        const prev = blocks[at - 1];
        if (prev === undefined) {
          return;
        }
        const prevText = nestedBlockPlainText(prev);
        const merged = nestedWithAppendedText(prev, currentText);
        if (merged === null) {
          return;
        }
        blocks.splice(at - 1, 2, merged);
        this.focusedEditor = null;
        this.suppressRender = false;
        this.commit(commitNestedColumnChange(fresh, columnIndex, blocks));
        this.focusNestedField(columnIndex, at - 1, prevText.length);
        return;
      }
      if (at >= blocks.length - 1) {
        return;
      }
      const next = blocks[at + 1];
      if (next === undefined) {
        return;
      }
      const nextText = nestedBlockPlainText(next);
      const merged = nestedWithAppendedText(current, nextText);
      if (merged === null) {
        if (nextText.length > 0) {
          return;
        }
        blocks.splice(at + 1, 1);
      } else {
        blocks.splice(at, 2, merged);
      }
      this.focusedEditor = null;
      this.suppressRender = false;
      this.commit(commitNestedColumnChange(fresh, columnIndex, blocks));
      this.focusNestedField(columnIndex, at, currentText.length);
    } finally {
      this.structuralEdit = false;
    }
  }

  private nestedFieldFromDocument(): HTMLElement | null {
    const active = this.dom.ownerDocument.activeElement;
    if (active instanceof HTMLElement) {
      const field = active.closest('[data-nested-editable]');
      if (field instanceof HTMLElement && this.dom.contains(field)) {
        return field;
      }
    }
    const armed = this.armedField;
    if (armed !== null && armed.isConnected && this.dom.contains(armed)) {
      return armed;
    }
    const remembered = this.focusedEditor;
    if (remembered !== null && remembered.isConnected && this.dom.contains(remembered)) {
      return remembered;
    }
    return null;
  }

  private fieldAtClientPoint(clientX: number, clientY: number): HTMLElement | null {
    const fields = this.dom.querySelectorAll('[data-nested-editable]');
    for (const field of fields) {
      if (!(field instanceof HTMLElement)) {
        continue;
      }
      const rect = field.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return field;
      }
    }
    return null;
  }

  private armNestedField(event: Event): void {
    const target = event.target;
    const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    let field = element?.closest('[data-nested-editable]');
    if (!(field instanceof HTMLElement) || !this.dom.contains(field)) {
      const pointer = event as MouseEvent;
      field = typeof pointer.clientX === 'number'
        ? this.fieldAtClientPoint(pointer.clientX, pointer.clientY)
        : null;
    }
    if (field instanceof HTMLElement && this.dom.contains(field)) {
      this.armedField = field;
      this.focusedEditor = field;
      this.armUntil = Date.now() + 400;
      this.placeCaretInField(field, (field.textContent ?? '').length);
      return;
    }
    if (element === null || element.closest('.columns-block') !== this.dom) {
      this.armedField = null;
    }
  }

  /** Keystrokes that still target the page sheet belong to the column that was clicked. */
  private redirectFieldInput(event: Event): void {
    const input = event as InputEvent;
    if (typeof input.inputType !== 'string') {
      return;
    }
    const field = this.nestedFieldFromDocument();
    if (field === null || event.defaultPrevented) {
      return;
    }
    if (event.target instanceof Node && (event.target === field || field.contains(event.target))) {
      return;
    }
    const text = input.data;
    if (
      (input.inputType !== 'insertText' && input.inputType !== 'insertCompositionText')
      || typeof text !== 'string'
      || text.length === 0
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.placeCaretInField(field, (field.textContent ?? '').length);
    const inserted = field.ownerDocument.createTextNode(text);
    const selection = field.ownerDocument.getSelection();
    const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    if (range !== null && field.contains(range.startContainer)) {
      range.insertNode(inserted);
      range.setStartAfter(inserted);
      range.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(range);
    } else {
      field.append(inserted);
      this.placeCaretInField(field, (field.textContent ?? '').length);
    }
    this.focusedEditor = field;
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  }

  private handleNestedFieldKey(event: KeyboardEvent, field: HTMLElement): void {
    if (event.isComposing) {
      return;
    }
    const context = this.fieldBindings.get(field);
    if (context === undefined) {
      return;
    }
    const { columnIndex, block } = context;
    if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const fields = [...this.dom.querySelectorAll<HTMLElement>('[data-nested-editable]')];
      const index = fields.indexOf(field);
      if (index >= 0) {
        const nextIndex = event.shiftKey ? index - 1 : index + 1;
        const nextField = fields[nextIndex];
        if (nextField !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          this.flushEdits(false);
          this.focusedEditor = nextField;
          const range = nextField.ownerDocument.createRange();
          range.selectNodeContents(nextField);
          range.collapse(!event.shiftKey);
          nextField.focus();
          const selection = nextField.ownerDocument.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
          return;
        }
      }
    }
    if (
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
    ) {
      let caret = this.caretOffsets(field);
      if (caret === null && field.ownerDocument.activeElement === field) {
        const length = (field.textContent ?? '').length;
        if (event.key === 'ArrowRight') {
          caret = { start: length, end: length };
        } else if (event.key === 'ArrowLeft') {
          caret = { start: 0, end: 0 };
        } else if (length === 0) {
          caret = { start: 0, end: 0 };
        }
      }
      if (caret === null || caret.start !== caret.end) {
        return;
      }
      const length = (field.textContent ?? '').length;
      const atStart = caret.start === 0;
      const atEnd = caret.end === length;
      if (event.key === 'ArrowLeft' && !atStart) {
        return;
      }
      if (event.key === 'ArrowRight' && !atEnd) {
        return;
      }
      const fields = [...this.dom.querySelectorAll<HTMLElement>('[data-nested-editable]')];
      const index = fields.indexOf(field);
      if (index < 0) {
        return;
      }
      const nextIndex = event.key === 'ArrowLeft' ? index - 1 : index + 1;
      const nextField = fields[nextIndex];
      if (nextField === undefined) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.flushEdits(false);
      this.focusedEditor = nextField;
      this.placeCaretInField(nextField, event.key === 'ArrowLeft' ? (nextField.textContent ?? '').length : 0);
      return;
    }
    if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      document.execCommand('insertLineBreak');
      return;
    }
    if ((event.key === 'Backspace' || event.key === 'Delete') && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const caret = this.caretOffsets(field);
      if (caret !== null && caret.start === caret.end) {
        const length = (field.textContent ?? '').length;
        const atBoundary = event.key === 'Backspace' ? caret.start === 0 : caret.end === length;
        if (atBoundary) {
          event.preventDefault();
          event.stopPropagation();
          this.joinNestedLine(columnIndex, block, event.key === 'Backspace' ? 'backward' : 'forward');
          return;
        }
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      const columnsNow = this.currentColumns();
      const blockIndex = this.blockIndex();
      if (columnsNow === null || blockIndex === null) {
        return;
      }
      this.structuralEdit = true;
      try {
        this.focusedEditor = field;
        this.flushEdits(false);
        const fresh = this.currentColumns();
        if (fresh === null) {
          return;
        }
        const currentBlocks = fresh.columns[columnIndex]?.blocks ?? [];
        const at = currentBlocks.findIndex((entry) => entry.id === block.id);
        const insertAt = at < 0 ? currentBlocks.length : at + 1;
        const next = commitNestedColumnChange(fresh, columnIndex, [
          ...currentBlocks.slice(0, insertAt),
          emptyParagraph(newBlockId()),
          ...currentBlocks.slice(insertAt),
        ]);
        // A focused nested field suppresses redraws so typing does not reset the caret.
        // Adding a line has to redraw, or the new paragraph never appears.
        this.focusedEditor = null;
        this.suppressRender = false;
        this.commit(next);
        const stacks = this.row.querySelectorAll<HTMLElement>('.column-stack');
        const inserted = stacks[columnIndex]?.querySelectorAll<HTMLElement>('[data-nested-editable]')[insertAt];
        if (inserted !== undefined) {
          const range = inserted.ownerDocument.createRange();
          if (typeof range.collapse === 'function') {
            inserted.focus();
            range.selectNodeContents(inserted);
            range.collapse(true);
            const selection = inserted.ownerDocument.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
          }
        }
      } finally {
        this.structuralEdit = false;
      }
    }
  }

  private handleDocumentNestedKey(event: KeyboardEvent): void {
    if (event.isComposing || event.defaultPrevented) {
      return;
    }
    const field = this.nestedFieldFromDocument();
    if (field === null) {
      return;
    }
    // The field's own listener handles keys that already target it.
    if (event.target instanceof Node && (event.target === field || field.contains(event.target))) {
      return;
    }
    this.handleNestedFieldKey(event, field);
  }

  private wireEditable(editable: HTMLElement, columnIndex: number, block: NestedBlock): void {
    this.fieldBindings.set(editable, { columnIndex, block });
    editable.addEventListener('input', () => {
      if (this.resizing) {
        return;
      }
      // Commit while this field still holds the typed text, and skip the redraw
      // so the caret stays where the user is typing.
      this.focusedEditor = editable;
      this.flushEdits(false);
    });
    editable.addEventListener('keydown', (keydown) => {
      this.handleNestedFieldKey(keydown, editable);
    });
  }

  private render(node: ProseNode): void {
    this.node = node;
    const columns = parseColumnsPayload(node.attrs);
    if (columns === null) {
      return;
    }
    this.row.replaceChildren();
    columns.columns.forEach((column, columnIndex) => {
      const shell = document.createElement('div');
      shell.className = 'column-shell';
      shell.style.flex = `${column.share} 1 0`;
      shell.dataset.columnIndex = String(columnIndex);

      const stack = document.createElement('div');
      stack.className = 'column-stack';
      for (const block of column.blocks) {
        const nested = renderNestedBlock(block);
        const editable = nested.querySelector<HTMLElement>('[data-nested-editable]');
        if (editable !== null) {
          this.wireEditable(editable, columnIndex, block);
        }
        stack.append(nested);
      }
      shell.append(stack);
      this.row.append(shell);

      if (columnIndex < columns.columns.length - 1) {
        const gutter = document.createElement('button');
        gutter.type = 'button';
        gutter.className = 'column-resize-gutter';
        gutter.setAttribute('aria-label', 'Resize columns');
        gutter.addEventListener('pointerdown', (pointer) => {
          this.startResize(columnIndex, gutter, pointer);
        });
        this.row.append(gutter);
      }
    });
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    if (this.resizing) {
      this.node = node;
      return true;
    }
    const focusedField = this.focusedEditor;
    if (focusedField !== null && focusedField.isConnected) {
      this.node = node;
      return true;
    }
    if (this.suppressRender) {
      this.suppressRender = false;
      this.node = node;
      return true;
    }
    if (node.attrs.payload === this.node.attrs.payload) {
      this.node = node;
      return true;
    }
    this.render(node);
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target;
    if (target instanceof HTMLElement) {
      if (target.closest('.column-resize-gutter') !== null) {
        return true;
      }
      if (target.closest('[data-nested-editable]') !== null) {
        return true;
      }
    }
    return false;
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  destroy(): void {
    this.rememberGuidePreview();
    this.guideObserver?.disconnect();
    this.guideObserver = null;
    const owner = this.view.dom.ownerDocument;
    owner.removeEventListener('keydown', this.onDocumentKeyDown, true);
    owner.removeEventListener('pointerdown', this.onPointerDown, true);
    owner.removeEventListener('beforeinput', this.onBeforeInput, true);
    this.armedField = null;
    this.focusedEditor = null;
  }
}