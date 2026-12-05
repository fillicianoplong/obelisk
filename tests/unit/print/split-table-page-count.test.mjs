import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { estimatePrintPageCount, simulateMeasuredUnits } from '../../../dist/shared/print/layout-measured.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

function blankCell() {
  return { kind: 'text', content: [] };
}

function blankRow() {
  return { cells: [blankCell(), blankCell(), blankCell()] };
}

function splitTableDocument(paraCount, { trailing = true } = {}) {
  const blocks = [];
  for (let index = 0; index < paraCount; index += 1) {
    blocks.push(paragraph(`Lead paragraph ${index} for page-count check.`, blockId(10 + index)));
  }
  blocks.push({
    type: 'table',
    id: blockId(90),
    headerRow: false,
    columnWidths: [2, 2, 2],
    rows: Array.from({ length: 30 }, blankRow),
  });
  if (trailing) {
    blocks.push(paragraph('after table', blockId(99)));
  }
  return minimalDocument(blocks);
}

test('estimatePrintPageCount paginates split tables by row, not as one atomic block', () => {
  const document = splitTableDocument(12);
  const measured = simulateMeasuredUnits(document);
  const tableBlockIndex = document.blocks.findIndex((block) => block.type === 'table');
  const tableUnits = measured.filter((unit) => unit.blockIndex === tableBlockIndex);
  assert.equal(tableUnits.length, 30);
  assert.ok(tableUnits.every((unit) => unit.tableInternal === true));
  assert.equal(estimatePrintPageCount(document), 2);
});

test('sixteen lead-in paragraphs with a split table and trailing paragraph stay at two pages', () => {
  const document = splitTableDocument(16);
  assert.equal(estimatePrintPageCount(document), 2);
});

test('the same split table without a trailing paragraph still estimates two pages', () => {
  const document = splitTableDocument(12, { trailing: false });
  assert.equal(estimatePrintPageCount(document), 2);
});

test('PDF export of the split-table repro spans two pages', async (t) => {
  if (spawnSync('which', ['electron', 'pdfinfo']).status !== 0) {
    t.skip('electron or pdfinfo not available');
    return;
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const { app } = await import('electron');
  const { printToPdfBytes } = await import('../../../dist/main/print/render.js');
  const { ensurePrintWindow, printPreloadPath } = await import('../../../dist/main/print/window.js');
  const { demoExportAssets } = await import('../../fixtures/print-demo.mjs');

  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-split-table-pdf-'));
  await app.whenReady();
  const window = ensurePrintWindow(printPreloadPath(path.join(root, 'dist', 'main')));
  try {
    for (const paraCount of [12, 16]) {
      const document = splitTableDocument(paraCount);
      assert.equal(estimatePrintPageCount(document), 2);
      const bytes = await printToPdfBytes(window.webContents, document, demoExportAssets());
      const pdf = path.join(directory, `split-table-${paraCount}.pdf`);
      await writeFile(pdf, bytes);
      const info = spawnSync('pdfinfo', [pdf], { encoding: 'utf8' });
      assert.equal(info.status, 0, info.stderr || info.stdout);
      const pagesLine = info.stdout.split('\n').find((line) => line.startsWith('Pages:'));
      const pageCount = Number(pagesLine?.replace(/[^\d]/g, '') ?? '0');
      assert.equal(pageCount, 2, `pdfinfo for ${paraCount} paragraphs:\n${info.stdout}`);
    }
  } finally {
    if (!window.isDestroyed()) {
      window.destroy();
    }
    await rm(directory, { recursive: true, force: true });
    await app.quit();
  }
});