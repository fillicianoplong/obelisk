import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeObk } from '../dist/main/codec/encode/index.js';
import { measureImage } from '../dist/main/codec/images/measure.js';
import { readPngSize } from '../dist/main/codec/images/png.js';
import { buildManifestForSave } from '../dist/shared/manifest/build.js';
import { DEFAULT_DIAGRAM_SOURCE } from '../dist/shared/diagram/default-source.js';
import {
  blockId,
  minimalDocument,
  paragraph,
  textRun,
} from './make-hostile-fixtures/documents.mjs';
import { encodeRgbaPng } from './make-hostile-fixtures/images.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetDir = path.join(root, 'assets', 'sample-document');
const writer = '0.1.88.0';

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Ink-like stroke on white for the signature block raster (not a diagram export). */
function signatureSamplePng() {
  const width = 360;
  const height = 100;
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255;
    rgba[i + 1] = 255;
    rgba[i + 2] = 255;
    rgba[i + 3] = 255;
  }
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
    const x = 24 + t * 300;
    const y = 58
      + Math.sin(t * Math.PI * 1.4) * 22
      + Math.sin(t * Math.PI * 5) * 6;
    ink(x, y);
  }
  return encodeRgbaPng(width, height, rgba);
}

export async function writeBundledSampleObk(targetDir = assetDir) {
  const catBytes = await readFile(path.join(targetDir, 'cat-photo.jpg'));
  const signatureBytes = signatureSamplePng();
  const catHash = sha256(catBytes);
  const signatureHash = sha256(signatureBytes);
  const catMeasured = measureImage('jpeg', catBytes);
  if (!catMeasured.ok) {
    throw new Error('cat photo JPEG is invalid');
  }
  const signatureSize = readPngSize(signatureBytes);
  if (!signatureSize.ok) {
    throw new Error('signature sample PNG is invalid');
  }
  const document = minimalDocument([
    { type: 'heading', id: blockId(10), level: 1, content: [textRun('Obelisk sample document')] },
    paragraph(11, [textRun(
      'This bundled sample shows a photograph, a Mermaid diagram, and a handwritten signature block.',
    )]),
    {
      type: 'image',
      id: blockId(12),
      sha256: catHash,
      width: 3.5,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Cat photo sample',
    },
    { type: 'diagram', id: blockId(13), source: DEFAULT_DIAGRAM_SOURCE },
    {
      type: 'signature',
      id: blockId(14),
      sha256: signatureHash,
      line: true,
      width: 3,
      labels: ['Author'],
      align: 'left',
      blank: false,
    },
    paragraph(15, [textRun('Use File > Open to explore blocks in a saved package.')]),
  ]);
  document.view = 'pages';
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
      sha256: signatureHash,
      type: 'png',
      bytes: signatureBytes,
      pixelWidth: signatureSize.size.width,
      pixelHeight: signatureSize.size.height,
      frames: 1,
    },
  ];
  const manifest = buildManifestForSave(document, writer, assets);
  const encoded = await encodeObk(document, manifest, assets.map((row) => ({
    sha256: row.sha256,
    bytes: row.bytes,
  })));
  if (!encoded.ok) {
    throw new Error(encoded.message || encoded.reason);
  }
  const obkPath = path.join(targetDir, 'sample.obk');
  await writeFile(obkPath, encoded.bytes);
  return { obkPath, catHash, signatureHash };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = await writeBundledSampleObk();
  console.log(result.obkPath);
}