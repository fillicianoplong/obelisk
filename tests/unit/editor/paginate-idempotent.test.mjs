import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);
const measureUrl = new URL('../../../src/renderer/editor/layout/paginate-measure.ts', import.meta.url);
const { parseHTML } = await import('linkedom');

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

test('paginateFlow is unchanged when run twice on the same units', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const units = [
    { pos: 1, blockPos: 0, height: limit - 40, kind: 'line', startsBlock: true },
    { pos: 10, blockPos: 8, height: 24, kind: 'line', startsBlock: true, tableInternal: true, tableRowIndex: 0 },
    { pos: 10, blockPos: 8, height: 24, kind: 'line', startsBlock: false, tableInternal: true, tableRowIndex: 1 },
    { pos: 20, blockPos: 16, height: 24, kind: 'line', startsBlock: true },
  ];
  const first = paginateFlow(units, page);
  const second = paginateFlow(units, page);
  assert.deepEqual(second, first);
});

test('the past-margin table repro paginates identically across two flow passes', async () => {
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const page = box();
  const rowHeight = 24;
  const units = [];
  let pos = 1;
  for (let index = 0; index < 24; index += 1) {
    units.push({ pos, blockPos: pos, height: 28, kind: 'line', startsBlock: index === 0 });
    pos += 1;
  }
  units.push({ pos, blockPos: pos, height: 24, kind: 'line', startsBlock: false });
  const tablePos = pos + 1;
  for (let row = 0; row < 4; row += 1) {
    units.push({
      pos: tablePos,
      blockPos: tablePos,
      height: rowHeight,
      kind: 'line',
      startsBlock: row === 0,
      tableInternal: true,
      tableRowIndex: row,
      spacerAtBlock: row === 0 ? true : undefined,
      tableStartsPastPageContent: row === 0 ? true : undefined,
      blockFitsOnePage: row === 0 ? true : undefined,
      blockHeight: row === 0 ? rowHeight * 4 : undefined,
    });
  }
  const first = paginateFlow(units, page);
  const second = paginateFlow(units, page);
  assert.deepEqual(second, first);
  assert.equal(first.pageCount, 2);
  assert.equal(first.spacers.length, 1);
  assert.equal(first.spacers[0].pos, tablePos);
});

test('measureTableRows skips in-table page spacer rows', async () => {
  const { measureTableRows } = await loadRenderer(measureUrl);
  const { document } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const block = document.createElement('div');
  const table = document.createElement('table');
  table.className = 'obelisk-table';
  const body = document.createElement('tbody');
  const data = document.createElement('tr');
  const dataCell = document.createElement('td');
  dataCell.textContent = 'A';
  data.append(dataCell);
  const spacer = document.createElement('tr');
  spacer.className = 'table-page-spacer-row';
  const spacerCell = document.createElement('td');
  spacerCell.style.height = '1041px';
  spacer.append(spacerCell);
  const data2 = document.createElement('tr');
  const data2Cell = document.createElement('td');
  data2Cell.textContent = 'B';
  data2.append(data2Cell);
  body.append(data, spacer, data2);
  table.append(body);
  block.append(table);
  document.body.append(block);
  data.getBoundingClientRect = () => ({
    left: 0, top: 100, width: 100, height: 24, right: 100, bottom: 124,
  });
  spacer.getBoundingClientRect = () => ({
    left: 0, top: 124, width: 100, height: 1041, right: 100, bottom: 1165,
  });
  data2.getBoundingClientRect = () => ({
    left: 0, top: 1165, width: 100, height: 24, right: 100, bottom: 1189,
  });
  const rows = measureTableRows(block, 8, 960);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].tableRowIndex, 0);
  assert.equal(rows[1].tableRowIndex, 1);
});