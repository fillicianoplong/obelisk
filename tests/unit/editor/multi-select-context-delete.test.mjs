import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const blockHandleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);
const blockMoveUrl = new URL('../../../src/renderer/editor/block-move-commands.ts', import.meta.url);
const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, n = 3) {
  return {
    type: 'paragraph',
    id: id(n),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [{ type: 'text', text }],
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

async function editorView(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(baseDocument(blocks)));
  const view = new EditorView(host, { state });
  return { view, restore };
}

test('block-delete removes every multi-grip block when the menu stash is set', async () => {
  const {
    applyGripBlockSelection,
    blockHandleState,
    stashContextMenuBlockIndices,
    selectedBlockIndices,
    selectBlockByIndex,
  } = await loadRenderer(blockHandleUrl);
  const { deleteSelectedBlocksCommand } = await loadRenderer(blockMoveUrl);
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { view, restore } = await editorView([
    paragraph('keep', 10),
    paragraph('one', 11),
    paragraph('two', 12),
    paragraph('three', 13),
  ]);
  try {
    let tr = applyGripBlockSelection(view.state.tr, [1, 2, 3], 3, blockHandleState(view.state));
    view.dispatch(tr);
    assert.deepEqual(selectedBlockIndices(view.state), [1, 2, 3]);

    const collapse = selectBlockByIndex(view.state, 2, false);
    assert.ok(collapse !== null);
    view.dispatch(collapse);
    assert.deepEqual(selectedBlockIndices(view.state), [2], 'collapsed grip mimics context-menu caret move');

    stashContextMenuBlockIndices(view, [1, 2, 3]);
    assert.equal(editorMenuCommand('block-delete')(view.state, view.dispatch.bind(view), view), true);
    assert.equal(view.state.doc.childCount, 1);
    assert.equal(view.state.doc.child(0).textContent, 'keep');
  } finally {
    view.destroy();
    restore();
  }
});

test('context menu plugin stashes grip indices when more than one block is selected', async () => {
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const path = await import('node:path');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const source = await readFile(path.join(root, 'src/renderer/shell/contextmenu/editor-plugin.ts'), 'utf8');
  assert.match(source, /stashContextMenuBlockIndices\(/);
});