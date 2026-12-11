import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { dispatchEditorKeyDown, prepareEditorDom } from './dom-test-helpers.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const tableCommandsUrl = new URL('../../../src/renderer/blocks/table/commands.ts', import.meta.url);
const gapUrl = new URL('../../../src/renderer/editor/block-gap-caret.ts', import.meta.url);
const tableSelectionUrl = new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, blockId = id(3)) {
  return {
    type: 'paragraph',
    id: blockId,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: text.length > 0 ? [{ type: 'text', text }] : [],
  };
}

function tableBlock(blockId = id(5)) {
  return {
    type: 'table',
    id: blockId,
    headerRow: true,
    columnWidths: [2, 2],
    rows: [
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A' }] }, { kind: 'text', content: [{ type: 'text', text: 'B' }] }] },
    ],
  };
}

function documentWithBlocks(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

test('insert table command focuses the first cell without a gap caret', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { insertTableCommand } = await loadRenderer(tableCommandsUrl);
  const { blockGapCaretState } = await loadRenderer(gapUrl);
  const { tableSelectionState } = await loadRenderer(tableSelectionUrl);
  let state = createTabEditorState();
  assert.ok(insertTableCommand()(state, (tr) => { state = state.apply(tr); }));
  const tableIndex = [...Array(state.doc.childCount)].findIndex((_, i) => state.doc.child(i).attrs.blockType === 'table');
  assert.ok(tableIndex >= 0);
  assert.equal(state.doc.childCount, tableIndex + 1);
  assert.equal(blockGapCaretState(state), null);
  assert.deepEqual(tableSelectionState(state).active, { blockIndex: tableIndex, row: 0, col: 0 });
});

test('Enter with the table block selected inserts a paragraph below', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { insertTableCommand } = await loadRenderer(tableCommandsUrl);
  const { selectBlockByIndex } = await loadRenderer(
    new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url),
  );
  let state = createTabEditorState();
  assert.ok(insertTableCommand()(state, (tr) => { state = state.apply(tr); }));
  const tableIndex = [...Array(state.doc.childCount)].findIndex((_, i) => state.doc.child(i).attrs.blockType === 'table');
  state = state.apply(selectBlockByIndex(state, tableIndex));
  assert.ok(state.selection instanceof NodeSelection);
  const { enterAfterSelectedBlockCommand } = await loadRenderer(
    new URL('../../../src/renderer/editor/structured-block-caret.ts', import.meta.url),
  );
  assert.ok(enterAfterSelectedBlockCommand()(state, (tr) => { state = state.apply(tr); }));
  assert.equal(state.doc.childCount, tableIndex + 2);
  assert.ok(state.selection instanceof TextSelection);
  assert.equal(state.selection.$head.index(0), tableIndex + 1);
});

test('Enter from the gap caret inserts a paragraph below', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { blockGapCaretState } = await loadRenderer(gapUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(documentWithBlocks([paragraph('Top'), tableBlock()])));
  const { EditorView } = await import('prosemirror-view');
  const view = new EditorView(host, {
    state,
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  try {
    const tablePos = view.state.doc.child(0).nodeSize;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, tablePos)));
    const { setBlockGapCaretAfter } = await loadRenderer(gapUrl);
    view.dispatch(setBlockGapCaretAfter(view.state.tr, 1));
    assert.equal(blockGapCaretState(view.state)?.blockIndex, 1);
    dispatchEditorKeyDown(view, 'Enter');
    assert.equal(view.state.doc.childCount, 3);
    assert.ok(view.state.selection instanceof TextSelection);
    assert.equal(view.state.selection.$head.index(0), 2);
  } finally {
    view.destroy();
    restore();
  }
});