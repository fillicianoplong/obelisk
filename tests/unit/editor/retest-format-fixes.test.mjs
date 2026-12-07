import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);
const formatUrl = new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url);
const sharedToolsUrl = new URL('../../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(content = [], lineSpacing = 'single') {
  return {
    type: 'paragraph',
    id: id(3),
    align: 'left',
    lineSpacing,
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
  const formatCss = await readFile(path.join(root, 'src/renderer/editor/format/csp-format.css'), 'utf8');
  const bubbleCss = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const style = document.createElement('style');
  style.textContent = `${tokensCss}\n${editorCss}\n${formatCss}\n${bubbleCss}`;
  document.head.append(style);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(baseDocument(blocks)));
  const view = new EditorView(host, {
    state,
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  return { view, restore };
}

test('list buttons toggle back to plain text when the active list is chosen again', async () => {
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  let state = insertText(createTabEditorState(), 'Item');
  let next = state;
  assert.equal(editorMenuCommand('block-turn-into-bulleted')(state, (tr) => {
    next = state.apply(tr);
  }), true);
  assert.equal(next.doc.child(0).type.name, 'bullet_list');
  state = next;
  assert.equal(editorMenuCommand('block-turn-into-bulleted')(state, (tr) => {
    next = state.apply(tr);
  }), true);
  assert.equal(next.doc.child(0).type.name, 'paragraph');
  assert.equal(next.doc.child(0).textContent, 'Item');
});

test('text colour and highlight toolbar buttons show the current swatch and selection ring', async () => {
  const { registerSharedTextFormatTools, syncSharedTextFormatTools } = await loadRenderer(sharedToolsUrl);
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { document } = parseHTML('<motion.div></motion.div>'.replaceAll('motion.', ''));
  const host = document.createElement('div');
  document.body.append(host);
  const run = [];
  registerSharedTextFormatTools({ register(tool) { host.append(tool.node); }, divider() {} }, document, (menuId) => {
    run.push(menuId);
  });
  const { view, restore } = await editorViewFromBlocks([paragraph([{ type: 'text', text: 'Tinted', marks: { color: '#3B82F6', highlight: '#FACC15', underline: true } }])]);
  try {
    formatMenuCommand('format-text-color:#3b82f6')(view.state, view.dispatch.bind(view));
    syncSharedTextFormatTools(host, view.state);
    const textBtn = host.querySelector('[aria-label="Text colour"]');
    const highlightBtn = host.querySelector('[aria-label="Highlight"]');
    assert.equal(textBtn.dataset.currentColor, '#3b82f6');
    assert.equal(highlightBtn.dataset.currentColor, '#facc15');
    assert.ok(textBtn.querySelector('.bubble-color-bar'));
    const menu = host.querySelector('.bubble-color-menu');
    const selected = [...menu.querySelectorAll('.bubble-color-swatch')].filter((node) => node.getAttribute('aria-selected') === 'true');
    assert.equal(selected.length, 1);
    assert.equal(selected[0].title.toLowerCase(), '#3b82f6');
    const lineSelect = host.querySelector('select[aria-label="Line spacing"]');
    assert.ok(lineSelect);
    assert.equal(lineSelect.options.length, 4);
  } finally {
    view.destroy();
    restore();
  }
});

test('underline and coloured text use matching decoration rules in format CSS', async () => {
  const css = await readFile(path.join(root, 'src/renderer/editor/format/csp-format.css'), 'utf8');
  assert.match(css, /span\[data-underline="true"\] span\[data-text-color\][\s\S]*text-decoration-color: currentColor/);
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.insertText('Line', 1));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 5)));
    formatMenuCommand('format-text-color:#ef4444')(view.state, view.dispatch.bind(view));
    formatMenuCommand('format-underline')(view.state, view.dispatch.bind(view));
    assert.ok(view.dom.querySelector('span[data-text-color="#ef4444"]'));
    assert.ok(view.dom.querySelector('span[data-underline="true"]'));
  } finally {
    view.destroy();
    restore();
  }
});

test('line spacing toolbar applies double spacing for MLA-style paragraphs', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph([{ type: 'text', text: 'Body' }])]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    assert.equal(formatMenuCommand('format-line-double')(view.state, view.dispatch.bind(view)), true);
    assert.equal(view.state.doc.child(0).attrs.lineSpacing, 'double');
  } finally {
    view.destroy();
    restore();
  }
});