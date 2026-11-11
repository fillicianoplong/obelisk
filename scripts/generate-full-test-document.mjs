import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeObk } from '../dist/main/codec/encode/index.js';
import { measureImage } from '../dist/main/codec/images/measure.js';
import { readPngSize } from '../dist/main/codec/images/png.js';
import { buildManifestForSave } from '../dist/shared/manifest/build.js';
import { checkDocument, checkPair } from '../dist/shared/schema/check.js';
import { emptyDiagramCanvas, SHAPE_DIAGRAM_SOURCE } from '../dist/shared/diagram/shape-model.js';
import {
  blockId,
  linkRun,
  minimalDocument,
  paragraph,
  paragraphWithSpacing,
  textRun,
} from './make-hostile-fixtures/documents.mjs';
import { encodeRgbaPng } from './make-hostile-fixtures/images.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetDir = path.join(root, 'assets', 'sample-document');

async function readWriterVersion() {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  return String(pkg.version ?? '0.1.89.0');
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function signatureSamplePng() {
  const width = 360;
  const height = 100;
  const rgba = Buffer.alloc(width * height * 4, 255);
  const ink = (x, y) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const px = xi + dx;
        const py = yi + dy;
        if (px < 0 || py < 0 || px >= width || py >= height) {
          continue;
        }
        const offset = (py * width + px) * 4;
        rgba[offset] = 0x1a;
        rgba[offset + 1] = 0x27;
        rgba[offset + 2] = 0x44;
        rgba[offset + 3] = 255;
      }
    }
  };
  for (let step = 0; step <= 200; step += 1) {
    const t = step / 200;
    ink(24 + t * 300, 58 + Math.sin(t * Math.PI * 1.4) * 22 + Math.sin(t * Math.PI * 5) * 6);
  }
  return encodeRgbaPng(width, height, rgba);
}

function fullTestDocument(catHash, gifHash, signatureHash) {
  const shapeDiagram = { source: SHAPE_DIAGRAM_SOURCE, canvas: emptyDiagramCanvas() };
  return minimalDocument([
    { type: 'heading', id: blockId(10), level: 1, content: [textRun('Obelisk full manual test document')] },
    { type: 'heading', id: blockId(11), level: 2, content: [textRun('Character formatting')] },
    { type: 'heading', id: blockId(12), level: 3, content: [textRun('Inline styles and links')] },
    paragraph(13, [
      textRun('Plain '),
      textRun('bold', { bold: true }),
      textRun(' '),
      textRun('italic', { italic: true }),
      textRun(' '),
      textRun('underline', { underline: true }),
      textRun(' '),
      textRun('colored', { color: '#2563EB' }),
      textRun(' '),
      textRun('highlighted', { highlight: '#FACC15' }),
      textRun(' and '),
      linkRun('https://obelisk.app/manual-test', 'a link'),
      textRun('.'),
    ]),
    { type: 'heading', id: blockId(37), level: 2, content: [textRun('Quote')] },
    {
      type: 'quote',
      id: blockId(38),
      content: [textRun('A sample block quote for manual layout and export checks.')],
    },
    { type: 'heading', id: blockId(39), level: 3, content: [textRun('Inline equation')] },
    paragraph(40, [
      textRun('The energy relation '),
      { type: 'inlineFormula', latex: 'E = mc^2' },
      textRun(' appears inside this sentence.'),
    ]),
    { type: 'heading', id: blockId(14), level: 2, content: [textRun('Lists')] },
    {
      type: 'list',
      id: blockId(15),
      style: 'bulleted',
      items: [{ level: 0, content: [textRun('Bulleted item one')] }, { level: 0, content: [textRun('Bulleted item two')] }],
    },
    {
      type: 'list',
      id: blockId(16),
      style: 'numbered',
      items: [{ level: 0, content: [textRun('Numbered step one')] }, { level: 0, content: [textRun('Numbered step two')] }],
    },
    {
      type: 'list',
      id: blockId(17),
      style: 'checklist',
      items: [
        { level: 0, checked: true, content: [textRun('Checked task')] },
        { level: 0, checked: false, content: [textRun('Open task')] },
      ],
    },
    { type: 'heading', id: blockId(18), level: 2, content: [textRun('Line spacing')] },
    paragraphWithSpacing(19, [textRun('This paragraph uses double line spacing (2.0) for MLA-style body text checks.')], 'double'),
    { type: 'heading', id: blockId(20), level: 2, content: [textRun('Table')] },
    {
      type: 'table',
      id: blockId(21),
      headerRow: true,
      columnWidths: [2.75, 2.75],
      rows: [
        {
          cells: [
            { kind: 'text', content: [textRun('Feature', { bold: true })] },
            { kind: 'text', content: [textRun('Status', { bold: true })] },
          ],
        },
        {
          cells: [
            { kind: 'text', content: [textRun('Table editing')] },
            { kind: 'text', content: [textRun('Verify in app')] },
          ],
        },
      ],
    },
    { type: 'heading', id: blockId(22), level: 2, content: [textRun('Image, drawing, diagram, equation, code, signature')] },
    {
      type: 'image',
      id: blockId(23),
      sha256: catHash,
      width: 3.5,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Cat photo for manual export checks',
    },
    {
      type: 'image',
      id: blockId(41),
      sha256: gifHash,
      width: 2,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Animated cat GIF for manual playback checks',
    },
    {
      type: 'drawing',
      id: blockId(24),
      width: 320,
      height: 120,
      strokes: [
        {
          points: [{ x: 20, y: 90 }, { x: 120, y: 30 }, { x: 220, y: 70 }, { x: 300, y: 40 }],
          width: 3,
          color: '#111827',
        },
        {
          points: [{ x: 40, y: 100 }, { x: 280, y: 100 }],
          width: 14,
          color: '#FACC15',
          highlighter: true,
        },
      ],
    },
    {
      type: 'diagram',
      id: blockId(25),
      source: shapeDiagram.source,
      canvas: shapeDiagram.canvas,
    },
    { type: 'formula', id: blockId(26), latex: 'E = mc^2' },
    {
      type: 'code',
      id: blockId(27),
      text: "function greet(name) {\n  return `Hello, ${name}`;\n}\n",
      language: 'javascript',
    },
    {
      type: 'signature',
      id: blockId(28),
      sha256: signatureHash,
      line: true,
      width: 3,
      labels: ['Reviewer'],
      align: 'left',
      blank: false,
    },
    { type: 'heading', id: blockId(29), level: 3, content: [textRun('Date, columns, breaks')] },
    paragraph(30, [
      textRun('Meeting note on '),
      { type: 'dateChip', dateTime: '2027-06-15T09:30', format: 'windows-long' },
      textRun('.'),
    ]),
    {
      type: 'columns',
      id: blockId(31),
      columns: [
        {
          share: 0.5,
          blocks: [paragraph(32, [textRun('Left column paragraph.')])],
        },
        {
          share: 0.5,
          blocks: [paragraph(33, [textRun('Right column paragraph.')])],
        },
      ],
    },
    { type: 'divider', id: blockId(34) },
    { type: 'pageBreak', id: blockId(35) },
    paragraph(36, [textRun('Content after the page break for caret and pagination checks.')]),
  ]);
}

export async function writeFullTestObk(targetDir = assetDir) {
  const writer = await readWriterVersion();
  const catBytes = await readFile(path.join(targetDir, 'cat-photo.jpg'));
  const gifBytes = await readFile(path.join(targetDir, 'cat-animated.gif'));
  const signatureBytes = signatureSamplePng();
  const catHash = sha256(catBytes);
  const gifHash = sha256(gifBytes);
  const signatureHash = sha256(signatureBytes);
  const catMeasured = measureImage('jpeg', catBytes);
  if (!catMeasured.ok) {
    throw new Error('cat photo JPEG is invalid');
  }
  const gifMeasured = measureImage('gif', gifBytes);
  if (!gifMeasured.ok) {
    throw new Error('animated cat GIF is invalid');
  }
  if (gifMeasured.frames.length < 2) {
    throw new Error('animated cat GIF should have multiple frames');
  }
  const signatureSize = readPngSize(signatureBytes);
  if (!signatureSize.ok) {
    throw new Error('signature sample PNG is invalid');
  }
  const document = fullTestDocument(catHash, gifHash, signatureHash);
  document.view = 'pages';
  const schemaOnly = checkDocument(document);
  if (!schemaOnly.ok) {
    throw new Error(`document schema: ${JSON.stringify(schemaOnly)}`);
  }
  const assets = [
    {
      sha256: catHash,
      type: 'jpeg',
      bytes: catBytes,
      pixelWidth: catMeasured.canvasWidth,
      pixelHeight: catMeasured.canvasHeight,
      frames: 1,
    },
    {
      sha256: gifHash,
      type: 'gif',
      bytes: gifBytes,
      pixelWidth: gifMeasured.canvasWidth,
      pixelHeight: gifMeasured.canvasHeight,
      frames: gifMeasured.frames.length,
    },
    {
      sha256: signatureHash,
      type: 'png',
      bytes: signatureBytes,
      pixelWidth: signatureSize.size.width,
      pixelHeight: signatureSize.size.height,
      frames: 1,
    },
  ];
  const manifest = buildManifestForSave(document, writer, assets);
  const paired = checkPair(document, manifest);
  if (!paired.ok) {
    throw new Error(`document pair: ${JSON.stringify(paired)}`);
  }
  const encoded = await encodeObk(document, manifest, assets.map((row) => ({
    sha256: row.sha256,
    bytes: row.bytes,
  })));
  if (!encoded.ok) {
    throw new Error(encoded.message || encoded.reason);
  }
  const obkPath = path.join(targetDir, 'full-test.obk');
  await writeFile(obkPath, encoded.bytes);
  return { obkPath, catHash, signatureHash };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = await writeFullTestObk();
  console.log(result.obkPath);
}