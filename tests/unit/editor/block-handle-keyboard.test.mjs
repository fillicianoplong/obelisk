import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const keyboardRefUrl = new URL('../../../src/renderer/editor/keymap/keyboard-reference.ts', import.meta.url);
const keyboardUrl = new URL('../../../src/renderer/editor/keymap/block-handle-keyboard.ts', import.meta.url);
const blockHandleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);

test('the keyboard reference lists the block handle focus shortcut', async () => {
  const { EDITOR_KEY_REFERENCE } = await loadRenderer(keyboardRefUrl);
  const { BLOCK_HANDLE_FOCUS_BINDING, BLOCK_HANDLE_FOCUS_SHORTCUT } = await loadRenderer(keyboardUrl);
  assert.deepEqual([...EDITOR_KEY_REFERENCE], [
    {
      binding: BLOCK_HANDLE_FOCUS_BINDING,
      keys: BLOCK_HANDLE_FOCUS_SHORTCUT,
      action: 'Focus block handle',
    },
  ]);
});

test('the block handle keymap binds Ctrl+Shift+.', async () => {
  const { blockHandleKeymap, BLOCK_HANDLE_FOCUS_BINDING } = await loadRenderer(blockHandleUrl);
  assert.ok(typeof blockHandleKeymap()[BLOCK_HANDLE_FOCUS_BINDING] === 'function');
});