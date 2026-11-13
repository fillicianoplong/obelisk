import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPrintHtmlDocument } from '../../../dist/shared/print/html-document.js';
import { blockId, minimalDocument } from '../../../scripts/make-hostile-fixtures/documents.mjs';

test('OBL-334 code blocks keep syntax colour and leading spaces in print HTML', () => {
  const document = minimalDocument([
    {
      type: 'code',
      id: blockId(3),
      language: 'javascript',
      text: '  const x = 1;\n',
    },
  ]);
  const built = buildPrintHtmlDocument(document, {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [],
    images: [],
  });
  assert.match(built.html, /color:#8F1FB0/);
  assert.match(built.html, /  <span style="color:#8F1FB0">const<\/span>/);
});