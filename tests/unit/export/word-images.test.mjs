import assert from 'node:assert/strict';
import JSZip from 'jszip';
import test from 'node:test';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { DEFAULT_DIAGRAM_SOURCE } from '../../../dist/shared/diagram/default-source.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvbycTT0AAAAAElFTkSuQmCC',
  'base64',
);

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const ALIGN_MATHML = '<math xmlns="http://www.w3.org/1998/Math/MathML"><mtable><mtr><mtd><mi>x</mi></mtd></mtr></mtable></math>';

async function mediaPngNames(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  return Object.keys(zip.files).filter((name) => name.startsWith('word/media/') && name.endsWith('.png'));
}

test('OBL-68 / OBL-243 Word export embeds PNG media for each image kind', async () => {
  const pngB64 = PNG.toString('base64');
  const gifB64 = GIF.toString('base64');
  const document = minimalDocument([
    paragraph(3, [textRun('Figure check')]),
    {
      type: 'image',
      id: blockId(4),
      sha256: 'a'.repeat(64),
      width: 1.5,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'PNG block',
    },
    {
      type: 'image',
      id: blockId(5),
      sha256: 'b'.repeat(64),
      width: 1.5,
      rotation: 90,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'GIF block',
    },
    {
      type: 'image',
      id: blockId(6),
      sha256: 'c'.repeat(64),
      width: 1.5,
      rotation: 180,
      flipHorizontal: true,
      flipVertical: false,
      alt: 'Rotated block',
    },
    { type: 'diagram', id: blockId(7), source: DEFAULT_DIAGRAM_SOURCE },
    {
      type: 'formula',
      id: blockId(8),
      latex: String.raw`\begin{align*} x &= 1 \\ y &= 2 \end{align*}`,
    },
  ]);
  const assets = {
    mathml: [ALIGN_MATHML],
    formulaPngs: [pngB64],
    firstFramePngs: [pngB64, gifB64, pngB64, pngB64],
    images: [pngB64, '', pngB64, ''],
  };
  const { bytes, formulasAsImages } = await exportWordDocument(document, assets);
  assert.equal(formulasAsImages, true);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  const drawings = (xml.match(/<w:drawing/g) ?? []).length;
  const media = await mediaPngNames(bytes);
  const allMedia = Object.keys(zip.files).filter((name) => name.startsWith('word/media/'));
  assert.ok(drawings >= 4, `expected drawing embeds, got ${drawings}; media ${allMedia.join(', ')}`);
  assert.ok(allMedia.length >= 2, `expected distinct media, got ${allMedia.length}`);
  assert.ok(allMedia.some((name) => name.endsWith('.gif')) || media.length >= 2);
  assert.doesNotMatch(xml, /<w:t[^>]*>PNG block<\/w:t>/);
  assert.doesNotMatch(xml, /<w:t[^>]*>GIF block<\/w:t>/);
  assert.match(xml, /<w:drawing/);
});

test('takeImagePng stays aligned when packaged images skip empty slots', async () => {
  const document = minimalDocument([
    {
      type: 'image',
      id: blockId(4),
      sha256: 'a'.repeat(64),
      width: 1,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Packed',
    },
    { type: 'diagram', id: blockId(5), source: DEFAULT_DIAGRAM_SOURCE },
  ]);
  const assets = {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [PNG.toString('base64'), PNG.toString('base64')],
    images: [PNG.toString('base64'), ''],
  };
  const { bytes } = await exportWordDocument(document, assets);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  const drawings = (xml.match(/<w:drawing/g) ?? []).length;
  assert.equal(drawings, 2);
});