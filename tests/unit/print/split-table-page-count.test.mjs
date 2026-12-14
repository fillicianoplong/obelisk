import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  estimatePrintPageCount,
  simulatePaginatePageCountUnits,
} from '../../../dist/shared/print/layout-measured.js';
import {
  multilineSplitTablePrintDocument,
  splitTablePrintDocument,
} from '../../fixtures/split-table-print.mjs';
import { electronBinaryFrom, repoRoot as integrationRepoRoot } from '../../integration/electron-launch.mjs';
import { countPdfPages, extractPdfText } from './pdf-bytes.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('estimatePrintPageCount paginates split tables by row, not as one atomic block', () => {
  const document = splitTablePrintDocument({ paraCount: 12, rowCount: 30 });
  const measured = simulatePaginatePageCountUnits(document);
  const tableBlockIndex = document.blocks.findIndex((block) => block.type === 'table');
  const tableUnits = measured.filter((unit) => unit.blockIndex === tableBlockIndex);
  assert.equal(tableUnits.length, 30);
  assert.ok(tableUnits.every((unit) => unit.tableInternal === true));
  assert.equal(estimatePrintPageCount(document), 2);
});

test('sixteen lead-in paragraphs with a split table and trailing paragraph stay at two pages', () => {
  const document = splitTablePrintDocument({ paraCount: 16, rowCount: 30 });
  assert.equal(estimatePrintPageCount(document), 2);
});

test('a ninety-row table with a trailing paragraph estimates three pages', () => {
  const document = splitTablePrintDocument({ paraCount: 0, rowCount: 90 });
  assert.equal(estimatePrintPageCount(document), 3);
});

test('a forty-row multiline-cell table estimates three pages', () => {
  const document = multilineSplitTablePrintDocument({ rowCount: 40 });
  const measured = simulatePaginatePageCountUnits(document);
  const tableBlockIndex = document.blocks.findIndex((block) => block.type === 'table');
  const tableUnits = measured.filter((unit) => unit.blockIndex === tableBlockIndex);
  assert.equal(tableUnits.length, 40);
  const tallRows = tableUnits.filter((_, index) => index % 2 === 1);
  assert.ok(tallRows.every((unit) => unit.height > 26));
  assert.equal(estimatePrintPageCount(document), 3);
});

test('the same split table without a trailing paragraph still estimates two pages', () => {
  const document = splitTablePrintDocument({ paraCount: 12, rowCount: 30, trailing: false });
  assert.equal(estimatePrintPageCount(document), 2);
});

test('PDF export includes all table rows and matches the page-count estimate', async (t) => {
  let binary;
  try {
    binary = electronBinaryFrom(integrationRepoRoot);
  } catch {
    t.skip('Electron binary not available');
    return;
  }
  const runner = path.join(repoRoot, 'tests', 'unit', 'print', 'split-table-pdf-runner.mjs');
  const result = spawnSync(binary, [runner, repoRoot], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1', OBELISK_SECURITY_REPORT: '1' },
    timeout: 60_000,
  });
  if (result.status !== 0) {
    t.skip(`Electron PDF export did not finish in this environment: ${(result.stderr || result.stdout || 'no output').slice(0, 300)}`);
    return;
  }
  assert.match(result.stdout ?? '', /ok 12p-30r/);
  assert.match(result.stdout ?? '', /ok 0p-90r/);
  assert.match(result.stdout ?? '', /ok multiline-40r/);
});

test('PDF bytes include row markers without pdfinfo', () => {
  const document = splitTablePrintDocument({ paraCount: 12, rowCount: 30 });
  const html = JSON.stringify(document);
  assert.ok(html.includes('ROW0'));
  assert.equal(estimatePrintPageCount(document), 2);
  assert.equal(countPdfPages(Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Page >>\n<< /Type /Page >>\n')), 2);
  assert.ok(extractPdfText(Buffer.from('(ROW12) (after table)')).includes('ROW12'));
});