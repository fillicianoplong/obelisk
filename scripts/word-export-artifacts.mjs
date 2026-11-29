import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blockId, minimalDocument, paragraph, textRun } from './make-hostile-fixtures/documents.mjs';
import { FRAC_AB_PLUS_C_MATHML } from './fixtures/word-export-sample.mjs';
import { EQUATION_REFERENCE_MATHML } from './fixtures/word-equation-mathml.mjs';
import { exportDocument } from '../dist/main/export/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = process.env.OBELISK_WORD_ARTIFACTS ?? '/opt/cursor/artifacts';
const sampleDir = path.join(root, 'scripts', 'fixtures', 'word-export-sample');

async function ensureSamplePngs() {
  await mkdir(sampleDir, { recursive: true });
  const figurePath = path.join(sampleDir, 'figure.png');
  const formulaPath = path.join(sampleDir, 'formula-fallback.png');
  try {
    await readFile(figurePath);
  } catch {
    execFileSync('convert', [
      '-size', '480x320',
      'gradient:#2a4a6f-#8ab4d4',
      '-spread', '6',
      '-blur', '0x2',
      '-fill', 'white',
      '-stroke', 'black',
      '-strokewidth', '2',
      '-draw', 'rectangle 80,60 400,260',
      '-fill', '#ffd966',
      '-draw', 'circle 240,160 90,90',
      '-fill', '#3d6b4f',
      '-draw', 'rectangle 120,200 360,280',
      figurePath,
    ]);
  }
  try {
    await readFile(formulaPath);
  } catch {
    execFileSync('convert', [
      '-size', '384x144',
      'xc:white',
      '-font', 'Liberation-Serif',
      '-pointsize', '72',
      '-fill', 'black',
      '-gravity', 'center',
      '-annotate', '0',
      '(a+b)/c',
      formulaPath,
    ]);
  }
  return { figurePath, formulaPath };
}

const { figurePath, formulaPath } = await ensureSamplePngs();
const figure = await readFile(figurePath);
const formulaFallback = await readFile(formulaPath);

const document = minimalDocument([
  { type: 'heading', id: blockId(1), level: 1, content: [textRun('Chemistry Lab Report')] },
  { type: 'heading', id: blockId(2), level: 2, content: [textRun('Observations')] },
  paragraph(3, [textRun('Students exported this sample from Obelisk for Word hand-in.')]),
  {
    type: 'list',
    id: blockId(4),
    style: 'bulleted',
    items: [
      { level: 0, content: [textRun('Measured pH in triplicate')] },
      { level: 0, content: [textRun('Logged temperature each run')] },
    ],
  },
  {
    type: 'list',
    id: blockId(5),
    style: 'checklist',
    items: [
      { level: 0, checked: false, content: [textRun('Calibrate the meter')] },
      { level: 0, checked: true, content: [textRun('Record the control sample')] },
    ],
  },
  {
    type: 'table',
    id: blockId(6),
    headerRow: true,
    columnWidths: [1.5, 1],
    rows: [
      { cells: [{ kind: 'text', content: [textRun('Sample')] }, { kind: 'text', content: [textRun('pH')] }] },
      { cells: [{ kind: 'text', content: [textRun('Run A')] }, { kind: 'text', content: [textRun('7.1')] }] },
    ],
  },
  {
    type: 'image',
    id: blockId(7),
    sha256: '00000000000000000000000000000000000000000000000000000000000000ab',
    width: 2.5,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: 'Lab bench photograph for the report.',
  },
  { type: 'formula', id: blockId(8), latex: String.raw`\frac{a+b}{c}` },
]);

const assets = {
  mathml: [FRAC_AB_PLUS_C_MATHML],
  formulaPngs: [formulaFallback.toString('base64')],
  firstFramePngs: [],
  imagePngs: [figure.toString('base64')],
};

const result = await exportDocument('docx', document, assets, { filePath: '/tmp/sample.docx' });
await mkdir(artifacts, { recursive: true });
await writeFile(path.join(artifacts, 'obelisk-sample-report.docx'), result.bytes);
console.log('docx bytes', result.bytes.byteLength, 'formulasAsImages', result.formulasAsImages);

const equationBlocks = Object.entries(EQUATION_REFERENCE_MATHML).map(([id], index) => ({
  type: 'formula',
  id: blockId(100 + index),
  latex: `sample-${id}`,
}));
const equationMathml = Object.values(EQUATION_REFERENCE_MATHML);
const equationDoc = minimalDocument([
  { type: 'heading', id: blockId(200), level: 1, content: [textRun('Equation reference (OBL-85)')] },
  ...equationBlocks,
]);
const equationAssets = {
  mathml: equationMathml,
  formulaPngs: equationMathml.map(() => formulaFallback.toString('base64')),
  firstFramePngs: [],
  imagePngs: [],
};
const equationResult = await exportDocument('docx', equationDoc, equationAssets, {
  filePath: '/tmp/equations-reference.docx',
});
await writeFile(path.join(artifacts, 'obelisk-equations-reference.docx'), equationResult.bytes);
console.log('equation reference bytes', equationResult.bytes.byteLength, 'formulasAsImages', equationResult.formulasAsImages);