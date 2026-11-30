import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { DEFAULT_DIAGRAM_SOURCE } from '../../../dist/shared/diagram/default-source.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../dist/shared/drawing/pad-size.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvbycTT0AAAAAElFTkSuQmCC',
  'base64',
);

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