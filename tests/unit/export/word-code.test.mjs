import assert from 'node:assert/strict';
import JSZip from 'jszip';
import test from 'node:test';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { blockId, minimalDocument } from '../../../scripts/make-hostile-fixtures/documents.mjs';

test('OBL-334 Word export keeps indented coloured code lines', async () => {
  const document = minimalDocument([
    {
      type: 'code',
      id: blockId(3),
      language: 'javascript',
      text: '  const x = 1;\n',
    },
  ]);
  const { bytes } = await exportWordDocument(document, {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [],
    images: [],
  });
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string') ?? '';
  assert.match(xml, /8F1FB0/);
  assert.match(xml, /xml:space="preserve"> {2}<\/w:t>/);
  assert.match(xml, /const<\/w:t>/);
});