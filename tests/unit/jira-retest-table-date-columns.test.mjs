import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { loadRenderer } from './editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const stateUrl = new URL('../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const menuUrl = new URL('../../src/renderer/editor/menu-commands.ts', import.meta.url);
const commandsUrl = new URL('../../src/renderer/editor/date-time/commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraphFields() {
  return {
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
  };
}

function documentWith(content) {
  return {
    view: 'pageless',
    page: {
      paper: 'letter',
      orientation: 'portrait',
      margins: { top: 1, right: 1, bottom: 1, left: 1 },
    },
    header: { id: id(1), ...paragraphFields(), content: [] },
    footer: { id: id(2), ...paragraphFields(), content: [] },
    blocks: [{
      type: 'paragraph',
      id: id(3),
      ...paragraphFields(),
      content,
    }],
  };
}

test('OBL-282: the table bubble toolbar places a divider before row and column actions', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/table/table-bubble.ts'), 'utf8');
  assert.match(source, /divider\('div-structure', true\)/);
  assert.match(source, /triggerIcon:\s*'Rows3'/);
  assert.match(source, /triggerIcon:\s*'Columns3'/);
  const css = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8');
  assert.match(css, /\.bubble-divider/);
});

test('OBL-344: a selected date chip enables Edit and shows date-time bubble actions', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { editorMenuCommandEnabled } = await loadRenderer(menuUrl);
  const { dateChipAt } = await loadRenderer(commandsUrl);
  const chip = { type: 'dateChip', dateTime: '2027-03-04T21:05', format: 'iso-date' };
  let state = createTabEditorState(editorDocFromDocument(documentWith([chip])));
  const chipPos = 1;
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, chipPos)));
  const atChip = dateChipAt(state);
  assert.ok(atChip !== null, 'date chip is selected');
  assert.equal(atChip.format, 'iso-date');
  assert.equal(editorMenuCommandEnabled(state, 'date-time-edit'), true);
  assert.equal(editorMenuCommandEnabled(state, 'date-time-format'), true);
  const bubble = await readFile(path.join(root, 'src/renderer/editor/date-time-bubble-plugin.ts'), 'utf8');
  for (const label of ['Edit', 'Format', 'Convert to text', 'Remove']) {
    assert.match(bubble, new RegExp(`label: '${label}'`));
  }
});

test('OBL-270: slash Date runs insert-date-time, which opens the date dialog path', async () => {
  const slashUrl = new URL('../../src/renderer/editor/slash/reference.ts', import.meta.url);
  const applyUrl = new URL('../../src/renderer/shell/menus/apply.ts', import.meta.url);
  const slash = await loadRenderer(slashUrl);
  const apply = await loadRenderer(applyUrl);
  const dateEntry = slash.SLASH_MENU_ENTRIES.find((row) => row.type === 'item' && row.item.id === 'date');
  assert.equal(dateEntry?.item.command, 'insert-date-time');
  assert.equal(apply.UNWIRED_MENU_IDS.has('insert-date-time'), false);
  const shell = await readFile(path.join(root, 'src/renderer/shell/Shell.tsx'), 'utf8');
  assert.match(shell, /setDateTimeDialog/);
  assert.match(shell, /insert-date-time|date-time-edit/);
});

test('OBL-82: AC-23 formats and menu wiring stay available for date chips', async () => {
  const { DATE_CHIP_FORMATS, formatDateTime } = await import(new URL('../../src/shared/date-time/format.ts', import.meta.url).href);
  const sample = '2027-03-04T21:05';
  assert.ok(DATE_CHIP_FORMATS.length >= 7);
  assert.equal(formatDateTime(sample, 'iso-date'), '2027-03-04');
  const { editorMenuCommandEnabled } = await loadRenderer(menuUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const state = createTabEditorState(editorDocFromDocument(documentWith([])));
  const pos = state.doc.resolve(1);
  const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos.pos)));
  assert.equal(editorMenuCommandEnabled(selected, 'insert-date-time'), true);
});