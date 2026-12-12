import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readPngSize } from '../../../dist/main/codec/images/png.js';
import { formulaPixels } from '../../../dist/main/export/word/png-layout.js';
import { FRAC_AB_PLUS_C_MATHML } from '../../../scripts/fixtures/word-export-sample.mjs';
import { createWordExportContext } from '../../../dist/main/export/word/context.js';
import { mapImageBlock } from '../../../dist/main/export/word/blocks/image.js';
import { WORD_BLOCK_MAPPERS } from '../../../dist/main/export/word/mapping.js';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvbycTT0AAAAAElFTkSuQmCC',
  'base64',
);

const emptyAssets = { mathml: [], formulaPngs: [], firstFramePngs: [], images: [] };

function context(assets = emptyAssets, extras = {}) {
  const document = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: {},
    footer: {},
    blocks: [],
  };
  return createWordExportContext(document, assets, extras);
}

test('WORD_BLOCK_MAPPERS lists every export-reference block type', () => {
  const expected = [
    'paragraph', 'heading', 'list', 'quote', 'code', 'divider', 'pageBreak', 'table',
    'image', 'formula', 'columns', 'drawing', 'signature', 'diagram', 'canvas',
  ];
  assert.deepEqual(expected.sort(), Object.keys(WORD_BLOCK_MAPPERS).sort());
});

test('image block mapping writes alt text into document.xml (FR-52)', async () => {
  const document = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'image',
      id: 'img',
      sha256: 'abc',
      alt: 'Red square, the alt text sample.',
      width: 1,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
    }],
  };
  const { bytes } = await exportWordDocument(document, emptyAssets, { resolveImage: () => PNG });
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /descr="Red square, the alt text sample\."/);
  assert.equal(mapImageBlock({
    type: 'image',
    sha256: 'x',
    alt: 'probe',
    width: 1,
  }, context(emptyAssets, { resolveImage: () => PNG })).length, 1);
});

test('formula block mapping emits OMML when MathML is present (FR-57)', async () => {
  const { bytes } = await exportWordDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'formula', id: 'f1', latex: String.raw`\frac{a+b}{c}` }],
  }, { mathml: [FRAC_AB_PLUS_C_MATHML], formulaPngs: [PNG.toString('base64')], firstFramePngs: [], images: [] });
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /m:oMath/);
  assert.doesNotMatch(xml, /<w:drawing[\s\S]*equation/);
});

test('OBL-68 formula block mapping embeds a PNG when conversion is off (FR-56, AC-11)', async () => {
  const { bytes } = await exportWordDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'formula', id: 'f1', latex: 'x' }],
  }, { mathml: [], formulaPngs: [PNG.toString('base64')], firstFramePngs: [], images: [] }, { convertEquations: false });
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /<w:drawing/);
  assert.equal(xml.includes('<m:oMath'), false);
});

test('formula PNG fallback keeps raster height at least twice the layout height', async () => {
  const fallbackPath = path.join(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
    'scripts/fixtures/word-export-sample/formula-fallback.png',
  );
  const hiRes = await readFile(fallbackPath);
  const { bytes } = await exportWordDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'formula', id: 'f1', latex: 'x' }],
  }, { mathml: [], formulaPngs: [hiRes.toString('base64')], firstFramePngs: [], images: [] }, { convertEquations: false });
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  const extent = xml.match(/wp:extent[^/]*cy="(\d+)"/);
  const raster = readPngSize(hiRes);
  const layout = formulaPixels(hiRes, true);
  assert.ok(extent, 'missing image extent');
  const displayPx = Math.round(Number(extent[1]) / 9525);
  assert.ok(raster.ok);
  assert.ok(raster.size.height >= displayPx * 2, `${raster.size.height} >= 2 * ${displayPx}`);
  assert.ok(raster.size.height >= layout.height * 2);
});

test('table borders use the app grid on the table and each cell', async () => {
  const { bytes } = await exportWordDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'table',
      id: 't',
      headerRow: false,
      columnWidths: [1, 1],
      rows: [{
        cells: [
          { kind: 'text', content: [{ type: 'text', text: 'A' }] },
          { kind: 'text', content: [{ type: 'text', text: 'B' }] },
        ],
      }],
    }],
  }, emptyAssets);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  const table = xml.slice(xml.indexOf('<w:tbl'), xml.indexOf('</w:tbl>') + 8);
  assert.match(table, /w:color="9AA4B2"/);
  assert.match(table, /w:sz="6"/);
  assert.match(table, /<w:tcBorders>/);
  assert.doesNotMatch(table, /w:color="000000"/);
  assert.doesNotMatch(table, /w:color="auto"/);
});

test('hostile paragraph text survives in the .docx as literal characters (H-26)', async () => {
  const hostile = `a<b>&c]]>${String.fromCharCode(0, 0xd800)}`;
  const { bytes } = await exportWordDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'paragraph',
      id: 'p',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [{ type: 'text', text: hostile }],
    }],
  }, emptyAssets);
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-word-hostile-'));
  try {
    const target = path.join(directory, 'hostile.docx');
    await writeFile(target, bytes);
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('word/document.xml').async('string');
    assert.match(xml, /&lt;/);
    assert.match(xml, /&amp;/);
    assert.match(xml, /\]\]&gt;/);
    assert.equal(xml.includes('\u0000'), false);
    assert.match(xml, /\uFFFD/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('heading indent is written into Word export', async () => {
  const document = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'heading',
      id: 'hd',
      level: 1,
      indents: { left: 0.5, first: 0, hanging: 0 },
      content: [{ type: 'text', text: 'Title' }],
    }],
  };
  const { bytes } = await exportWordDocument(document, emptyAssets);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /w:ind[^>]*w:(?:left|start)="720"/);
  assert.match(xml, />Title</);
});

test('code block mapping keeps line breaks inside one shaded paragraph', async () => {
  const document = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'code', id: 'code', text: 'alpha\nbeta', language: 'plain' }],
  };
  const { bytes } = await exportWordDocument(document, emptyAssets);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  assert.equal(typeof xml, 'string');
  assert.match(xml, /<w:br[^/]*\/>|<w:br\/>/);
  assert.match(xml, />alpha</);
  assert.match(xml, />beta</);
});
