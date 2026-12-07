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

test('twenty short lines then a ~2,376px paragraph band advances paginateFlow pageCount', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const units = [];
  for (let index = 0; index < 20; index += 1) {
    units.push({
      kind: 'line',
      pos: 1 + index,
      blockPos: index,
      height: 22,
      startsBlock: true,
    });
  }
  units.push({
    kind: 'line',
    pos: 400,
    blockPos: 20,
    height: 2376,
    startsBlock: true,
  });
  const layout = paginateFlow(units, box());
  assert.ok(2376 > limit);
  assert.ok(layout.pageCount > 1, `expected pageCount > 1, got ${layout.pageCount}`);
  assert.ok(layout.spacers.length > 0);
});