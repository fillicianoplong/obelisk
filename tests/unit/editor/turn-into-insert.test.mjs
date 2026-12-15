import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);
const ctxUrl = new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url);
const targetUrl = new URL('../../../src/renderer/shell/contextmenu/target.ts', import.meta.url);

test('Turn into lists every block type and converts a paragraph', async () => {
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { composeContextMenu, menuEntryLabels } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('block'));
  const turnAt = labels.indexOf('Turn into');
  for (const label of [
    'Text',
    'Heading 1',
    'Heading 2',
    'Heading 3',
    'Bulleted list',
    'Numbered list',
    'Checklist',
    'Quote',
    'Code block',
    'Horizontal line',
    'Page break',
    'Table',
    'Equation',
    'Image',
    'Diagram',
    'Drawing',
    'Signature',
    'Canvas',
    'Columns',
  ]) {
    assert.ok(labels.indexOf(label) > turnAt, label);
  }
  let state = insertText(createTabEditorState(), 'Hello');
  let next = state;
  assert.equal(editorMenuCommand('block-turn-into-heading-1')(state, (tr) => {
    next = state.apply(tr);
  }), true);
  assert.equal(next.doc.child(0).type.name, 'heading');
  assert.equal(next.doc.child(0).textContent, 'Hello');
  state = next;
  assert.equal(editorMenuCommand('block-turn-into-canvas')(state, (tr) => {
    next = state.apply(tr);
  }), true);
  assert.equal(next.doc.child(0).attrs.blockType, 'canvas');
  assert.equal(next.doc.childCount, 1);
  const { blockPosAtIndex } = await loadRenderer(new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url));
  const { assertComplexBlockSelected } = await import('./assert-complex-selection.mjs');
  assertComplexBlockSelected(next, blockPosAtIndex, 0);
});

test('Insert block adds the chosen type above or below the nearest block', async () => {
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { composeContextMenu, menuEntryLabels } = await loadRenderer(ctxUrl);
  const { insertSideForClientY } = await loadRenderer(targetUrl);
  assert.equal(insertSideForClientY(100, 80, 120), 'above');
  assert.equal(insertSideForClientY(100, 80, 140), 'below');
  assert.equal(insertSideForClientY(100, 0, 90), 'above');
  const belowLabels = menuEntryLabels(composeContextMenu('image', { insertSide: 'below' }));
  const aboveLabels = menuEntryLabels(composeContextMenu('signature', { insertSide: 'above' }));
  assert.ok(belowLabels.includes('Insert below'));
  assert.ok(aboveLabels.includes('Insert below'));
  assert.equal(aboveLabels.includes('Turn into'), false);
  let state = insertText(createTabEditorState(), 'Stay');
  let next = state;
  assert.equal(editorMenuCommand('insert-block-above-quote')(state, (tr) => {
    next = state.apply(tr);
  }), true);
  assert.equal(next.doc.child(0).type.name, 'blockquote');
  assert.equal(next.doc.child(1).textContent, 'Stay');
  state = next;
  assert.equal(editorMenuCommand('insert-block-below-table')(state, (tr) => {
    next = state.apply(tr);
  }), true);
  assert.equal(next.doc.child(0).type.name, 'blockquote');
  assert.equal(next.doc.child(1).attrs.blockType, 'table');
  assert.equal(next.doc.child(2).textContent, 'Stay');
});
