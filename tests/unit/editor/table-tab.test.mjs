import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const viewUrl = new URL('../../../src/renderer/blocks/table/view.ts', import.meta.url);
const selectionUrl = new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function textCell(text) {
  return { kind: 'text', content: text.length > 0 ? [{ type: 'text', text }] : [] };
}

function row(values) {
  return { cells: values.map(textCell) };
}

function documentWith(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

function allowSelectValue(window) {
  const proto = window.HTMLSelectElement?.prototype;
  if (proto === undefined) {
    return;
  }
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (desc?.set !== undefined) {
    return;
  }
  Object.defineProperty(proto, 'value', {
    configurable: true,
    get() {
      const selected = [...this.querySelectorAll('option')].find((option) => option.selected);
      return selected?.value ?? '';
    },
    set(next) {
      const value = String(next);
      for (const option of this.querySelectorAll('option')) {
        option.selected = option.value === value;
      }
    },
  });
}

function installSelection(document, window) {
  let stored = null;
  const selection = {
    rangeCount: 0,
    anchorNode: null,
    anchorOffset: 0,
    removeAllRanges() {
      stored = null;
      this.rangeCount = 0;
      this.anchorNode = null;
      this.anchorOffset = 0;
    },
    addRange(next) {
      stored = next;
      this.rangeCount = 1;
      this.anchorNode = next.startContainer ?? null;
      this.anchorOffset = next.startOffset ?? 0;
      this.focusNode = next.endContainer ?? null;
      this.focusOffset = next.endOffset ?? 0;
      this.added = (this.added ?? 0) + 1;
    },
    getRangeAt(index) {
      if (stored === null || index !== 0) {
        throw new Error('no range');
      }
      return stored;
    },
  };
  document.getSelection = () => selection;
  window.getSelection = () => selection;
  return selection;
}

test('OBL-283: Tab moves across a row into the next row without jumping back to the first cell', async () => {
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  allowSelectValue(window);
  installSelection(document, window);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { structuredNodeViews } = await loadRenderer(viewUrl);
  const { tableSelectionState } = await loadRenderer(selectionUrl);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(documentWith([
    {
      type: 'table',
      id: id(4),
      headerRow: true,
      columnWidths: [2, 2, 2],
      rows: [
        row(['A1', 'B1', 'C1']),
        row(['A2', 'B2', 'C2']),
      ],
    },
  ])));
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
  });
  try {
    const cell = (rowIndex, colIndex) => view.dom.querySelector(
      `[data-table-cell][data-row="${rowIndex}"][data-col="${colIndex}"] .table-cell-input`,
    );
    const first = cell(0, 0);
    assert.ok(first, 'first cell missing');
    first.focus();
    const tab = (target) => {
      target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      }));
    };
    const added = () => document.getSelection().added ?? 0;
    const before = added();
    tab(first);
    assert.deepEqual(
      { row: tableSelectionState(view.state).active?.row, col: tableSelectionState(view.state).active?.col },
      { row: 0, col: 1 },
    );
    assert.equal(cell(0, 1).textContent, 'B1');
    assert.ok(added() > before, 'tab selects the destination cell text');
    tab(cell(0, 1));
    tab(cell(0, 2));
    assert.deepEqual(
      { row: tableSelectionState(view.state).active?.row, col: tableSelectionState(view.state).active?.col },
      { row: 1, col: 0 },
      'tab out of row 1 should land in row 2 cell 1',
    );
    tab(cell(1, 0));
    assert.deepEqual(
      { row: tableSelectionState(view.state).active?.row, col: tableSelectionState(view.state).active?.col },
      { row: 1, col: 1 },
      'the next tab jumped away from row 2',
    );
    assert.equal(cell(1, 1).textContent, 'B2');
    cell(1, 1).dispatchEvent(new window.KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    }));
    assert.deepEqual(
      { row: tableSelectionState(view.state).active?.row, col: tableSelectionState(view.state).active?.col },
      { row: 1, col: 0 },
    );
    assert.equal(cell(1, 0).textContent, 'A2');
  } finally {
    view.destroy();
    restore();
  }
});
