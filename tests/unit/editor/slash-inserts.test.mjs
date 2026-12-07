import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { dispatchEditorKeyDown, dispatchEditorTextInput, prepareEditorDom } from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const slashUrl = new URL('../../../src/renderer/editor/slash/slash-menu-plugin.ts', import.meta.url);
const viewsUrl = new URL('../../../src/renderer/blocks/image/view.ts', import.meta.url);
const dateUrl = new URL('../../../src/renderer/editor/date-time/commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(content = []) {
  return {
    type: 'paragraph',
    id: id(3),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content,
  };
}

function baseDocument(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

async function editorViewFromBlocks(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const tokensCss = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const { structuredNodeViews } = await loadRenderer(viewsUrl);
  const style = document.createElement('style');
  style.textContent = `${tokensCss}\n${editorCss}`;
  document.head.append(style);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(baseDocument(blocks)));
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  return { view, restore };
}

function chooseSlash(view, word) {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  dispatchEditorTextInput(view, '/');
  view.dispatch(view.state.tr.insertText(word, 2));
  dispatchEditorKeyDown(view, 'Enter');
}

test('/image inserts an empty image block with a gap caret after it', async () => {
  const { NodeSelection } = await import('prosemirror-state');
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    chooseSlash(view, 'image');
    assert.equal(slashMenuState(view.state).open, false);
    const image = view.state.doc.child(0);
    assert.equal(image.type.name, 'structured_block');
    assert.equal(image.attrs.blockType, 'image');
    const payload = JSON.parse(image.attrs.payload);
    assert.equal(payload.sha256, '');
    assert.equal(view.state.doc.childCount, 1);
    assert.ok(view.state.selection instanceof NodeSelection);
    dispatchEditorKeyDown(view, 'Enter');
    assert.equal(view.state.doc.child(1).type.name, 'paragraph');
    assert.equal(view.state.selection.$from.parent.type.name, 'paragraph');
    assert.equal(view.state.selection.$from.index(0), 1);
    const drop = view.dom.querySelector('.image-placeholder');
    assert.ok(drop, 'empty image shows a drop area');
    assert.equal(drop.querySelector('input[type="file"]') !== null, true);
    assert.match(drop.textContent ?? '', /paste/i);
  } finally {
    view.destroy();
    restore();
  }
});

test('/signature inserts a signature block with a line and draw, type, and image', async () => {
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    chooseSlash(view, 'signature');
    const block = view.state.doc.child(0);
    assert.equal(block.attrs.blockType, 'signature');
    const payload = JSON.parse(block.attrs.payload);
    assert.equal(payload.sha256, '');
    assert.equal(payload.line, true);
    assert.equal(view.state.doc.childCount, 1);
    dispatchEditorKeyDown(view, 'Enter');
    assert.equal(view.state.doc.child(1).type.name, 'paragraph');
    assert.equal(view.state.selection.$from.index(0), 1);
    assert.ok(view.dom.querySelector('.signature-block-line'));
    const tabs = [...view.dom.querySelectorAll('.signature-composer-tab')].map((node) => node.textContent);
    assert.deepEqual(tabs, ['Draw', 'Type', 'Image']);
    const typed = view.dom.querySelector('.signature-composer-type');
    assert.ok(typed);
    assert.match(typed.className, /signature-composer-type/);
  } finally {
    view.destroy();
    restore();
  }
});

test('/equation opens a dialog and uses a gap caret until Enter adds a paragraph', async () => {
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    chooseSlash(view, 'equation');
    const block = view.state.doc.child(0);
    assert.equal(block.attrs.blockType, 'formula');
    assert.equal(JSON.parse(block.attrs.payload).latex, '');
    assert.equal(view.state.doc.childCount, 1);
    const host = view.dom.querySelector('.equation-block');
    assert.ok(host);
    assert.equal(view.dom.querySelector('.equation-source'), null);
    await Promise.resolve();
    const dialog = view.dom.ownerDocument.querySelector('[data-equation-dialog]');
    assert.ok(dialog, 'equation dialog opens');
    const field = dialog.querySelector('textarea');
    assert.ok(field);
    assert.equal(field.value, '');
    field.value = 'y';
    field.dispatchEvent(new view.dom.ownerDocument.defaultView.Event('input', { bubbles: true }));
    const done = [...dialog.querySelectorAll('button')].find((btn) => btn.textContent === 'Done');
    assert.ok(done);
    done.click();
    assert.equal(JSON.parse(view.state.doc.child(0).attrs.payload).latex, 'y');
    assert.equal(view.dom.ownerDocument.querySelector('[data-equation-dialog]'), null);
  } finally {
    view.destroy();
    restore();
  }
});

test('an unfilled image or signature is left out of the saved document', async () => {
  const { documentFromEditorDoc } = await loadRenderer(mappingUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    chooseSlash(view, 'image');
    const base = baseDocument([paragraph()]);
    const built = documentFromEditorDoc(base, view.state.doc, () => id(9));
    assert.equal(built.document.blocks.some((block) => block.type === 'image'), false);
    assert.equal(built.document.blocks.some((block) => block.type === 'paragraph'), true);
  } finally {
    view.destroy();
    restore();
  }
});

async function dateThenSlash(view, selection) {
  const { applyDateTimeChipCommand } = await loadRenderer(dateUrl);
  const { slashMenuState } = await loadRenderer(slashUrl);
  let applied = false;
  applyDateTimeChipCommand('2027-03-04T21:05', 'windows-short', 'insert')(view.state, (tr) => {
    view.dispatch(tr);
    applied = true;
  });
  assert.equal(applied, true);
  view.dispatch(view.state.tr.setSelection(selection(view.state.doc)));
  dispatchEditorKeyDown(view, 'Enter');
  dispatchEditorTextInput(view, '/');
  assert.equal(slashMenuState(view.state).open, true, 'slash menu opens on the line after the date');
}

test('Enter after a date chip opens a line where / shows the slash menu', async () => {
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    await dateThenSlash(view, (doc) => TextSelection.create(doc, 2));
  } finally {
    view.destroy();
    restore();
  }
});

test('Enter on a selected date chip opens a line where / shows the slash menu', async () => {
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    await dateThenSlash(view, (doc) => NodeSelection.create(doc, 1));
  } finally {
    view.destroy();
    restore();
  }
});
