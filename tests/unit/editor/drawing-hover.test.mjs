import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

test('drawing hover events are not swallowed, so the block handle can show', async () => {
  const { drawingPassesHoverEvent } = await loadRenderer(
    new URL('../../../src/renderer/blocks/drawing/hover-events.ts', import.meta.url),
  );
  assert.equal(drawingPassesHoverEvent('mousemove'), true);
  assert.equal(drawingPassesHoverEvent('pointermove'), true);
  assert.equal(drawingPassesHoverEvent('pointerdown'), false);
  assert.equal(drawingPassesHoverEvent('keydown'), false);
});
