import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from './load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

async function readSrc(relative) {
  return readFile(path.join(root, relative), 'utf8');
}

test('bug 7: top-level lists indent markers from the sheet edge', async () => {
  const css = await readSrc('src/renderer/editor/editor.css');
  assert.match(css, /\.page-sheet ul\[data-list-style\][\s\S]*padding-inline-start:\s*1\.5em/);
  assert.match(css, /\.page-sheet ol\[data-list-style\][\s\S]*padding-inline-start:\s*1\.5em/);
  assert.match(css, /li\[data-checklist-item\][\s\S]*text-indent:\s*-1\.5em/);
  assert.match(css, /li\[data-checklist-item\]::before[\s\S]*display:\s*inline/);
});

test('bug 8: checklist marker mousedown toggles checked state', async () => {
  const source = await readSrc('src/renderer/editor/checklist-click-plugin.ts');
  assert.match(source, /setChecklistItemChecked/);
  assert.match(source, /data-checklist-item/);
  const state = await readSrc('src/renderer/editor/state.ts');
  assert.match(state, /checklistClickPlugin\(\)/);
});

test('bug 9: double line spacing applies in print HTML and Word EXACT spacing', async () => {
  const builtins = await readSrc('src/shared/print/blocks/builtins.ts');
  assert.match(builtins, /paragraphLineSpacingStyle/);
  assert.match(builtins, /double:\s*2/);
  const paragraphStyle = await readSrc('src/main/export/word/paragraph-style.ts');
  assert.match(paragraphStyle, /preset === 'double'/);
  assert.match(paragraphStyle, /LineRuleType\.EXACT/);
});

test('bug 11: empty table cells prune text formatting menu entries', async () => {
  const { pruneContextMenuForTarget, composeContextMenu, menuEntryLabels } = await loadRenderer(
    new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url),
  );
  const labels = menuEntryLabels(composeContextMenu('table-cell', {
    selectionEmpty: true,
    tableCellEmpty: true,
  }));
  assert.ok(!labels.includes('Clear formatting'));
  assert.ok(!labels.includes('Link'));
  const trimmed = menuEntryLabels(pruneContextMenuForTarget(
    composeContextMenu('table-cell'),
    'table-cell',
    { selectionEmpty: true, tableCellEmpty: true },
  ));
  assert.ok(!trimmed.includes('Clear formatting'));
});

test('bug 14: turn into signature converts through turnBlockIntoRef without auto-opening the dialog', async () => {
  const source = await readSrc('src/renderer/editor/block-gutter.ts');
  assert.match(source, /turnBlockIntoRef\(state, blockIndex, turn\.ref\)/);
  const slash = await readSrc('src/renderer/editor/slash/slash-menu-plugin.ts');
  assert.doesNotMatch(slash, /item\.id === 'signature'/);
  const equation = await readSrc('src/renderer/blocks/equation/view.ts');
  const mousedown = equation.slice(equation.indexOf("'mousedown'"), equation.indexOf("'dblclick'"));
  assert.match(mousedown, /selectEquationBlock\(\)/);
  assert.doesNotMatch(mousedown, /openDialog\(\)/);
});

test('bug 15: date chip double-click and bubble toolbar are wired', async () => {
  const core = await readSrc('src/renderer/editor/EditorCore.tsx');
  assert.match(core, /date-time-edit/);
  const bubble = await readSrc('src/renderer/editor/date-time-bubble-plugin.ts');
  assert.match(bubble, /Date and time/);
  const chromeToolbar = await readSrc('src/renderer/editor/editor-chrome-toolbar.ts');
  assert.match(chromeToolbar, /Date and time/);
});

test('bug 16: column nested editors flush on input and Tab moves between fields', async () => {
  const source = await readSrc('src/renderer/blocks/columns/view.ts');
  assert.match(source, /addEventListener\('input'/);
  assert.match(source, /event\.key === 'Tab'/);
  assert.match(source, /flushEdits\(false\)/);
});