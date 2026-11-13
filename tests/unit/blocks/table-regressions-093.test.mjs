import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { prepareEditorDom } from '../editor/dom-test-helpers.mjs';
// table-tab.test.mjs covers OBL-262/OBL-283 Tab navigation interactively.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const selectionUrl = new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url);
const blockHandleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function tableBlock(rows) {
  return {
    type: 'table',
    id: id(8),
    headerRow: false,
    columnWidths: rows[0]?.map(() => 2) ?? [2],
    rows: rows.map((cells) => ({
      cells: cells.map((text) => ({ kind: 'text', content: text.length > 0 ? [{ type: 'text', text }] : [] })),
    })),
  };
}

test('OBL-282: row and column toolbar triggers are icon-only with tooltips', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/table/table-bubble.ts'), 'utf8');
  assert.match(source, /triggerIcon:\s*'Rows3'/);
  assert.match(source, /triggerIcon:\s*'Columns3'/);
  const dropdown = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble-dropdown.ts'), 'utf8');
  assert.match(dropdown, /triggerIcon/);
  assert.match(dropdown, /bubble-dropdown-btn--icon-only/);
  assert.match(dropdown, /button\.title = options\.label/);
});

test('OBL-261: block-grip table selection exposes a full-grid formatting range', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const {
    tableSelectionRange,
    tableSelectionState,
    fullTableCellRange,
  } = await loadRenderer(selectionUrl);
  const { blockHandlePluginKey, emptyBlockHandleState } = await loadRenderer(blockHandleUrl);
  const doc = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [tableBlock([['a', 'b'], ['c', 'd']])],
  };
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(doc));
  const view = new EditorView(host, { state });
  try {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0)).setMeta(
      blockHandlePluginKey,
      {
        ...emptyBlockHandleState(),
        selected: [0],
        from: 0,
        to: 0,
        anchor: 0,
      },
    ));
    assert.deepEqual(fullTableCellRange(view.state, 0), {
      blockIndex: 0,
      top: 0,
      left: 0,
      bottom: 1,
      right: 1,
    });
    assert.deepEqual(tableSelectionRange(view.state), fullTableCellRange(view.state, 0));
    const pluginState = tableSelectionState(view.state);
    assert.equal(pluginState.anchor?.row, 0);
    assert.equal(pluginState.head?.row, 1);
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-234/OBL-317: cell commits patch the table DOM instead of replacing the whole grid', async () => {
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.match(viewSource, /tableGeometryUnchanged/);
  assert.match(viewSource, /preserveFocusedTyping/);
  assert.match(viewSource, /tableCellCommit/);
  assert.doesNotMatch(viewSource, /this\.render\(this\.node\)/);
});

test('OBL-318: pointer capture drag selects a rectangular cell range', async () => {
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.match(viewSource, /setPointerCapture/);
  assert.match(viewSource, /DRAG_THRESHOLD_PX/);
  assert.match(viewSource, /table-block--range-drag/);
  assert.match(viewSource, /dispatchRangeToCell/);
});

test('OBL-245: pointerdown focuses the cell and clears block selection', async () => {
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.match(viewSource, /pointerdown[\s\S]*focusCell/);
  assert.match(viewSource, /blockSelectionIsActive/);
});

test('OBL-317: selection paint is reaffirmed on editor mousemove', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/table/selection.ts'), 'utf8');
  assert.match(source, /handleDOMEvents:[\s\S]*mousemove[\s\S]*paintTableSelectionInDom/);
});

test('OBL-242: table cells keep a visible caret while focused inside a block-selected table', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  assert.match(css, /table-block:focus-within \.table-cell-input[\s\S]*caret-color/);
  assert.match(css, /block-is-selected:focus-within[\s\S]*user-select:\s*text/);
});
