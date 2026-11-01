import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decodeObk } from '../../../dist/main/codec/decode.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const sampleDir = path.join(root, 'assets', 'sample-document');
const sampleObk = path.join(sampleDir, 'sample.obk');

test('bundled sample document keeps the cat photo and signature on separate images', async () => {
  const bytes = await readFile(sampleObk);
  const decoded = await decodeObk(sampleObk);
  assert.equal(decoded.ok, true, JSON.stringify(decoded));
  const imageBlock = decoded.document.blocks.find((block) => block.type === 'image');
  const signatureBlock = decoded.document.blocks.find((block) => block.type === 'signature');
  const diagramBlock = decoded.document.blocks.find((block) => block.type === 'diagram');
  assert.ok(imageBlock, 'missing image block');
  assert.ok(signatureBlock, 'missing signature block');
  assert.ok(diagramBlock, 'missing diagram block');
  assert.equal(imageBlock.alt, 'Cat photo sample');
  assert.notEqual(signatureBlock.sha256, imageBlock.sha256);
  assert.equal(decoded.packedImages.length, 2);
  const byHash = new Map(decoded.packedImages.map((row) => [row.sha256, row.bytes]));
  const catBytes = byHash.get(imageBlock.sha256);
  const signatureBytes = byHash.get(signatureBlock.sha256);
  assert.ok(catBytes && catBytes.length > 10_000, 'cat photo should be a real JPEG');
  assert.ok(signatureBytes && signatureBytes.length > 200, 'signature should be its own PNG');
  assert.equal(catBytes[0], 0xff);
  assert.equal(catBytes[1], 0xd8);
  assert.equal(signatureBytes[0], 0x89);
  assert.equal(signatureBytes[1], 0x50);
  assert.ok(bytes.byteLength > catBytes.length);
});