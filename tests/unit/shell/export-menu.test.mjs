import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

function keydown(key, extra = {}) {
  return { type: 'keydown', key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, ...extra };
}

test('choosing Export runs the export command instead of only opening its submenu', async () => {
  const keyboardUrl = new URL('../../../src/renderer/shell/menus/keyboard.ts', import.meta.url);
  const modelUrl = new URL('../../../src/renderer/shell/menus/model.ts', import.meta.url);
  const { APP_MENUS } = await loadRenderer(modelUrl);
  const { initialMenuSession, reduceMenuKey } = await loadRenderer(keyboardUrl);
  let session = initialMenuSession();
  session = reduceMenuKey(APP_MENUS, session, keydown('F10')).session;
  session = reduceMenuKey(APP_MENUS, session, keydown('f')).session;
  const activated = reduceMenuKey(APP_MENUS, session, keydown('e'));
  assert.equal(activated.command, 'export');
  assert.equal(activated.restoreFocus, true);
});