import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './editor/load-renderer.mjs';
import { prepareEditorDom } from './editor/dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const stateUrl = new URL('../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const gutterUrl = new URL('../../src/renderer/editor/block-gutter.ts', import.meta.url);
const paragraphUrl = new URL('../../src/renderer/editor/paragraph-format-commands.ts', import.meta.url);
const toolsUrl = new URL('../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url);
const toolbarUrl = new URL('../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url);
const cssUrl = new URL('../../src/renderer/editor/format/csp-format.css', import.meta.url);
const shellCmdUrl = new URL('../../src/renderer/editor/editor-command-event.ts', import.meta.url);
const paragraphDialogUrl = new URL('../../src/renderer/shell/paragraph/ParagraphDialog.tsx', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function emptyDoc(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

test('csp-format applies default line spacing to list items (OBL-228)', async () => {
  const css = await readFile(cssUrl, 'utf8');
  assert.ok(css.includes('[data-default-line-spacing="double"] :is(p, li[data-list-item]'));
  assert.ok(css.includes('[data-line-spacing="double"] { line-height: 2; }'));
  assert.ok(css.includes('li[data-list-item], li[data-checklist-item], blockquote'));
});

test('line spacing command updates list item attrs (OBL-228)', async () => {
  const { applyParagraphFormatForTest } = await loadRenderer(paragraphUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  let state = createTabEditorState(editorDocFromDocument(emptyDoc([{
    type: 'list',
    id: id(3),
    style: 'bulleted',
    items: [
      { level: 0, content: [{ type: 'text', text: 'One' }] },
      { level: 0, content: [{ type: 'text', text: 'Two' }] },
    ],
  }])));
  let itemPos = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'list_item' && node.textContent === 'One') {
      itemPos = pos + 1;
    }
  });
  assert.ok(itemPos !== null);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, itemPos, itemPos)));
  const next = applyParagraphFormatForTest(state, { lineSpacing: 'double' });
  assert.ok(next);
  const list = next.doc.child(0);
  assert.equal(list.child(0).attrs.lineSpacing, 'double');
});

test('toggling active list kind splits only the selected item (OBL-333)', async () => {
  const { applyBlockMenuAction } = await loadRenderer(gutterUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  let state = createTabEditorState(editorDocFromDocument(emptyDoc([{
    type: 'list',
    id: id(3),
    style: 'numbered',
    items: [
      { level: 0, content: [{ type: 'text', text: 'Alpha' }] },
      { level: 0, content: [{ type: 'text', text: 'Beta' }] },
      { level: 0, content: [{ type: 'text', text: 'Gamma' }] },
    ],
  }])));
  let betaPos = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'list_item' && node.textContent === 'Beta') {
      betaPos = pos + 1;
    }
  });
  assert.ok(betaPos !== null);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, betaPos, betaPos)));
  let ok = false;
  assert.equal(applyBlockMenuAction(state, 0, 'block-turn-into-numbered', (tr) => {
    ok = true;
    state = state.apply(tr);
  }), true);
  assert.equal(ok, true);
  assert.equal(state.doc.childCount, 3);
  assert.equal(state.doc.child(0).type.name, 'ordered_list');
  assert.equal(state.doc.child(0).childCount, 1);
  assert.equal(state.doc.child(1).type.name, 'paragraph');
  assert.equal(state.doc.child(1).textContent, 'Beta');
  assert.equal(state.doc.child(2).type.name, 'ordered_list');
  assert.equal(state.doc.child(2).childCount, 1);
  assert.equal(state.doc.child(2).textContent, 'Gamma');
});

test('shared toolbar uses line and paragraph spacing menu, not legacy selects (OBL-310)', async () => {
  const { BubbleToolbar } = await loadRenderer(toolbarUrl);
  const { registerSharedTextFormatTools } = await loadRenderer(toolsUrl);
  const { EDITOR_SHELL_COMMAND } = await loadRenderer(shellCmdUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const toolbar = new BubbleToolbar({ ariaLabel: 'Test', ownerDocument: document });
  const commands = [];
  window.addEventListener(EDITOR_SHELL_COMMAND, (event) => {
    commands.push(event.detail?.command);
  });
  const run = [];
  registerSharedTextFormatTools(toolbar, document, (menuId) => {
    run.push(menuId);
  }, undefined);
  assert.ok(toolbar.root.querySelector('[data-tool-id="line-spacing"]'));
  assert.equal(toolbar.root.querySelector('[data-tool-id="paragraph"]'), null);
  assert.equal(toolbar.root.querySelector('select[aria-label="Line spacing"]'), null);
  assert.equal(toolbar.root.querySelector('select[aria-label="Paragraph spacing"]'), null);
  const menu = toolbar.root.querySelector('.bubble-line-spacing-menu');
  assert.ok(menu);
  const labels = [...menu.querySelectorAll('button')].map((btn) => btn.textContent.trim());
  assert.ok(labels.includes('1.0') && labels.includes('3.0'));
  assert.ok(labels.some((label) => label.includes('Add space before paragraph')));
  assert.ok(labels.includes('Line spacing options…'));
  const more = [...menu.querySelectorAll('button')].find((btn) => btn.textContent.trim() === 'Line spacing options…');
  assert.ok(more instanceof window.HTMLElement);
  more.dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(commands, ['format-paragraph']);
  const lineBtn = menu.querySelector('[data-line-spacing-menu="format-line-double"]');
  assert.ok(lineBtn instanceof window.HTMLElement);
  lineBtn.dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(run, ['format-line-double']);
  restore();
});

test('line spacing toolbar menu applies to list items and toggles space (OBL-310)', async () => {
  const { paragraphMenuCommand } = await loadRenderer(paragraphUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  let state = createTabEditorState(editorDocFromDocument(emptyDoc([{
    type: 'list',
    id: id(3),
    style: 'bulleted',
    items: [{ level: 0, content: [{ type: 'text', text: 'Item' }] }],
  }])));
  let itemPos = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'list_item') {
      itemPos = pos + 1;
    }
  });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, itemPos, itemPos)));
  assert.equal(paragraphMenuCommand('format-line-250')(state, (tr) => {
    state = state.apply(tr);
  }), true);
  const item = state.doc.child(0).child(0);
  assert.equal(item.attrs.lineSpacing, 'multiple');
  assert.equal(item.attrs.lineSpacingAt, 2.5);
  assert.equal(paragraphMenuCommand('format-toggle-space-before')(state, (tr) => {
    state = state.apply(tr);
  }), true);
  assert.equal(state.doc.child(0).child(0).attrs.spaceBefore, 8);
  assert.equal(paragraphMenuCommand('format-toggle-space-before')(state, (tr) => {
    state = state.apply(tr);
  }), true);
  assert.equal(state.doc.child(0).child(0).attrs.spaceBefore, 0);
});

test('DialogSpin source allows draft values before snap on blur (OBL-228)', async () => {
  const source = await readFile(paragraphDialogUrl, 'utf8');
  assert.match(source, /const \[draft, setDraft\]/);
  assert.match(source, /onBlur=\{\(\) => commitDraft\(draft\)\}/);
  assert.doesNotMatch(source, /spaceBefore: snapSpacePt\(next\)\)/);
});