import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const modelUrl = new URL('../../../src/renderer/shell/menus/model.ts', import.meta.url);
const applyUrl = new URL('../../../src/renderer/shell/menus/apply.ts', import.meta.url);
const referenceUrl = new URL('../../../src/renderer/shell/shortcuts/reference.ts', import.meta.url);
const dialogUrl = new URL('../../../src/renderer/shell/shortcuts/ShortcutsDialog.tsx', import.meta.url);
const shellUrl = new URL('../../../src/renderer/shell/Shell.tsx', import.meta.url);

test('Help > Keyboard shortcuts is wired to the shortcuts command', async () => {
  const { APP_MENUS } = await loadRenderer(modelUrl);
  const { UNWIRED_MENU_IDS } = await loadRenderer(applyUrl);
  const help = APP_MENUS.find((menu) => menu.id === 'help');
  const shortcuts = help.entries.find((entry) => entry.id === 'help-shortcuts');
  assert.equal(shortcuts?.command, 'shortcuts');
  assert.equal(UNWIRED_MENU_IDS.has('help-shortcuts'), false);
});

test('keyboard shortcut reference lists menu accelerators', async () => {
  const { KEYBOARD_SHORTCUTS } = await loadRenderer(referenceUrl);
  assert.ok(KEYBOARD_SHORTCUTS.length > 10);
  const save = KEYBOARD_SHORTCUTS.find((row) => row.action === 'Save');
  assert.equal(save?.keys, 'Ctrl+S');
  assert.equal(save?.group, 'File');
  const find = KEYBOARD_SHORTCUTS.find((row) => row.action === 'Find');
  assert.equal(find?.keys, 'Ctrl+F');
  const regions = KEYBOARD_SHORTCUTS.filter((row) => row.group === 'Navigation');
  assert.equal(regions.length, 2);
});

test('shortcuts dialog uses shared Gutter Ledger dialog markup', async () => {
  const source = await readFile(path.join(root, 'src/renderer/shell/shortcuts/ShortcutsDialog.tsx'), 'utf8');
  const css = await readFile(path.join(root, 'src/renderer/shell/shortcuts/shortcuts-dialog.css'), 'utf8');
  assert.match(source, /dir-backdrop/);
  assert.match(source, /dir-dialog--shortcuts/);
  assert.match(source, /dir-footer--end/);
  assert.match(source, /role="dialog"/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /aria-labelledby=\{titleId\}/);
  const keys = await readFile(path.join(root, 'src/renderer/shell/shortcuts/ShortcutKeys.tsx'), 'utf8');
  assert.match(keys, /dir-keycap/);
  assert.match(source, /Shortcuts for menu commands and moving around the window/);
  assert.match(css, /dir-backdrop--shortcuts/);
  assert.match(css, /\.dir-dialog\.dir-dialog--shortcuts[^}]*max-height:\s*min\(80vh/);
  assert.match(css, /\.dir-shortcuts-body[^}]*padding-bottom:/);
  assert.match(css, /\.dir-shortcuts-body[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.dir-shortcuts-colhead-keys[^}]*text-align:\s*right/);
});

test('Shell opens the shortcuts dialog from the menu command', async () => {
  const shell = await readFile(shellUrl, 'utf8');
  assert.match(shell, /command === 'shortcuts'/);
  assert.match(shell, /<ShortcutsDialog/);
});