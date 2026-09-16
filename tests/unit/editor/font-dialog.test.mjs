import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';

const fontUrl = new URL('../../../src/renderer/editor/font-dialog.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);

test('Font dialog apply styles a selection and stored marks when the caret is empty', async () => {
  const {
    applyFontDialogForTest,
    fontDialogPreviewText,
    fontDialogValueFromState,
  } = await loadRenderer(fontUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);

  let state = createTabEditorState();
  state = insertText(state, 'Caption');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 8)));
  const draft = {
    family: 'Carlito',
    style: 'bold-italic',
    sizePt: 14,
    underline: true,
    strike: false,
    superscript: false,
    subscript: false,
    code: false,
    textColor: '#2563EB',
    highlight: null,
  };
  const applied = applyFontDialogForTest(state, draft);
  assert.ok(applied);
  const text = applied.doc.child(0).child(0);
  assert.equal(text.marks.some((mark) => mark.type.name === 'bold'), true);
  assert.equal(text.marks.some((mark) => mark.type.name === 'italic'), true);
  assert.equal(text.marks.some((mark) => mark.type.name === 'underline'), true);
  assert.equal(text.marks.some((mark) => mark.type.name === 'fontFamily' && mark.attrs.family === 'Carlito'), true);

  state = insertText(createTabEditorState(), 'Next');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2, 2)));
  assert.equal(fontDialogValueFromState(state).style, 'regular');
  const caret = applyFontDialogForTest(state, draft);
  assert.ok(caret);
  assert.ok(caret.storedMarks && caret.storedMarks.length > 0);
});

test('Font dialog preview expands partial selections to whole words', async () => {
  const { fontDialogPreviewText } = await loadRenderer(fontUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  state = insertText(state, 'The shipping forecast mentioned gales near Rockall.');
  const line = state.doc.child(0).textContent;
  const offset = line.indexOf('shipping') + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, offset + 2, offset + 5)));
  assert.equal(fontDialogPreviewText(state), 'shipping');

  state = insertText(createTabEditorState(), 'The shipping forecast mentioned gales near Rockall.');
  const rockall = state.doc.child(0).textContent.indexOf('Rockall') + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, rockall, rockall + 4)));
  assert.equal(fontDialogPreviewText(state), 'Rockall');
});

test('Font dialog preview truncates on a word boundary', async () => {
  const { truncateFontDialogPreview } = await loadRenderer(fontUrl);
  const long = 'The shipping forecast mentioned gales near Rockall before nightfall.';
  const shortened = truncateFontDialogPreview(long, 48);
  assert.equal(shortened.endsWith('…'), true);
  const clipped = truncateFontDialogPreview('shipping forecast mentioned gales near Rockall', 35);
  assert.equal(clipped, 'shipping forecast mentioned gales…');
});

test('Font dialog preview uses the sample pangram when nothing is selected', async () => {
  const { fontDialogPreviewText, FONT_DIALOG_PREVIEW_FALLBACK } = await loadRenderer(fontUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const state = createTabEditorState();
  assert.equal(fontDialogPreviewText(state), FONT_DIALOG_PREVIEW_FALLBACK);
});