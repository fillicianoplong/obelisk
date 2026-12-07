import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

test('context menu selections skip scroll-into-view', async () => {
  const scroll = await loadRenderer(new URL('../../../src/renderer/editor/selection-scroll.ts', import.meta.url));
  const { TextSelection } = await import('prosemirror-state');
  const { createTabEditorState } = await loadRenderer(new URL('../../../src/renderer/editor/state.ts', import.meta.url));
  let state = createTabEditorState();
  const tr = scroll.markPreventEditorScrollToSelection(
    state.tr.setSelection(TextSelection.create(state.doc, 1)).setMeta('uiEvent', 'contextmenu'),
  );
  scroll.noteEditorScrollSuppression(tr);
  assert.equal(scroll.consumeEditorScrollSuppression(), true);
  assert.equal(scroll.consumeEditorScrollSuppression(), false);
});