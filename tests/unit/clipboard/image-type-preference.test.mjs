import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

test('clipboard image picks prefer GIF and WebP over flattened PNG', async () => {
  const { preferredClipboardImageType, preferredClipboardImageIndex } = await loadRenderer(
    new URL('../../../src/shared/clipboard-image-types.ts', import.meta.url),
  );
  assert.equal(preferredClipboardImageType(['image/png', 'image/gif']), 'image/gif');
  assert.equal(preferredClipboardImageType(['image/jpeg', 'image/webp']), 'image/webp');
  assert.equal(preferredClipboardImageType(['image/png', 'image/jpeg']), 'image/png');
  assert.equal(preferredClipboardImageIndex(['image/png', 'image/gif']), 1);
  assert.equal(preferredClipboardImageType([]), null);
});
