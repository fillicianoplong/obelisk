import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const keysUrl = new URL('../../../src/renderer/shell/shortcuts/keys.ts', import.meta.url);
const referenceUrl = new URL('../../../src/renderer/shell/shortcuts/reference.ts', import.meta.url);

test('shortcut strings split into modifier and key chips', async () => {
  const { shortcutKeyParts, keycapLabel } = await loadRenderer(keysUrl);
  assert.deepEqual([...shortcutKeyParts('Ctrl+N')], ['Ctrl', 'N']);
  assert.deepEqual([...shortcutKeyParts('Ctrl+Shift+S')], ['Ctrl', 'Shift', 'S']);
  assert.deepEqual([...shortcutKeyParts('Ctrl++')], ['Ctrl', '+']);
  assert.deepEqual([...shortcutKeyParts('Ctrl+comma')], ['Ctrl', 'comma']);
  assert.equal(keycapLabel('comma'), ',');
});

test('keyboard sections group rows under menu titles', async () => {
  const { KEYBOARD_SHORTCUT_SECTIONS } = await loadRenderer(referenceUrl);
  const file = KEYBOARD_SHORTCUT_SECTIONS.find((section) => section.title === 'File');
  assert.ok(file);
  assert.ok(file.rows.some((row) => row.action === 'Save' && row.keys === 'Ctrl+S'));
  const navigation = KEYBOARD_SHORTCUT_SECTIONS.find((section) => section.title === 'Navigation');
  assert.equal(navigation?.rows.length, 2);
  for (const section of KEYBOARD_SHORTCUT_SECTIONS) {
    for (const row of section.rows) {
      assert.equal('group' in row, false);
    }
  }
});