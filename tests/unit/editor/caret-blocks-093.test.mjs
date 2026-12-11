/**
 * Caret, block selection, gutter, and context-menu fixes for 0.1.93.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const gapUrl = new URL('../../../src/renderer/editor/block-gap-caret.ts', import.meta.url);
const ctxUrl = new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url);
const tableCommandsUrl = new URL('../../../src/renderer/blocks/table/commands.ts', import.meta.url);
const tableSelectionUrl = new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url);
const moveUrl = new URL('../../../src/renderer/editor/block-move-commands.ts', import.meta.url);
const handleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);
const scrollUrl = new URL('../../../src/renderer/editor/selection-scroll.ts', import.meta.url);
const pageScrollUrl = new URL('../../../src/renderer/editor/layout/page-scroll.ts', import.meta.url);

test('insert table focuses the first cell without gap caret or a trailing paragraph', async () => {
  const { insertTableCommand } = await loadRenderer(tableCommandsUrl);
  const { blockGapCaretState } = await loadRenderer(gapUrl);
  const { tableSelectionState } = await loadRenderer(tableSelectionUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  assert.ok(insertTableCommand()(state, (tr) => { state = state.apply(tr); }));
  const tableIndex = [...Array(state.doc.childCount)].findIndex((_, i) => state.doc.child(i).attrs.blockType === 'table');
  assert.ok(tableIndex >= 0);
  assert.equal(state.doc.childCount, tableIndex + 1);
  assert.equal(blockGapCaretState(state), null);
  assert.deepEqual(tableSelectionState(state).active, { blockIndex: tableIndex, row: 0, col: 0 });
});

test('delete selected blocks clears grip state and removes every index', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { createTextBlockNode } = await loadRenderer(new URL('../../../src/renderer/editor/block-commands.ts', import.meta.url));
  const { deleteSelectedBlocksCommand } = await loadRenderer(moveUrl);
  const { blockHandlePluginKey, selectBlockByIndex } = await loadRenderer(handleUrl);
  const { newBlockId } = await loadRenderer(new URL('../../../src/renderer/editor/block-id.ts', import.meta.url));
  const { editorSchema } = await loadRenderer(new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url));
  let state = createTabEditorState();
  const blocks = ['A', 'B', 'C'].map((text) => createTextBlockNode('paragraph', editorSchema, newBlockId, { text }));
  state = state.apply(state.tr.replaceWith(0, state.doc.content.size, blocks));
  state = state.apply(selectBlockByIndex(state, 0, { modKey: true }));
  state = state.apply(selectBlockByIndex(state, 2, { modKey: true }));
  assert.ok(deleteSelectedBlocksCommand()(state, (tr) => { state = state.apply(tr); }));
  assert.equal(state.doc.childCount, 1);
  assert.equal(state.doc.textContent, 'B');
  assert.equal(blockHandlePluginKey.getState(state)?.from ?? null, null);
});

test('context menu lists clipboard before block actions and uses Insert below only', async () => {
  const { composeContextMenu, menuEntryLabels } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('block'));
  const cutAt = labels.indexOf('Cut');
  const turnAt = labels.indexOf('Turn into');
  const deleteAt = labels.indexOf('Delete');
  assert.ok(cutAt >= 0 && turnAt > cutAt);
  assert.ok(labels.includes('Insert below'));
  assert.equal(labels.includes('Insert above'), false);
  assert.equal(labels.includes('Above'), false);
  assert.ok(deleteAt > turnAt);
});

test('pointer selections suppress horizontal page scrolling', async () => {
  const scroll = await loadRenderer(scrollUrl);
  const pageScroll = await readFile(path.join(root, 'src/renderer/editor/layout/page-scroll.ts'), 'utf8');
  const { createTabEditorState } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  const tr = scroll.markPreventEditorScrollToSelection(state.tr.setMeta('pointer', true));
  scroll.noteEditorScrollSuppression(tr);
  assert.equal(scroll.consumeEditorScrollSuppression(), true);
  assert.match(pageScroll, /consumeEditorScrollSuppression/);
});

test('checklist clicks only toggle inside the marker column', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/checklist-click-plugin.ts'), 'utf8');
  assert.doesNotMatch(source, /target !== item/);
  assert.match(source, /CHECKLIST_MARKER_WIDTH_PX/);
});

test('drop index drag uses hysteresis while moving downward', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/block-handle-plugin.ts'), 'utf8');
  assert.match(source, /DROP_INDEX_HYSTERESIS_PX/);
  assert.match(source, /dropIndexFromClientY\(view, pointerY, dragState/);
});

test('grip tooltip hides on mousedown and uses a short label', async () => {
  const gutter = await readFile(path.join(root, 'src/renderer/editor/block-gutter.ts'), 'utf8');
  const plugin = await readFile(path.join(root, 'src/renderer/editor/block-handle-plugin.ts'), 'utf8');
  assert.match(gutter, /Drag to move · Enter opens menu/);
  assert.match(plugin, /grip\.addEventListener\('mousedown'/);
});

test('page pointer prefers the block band under the click before page snapping', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/layout/page-pointer.ts'), 'utf8');
  assert.match(source, /clientY >= rect\.top - slack && clientY <= rect\.bottom \+ slack/);
});

test('multi-select context menu keeps selection when more than one block is active', async () => {
  const source = await readFile(path.join(root, 'src/renderer/shell/contextmenu/editor-plugin.ts'), 'utf8');
  assert.match(source, /gripBeforeOpen\.length === 0/);
  assert.match(source, /gripBeforeOpen\.length <= 1/);
  assert.match(source, /gripBeforeOpen\.length > 1/);
});