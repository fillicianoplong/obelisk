import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPrintHtmlDocument } from '../../../dist/shared/print/html-document.js';
import {
  MARKER,
  allBlocksExportAssets,
  buildAllBlocksPrintDocument,
} from '../../fixtures/all-blocks-print.mjs';

test('OBL-240 all-blocks print HTML includes body text across pages', () => {
  const document = buildAllBlocksPrintDocument();
  const built = buildPrintHtmlDocument(document, allBlocksExportAssets());
  assert.ok(built.pageCount > 1, `expected multiple pages, got ${built.pageCount}`);
  assert.match(built.html, new RegExp(MARKER.replace('.', '\\.')));
  assert.match(built.html, /After manual page break/);
  assert.match(built.html, /Trailing block outside columns/);
  assert.match(built.html, /print-flow-body/);
});