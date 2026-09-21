import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const helpUrl = new URL('../../../src/renderer/shell/help/keyboard-shortcuts.ts', import.meta.url);
const formatUrl = new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url);
const keyboardUrl = new URL('../../../src/renderer/editor/keymap/block-handle-keyboard.ts', import.meta.url);
const shellMenusUrl = new URL('../../../src/renderer/shell/menus/model.ts', import.meta.url);

test('Help keyboard shortcuts lists focus block handle', async () => {
  const { HELP_KEYBOARD_SHORTCUTS } = await loadRenderer(helpUrl);
  const { BLOCK_HANDLE_FOCUS_SHORTCUT } = await loadRenderer(keyboardUrl);
  const row = HELP_KEYBOARD_SHORTCUTS.find((entry) => entry.action === 'Focus block handle');
  assert.ok(row);
  assert.equal(row.keys, BLOCK_HANDLE_FOCUS_SHORTCUT);
  assert.equal(row.where, 'Editor');
});

test('Ctrl+Shift+. is not bound for font size or strikethrough', async () => {
  const { BLOCK_HANDLE_FOCUS_BINDING } = await loadRenderer(keyboardUrl);
  const { editorFormatKeymap } = await loadRenderer(formatUrl);
  const map = editorFormatKeymap();
  assert.equal(map[BLOCK_HANDLE_FOCUS_BINDING], undefined);
  assert.ok(map['Mod-Shift->'], 'larger font uses Shift+> not period');
  assert.ok(map['Mod-Shift-<'], 'smaller font uses Shift+< not period');
  assert.ok(map['Mod-Shift-x'], 'strikethrough stays on X');
});

test('menus do not use Ctrl+Shift+.', async () => {
  const { BLOCK_HANDLE_FOCUS_SHORTCUT } = await loadRenderer(keyboardUrl);
  const { APP_MENUS } = await loadRenderer(shellMenusUrl);
  const shortcuts = [];
  function walk(entries) {
    for (const entry of entries) {
      if ('separator' in entry) {
        continue;
      }
      if (entry.shortcut) {
        shortcuts.push(entry.shortcut);
      }
      if (entry.submenu) {
        walk(entry.submenu);
      }
    }
  }
  for (const menu of APP_MENUS) {
    walk(menu.entries);
  }
  assert.equal(shortcuts.includes(BLOCK_HANDLE_FOCUS_SHORTCUT), false);
});