import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPrintHtmlDocument } from '../../../dist/shared/print/html-document.js';
import { bodyRunsHtml } from '../../../dist/shared/print/inline-html.js';
import { multilineSplitTablePrintDocument } from '../../fixtures/split-table-print.mjs';
import { demoExportAssets } from '../../fixtures/print-demo.mjs';

test('bodyRunsHtml turns hard breaks in text runs into br elements', () => {
  const html = bodyRunsHtml([{ type: 'text', text: 'R1L0\nR1L1\nR1L2' }]);
  assert.match(html, /<br \/>/);
  assert.ok(html.includes('R1L0'));
  assert.ok(html.includes('R1L1'));
  assert.ok(!html.includes('R1L0R1L1'));
});

test('multiline table cells wrap content in print-cell-body', () => {
  const document = multilineSplitTablePrintDocument({ rowCount: 4, trailing: false });
  const built = buildPrintHtmlDocument(document, demoExportAssets());
  assert.match(built.html, /print-cell-body/);
  assert.match(built.html, /R1L0<br \/>R1L1/);
});