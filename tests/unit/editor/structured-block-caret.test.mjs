import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { dispatchEditorKeyDown, prepareEditorDom } from './dom-test-helpers.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const caretUrl = new URL('../../../src/renderer/editor/structured-block-caret.ts', import.meta.url);
const drawingCommandsUrl = new URL('../../../src/renderer/blocks/drawing/commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function listBlock(style, text, blockId, extraItems = []) {
  const item = { level: 0, content: [{ type: 'text', text }] };
  if (style === 'checklist') {
    item.checked = false;
  }
  const items = [item, ...extraItems.map((t) => ({ level: 0, content: [{ type: 'text', text: t }] }))];
  return {
    type: 'list',
    id: blockId,
    style,
    items,
  };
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

async function editorView(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(documentWithBlocks(blocks)));
  const view = new EditorView(host, {
    state,
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  return { view, restore };
}

test('owner #10: resolveExitBlockClick does not steal clicks inside a numbered list item', async () => {
  const { resolveExitBlockClick, pointerPosInListItem } = await loadRenderer(caretUrl);
  const { blockPosAtIndex } = await loadRenderer(new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url));
  const { view, restore } = await editorView([
    paragraph('numbered list', id(20)),
    listBlock('numbered', 'item 1', id(21), ['item 2']),
  ]);
  try {
    const listIndex = 1;
    const list = view.state.doc.child(listIndex);
    const blockPos = blockPosAtIndex(view.state.doc, listIndex);
    let posInSecond = blockPos + 1;
    posInSecond += list.child(0).nodeSize;
    posInSecond += 1;
    assert.equal(pointerPosInListItem(view.state.doc, listIndex, posInSecond), true);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    assert.equal(view.state.doc.child(0).textContent, 'numbered list');
    assert.equal(resolveExitBlockClick(view.state, posInSecond, 200, view), false);
    assert.equal(view.state.selection.$head.parent.textContent, 'numbered list');
  } finally {
    view.destroy();
    restore();
  }
});

test('ArrowDown past a checklist exits below it instead of the numbered list above', async () => {
  const { view, restore } = await editorView([
    listBlock('numbered', 'One', id(10)),
    listBlock('checklist', 'Task', id(11)),
  ]);
  try {
    const checklistIndex = 1;
    const list = view.state.doc.child(checklistIndex);
  const item = list.firstChild;
    const text = item?.textContent ?? '';
    const start = view.state.doc.child(0).nodeSize + 1 + 1;
    const end = start + text.length;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    dispatchEditorKeyDown(view, 'ArrowDown');
    assert.ok(view.state.selection instanceof TextSelection);
    assert.equal(view.state.selection.$head.index(0), 2);
    assert.equal(view.state.doc.child(2).type.name, 'paragraph');
  } finally {
    view.destroy();
    restore();
  }
});

test('ArrowDown past a table lands in the next paragraph', async () => {
  const { view, restore } = await editorView([
    paragraph('Before'),
    tableBlock(),
    paragraph('After'),
  ]);
  try {
    const before = view.state.doc.child(0);
    const end = 1 + before.content.size;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    dispatchEditorKeyDown(view, 'ArrowDown');
    assert.ok(view.state.selection instanceof TextSelection);
    assert.equal(view.state.selection.$head.index(0), 2);
    assert.equal(view.state.selection.$head.parentOffset, 0);
    assert.equal(view.state.doc.child(2).textContent, 'After');
  } finally {
    view.destroy();
    restore();
  }
});

test('ArrowDown past the last table lands the gap caret on the table', async () => {
  const { blockGapCaretState } = await loadRenderer(new URL('../../../src/renderer/editor/block-gap-caret.ts', import.meta.url));
  const { view, restore } = await editorView([
    paragraph('Only'),
    tableBlock(),
  ]);
  try {
    const first = view.state.doc.child(0);
    const end = 1 + first.content.size;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    dispatchEditorKeyDown(view, 'ArrowDown');
    assert.equal(view.state.doc.childCount, 2);
    assert.ok(view.state.selection instanceof NodeSelection);
    assert.equal(blockGapCaretState(view.state)?.blockIndex, 1);
    dispatchEditorKeyDown(view, 'Enter');
    assert.equal(view.state.doc.childCount, 3);
    assert.ok(view.state.selection instanceof TextSelection);
    assert.equal(view.state.selection.$head.index(0), 2);
    assert.equal(view.state.doc.child(2).textContent, '');
  } finally {
    view.destroy();
    restore();
  }
});

test('with a table selected, ArrowDown opens the text block below', async () => {
  const { view, restore } = await editorView([
    paragraph('One'),
    tableBlock(),
    paragraph('Two'),
  ]);
  try {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, view.state.doc.child(0).nodeSize)));
    assert.equal(view.state.selection instanceof NodeSelection, true);
    dispatchEditorKeyDown(view, 'ArrowDown');
    assert.ok(view.state.selection instanceof TextSelection);
    assert.equal(view.state.selection.$head.index(0), 2);
  } finally {
    view.destroy();
    restore();
  }
});

test('inserting a drawing block selects it as a whole node', async () => {
  const { blockPosAtIndex } = await loadRenderer(new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url));
  const { assertComplexBlockSelected } = await import('./assert-complex-selection.mjs');
  const { insertCanvasCommand } = await loadRenderer(new URL('../../../src/renderer/blocks/canvas/commands.ts', import.meta.url));
  const { view, restore } = await editorView([paragraph('')]);
  try {
    let state = view.state;
    assert.ok(insertCanvasCommand('ink')(state, (tr) => { state = state.apply(tr); }));
    view.updateState(state);
    const blockIndex = 1;
    assert.equal(view.state.doc.child(blockIndex).attrs.blockType, 'canvas');
    assert.equal(view.state.doc.childCount, 2);
    assertComplexBlockSelected(view.state, blockPosAtIndex, blockIndex);
  } finally {
    view.destroy();
    restore();
  }
});

test('ArrowDown from a gap caret after the first image lands on the next image', async () => {
  const gapUrl = new URL('../../../src/renderer/editor/block-gap-caret.ts', import.meta.url);
  const { blockGapCaretState, moveBlockGapCaretVerticallyCommand, setBlockGapCaretAfter } = await loadRenderer(gapUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { parseHTML } = await import('linkedom');
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const emptyImage = {
    type: 'image',
    id: id(40),
    sha256: '',
    width: 2,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: 'One',
  };
  const doc = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [paragraph('Before', id(3)), emptyImage, { ...emptyImage, id: id(41), alt: 'Two' }, paragraph('After', id(42))],
  };
  const view = new EditorView(host, { state: createTabEditorState(editorDocFromDocument(doc)) });
  try {
    let state = view.state.apply(setBlockGapCaretAfter(view.state.tr, 1));
    view.updateState(state);
    assert.equal(blockGapCaretState(view.state)?.blockIndex, 1);
    assert.ok(moveBlockGapCaretVerticallyCommand(1)(view.state, (tr) => { state = view.state.apply(tr); }));
    view.updateState(state);
    assert.equal(blockGapCaretState(view.state)?.blockIndex, 2);
  } finally {
    view.destroy();
    restore();
  }
});

test('spurious block-edge DOM selection is detected at paragraph ends', async () => {
  const { isSpuriousBlockEdgeDomSelection } = await loadRenderer(caretUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  let state = insertText(createTabEditorState(), 'Hello');
  const start = TextSelection.create(state.doc, 1);
  const end = TextSelection.create(state.doc, 1 + 'Hello'.length);
  state = state.apply(state.tr.setSelection(start));
  assert.equal(isSpuriousBlockEdgeDomSelection(state.selection, end), true);
  assert.equal(isSpuriousBlockEdgeDomSelection(state.selection, TextSelection.create(state.doc, 3)), false);
});