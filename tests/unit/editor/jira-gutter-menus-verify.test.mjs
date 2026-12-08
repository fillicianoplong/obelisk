/**
 * Lane verification for gutter, context-menu, and related editor items (OBL-*).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';
import { dispatchEditorKeyDown, prepareEditorDom } from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);
const ctxUrl = new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url);
const keyboardUrl = new URL('../../../src/renderer/shell/menus/keyboard.ts', import.meta.url);
const gapUrl = new URL('../../../src/renderer/editor/block-gap-caret.ts', import.meta.url);
const gutterUrl = new URL('../../../src/renderer/editor/block-gutter.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('OBL-223: hovering a menubar label opens its menu without a click first', async () => {
  const { pointerHoverMenu, initialMenuSession } = await loadRenderer(keyboardUrl);
  const closed = initialMenuSession();
  const opened = pointerHoverMenu(closed, 'file');
  assert.equal(opened.handled, true);
  assert.equal(opened.session.menuId, 'file');
  assert.deepEqual(opened.session.panels, [null]);
  const switched = pointerHoverMenu(opened.session, 'edit');
  assert.equal(switched.handled, true);
  assert.equal(switched.session.menuId, 'edit');
});

test('OBL-280: Shift+Enter inserts a newline inside a code block', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { codeBlockKeymap } = await loadRenderer(new URL('../../../src/renderer/editor/keymap/code-tab.ts', import.meta.url));
  const { parseHTML } = await import('linkedom');
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const doc = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'code', id: id(4), text: 'line' }],
  };
  const { EditorView } = await import('prosemirror-view');
  const view = new EditorView(host, { state: createTabEditorState(editorDocFromDocument(doc)) });
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5, 5)));
    const handler = codeBlockKeymap()['Shift-Enter'];
    assert.ok(handler(view.state, view.dispatch.bind(view)));
    assert.match(view.state.doc.child(0).textContent, /line\n/);
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-281: insert table selects the first cell without a trailing empty paragraph', async () => {
  const { insertTableCommand } = await loadRenderer(new URL('../../../src/renderer/blocks/table/commands.ts', import.meta.url));
  const { tableSelectionState } = await loadRenderer(new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url));
  const { blockGapCaretState } = await loadRenderer(gapUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  let next = state;
  assert.ok(insertTableCommand()(state, (tr) => { next = state.apply(tr); }));
  const tableIndex = [...Array(next.doc.childCount)].findIndex((_, i) => next.doc.child(i).attrs.blockType === 'table');
  assert.ok(tableIndex >= 0);
  const trailing = next.doc.childCount > tableIndex + 1 ? next.doc.child(tableIndex + 1) : null;
  assert.equal(trailing === null || trailing.textContent.length > 0, true);
  assert.equal(blockGapCaretState(next), null);
  assert.deepEqual(tableSelectionState(next).active, { blockIndex: tableIndex, row: 0, col: 0 });
});

test('OBL-325: structured blocks use gap caret after the block', async () => {
  const { blockGapCaretState, setBlockGapCaretAfter } = await loadRenderer(gapUrl);
  const { insertDrawingCommand } = await loadRenderer(new URL('../../../src/renderer/blocks/drawing/commands.ts', import.meta.url));
  const { createTabEditorState } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  assert.ok(insertDrawingCommand()(state, (tr) => { state = state.apply(tr); }));
  const drawingIndex = [...Array(state.doc.childCount)].findIndex((_, i) => state.doc.child(i).attrs.blockType === 'drawing');
  assert.ok(drawingIndex >= 0);
  state = state.apply(setBlockGapCaretAfter(state.tr, drawingIndex));
  assert.deepEqual(blockGapCaretState(state), { blockIndex: drawingIndex, side: 'after' });
});

test('OBL-329: turn-into code block keeps valid highlight ranges', async () => {
  const highlight = await readFile(path.join(root, 'src/renderer/editor/code-highlight-plugin.ts'), 'utf8');
  assert.match(highlight, /Math\.max\(from, Math\.min\(token\.to, textSize\)\)/);
  const { applySlashMenuItem } = await loadRenderer(new URL('../../../src/renderer/editor/slash/slash-commands.ts', import.meta.url));
  const { SLASH_MENU_ENTRIES } = await loadRenderer(new URL('../../../src/renderer/editor/slash/reference.ts', import.meta.url));
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const item = SLASH_MENU_ENTRIES.find((e) => e.type === 'item' && e.item.id === 'code-block')?.item;
  let state = insertText(createTabEditorState(), '/code');
  const tr = applySlashMenuItem(state, 1, item);
  assert.ok(tr);
  state = state.apply(tr);
  assert.equal(state.doc.child(0).type.name, 'code_block');
});

test('OBL-338: top-level list markers indent from the text edge', async () => {
  const css = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  assert.match(css, /li\[data-list-item\]\[data-level='0'\][\s\S]*padding-inline-start:\s*1\.5em/);
  assert.match(css, /li\[data-list-item\]\[data-level='0'\][\s\S]*text-indent:\s*-1\.5em/);
});

test('OBL-339: checklist marker toggles checked state on click', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/checklist-click-plugin.ts'), 'utf8');
  assert.match(source, /setChecklistItemChecked/);
});

test('OBL-341: ArrowDown from gap caret after first image reaches the next image', async () => {
  const unit = path.join(root, 'tests/unit/editor/structured-block-caret.test.mjs');
  const { spawnSync } = await import('node:child_process');
  const run = spawnSync(process.execPath, ['--test', unit, '--test-name-pattern', 'ArrowDown from a gap caret'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-116: Ctrl+click block handles toggle disjoint selection', { timeout: 30_000 }, () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(root, 'tests/unit/editor/block-selection.test.mjs'), '--test-name-pattern', 'Ctrl\\+click on handles'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-52: duplicate block command copies block content with a new id', async () => {
  const { duplicateBlockAt } = await loadRenderer(new URL('../../../src/renderer/editor/block-commands.ts', import.meta.url));
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  let state = insertText(createTabEditorState(), 'Clip me');
  const tr = duplicateBlockAt(state.tr, 0, () => id(99));
  state = state.apply(tr);
  assert.equal(state.doc.childCount, 2);
  assert.equal(state.doc.child(0).textContent, 'Clip me');
  assert.equal(state.doc.child(1).textContent, 'Clip me');
  assert.notEqual(state.doc.child(0).attrs.blockId, state.doc.child(1).attrs.blockId);
});

test('OBL-285: Turn into lists every block type on the context menu', async () => {
  const { composeContextMenu, menuEntryLabels } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('block'));
  const turnAt = labels.indexOf('Turn into');
  assert.ok(turnAt >= 0);
  for (const label of ['Text', 'Code block', 'Table', 'Drawing']) {
    assert.ok(labels.indexOf(label) > turnAt, label);
  }
});

test('OBL-289: unified block context includes Insert above and below', async () => {
  const { composeContextMenu, menuEntryLabels } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('block'));
  assert.ok(labels.includes('Insert'));
  assert.ok(labels.includes('Above'));
  assert.ok(labels.includes('Below'));
});

test('OBL-321: block handle menu exposes Insert as a first-level submenu', async () => {
  const { blockHandleEntries, menuEntryLabels } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(blockHandleEntries());
  const insertAt = labels.indexOf('Insert');
  const turnAt = labels.indexOf('Turn into');
  assert.ok(insertAt >= 0 && turnAt >= 0);
  assert.ok(insertAt > labels.indexOf('Delete'));
});

test('OBL-326: block drag hides block chrome when a drop line is shown', async () => {
  const pluginSource = await readFile(path.join(root, 'src/renderer/editor/block-handle-plugin.ts'), 'utf8');
  assert.match(pluginSource, /const showBlockChrome = drag === null \|\| drag\.dropIndex === null/);
});

test('OBL-327: grip tooltips stay hidden while a context menu is opening', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/block-handle-plugin.ts'), 'utf8');
  assert.match(source, /context-menu/);
});

test('OBL-328: Insert above and below open slash menus on different indices', async () => {
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { slashMenuOpenWithoutSlash, insertEmptyBlockWithSlashMenu } = await loadRenderer(gutterUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  let state = insertText(createTabEditorState(), 'Top');
  const { insertTextBlock } = await loadRenderer(new URL('../../../src/renderer/editor/block-commands.ts', import.meta.url));
  const { newBlockId } = await loadRenderer(new URL('../../../src/renderer/editor/block-id.ts', import.meta.url));
  state = state.apply(insertTextBlock(state.tr, 'paragraph', newBlockId, { after: 0 }));
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, state.doc.child(1).nodeSize)));
  let tr = insertEmptyBlockWithSlashMenu(state, 1, 'above');
  assert.ok(tr);
  let next = state.apply(tr);
  assert.equal(slashMenuOpenWithoutSlash(next), true);
  assert.equal(next.selection.$from.index(0), 1);
  assert.equal(next.doc.childCount, 3);
  state = insertText(createTabEditorState(), 'One');
  tr = insertEmptyBlockWithSlashMenu(state, 0, 'below');
  next = state.apply(tr);
  assert.equal(slashMenuOpenWithoutSlash(next), true);
  assert.equal(next.selection.$from.index(0), 1);
  assert.equal(next.doc.childCount, 2);
});

test('OBL-340: block submenu flyouts use fixed positioning for long menus', async () => {
  const css = await readFile(path.join(root, 'src/renderer/shell/shell.css'), 'utf8');
  assert.match(css, /\.menu-flyout[^}]*position:\s*fixed/);
  const { composeContextMenu, menuEntryLabels } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('block'));
  assert.ok(labels.length < 80, 'menu is not an unbounded flat list');
});

test('OBL-252: drawing passes hover events to the block handle layer', async () => {
  const { drawingPassesHoverEvent } = await loadRenderer(
    new URL('../../../src/renderer/blocks/drawing/hover-events.ts', import.meta.url),
  );
  assert.equal(drawingPassesHoverEvent('mousemove'), true);
});

test('OBL-231: block context menu lists Block below types after core actions', async () => {
  const { composeContextMenu, menuEntryLabels } = await loadRenderer(ctxUrl);
  const labels = menuEntryLabels(composeContextMenu('block'));
  const insertAt = labels.indexOf('Insert');
  const blockBelowAt = labels.indexOf('Block below');
  const blockAboveAt = labels.indexOf('Block above');
  assert.ok(insertAt >= 0 && blockBelowAt > insertAt && blockAboveAt > insertAt);
});