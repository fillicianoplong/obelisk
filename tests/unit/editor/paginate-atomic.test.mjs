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

test('spacerPosForUnit keeps atomic blocks and code hosts outside inner content', async () => {
  const { spacerPosForUnit } = await loadRenderer(paginateUrl);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: false,
    atomic: true,
  }), 40);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: false,
    spacerAtBlock: true,
  }), 30);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: true,
  }), 30);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: false,
  }), 40);
});

test('an atomic image block moves to the next page before the block position', async () => {
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const page = box();
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: 800, kind: 'line', startsBlock: true },
    {
      pos: 12,
      blockPos: 10,
      height: 120,
      kind: 'line',
      startsBlock: true,
      atomic: true,
      spacerAtBlock: true,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers.length, 1);
  assert.equal(layout.spacers[0].pos, 10);
  assert.equal(layout.spacers[0].where, 'widget');
});

test('a code block that fits on one page moves whole before the block', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const used = limit - 40;
  const codeHeight = 80;
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: used, kind: 'line', startsBlock: true },
    {
      pos: 20,
      blockPos: 18,
      height: codeHeight / 2,
      kind: 'line',
      startsBlock: true,
      blockFitsOnePage: true,
      blockHeight: codeHeight,
      spacerAtBlock: true,
    },
    {
      pos: 25,
      blockPos: 18,
      height: codeHeight / 2,
      kind: 'line',
      startsBlock: false,
      blockFitsOnePage: true,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers[0].pos, 18);
});

test('long code splits across every page boundary', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const lineHeight = 20;
  const lines = Math.ceil((limit * 2.5) / lineHeight);
  const units = [];
  let pos = 20;
  for (let index = 0; index < lines; index += 1) {
    units.push({
      pos: index === 0 ? 18 : pos,
      blockPos: 18,
      height: lineHeight,
      kind: 'line',
      startsBlock: index === 0,
    });
    pos += 1;
  }
  const layout = paginateFlow(units, page);
  assert.equal(layout.pageCount, 3);
  assert.ok(layout.spacers.length >= 2, 'inserts a gap before each overflow');
  assert.ok(layout.spacers.every((spacer) => spacer.pos >= 18), 'gaps use in-code positions');
});

test('long code splits at line boundaries using the line position for the gap', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const layout = paginateFlow([
    {
      pos: 20,
      blockPos: 18,
      height: limit - 50,
      kind: 'line',
      startsBlock: true,
    },
    {
      pos: 30,
      blockPos: 18,
      height: 100,
      kind: 'line',
      startsBlock: false,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers[0].pos, 30);
});

test('a two-row table that does not fit on the remainder moves to the next page', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: limit - 60, kind: 'line', startsBlock: true },
    {
      pos: 10,
      blockPos: 8,
      height: 80,
      kind: 'line',
      startsBlock: true,
      tableInternal: true,
      tableRowIndex: 0,
    },
    {
      pos: 10,
      blockPos: 8,
      height: 80,
      kind: 'line',
      startsBlock: false,
      tableInternal: true,
      tableRowIndex: 1,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.deepEqual(layout.unitPage.slice(1, 3), [1, 1]);
});

test('a stale past-content flag does not add a page-gap when the table already flows on page two', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const rowHeight = 24;
  const tablePos = 6;
  const units = [
    { pos: 1, blockPos: 0, height: limit, kind: 'line', startsBlock: true },
    { pos: 2, blockPos: 2, height: 24, kind: 'line', startsBlock: true },
    { pos: 4, blockPos: 4, height: 24, kind: 'line', startsBlock: true },
    ...[0, 1, 2, 3].map((row) => ({
      pos: tablePos,
      blockPos: tablePos,
      height: rowHeight,
      kind: 'line',
      startsBlock: row === 0,
      tableInternal: true,
      tableRowIndex: row,
      spacerAtBlock: row === 0 ? true : undefined,
      tableStartsPastPageContent: row === 0 ? true : undefined,
    })),
  ];
  const layout = paginateFlow(units, page);
  assert.equal(layout.pageCount, 2);
  assert.ok(
    layout.spacers.every((spacer) => spacer.pos !== tablePos),
    'table block should not get a sheet-level gap on a fresh page',
  );
});

test('a table whose first row starts past the content bottom moves to the next page', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const rowHeight = 24;
  const fill = limit - 32;
  const units = [
    { pos: 1, blockPos: 0, height: fill, kind: 'line', startsBlock: true },
    { pos: 2, blockPos: 0, height: 24, kind: 'line', startsBlock: false },
    ...[0, 1, 2, 3].map((row) => ({
      pos: 10,
      blockPos: 8,
      height: rowHeight,
      kind: 'line',
      startsBlock: row === 0,
      tableInternal: true,
      tableRowIndex: row,
      spacerAtBlock: row === 0 ? true : undefined,
      tableStartsPastPageContent: row === 0 ? true : undefined,
      blockFitsOnePage: row === 0 ? true : undefined,
      blockHeight: row === 0 ? rowHeight * 4 : undefined,
    })),
  ];
  const layout = paginateFlow(units, page);
  const tablePages = layout.unitPage.slice(2, 6);
  assert.ok(tablePages.every((pageIndex) => pageIndex === 1), 'all table rows sit on page 2');
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers.length, 1);
  assert.equal(layout.spacers[0].pos, 8);
});

function unitsForSplitTableDoc(paraCount, rowCount, paraHeight, rowHeight, afterParaHeight) {
  const units = [];
  let pos = 1;
  for (let index = 0; index < paraCount; index += 1) {
    units.push({
      pos,
      blockPos: pos,
      height: paraHeight,
      kind: 'line',
      startsBlock: index === 0,
    });
    pos += 1;
  }
  const tablePos = pos;
  pos += 1;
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
  }
  units.push({
    pos,
    blockPos: pos,
    height: afterParaHeight,
    kind: 'line',
    startsBlock: true,
  });
  return units;
}

test('a long split table and a trailing paragraph do not report an empty extra page', async () => {
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const page = box();
  const layout = paginateFlow(unitsForSplitTableDoc(12, 30, 28, 28, 24), page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.unitPage.at(-1), 1, 'trailing paragraph stays on the last content page');
});

test('sixteen lead-in paragraphs with a split table still use two pages', async () => {
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const page = box();
  const layout = paginateFlow(unitsForSplitTableDoc(16, 30, 28, 28, 24), page);
  assert.equal(layout.pageCount, 2);
});

test('a stale past-content flag does not block-advance a tall split table onto a third page', async () => {
  const { paginateFlow, substantiveUnitsOnPages } = await loadRenderer(paginateUrl);
  const page = box();
  const units = unitsForSplitTableDoc(12, 30, 28, 33, 24).map((unit) => {
    if (unit.tableRowIndex === 0) {
      return {
        ...unit,
        tableStartsPastPageContent: true,
        spacerAtBlock: true,
      };
    }
    return unit;
  });
  const layout = paginateFlow(units, page);
  const byPage = substantiveUnitsOnPages(units, layout.unitPage);
  const thirdPage = byPage.get(2) ?? [];
  assert.equal(
    thirdPage.length,
    0,
  );
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.unitPage.at(-1), 1);
});

test('a multi-row table breaks between rows before the bottom margin', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const rowHeight = 40;
  const fillBeforeTable = limit - rowHeight * 2 - 20;
  const units = [
    { pos: 1, blockPos: 0, height: fillBeforeTable, kind: 'line', startsBlock: true },
    ...[0, 1, 2, 3].map((row) => ({
      pos: 10,
      blockPos: 8,
      height: rowHeight,
      kind: 'line',
      startsBlock: row === 0,
      tableInternal: true,
      tableRowIndex: row,
    })),
    { pos: 40, blockPos: 36, height: 24, kind: 'line', startsBlock: true },
  ];
  const layout = paginateFlow(units, page);
  const tablePages = layout.unitPage.slice(1, 5);
  assert.ok(tablePages.includes(0) && tablePages.includes(1), 'table spans two pages');
  assert.equal(layout.unitPage[5], tablePages[tablePages.length - 1], 'paragraph follows last table rows');
  assert.equal(layout.pageCount, 2);
});

test('paragraph spacing on pages scales with zoom in the format sheet', async () => {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const css = await readFile(path.join(root, 'src/renderer/editor/format/csp-format.css'), 'utf8');
  assert.match(
    css,
    /\.page-sheet :is\(p, li\[data-list-item\][\s\S]*\[data-effective-space-after="12"\][\s\S]*var\(--page-zoom/,
  );
});