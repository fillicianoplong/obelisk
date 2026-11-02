import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';
import { EditorView } from 'prosemirror-view';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const blockMoveUrl = new URL('../../../src/renderer/editor/block-move-commands.ts', import.meta.url);
const blockHandleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, blockId = id(3)) {
  return {
    type: 'paragraph',
    id: blockId,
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
  const view = new EditorView(host, {
    state,
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  return { view, restore };
}

test('deleteSelectedBlocksCommand removes disjoint selected blocks', async () => {
  const {
    blockHandlePluginKey,
    emptyBlockHandleState,
    selectedBlockIndices,
  } = await loadRenderer(blockHandleUrl);
  const {
    deleteSelectedBlocksCommand,
    finishBlockIndicesTransaction,
  } = await loadRenderer(blockMoveUrl);
  const { view, restore } = await editorView([
    paragraph('One'),
    paragraph('Two'),
    paragraph('Three'),
    paragraph('Four'),
  ]);
  try {
    let tr = finishBlockIndicesTransaction(view.state.tr, [0, 2]);
    tr = tr.setMeta(blockHandlePluginKey, {
      ...emptyBlockHandleState(),
      anchor: 2,
      selected: [0, 2],
      from: 0,
      to: 2,
    });
    view.dispatch(tr);
    assert.deepEqual(selectedBlockIndices(view.state), [0, 2]);
    deleteSelectedBlocksCommand()(view.state, view.dispatch.bind(view));
    assert.equal(view.state.doc.childCount, 2);
    assert.match(view.state.doc.textContent, /Two/);
    assert.match(view.state.doc.textContent, /Four/);
  } finally {
    view.destroy();
    restore();
  }
});