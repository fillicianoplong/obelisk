import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

test('insert table focuses first cell in the DOM', async () => {
  const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
  const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
  const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);
  const tableViewsUrl = new URL('../../../src/renderer/blocks/table/view.ts', import.meta.url);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { structuredNodeViews } = await loadRenderer(tableViewsUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  window.requestAnimationFrame = (cb) => {
    cb(0);
    return 1;
  };
  window.cancelAnimationFrame = () => {};
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const doc = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: '1', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: '2', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'paragraph', id: '3', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 }, content: [{ type: 'text', text: 'Hi' }],
    }],
  };
  const view = new EditorView(host, {
    state: createTabEditorState(editorDocFromDocument(doc)),
    nodeViews: structuredNodeViews(),
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  try {
    const command = editorMenuCommand('insert-table');
    assert.equal(command(view.state, (tr) => { view.dispatch(tr); }, view), true);
    const cell = view.dom.querySelector('.table-cell-input');
    assert.ok(cell instanceof HTMLElement);
    assert.equal(view.state.selection instanceof NodeSelection, false);
  } finally {
    view.destroy();
    restore();
  }
});