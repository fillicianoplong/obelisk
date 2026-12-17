import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { prepareEditorDom } from '../editor/dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const viewUrl = new URL('../../../src/renderer/blocks/equation/view.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/blocks/equation/commands.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const viewsUrl = new URL('../../../src/renderer/blocks/image/view.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('equation block source: single click selects without opening the dialog handler', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/equation/view.ts'), 'utf8');
  const mousedownBlock = source.match(/addEventListener\('mousedown'[\s\S]*?\}\);/);
  assert.ok(mousedownBlock);
  assert.doesNotMatch(mousedownBlock[0], /openDialog\(\)/);
  const dblclickBlock = source.match(/addEventListener\('dblclick'[\s\S]*?\}\);/);
  assert.ok(dblclickBlock);
  assert.match(dblclickBlock[0], /openDialog\(\)/);
});

test('mousedown on an existing equation selects the block without opening a dialog', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { createEquationNode } = await loadRenderer(commandsUrl);
  const { structuredNodeViews } = await loadRenderer(viewsUrl);
  const { editorSchema: schema } = await loadRenderer(new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url));
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const blockId = id(7);
  const node = createEquationNode(schema, { type: 'formula', id: blockId, latex: 'a+b' }, blockId);
  const state = createTabEditorState(schema.nodes.doc.create({}, [node]));
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
    attributes: { class: 'page-sheet' },
  });
  try {
    const block = view.dom.querySelector('.equation-block');
    assert.ok(block);
    block.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
    await Promise.resolve();
    assert.ok(view.state.selection instanceof NodeSelection);
    assert.equal(view.dom.ownerDocument.querySelector('[data-equation-dialog]'), null);
  } finally {
    view.destroy();
    restore();
  }
});

test('double-click on an equation opens the edit dialog', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { createEquationNode } = await loadRenderer(commandsUrl);
  const { structuredNodeViews } = await loadRenderer(viewsUrl);
  const { editorSchema: schema } = await loadRenderer(new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url));
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const blockId = id(8);
  const node = createEquationNode(schema, { type: 'formula', id: blockId, latex: 'c=d' }, blockId);
  const state = createTabEditorState(schema.nodes.doc.create({}, [node]));
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
    attributes: { class: 'page-sheet' },
  });
  try {
    const block = view.dom.querySelector('.equation-block');
    assert.ok(block);
    block.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, button: 0 }));
    await Promise.resolve();
    assert.ok(view.dom.ownerDocument.querySelector('[data-equation-dialog]'));
  } finally {
    view.destroy();
    restore();
  }
});