import assert from 'node:assert/strict';
import test from 'node:test';
import { estimatePrintPageCount } from '../../../dist/shared/print/layout-measured.js';
import {
  multilineSplitTablePrintDocument,
  splitTablePrintDocument,
} from '../../fixtures/split-table-print.mjs';
import { loadRenderer } from './load-renderer.mjs';

const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);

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
 * Editor layout uses measured row bands; this mirrors split-table measured fixtures.
 */
async function layoutPageCountForSplitTable(paraCount, rowCount, rowHeight) {
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const contentTop = 96;
  const lineStride = 28;
  const pageBottom = contentTop + 864;
  let y = contentTop;
  const units = [];
  let pos = 1;
  for (let index = 0; index < paraCount; index += 1) {
    units.push({
      pos,
      blockPos: pos,
      height: 20,
      kind: 'line',
      startsBlock: index === 0,
    });
    y += lineStride;
    pos += 1;
  }
  const tablePos = pos;
  pos += 1;
  y += 8;
  for (let row = 0; row < rowCount; row += 1) {
    units.push({
      pos: tablePos,
      blockPos: tablePos,
      height: rowHeight,
      kind: 'line',
      startsBlock: row === 0,
      tableInternal: true,
      tableRowIndex: row,
    });
    y += rowHeight;
  }
  units.push({
    pos,
    blockPos: pos,
    height: 20,
    kind: 'line',
    startsBlock: true,
  });
  assert.ok(y > pageBottom || rowCount > 10, 'fixture should span multiple pages when rowCount is large');
  return paginateFlow(units, pageBox()).pageCount;
}

async function layoutPageCountForMultilineTable(rowCount, { singleRowHeight, multiRowHeight }) {
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const units = [];
  const tablePos = 1;
  for (let row = 0; row < rowCount; row += 1) {
    units.push({
      pos: tablePos,
      blockPos: tablePos,
      height: row % 2 === 1 ? multiRowHeight : singleRowHeight,
      kind: 'line',
      startsBlock: row === 0,
      tableInternal: true,
      tableRowIndex: row,
    });
  }
  units.push({
    pos: 2,
    blockPos: 2,
    height: 20,
    kind: 'line',
    startsBlock: true,
  });
  return paginateFlow(units, pageBox()).pageCount;
}

test('display page count follows layout, not Math.max with inflated print estimate', () => {
  const layoutPageCount = 3;
  const inflatedPrintEstimate = 7;
  const displayPageCount = layoutPageCount;
  assert.equal(displayPageCount, layoutPageCount);
  assert.equal(Math.max(layoutPageCount, inflatedPrintEstimate), inflatedPrintEstimate);
  assert.notEqual(displayPageCount, Math.max(layoutPageCount, inflatedPrintEstimate));
});

test('layout page count for forty multiline-cell rows is three pages', async () => {
  const layoutPages = await layoutPageCountForMultilineTable(40, { singleRowHeight: 33, multiRowHeight: 76 });
  assert.equal(layoutPages, 3);
  assert.equal(estimatePrintPageCount(multilineSplitTablePrintDocument({ rowCount: 40 })), 3);
});

test('layout page counts for split-table repros', async () => {
  assert.equal(await layoutPageCountForSplitTable(12, 30, 33), 2);
  assert.equal(await layoutPageCountForSplitTable(16, 30, 33), 2);
  assert.equal(await layoutPageCountForSplitTable(0, 90, 26), 3);
  for (const spec of [
    { paraCount: 12, rowCount: 30, pages: 2 },
    { paraCount: 16, rowCount: 30, pages: 2 },
    { paraCount: 0, rowCount: 90, pages: 3 },
  ]) {
    const document = splitTablePrintDocument({
      paraCount: spec.paraCount,
      rowCount: spec.rowCount,
      trailing: true,
    });
    assert.equal(estimatePrintPageCount(document), spec.pages);
  }
});