import assert from 'node:assert/strict';
import JSZip from 'jszip';
import test from 'node:test';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

const GIF = Buffer.from('R0lGODlhAQABAIAAAP///////yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');

test('OBL-66 Word export embeds animated GIF bytes in the docx package', async () => {
  const gifB64 = GIF.toString('base64');
  const document = minimalDocument([
    paragraph(3, [textRun('Animated')]),
    {
      type: 'image',
      id: blockId(4),
      sha256: 'a'.repeat(64),
      width: 1.5,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Spinner',
    },
  ]);
  const assets = {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [gifB64],
    images: [gifB64],
  };
  const { bytes } = await exportWordDocument(document, assets);
  const zip = await JSZip.loadAsync(bytes);
  const gifMedia = Object.keys(zip.files).filter((name) => name.startsWith('word/media/') && name.endsWith('.gif'));
  assert.equal(gifMedia.length, 1);
  const embedded = await zip.file(gifMedia[0])?.async('nodebuffer');
  assert.equal(Buffer.compare(embedded ?? Buffer.alloc(0), GIF), 0);
});