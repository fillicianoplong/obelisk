import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './editor/load-renderer.mjs';
import { prepareEditorDom } from './editor/dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const stateUrl = new URL('../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const toolsUrl = new URL('../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url);
const toolbarUrl = new URL('../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url);
const formatUrl = new URL('../../src/renderer/editor/format-commands.ts', import.meta.url);
const gutterUrl = new URL('../../src/renderer/editor/block-gutter.ts', import.meta.url);
const shellCmdUrl = new URL('../../src/renderer/editor/editor-command-event.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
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
    state: createTabEditorState(editorDocFromDocument(baseDocument([{
      type: 'paragraph',
      id: id(3),
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [{ type: 'text', text }],
    }]))),
  });
  const toolbar = new BubbleToolbar({ ariaLabel: 'Document formatting', ownerDocument: document });
  registerSharedTextFormatTools(toolbar, document, (menuId) => {
    formatMenuCommand(menuId)?.(view.state, view.dispatch.bind(view));
    syncSharedTextFormatTools(toolbar.root, view.state);
  }, view);
  return { view, toolbar, document, restore };
}

function hexHue(hexColor) {
  const n = Number.parseInt(hexColor.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) {
    return 0;
  }
  const d = max - min;
  let h = 0;
  if (max === r) {
    h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  } else if (max === g) {
    h = ((b - r) / d + 2) * 60;
  } else {
    h = ((r - g) / d + 4) * 60;
  }
  return h;
}

test('OBL-275/276: font and size controls restore the text selection after a change', async () => {
  const { view, toolbar, document, restore } = await paragraphEditor('Word');
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4)));
    const fontSelect = toolbar.root.querySelector('select[aria-label="Font"]');
    const sizeSelect = toolbar.root.querySelector('select[aria-label="Size"]');
    assert.ok(fontSelect instanceof document.defaultView.HTMLSelectElement);
    assert.ok(sizeSelect instanceof document.defaultView.HTMLSelectElement);
    fontSelect.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true }));
    const fontOption = fontSelect.options[1];
    assert.ok(fontOption);
    fontOption.selected = true;
    fontSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.equal(view.state.selection.from, 1);
    assert.equal(view.state.selection.to, 4);
    sizeSelect.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true }));
    const nextSize = [...sizeSelect.options].find((opt) => opt.value.startsWith('format-size-') && opt.value !== sizeSelect.value);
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

test('OBL-343: Turn into Signature requests the dialog without changing the paragraph', async () => {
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

test('OBL-278: highlight swatch selection ring uses accent, not text selection fill', async () => {
  const css = (await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.match(css, /\.bubble-color-swatch\[aria-selected='true'\][\s\S]*box-shadow:\s*0 0 0 2px var\(--color-accent\)/);
  assert.doesNotMatch(css, /\.bubble-color-swatch\[aria-selected='true'\][\s\S]*--color-selection/);
});

test('OBL-296: default theme code token colors stay distinct hues', async () => {
  const tokens = (await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8')).replaceAll('\r\n', '\n');
  const read = (name) => {
    const match = tokens.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`));
    assert.ok(match, name);
    return match[1];
  };
  const keyword = read('color-code-keyword');
  const string = read('color-code-string');
  const comment = read('color-code-comment');
  const hues = new Set([keyword, string, comment].map(hexHue));
  assert.equal(hues.size, 3, 'keyword, string, and comment should not collapse to one hue');
});

test('OBL-297: dock logic prefers the structured block toolbar over a stale row', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/global-block-toolbar-plugin.ts'), 'utf8');
  assert.match(source, /function preferredToolbarLabel/);
  assert.match(source, /blockType === 'image'/);
  assert.match(source, /const match = shown\.find\(\(root\) => root\.getAttribute\('aria-label'\) === preferred/);
});

test('OBL-274: text and highlight colours use swatch menus, not native selects', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/bubble/shared-text-format-tools.ts'), 'utf8');
  assert.match(source, /const textColor = bubbleButton\(doc, \{ label: 'Text colour'[\s\S]*attachColorSwatchMenu\(textColor/);
  assert.match(source, /const highlight = bubbleButton\(doc, \{ label: 'Highlight'[\s\S]*attachColorSwatchMenu\(highlight/);
});