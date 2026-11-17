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
const menuCmdUrl = new URL('../../src/renderer/editor/menu-commands.ts', import.meta.url);
const gutterUrl = new URL('../../src/renderer/editor/block-gutter.ts', import.meta.url);
const shellCmdUrl = new URL('../../src/renderer/editor/editor-command-event.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

async function paragraphEditor(text = 'Hello') {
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

test('OBL-275/276: font and size dropdowns sync after applying to a selection', async () => {
  const { view, toolbar, document, restore } = await paragraphEditor('Alpha');
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4)));
    const { formatMenuCommand } = await loadRenderer(formatUrl);
    const { syncSharedTextFormatTools } = await loadRenderer(toolsUrl);
    const { BUNDLED_FONT_FAMILIES } = await loadRenderer(new URL('../../src/shared/fonts/manifest.ts', import.meta.url));
    const altFont = BUNDLED_FONT_FAMILIES[1];
    formatMenuCommand(altFont.menuId)?.(view.state, view.dispatch.bind(view));
    syncSharedTextFormatTools(toolbar.root, view.state);
    const fontSelect = toolbar.root.querySelector('select[aria-label="Font"]');
    const sizeSelect = toolbar.root.querySelector('select[aria-label="Size"]');
    const selectedOptionValue = (select) => {
      for (let index = 0; index < select.options.length; index += 1) {
        const option = select.options[index];
        if (option.selected) {
          return option.value;
        }
      }
      return undefined;
    };
    assert.equal(selectedOptionValue(fontSelect), altFont.menuId);
    formatMenuCommand('format-size-18')?.(view.state, view.dispatch.bind(view));
    syncSharedTextFormatTools(toolbar.root, view.state);
    assert.equal(selectedOptionValue(sizeSelect), 'format-size-18');
    assert.ok(view.state.doc.rangeHasMark(1, 4, view.state.schema.marks.fontFamily));
    assert.ok(view.state.doc.rangeHasMark(1, 4, view.state.schema.marks.fontSize));
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-238: docked toolbar align center uses paragraph alignment on a text caret', async () => {
  const { view, restore } = await paragraphEditor('Center me');
  try {
    const { editorMenuCommand } = await loadRenderer(menuCmdUrl);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6)));
    const command = editorMenuCommand('format-align-center');
    assert.ok(command);
    assert.equal(command(view.state, view.dispatch.bind(view), view), true);
    assert.equal(view.state.doc.firstChild?.attrs.align, 'center');
  } finally {
    view.destroy();
    restore();
  }
});

test('font and size changes keep the saved text selection (supplement to OBL-275/276 e2e)', async () => {
  const { view, toolbar, document, restore } = await paragraphEditor('Word');
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4)));
    const fontSelect = toolbar.root.querySelector('select[aria-label="Font"]');
    const sizeSelect = toolbar.root.querySelector('select[aria-label="Size"]');
    fontSelect.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true }));
    fontSelect.options[1].selected = true;
    fontSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.equal(view.state.selection.from, 1);
    assert.equal(view.state.selection.to, 4);
    sizeSelect.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true }));
    const nextSize = [...sizeSelect.options].find((opt) => opt.value.startsWith('format-size-') && !opt.selected);
    if (nextSize) {
      nextSize.selected = true;
    }
    sizeSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.equal(view.state.selection.from, 1);
    assert.equal(view.state.selection.to, 4);
  } finally {
    view.destroy();
    restore();
  }
});

test('Turn into Signature opens the dialog without replacing the paragraph (OBL-343 turn-into path)', async () => {
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const { applyBlockMenuAction } = await loadRenderer(gutterUrl);
  const { EDITOR_SHELL_COMMAND } = await loadRenderer(shellCmdUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = insertText(createTabEditorState(), 'Keep me');
  const view = new EditorView(host, { state });
  const commands = [];
  window.addEventListener(EDITOR_SHELL_COMMAND, (event) => {
    commands.push(event.detail?.command);
  });
  try {
    const before = view.state.doc.toJSON();
    assert.equal(applyBlockMenuAction(view.state, 0, 'block-turn-into-signature', undefined, view), true);
    assert.deepEqual(view.state.doc.toJSON(), before);
    assert.deepEqual(commands, ['insert-signature']);
  } finally {
    view.destroy();
    restore();
  }
});