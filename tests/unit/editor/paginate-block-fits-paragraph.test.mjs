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

test('a multi-line paragraph that fits on one page moves before the next page when the remainder is too small', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const blockHeight = 60;
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: limit - 30, kind: 'line', startsBlock: true },
    {
      pos: 40,
      blockPos: 38,
      height: 20,
      kind: 'line',
      startsBlock: true,
      blockFitsOnePage: true,
      blockHeight,
      spacerAtBlock: true,
    },
    { pos: 60, blockPos: 38, height: 20, kind: 'line', startsBlock: false },
    { pos: 80, blockPos: 38, height: 20, kind: 'line', startsBlock: false },
  ], box());
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers.length, 1);
  assert.equal(layout.spacers[0].pos, 38);
});

test('blockFitsOnePage does not page-break continuation lines of the same block', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: limit - 30, kind: 'line', startsBlock: true },
    {
      pos: 40,
      blockPos: 38,
      height: 20,
      kind: 'line',
      startsBlock: true,
      blockFitsOnePage: true,
      blockHeight: 60,
      spacerAtBlock: true,
    },
    { pos: 60, blockPos: 38, height: 20, kind: 'line', startsBlock: false, blockFitsOnePage: true },
    { pos: 80, blockPos: 38, height: 20, kind: 'line', startsBlock: false, blockFitsOnePage: true },
  ], box());
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers.length, 1);
  assert.deepEqual(layout.unitPage, [0, 1, 1, 1]);
});