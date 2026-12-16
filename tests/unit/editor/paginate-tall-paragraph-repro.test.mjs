import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);
const pluginUrl = new URL('../../../src/renderer/editor/layout/paginate-plugin.ts', import.meta.url);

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

test('flowUnitsFromRaw strips a stray tableRowIndex on paragraph bands', async () => {
  const { flowUnitsFromRaw } = await loadRenderer(pluginUrl);
  const raw = [{
    kind: 'line',
    pos: 1,
    blockPos: 0,
    top: 100,
    bottom: 100 + 2712,
    startsBlock: true,
    tableRowIndex: 0,
  }];
  const { units } = flowUnitsFromRaw({}, raw, 96);
  assert.equal(units[0].tableRowIndex, undefined);
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const layout = paginateFlow(units, box());
  assert.ok(2712 > textAreaHeight(box()));
  assert.ok(layout.pageCount > 1, `stray tableRowIndex must not block chunking, got ${layout.pageCount}`);
});

test('twenty measured short bands and a tall paragraph band paginate through flowUnitsFromRaw', async () => {
  const { flowUnitsFromRaw } = await loadRenderer(pluginUrl);
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  let y = 96;
  const raw = [];
  let pos = 1;
  for (let index = 0; index < 20; index += 1) {
    raw.push({
      kind: 'line',
      pos,
      blockPos: index,
      top: y,
      bottom: y + 22,
      startsBlock: true,
      tableRowIndex: 0,
    });
    y += 28;
    pos += 1;
  }
  raw.push({
    kind: 'line',
    pos,
    blockPos: 20,
    top: y,
    bottom: y + 2712,
    startsBlock: true,
    tableRowIndex: 0,
  });
  const { units } = flowUnitsFromRaw({}, raw, 96);
  const layout = paginateFlow(units, box());
  assert.ok(2712 > limit);
  assert.ok(layout.pageCount >= 4, `expected about four pages, got ${layout.pageCount}`);
  assert.ok(units.every((unit) => unit.tableRowIndex === undefined), 'paragraph bands drop stray tableRowIndex');
});

test('paginateFlow still advances when a single band exceeds one page (synthetic)', async () => {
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
    tableRowIndex: 0,
  });
  const layout = paginateFlow(units, box());
  assert.ok(2376 > limit);
  assert.ok(layout.pageCount > 1, `expected pageCount > 1, got ${layout.pageCount}`);
  assert.ok(layout.spacers.length > 0);
});