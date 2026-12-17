import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection, NodeSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';

const chromeUrl = new URL('../../../src/renderer/editor/editor-chrome-state.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function emptyDoc(blocks = []) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

test('deriveSelectionKind distinguishes caret, range, and table focus', async () => {
  const { deriveSelectionKind } = await loadRenderer(chromeUrl);
  const { createTabEditorState, setCaret } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  let state = createTabEditorState(editorDocFromDocument(emptyDoc([
    { type: 'text', id: id(3), style: 'normal', content: [{ type: 'text', text: 'Hello world' }] },
  ])));
  state = setCaret(state, 2);
  assert.equal(deriveSelectionKind(state), 'caret');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 6)));
  assert.equal(deriveSelectionKind(state), 'text-range');
});

test('bubbleToolbarVisible hides table toolbar when suppression flag is set', async () => {
  const { bubbleToolbarVisible, emptyEditorChromeState } = await loadRenderer(chromeUrl);
  const focused = {
    ...emptyEditorChromeState(),
    documentFocused: true,
    activeToolbar: 'Table',
    tableToolbarSuppressed: false,
  };
  assert.equal(bubbleToolbarVisible(focused, 'Table'), true);
  const suppressed = {
    ...focused,
    tableToolbarSuppressed: true,
    activeToolbar: 'Document formatting',
    formatToolbarVisible: true,
  };
  assert.equal(bubbleToolbarVisible(suppressed, 'Table'), false);
  assert.equal(bubbleToolbarVisible(suppressed, 'Document formatting'), true);
});

test('format toolbar stays visible in header band editing', async () => {
  const { bubbleToolbarVisible, emptyEditorChromeState, FORMAT_BUBBLE_LABEL } = await loadRenderer(chromeUrl);
  const chrome = {
    ...emptyEditorChromeState(),
    documentFocused: true,
    formatToolbarVisible: true,
    activeToolbar: 'Image',
  };
  assert.equal(bubbleToolbarVisible(chrome, FORMAT_BUBBLE_LABEL), true);
});

test('chromeStatesEqual ignores unrelated object identity', async () => {
  const { chromeStatesEqual, emptyEditorChromeState } = await loadRenderer(chromeUrl);
  const a = emptyEditorChromeState();
  const b = emptyEditorChromeState();
  assert.equal(chromeStatesEqual(a, b), true);
  b.activeToolbar = 'Code';
  assert.equal(chromeStatesEqual(a, b), false);
});