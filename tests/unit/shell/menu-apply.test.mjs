import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { loadRenderer } from '../editor/load-renderer.mjs';
const applyUrl = new URL('../../../src/renderer/shell/menus/apply.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);

test('Edit > Cut and formatting stay disabled with no selection', async () => {
  const { liveMenus } = await loadRenderer(applyUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  state = insertText(state, 'Sample');
  const menus = liveMenus({
    documentTab: true,
    selectionEmpty: true,
    editorState: state,
  });
  const edit = menus.find((menu) => menu.id === 'edit');
  const cut = edit.entries.find((entry) => entry.id === 'edit-cut');
  assert.equal(cut.enabled, false);
  const format = menus.find((menu) => menu.id === 'format');
  const text = format.entries.find((entry) => entry.id === 'format-text');
  assert.equal(text.enabled, true);
  const bold = text.submenu.find((entry) => entry.id === 'format-bold');
  assert.equal(bold.enabled, false);
});

test('Format > Bold enables when text is selected', async () => {
  const { liveMenus } = await loadRenderer(applyUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  state = insertText(state, 'Sample');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
  const menus = liveMenus({
    documentTab: true,
    selectionEmpty: false,
    editorState: state,
  });
  const format = menus.find((menu) => menu.id === 'format');
  const text = format.entries.find((entry) => entry.id === 'format-text');
  const bold = text.submenu.find((entry) => entry.id === 'format-bold');
  assert.equal(bold.enabled, true);
});

test('table cell context enables the Table submenu and row actions', async () => {
  const { liveMenuEntries } = await loadRenderer(applyUrl);
  const model = await loadRenderer(new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url));
  const mapping = await loadRenderer(new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url));
  const { defaultTableBody } = await loadRenderer(new URL('../../../src/renderer/blocks/table/document.ts', import.meta.url));
  const { newBlockId } = await loadRenderer(new URL('../../../src/renderer/editor/block-id.ts', import.meta.url));
  const { setTableSelection } = await loadRenderer(new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url));
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const document = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'table', id: newBlockId(), ...defaultTableBody() }],
  };
  let state = createTabEditorState(mapping.editorDocFromDocument(document));
  state = state.apply(setTableSelection(state.tr, { blockIndex: 0, row: 0, col: 0 }));
  const entries = liveMenuEntries(model.composeContextMenu('table-cell'), {
    documentTab: true,
    selectionEmpty: true,
    editorState: state,
    contextBlockIndex: 0,
  });
  const tableMenu = entries.find((entry) => entry.id === 'ctx-block-specific');
  assert.equal(tableMenu?.label, 'Table');
  assert.equal(tableMenu?.enabled, true);
  const insertRow = tableMenu?.submenu?.find((entry) => entry.id === 'table-insert-row-below');
  assert.equal(insertRow?.enabled, true);
  const deleteTable = tableMenu?.submenu?.find((entry) => entry.id === 'table-delete-table');
  assert.equal(deleteTable?.enabled, true);
});

test('Insert > Heading 1 is enabled on a document tab', async () => {
  const { liveMenus } = await loadRenderer(applyUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const state = createTabEditorState();
  const menus = liveMenus({
    documentTab: true,
    selectionEmpty: true,
    editorState: state,
  });
  const insert = menus.find((menu) => menu.id === 'insert');
  const heading = insert.entries.find((entry) => entry.id === 'insert-heading-1');
  assert.equal(heading.enabled, true);
});