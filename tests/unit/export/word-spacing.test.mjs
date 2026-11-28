import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { FRAC_AB_PLUS_C_MATHML } from '../../../scripts/fixtures/word-export-sample.mjs';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';

const fixtureRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function assertLineSpacingRules(xml, label) {
  const tags = xml.match(/<w:spacing\b[^/]*\/>/g) ?? [];
  for (const tag of tags) {
    if (tag.includes('w:line=')) {
      assert.match(tag, /w:lineRule="auto"/, `${label}: ${tag}`);
    }
  }
}

function assertFloatedParagraphsHaveNoLine(xml) {
  const paragraphs = xml.split(/<w:p\b/).slice(1);
  for (const chunk of paragraphs) {
    const hasDrawing = chunk.includes('<w:drawing');
    const hasMath = chunk.includes('<m:oMath');
    if (!hasDrawing && !hasMath) {
      continue;
    }
    const spacing = chunk.match(/<w:spacing\b[^/]*\/>/)?.[0];
    if (spacing !== undefined) {
      assert.doesNotMatch(spacing, /w:line=/, `floated paragraph spacing must omit line: ${spacing}`);
    }
  }
}

test('every w:spacing with w:line sets w:lineRule auto and floated blocks omit line', async () => {
  const figure = await readFile(path.join(fixtureRoot, 'scripts/fixtures/word-export-sample/figure.png'));
  const document = minimalDocument([
    { type: 'heading', id: blockId(1), level: 1, content: [textRun('Title')] },
    { type: 'heading', id: blockId(2), level: 2, content: [textRun('Section')] },
    paragraph(3, [textRun('Body paragraph text.')]),
    {
      type: 'image',
      id: blockId(4),
      sha256: 'img',
      alt: 'Sample',
      width: 2,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
    },
    { type: 'formula', id: blockId(5), latex: String.raw`\frac{a+b}{c}` },
  ]);
  const { bytes } = await exportWordDocument(document, {
    mathml: [FRAC_AB_PLUS_C_MATHML],
    formulaPngs: [],
    firstFramePngs: [],
    imagePngs: [figure.toString('base64')],
  });
  const zip = await JSZip.loadAsync(bytes);
  const documentXml = await zip.file('word/document.xml').async('string');
  const stylesXml = await zip.file('word/styles.xml').async('string');
  assertLineSpacingRules(documentXml, 'document.xml');
  assertLineSpacingRules(stylesXml, 'styles.xml');
  assertFloatedParagraphsHaveNoLine(documentXml);
});