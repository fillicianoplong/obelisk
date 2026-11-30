import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);

function box() {
  return {
    pageWidth: 816,
    pageHeight: 1056,
    marginTop: 96,
    marginRight: 96,
    marginBottom: 96,
    marginLeft: 96,
    gap: 24,
  };
}

test('blockFitsOnePage units still break when the page is full', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: limit - 18, kind: 'line', startsBlock: true },
    {
      pos: 40,
      blockPos: 38,
      height: 20,
      kind: 'line',
      startsBlock: true,
      blockFitsOnePage: true,
      blockHeight: 20,
      spacerAtBlock: true,
    },
  ], box());
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers.length, 1);
});