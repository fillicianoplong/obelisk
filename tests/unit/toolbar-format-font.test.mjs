import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './editor/load-renderer.mjs';
import { prepareEditorDom } from './editor/dom-test-helpers.mjs';

const stateUrl = new URL('../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const toolsUrl = new URL('../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url);
const toolbarUrl = new URL('../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url);
const formatUrl = new URL('../../src/renderer/editor/format-commands.ts', import.meta.url);
const menuUrl = new URL('../../src/renderer/editor/menu-commands.ts', import.meta.url);
const blockGutterUrl = new URL('../../src/renderer/editor/block-gutter.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

async function paragraphEditor(text = 'Sample', block = {}) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { BubbleToolbar } = await loadRenderer(toolbarUrl);
  const { registerSharedTextFormatTools, syncSharedTextFormatTools } = await loadRenderer(toolsUrl);
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView(host, {
    state: createTabEditorState(editorDocFromDocument({
      view: 'pageless',
      page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      blocks: [{
        type: 'paragraph',
        id: id(3),
        align: 'left',
        lineSpacing: 'single',
        spaceBefore: 0,
        spaceAfter: 0,
        indents: { left: 0, first: 0, hanging: 0 },
        content: [{ type: 'text', text }],
        ...block,
      }],
    })),
  });
  const toolbar = new BubbleToolbar({ ariaLabel: 'Document formatting', ownerDocument: document });
  registerSharedTextFormatTools(toolbar, document, (menuId) => {
    formatMenuCommand(menuId)?.(view.state, view.dispatch.bind(view));
    syncSharedTextFormatTools(toolbar.root, view.state);
  }, view);
  return { view, toolbar, document, restore };
}

function markOnRange(state, name) {
  const { from, to } = state.selection;
  return state.doc.rangeHasMark(from, to, state.schema.marks[name]);
}

function selectedValue(select) {
  return [...select.options].find((option) => option.selected)?.value;
}

test('OBL-275/276: font and size commands replace marks on the selection', async () => {
  const { view, toolbar, document, restore } = await paragraphEditor('Words');
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 5)));
    const fontSelect = toolbar.root.querySelector('select[aria-label="Font"]');
    const sizeSelect = toolbar.root.querySelector('select[aria-label="Size"]');
  const sansOption = [...fontSelect.options].find((opt) => opt.value.includes('sans'));
    assert.ok(sansOption);
    fontSelect.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true }));
    sansOption.selected = true;
    fontSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.equal(markOnRange(view.state, 'fontFamily'), true);
    assert.equal(selectedValue(fontSelect), sansOption.value);
    const sizeOption = [...sizeSelect.options].find((opt) => opt.value === 'format-size-14');
    assert.ok(sizeOption);
    sizeSelect.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true }));
    sizeOption.selected = true;
    sizeSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.equal(markOnRange(view.state, 'fontSize'), true);
    assert.equal(selectedValue(sizeSelect), 'format-size-14');
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-277: text style dropdown reflects and applies heading turns', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { BubbleToolbar } = await loadRenderer(toolbarUrl);
  const { registerSharedTextFormatTools, syncSharedTextFormatTools } = await loadRenderer(toolsUrl);
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView(host, {
    state: createTabEditorState(editorDocFromDocument({
      view: 'pageless',
      page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      blocks: [{
        type: 'heading',
        id: id(4),
        level: 2,
        align: 'left',
        lineSpacing: 'single',
        spaceBefore: 0,
        spaceAfter: 0,
        indents: { left: 0, first: 0, hanging: 0 },
        content: [{ type: 'text', text: 'Title' }],
      }],
    })),
  });
  const toolbar = new BubbleToolbar({ ariaLabel: 'Document formatting', ownerDocument: document });
  registerSharedTextFormatTools(toolbar, document, (menuId) => {
    editorMenuCommand(menuId)?.(view.state, view.dispatch.bind(view), view);
    syncSharedTextFormatTools(toolbar.root, view.state);
  }, view);
  try {
    const styleSelect = toolbar.root.querySelector('select[aria-label="Text style"]');
    assert.ok(styleSelect);
    syncSharedTextFormatTools(toolbar.root, view.state);
    assert.equal(selectedValue(styleSelect), 'block-turn-into-heading-2');
    for (const option of styleSelect.options) {
      option.selected = option.value === 'block-turn-into-heading-1';
    }
    styleSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.equal(view.state.doc.child(0).type.name, 'heading');
    assert.equal(view.state.doc.child(0).attrs.level, 1);
    assert.equal(selectedValue(styleSelect), 'block-turn-into-heading-1');
    for (const option of styleSelect.options) {
      option.selected = option.value === 'block-turn-into-text';
    }
    styleSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.equal(view.state.doc.child(0).type.name, 'paragraph');
    assert.equal(selectedValue(styleSelect), 'block-turn-into-text');
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-277: block-turn-into-text menu id is registered', async () => {
  const { blockGutterMenuCommand } = await loadRenderer(blockGutterUrl);
  assert.ok(blockGutterMenuCommand('block-turn-into-text'));
  assert.ok(blockGutterMenuCommand('block-turn-into-heading-1'));
});