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

test('paginate layout at 100% matches scaled DOM units at 50% zoom', async () => {
  const {
    paginateFlow,
    pageBoxAtZoom100,
    scaleFlowUnitsToLayout,
    scalePageBox,
    textAreaHeight,
  } = await loadRenderer(paginateUrl);
  const full = box();
  const limit = textAreaHeight(full);
  const unitsAt100 = [
    { pos: 1, blockPos: 0, height: limit - 40, kind: 'line', startsBlock: true },
    {
      pos: 40,
      blockPos: 38,
      height: 36,
      kind: 'line',
      startsBlock: true,
      blockFitsOnePage: true,
      blockHeight: 36,
      spacerAtBlock: true,
    },
  ];
  const layoutFull = paginateFlow(unitsAt100, full);

  const zoomFactor = 0.5;
  const scaledBox = scalePageBox(full, 50);
  const layoutBox = pageBoxAtZoom100(scaledBox, zoomFactor);
  const unitsFromDom = unitsAt100.map((unit) => ({
    ...unit,
    height: unit.height * zoomFactor,
    blockHeight: unit.blockHeight === undefined ? undefined : unit.blockHeight * zoomFactor,
  }));
  const normalized = scaleFlowUnitsToLayout(unitsFromDom, zoomFactor);
  const layoutZoomed = paginateFlow(normalized, layoutBox);

  assert.equal(layoutZoomed.pageCount, layoutFull.pageCount);
  assert.equal(layoutZoomed.spacers.length, layoutFull.spacers.length);
});

test('a tall atomic block starts on a fresh page when mid-page', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: limit - 40, kind: 'line', startsBlock: true },
    {
      pos: 20,
      blockPos: 18,
      height: limit + 120,
      kind: 'line',
      startsBlock: true,
      atomic: true,
      spacerAtBlock: true,
    },
  ], box());
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers.length, 1);
  assert.deepEqual(layout.unitPage, [0, 1]);
});