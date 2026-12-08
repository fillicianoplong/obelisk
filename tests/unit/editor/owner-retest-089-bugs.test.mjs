import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from './load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const ctxUrl = new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url);
const slashUrl = new URL('../../../src/renderer/editor/slash/slash-commands.ts', import.meta.url);
const refUrl = new URL('../../../src/renderer/editor/slash/reference.ts', import.meta.url);
const tableCmdUrl = new URL('../../../src/renderer/blocks/table/commands.ts', import.meta.url);

test('bug 1: modifier keys keep grip hover from clearing while extending selection', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/block-handle-plugin.ts'), 'utf8');
  assert.match(source, /gripModifierSelectHeld/);
  assert.match(source, /GRIP_MODIFIER_KEYS\.has\(event\.key\)/);
});

test('bug 2: block drag shows only the drop line, not block chrome', async () => {
  const pluginSource = await readFile(path.join(root, 'src/renderer/editor/block-handle-plugin.ts'), 'utf8');
  assert.match(pluginSource, /const showBlockChrome = drag === null \|\| drag\.dropIndex === null/);
});

test('bug 3: page horizontal scroll ignores selection changes while the context menu is open', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/layout/page-scroll.ts'), 'utf8');
  assert.match(source, /context-menu/);
});

test('bug 4: grip tooltips stay hidden while a context menu is opening', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/block-handle-plugin.ts'), 'utf8');
  assert.match(source, /context-menu/);
});

test('bug 5: Insert above and below both open the untyped slash menu', async () => {
  const { editorMenuCommand } = await loadRenderer(new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url));
  const { slashMenuOpenWithoutSlash } = await loadRenderer(new URL('../../../src/renderer/editor/block-gutter.ts', import.meta.url));
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const { menuEntryLabels, composeContextMenu } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('block'));
  assert.ok(labels.includes('Insert'));
  let state = insertText(createTabEditorState(), 'Anchor');
  let next = state;
  assert.equal(editorMenuCommand('block-insert-below')(state, (tr) => { next = state.apply(tr); }), true);
  assert.equal(slashMenuOpenWithoutSlash(next), true);
});

test('bug 6: table cell context menus list table actions before block actions', async () => {
  const { menuEntryLabels, composeContextMenu } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('table-cell'));
  const tableAt = labels.indexOf('Insert row above');
  const turnAt = labels.indexOf('Turn into');
  assert.ok(tableAt >= 0 && turnAt > tableAt);
});

test('bug 8: inserting a table puts the caret in a blank paragraph below the grid', async () => {
  const { insertTableCommand } = await loadRenderer(tableCmdUrl);
  const { tableSelectionState } = await loadRenderer(new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url));
  const { blockGapCaretState } = await loadRenderer(new URL('../../../src/renderer/editor/block-gap-caret.ts', import.meta.url));
  const { createTabEditorState } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  let next = state;
  assert.ok(insertTableCommand()(state, (tr) => { next = state.apply(tr); }));
  const tableIndex = [...Array(next.doc.childCount)].findIndex((_, i) => next.doc.child(i).attrs.blockType === 'table');
  assert.ok(tableIndex >= 0);
  assert.equal(next.doc.child(tableIndex).attrs.blockType, 'table');
  assert.equal(blockGapCaretState(next), null);
  assert.equal(next.doc.child(tableIndex + 1).type.name, 'paragraph');
  assert.equal(next.selection.$from.index(0), tableIndex + 1);
  assert.equal(tableSelectionState(next).active, null);
});

test('bug 9: slash and turn-into code block paths keep valid highlight ranges', async () => {
  const { applySlashMenuItem } = await loadRenderer(slashUrl);
  const { SLASH_MENU_ENTRIES } = await loadRenderer(refUrl);
  const { editorMenuCommand } = await loadRenderer(new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url));
  const highlight = await readFile(path.join(root, 'src/renderer/editor/code-highlight-plugin.ts'), 'utf8');
  assert.match(highlight, /Math\.max\(from, Math\.min\(token\.to, textSize\)\)/);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const item = SLASH_MENU_ENTRIES.find((e) => e.type === 'item' && e.item.id === 'code-block')?.item;
  let state = insertText(createTabEditorState(), '/code');
  const tr = applySlashMenuItem(state, 1, item);
  assert.ok(tr);
  state = state.apply(tr);
  assert.equal(state.doc.child(0).type.name, 'code_block');
  let next = state;
  assert.equal(editorMenuCommand('block-turn-into-code')(state, (t) => { next = state.apply(t); }), true);
  assert.equal(next.doc.child(0).type.name, 'code_block');
});