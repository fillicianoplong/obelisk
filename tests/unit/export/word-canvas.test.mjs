import assert from 'node:assert/strict';
import JSZip from 'jszip';
import test from 'node:test';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('Word export writes one picture for a canvas scene', async () => {
  const pngB64 = PNG.toString('base64');
  const document = minimalDocument([
    paragraph(3, [textRun('Scene')]),
    {
      type: 'canvas',
      id: blockId(4),
      width: 240,
      height: 160,
      grid: { size: 8, visible: false, snap: true },
      objects: [{
        kind: 'image',
        id: blockId(5),
        x: 8,
        y: 8,
        width: 64,
        height: 64,
        sha256: 'a'.repeat(64),
        alt: 'mark',
      }],
    },
  ]);
  const assets = {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [pngB64],
    images: [pngB64],
  };
  const { bytes } = await exportWordDocument(document, assets);
  const zip = await JSZip.loadAsync(bytes);
  const pictures = Object.keys(zip.files).filter((name) => name.startsWith('word/media/') && !name.endsWith('/'));
  assert.equal(pictures.length, 1, pictures.join(','));
  const embedded = await zip.file(pictures[0])?.async('nodebuffer');
  assert.equal(Buffer.compare(embedded ?? Buffer.alloc(0), PNG), 0);
});
