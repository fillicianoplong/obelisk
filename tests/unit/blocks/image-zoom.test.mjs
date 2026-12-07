import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const layoutUrl = new URL('../../../src/renderer/blocks/image/layout.ts', import.meta.url);

test('an image width is written in the page zoom variable, so it scales like text', async () => {
  const { zoomedInches } = await loadRenderer(layoutUrl);
  assert.equal(zoomedInches(2), 'calc(2in * var(--page-zoom, 1))');
  assert.equal(zoomedInches(0.25), 'calc(0.25in * var(--page-zoom, 1))');
});

test('the page zoom factor comes from the computed variable and falls back to 1', async () => {
  const { pageZoomFactor } = await loadRenderer(layoutUrl);
  const element = (value) => ({
    ownerDocument: { defaultView: { getComputedStyle: () => ({ getPropertyValue: () => value }) } },
  });
  assert.equal(pageZoomFactor(element('0.75')), 0.75);
  assert.equal(pageZoomFactor(element('')), 1);
  assert.equal(pageZoomFactor(element('nope')), 1);
});
