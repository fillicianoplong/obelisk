import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BROKEN_MATHML,
  EQUATION_REFERENCE_MATHML,
  INLINE_X_SQUARED_MATHML,
} from '../../../scripts/fixtures/word-equation-mathml.mjs';
import { FRAC_AB_PLUS_C_MATHML } from '../../../scripts/fixtures/word-export-sample.mjs';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { mapFormulaBlock } from '../../../dist/main/export/word/blocks/formula.js';
import { createWordExportContext } from '../../../dist/main/export/word/context.js';
import { mathmlToOmml } from '../../../dist/main/export/word/omml/convert.js';
import { mathParagraphChild } from '../../../dist/main/export/word/omml/insert.js';
import { bodyInlineChildren } from '../../../dist/main/export/word/inline.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvbycTT0AAAAAElFTkSuQmCC',
  'base64',
);

const pagelessShell = {
  view: 'pageless',
  page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
  header: { id: 'h', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
  footer: { id: 'f', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
  blocks: [],
};

function contextWith(assets, options = {}) {
  return createWordExportContext({ ...pagelessShell, blocks: [] }, assets, options);
}

async function documentXmlFrom(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  return zip.file('word/document.xml').async('string');
}

test('mathmlToOmml emits a fraction inside Office Math', () => {
  const omml = mathmlToOmml(FRAC_AB_PLUS_C_MATHML, true);
  assert.match(omml, /m:oMath/);
  assert.match(omml, /m:f/);
  assert.match(omml, /m:oMathPara/);
  assert.ok(mathParagraphChild(omml));
});

test('mathmlToOmml covers SRS reference structures in document.xml', async () => {
  const blocks = [
    { type: 'formula', id: 'frac', latex: String.raw`\frac{a+b}{c}` },
    { type: 'formula', id: 'root', latex: String.raw`\sqrt{x^2+y^2}` },
    { type: 'formula', id: 'sum', latex: String.raw`\sum_{i=1}^{n} i^2` },
    { type: 'formula', id: 'matrix', latex: String.raw`\begin{pmatrix}1&0\\0&1\end{pmatrix}` },
    { type: 'paragraph', id: 'inline', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [{ type: 'inlineFormula', latex: 'x^2' }] },
  ];
  const mathml = [
    EQUATION_REFERENCE_MATHML.fraction,
    EQUATION_REFERENCE_MATHML.root,
    EQUATION_REFERENCE_MATHML.sum,
    EQUATION_REFERENCE_MATHML.matrix,
    INLINE_X_SQUARED_MATHML,
  ];
  const { bytes } = await exportWordDocument(
    { ...pagelessShell, blocks },
    { mathml, formulaPngs: mathml.map(() => PNG.toString('base64')), firstFramePngs: [], imagePngs: [] },
  );
  const xml = await documentXmlFrom(bytes);
  assert.match(xml, /m:f/);
  assert.match(xml, /m:rad/);
  assert.match(xml, /m:nary/);
  const sumChunk = xml.slice(xml.indexOf('∑') - 80, xml.indexOf('∑') + 400);
  assert.match(sumChunk, /<m:e>\s*<m:sSup/);
  assert.doesNotMatch(sumChunk, /<m:e\s*\/>\s*<\/m:nary>\s*<m:sSup/);
  assert.match(xml, /<m:d[\s\S]*m:begChr[\s\S]*\([\s\S]*<m:m/);
  const superscriptCount = (xml.match(/<m:sSup/g) ?? []).length;
  assert.ok(superscriptCount >= 2);
});

test('failed OMML conversion falls back to PNG without aborting export', async () => {
  const assets = {
    mathml: [BROKEN_MATHML],
    formulaPngs: [PNG.toString('base64')],
    firstFramePngs: [],
    imagePngs: [],
  };
  const document = { ...pagelessShell, blocks: [{ type: 'formula', id: 'bad', latex: String.raw`\badcmd{x}` }] };
  const { bytes, formulasAsImages } = await exportWordDocument(document, assets);
  const xml = await documentXmlFrom(bytes);
  assert.equal(formulasAsImages, true);
  assert.match(xml, /<w:drawing/);
  assert.equal(xml.includes('<m:oMath'), false);
});

test('failed conversion with no PNG keeps LaTeX text in the document', () => {
  const ctx = contextWith({ mathml: [BROKEN_MATHML], formulaPngs: [], firstFramePngs: [], imagePngs: [] });
  const paragraph = mapFormulaBlock({ type: 'formula', latex: String.raw`\oops{x}` }, ctx)[0];
  assert.ok(paragraph);
  assert.equal(ctx.formulasAsImages, false);
});

test('inline formula maps to OMML inside a paragraph', () => {
  const ctx = contextWith({
    mathml: [INLINE_X_SQUARED_MATHML],
    formulaPngs: [PNG.toString('base64')],
    firstFramePngs: [],
    imagePngs: [],
  });
  const children = bodyInlineChildren([{ type: 'inlineFormula', latex: 'x^2' }], ctx);
  assert.equal(children.length, 1);
  assert.equal(ctx.formulasAsImages, false);
});

test('full equation reference export writes a readable docx package', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-word-equations-'));
  try {
    const blocks = Object.entries(EQUATION_REFERENCE_MATHML).map(([id], index) => ({
      type: 'formula',
      id,
      latex: `ref-${index}`,
    }));
    const { bytes } = await exportWordDocument(
      { ...pagelessShell, blocks },
      {
        mathml: Object.values(EQUATION_REFERENCE_MATHML),
        formulaPngs: Object.values(EQUATION_REFERENCE_MATHML).map(() => PNG.toString('base64')),
        firstFramePngs: [],
        imagePngs: [],
      },
    );
    const target = path.join(directory, 'equations.docx');
    await writeFile(target, bytes);
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('word/document.xml').async('string');
    assert.ok(xml.includes('m:oMath'));
    const displayEquations = (xml.match(/<m:oMathPara/g) ?? []).length;
    assert.equal(displayEquations, blocks.length);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});