import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);
const pluginUrl = new URL('../../../src/renderer/editor/layout/paginate-plugin.ts', import.meta.url);

function pageBox() {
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

/**
 * Raw bands from a continuous unpaginated sheet: short one-line paragraphs, then
 * table rows with block margins—matching layoutPagination measure, including a
 * stale tableStartsPastPageContent flag on the first row.
 */
function rawBandsFromSplitTableLayout(paraCount, textBandHeight) {
  const contentTop = 96;
  const lineStride = 28;
  const rowHeight = 33;
  const tableMargin = 8;
  const pageContentBottom = contentTop + textBandHeight;
  let y = contentTop;
  const raw = [];
  let pos = 1;
  for (let index = 0; index < paraCount; index += 1) {
    raw.push({
      kind: 'line',
      pos,
      blockPos: pos,
      top: y,
      bottom: y + 20,
      startsBlock: index === 0,
    });
    y += lineStride;
    pos += 1;
  }
  const stackBeforeTable = y;
  const tablePos = pos;
  pos += 1;
  y += tableMargin;
  for (let row = 0; row < 30; row += 1) {
    raw.push({
      kind: 'line',
      pos: tablePos,
      blockPos: tablePos,
      top: y,
      bottom: y + rowHeight,
      startsBlock: row === 0,
      tableInternal: true,
      tableRowIndex: row,
      spacerAtBlock: row === 0 ? true : undefined,
      tableStartsPastPageContent: row === 0 ? true : undefined,
    });
    y += rowHeight;
  }
  raw[raw.length - 1].bottom += tableMargin;
  raw.push({
    kind: 'line',
    pos,
    blockPos: pos,
    top: y + 8,
    bottom: y + 28,
    startsBlock: true,
  });
  assert.ok(stackBeforeTable < pageContentBottom - 1);
  assert.ok(raw.find((item) => item.tableRowIndex === 0)?.top ?? 0 < pageContentBottom);
  return { raw, contentTop, tablePos, stackBeforeTable };
}

test('measured DOM-like bands for a split table stay on two pages', async () => {
  const { paginateFlow, textAreaHeight, substantiveUnitsOnPages } = await loadRenderer(paginateUrl);
  const { flowUnitsFromRaw } = await loadRenderer(pluginUrl);
  const box = pageBox();
  const pageContentBottom = 96 + textAreaHeight(box);
  for (const paraCount of [12, 16]) {
    const { raw, contentTop, stackBeforeTable } = rawBandsFromSplitTableLayout(paraCount, textAreaHeight(box));
    const { units } = flowUnitsFromRaw(null, raw, contentTop, pageContentBottom);
    const layout = paginateFlow(units, box);
    const onThird = substantiveUnitsOnPages(units, layout.unitPage).get(2) ?? [];
    assert.equal(
      onThird.length,
      0,
      `paraCount=${paraCount} stale past-content must not leave substantive units on page index 2: ${JSON.stringify(onThird.map(({ index, unit }) => ({
        index,
        height: unit.height,
        row: unit.tableRowIndex,
        blockPos: unit.blockPos,
      })))}`,
    );
    assert.equal(layout.pageCount, 2, `paraCount=${paraCount}`);
    assert.equal(layout.unitPage.at(-1), 1);
    assert.ok(stackBeforeTable < pageContentBottom);
  }
});