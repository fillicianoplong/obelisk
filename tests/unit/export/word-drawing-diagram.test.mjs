import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { readPngSize } from '../../../dist/main/codec/images/png.js';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { DEFAULT_DIAGRAM_SOURCE } from '../../../dist/shared/diagram/default-source.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../dist/shared/drawing/pad-size.js';
import { rasterizeStrokesRgba } from '../../../dist/main/export/raster-png.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvbycTT0AAAAAElFTkSuQmCC',
  'base64',
);

const coreSource = path.join(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
  'src/main/export/word/blocks/core.ts',
);

test('drawing export rasterizes by block id through rasterBytesForImageBlock', async () => {
  const source = await readFile(coreSource, 'utf8');
  const fn = source.slice(source.indexOf('function rasterPngFromAssets'));
  assert.match(fn, /rasterBytesForImageBlock\(context, block\)/);
});

test('signature export uses block-id raster bytes instead of sequential slots', async () => {
  const source = await readFile(coreSource, 'utf8');
  const start = source.indexOf('export function mapSignatureBlock');
  const end = source.indexOf('export function mapDiagramBlock', start);
  const fn = source.slice(start, end);
  assert.match(fn, /rasterBytesForImageBlock\(context, block\)/);
  assert.doesNotMatch(fn, /mapImageBlock\(/);
  assert.match(fn, /block\.line/);
  assert.match(fn, /block\.labels/);
  assert.match(fn, /new Table\(/);
});

test('stroke raster paints ink on a transparent pad', () => {
  const { width, height, rgba } = rasterizeStrokesRgba({
    width: 48,
    height: 24,
    strokes: [{ points: [{ x: 4, y: 12 }, { x: 44, y: 12 }], width: 4, color: '#112233' }],
  });
  assert.equal(width, 48);
  assert.equal(height, 24);
  const pixel = (x, y) => {
    const index = (y * width + x) * 4;
    return [rgba[index], rgba[index + 1], rgba[index + 2]];
  };
  assert.deepEqual(pixel(2, 2), [0, 0, 0]);
  const ink = pixel(24, 12);
  assert.ok(ink[0] < 40 && ink[1] < 60 && ink[2] < 80, ink.join(','));
});

test('OBL-243: Word export draws a stroke when the renderer did not send a PNG', async () => {
  const document = minimalDocument([
    {
      type: 'drawing',
      id: blockId(4),
      width: 48,
      height: 24,
      strokes: [{ points: [{ x: 4, y: 12 }, { x: 44, y: 12 }], width: 4, color: '#112233' }],
    },
  ]);
  const { bytes } = await exportWordDocument(document, {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [],
    images: [],
  }, {});
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  assert.equal(typeof xml, 'string');
  assert.match(xml, /<w:drawing/);
  assert.doesNotMatch(xml, /<w:t[^>]*>Drawing<\/w:t>/);
  const media = Object.keys(zip.files).filter((name) => name.startsWith('word/media/') && name.endsWith('.png'));
  assert.equal(media.length, 1);
  const png = await zip.file(media[0])?.async('nodebuffer');
  const header = readPngSize(png);
  assert.equal(header.ok, true);
  if (header.ok) {
    assert.equal(header.size.width, 48);
    assert.equal(header.size.height, 24);
  }
});

test('Word export embeds prepared drawing and diagram PNGs', async () => {
  const drawing = { width: DEFAULT_DRAWING_WIDTH, height: DEFAULT_DRAWING_HEIGHT, strokes: [] };
  const document = minimalDocument([
    paragraph(3, [textRun('Note')]),
    {
      type: 'drawing',
      id: blockId(4),
      ...drawing,
      strokes: [],
    },
    { type: 'diagram', id: blockId(5), source: DEFAULT_DIAGRAM_SOURCE },
  ]);
  const assets = {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [PNG.toString('base64'), PNG.toString('base64')],
    images: ['', ''],
  };
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-word-figure-'));
  try {
    const { bytes } = await exportWordDocument(document, assets, {});
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('word/document.xml')?.async('string');
    assert.ok(typeof xml === 'string');
    assert.match(xml, /<w:drawing/);
    assert.doesNotMatch(xml, /Drawing sample/);
    assert.doesNotMatch(xml, /Diagram sample/);
    const media = Object.keys(zip.files).filter((name) => name.startsWith('word/media/'));
    assert.ok(media.length >= 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});