import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeObk } from '../../dist/main/codec/encode/index.js';
import {
  buildPrintDemoDocument,
  demoImageBytes,
  demoPrintManifest,
} from '../../tests/fixtures/print-demo.mjs';

const writer = '0.1.71.0';

export async function writeDemoObk(targetDir) {
  await mkdir(targetDir, { recursive: true });
  const document = buildPrintDemoDocument();
  const manifest = demoPrintManifest(writer);
  const encoded = await encodeObk(document, manifest, [{
    sha256: manifest.images[0].sha256,
    type: 'png',
    bytes: demoImageBytes(),
  }]);
  if (!encoded.ok) {
    throw new Error(`encode failed: ${encoded.reason ?? 'unknown'}`);
  }
  const obkPath = path.join(targetDir, 'print-demo.obk');
  await writeFile(obkPath, encoded.bytes);
  return obkPath;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const outDir = process.argv[2] ?? '/tmp/obelisk-print-demo';
  const obk = await writeDemoObk(outDir);
  console.log(obk);
}