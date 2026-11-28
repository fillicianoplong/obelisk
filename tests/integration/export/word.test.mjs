import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { FRAC_AB_PLUS_C_MATHML } from '../../../scripts/fixtures/word-export-sample.mjs';
import { exportDocument } from '../../../dist/main/export/index.js';
import { readPngSize } from '../../../dist/main/codec/images/png.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvbycTT0AAAAAElFTkSuQmCC',
  'base64',
);

function reportDocument() {
  return minimalDocument([
    { type: 'heading', id: blockId(10), level: 1, content: [textRun('Lab Report')] },
    { type: 'heading', id: blockId(11), level: 2, content: [textRun('Summary')] },
    paragraph(12, [textRun('This sample exercises Word export for OBL-68.')]),
    {
      type: 'list',
      id: blockId(13),
      style: 'bulleted',
      items: [{ level: 0, content: [textRun('First finding')] }, { level: 0, content: [textRun('Second finding')] }],
    },
    {
      type: 'table',
      id: blockId(14),
      headerRow: true,
      columnWidths: [1, 1],
      rows: [
        { cells: [{ kind: 'text', content: [textRun('Metric')] }, { kind: 'text', content: [textRun('Score')] }] },
        { cells: [{ kind: 'text', content: [textRun('Accuracy')] }, { kind: 'text', content: [textRun('98%')] }] },
      ],
    },
    {
      type: 'image',
      id: blockId(16),
      sha256: 'abc',
      alt: 'After the table.',
      width: 1.5,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
    },
    {
      type: 'formula',
      id: blockId(15),
      latex: String.raw`\frac{a+b}{c}`,
    },
  ]);
}

function headingParagraphs(xml) {
  const titles = [];
  const re = /<w:p[^>]*>[\s\S]*?<w:val="(Title|Heading1)"[\s\S]*?<\/w:p>/g;
  let match = re.exec(xml);
  while (match !== null) {
    titles.push(match[0]);
    match = re.exec(xml);
  }
  return titles;
}

test('Word integration export sets Letter page size and export polish', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-word-export-'));
  const target = path.join(directory, 'report.docx');
  const assets = {
    mathml: [FRAC_AB_PLUS_C_MATHML],
    formulaPngs: [PNG.toString('base64')],
    firstFramePngs: [],
    imagePngs: [PNG.toString('base64')],
  };
  try {
    const result = await exportDocument('docx', reportDocument(), assets, { filePath: target });
    assert.ok(result.bytes.byteLength > 1000);
    assert.equal(result.formulasAsImages, false);
    await writeFile(target, result.bytes);

    const zip = await JSZip.loadAsync(await readFile(target));
    const documentXml = await zip.file('word/document.xml')?.async('string');
    assert.ok(typeof documentXml === 'string');
    assert.match(documentXml, /w:w="12240"/);
    assert.match(documentXml, /w:h="15840"/);
    assert.match(documentXml, /w:top="1440"/);
    assert.match(documentXml, /w:left="1440"/);
    assert.match(documentXml, /w:val="Title"/);
    assert.match(documentXml, /w:val="Heading1"/);
    assert.match(documentXml, /w:fill="EEF1F5"/);
    assert.match(documentXml, /m:oMath/);

    for (const block of headingParagraphs(documentXml)) {
      assert.match(block, /<w:b\b/);
      assert.doesNotMatch(block, /<w:b w:val="false"/);
    }

    const tableIndex = documentXml.indexOf('<w:tbl');
    assert.ok(tableIndex >= 0);
    const afterTable = documentXml.slice(tableIndex);
    assert.match(afterTable, /<w:spacing[^/]*w:after="160"/);

    const imageIndex = documentXml.indexOf('<w:drawing');
    assert.ok(imageIndex >= 0);
    const imageParagraph = documentXml.slice(Math.max(0, imageIndex - 400), imageIndex + 200);
    assert.match(imageParagraph, /w:after="160"/);

    const mediaFiles = Object.keys(zip.files).filter((name) => name.startsWith('word/media/') && name.endsWith('.png'));
    assert.equal(mediaFiles.length, 1, 'image block only when formula is OMML');
    const imageBytes = await zip.file(mediaFiles[0])?.async('nodebuffer');
    const header = readPngSize(imageBytes);
    assert.equal(header.ok, true);
    assert.ok(header.size.height >= 8);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});