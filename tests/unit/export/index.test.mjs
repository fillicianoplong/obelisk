import assert from 'node:assert/strict';
import test from 'node:test';
import { exportDocument } from '../../../dist/main/export/index.js';

test('exportDocument is the architecture export(format, document, assets, target) entry point', async () => {
  const document = {
    view: 'pageless',
    page: {},
    header: {},
    footer: {},
    blocks: [],
  };
  const assets = { mathml: [], formulaPngs: [], firstFramePngs: [], imagePngs: [] };
  const markdown = await exportDocument('markdown', document, assets, { filePath: '/tmp/out.md' });
  assert.equal(typeof markdown.bytes, 'object');
  assert.equal(markdown.bytes.byteLength > 0, true);
  assert.equal(markdown.formulasAsImages, false);

  const docx = await exportDocument('docx', document, assets, { filePath: '/tmp/out.docx' });
  assert.equal(docx.bytes.byteLength > 1000, true);
  assert.equal(docx.bytes[0], 0x50);
  assert.equal(docx.bytes[1], 0x4b);
});