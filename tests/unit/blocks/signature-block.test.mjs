import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pngHeader } from '../../../scripts/make-hostile-fixtures/images.mjs';
import { blockId, minimalDocument } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { buildMarkdownExport } from '../../../dist/main/export/markdown/write.js';
import { buildManifestForSave } from '../../../dist/shared/manifest/build.js';
import { SIGNATURE_WIDTH_MAX_IN, SIGNATURE_WIDTH_MIN_IN } from '../../../src/shared/schema/limits.ts';

const documentUrl = new URL('../../../src/renderer/blocks/signature/document.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/blocks/signature/commands.ts', import.meta.url);
const rasterUrl = new URL('../../../src/renderer/blocks/signature/raster.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const { signaturePayloadFromBlock, parseSignaturePayload } = await loadRenderer(documentUrl);
const {
  insertSignaturePlaceholderCommand,
  signatureBlockJsonFromAttrs,
  signatureMenuCommand,
} = await loadRenderer(commandsUrl);
const { signatureInkCropBounds } = await loadRenderer(rasterUrl);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

test('signature payload round-trip keeps schema fields', () => {
  const block = {
    type: 'signature',
    id: 'sig-1',
    sha256: 'a'.repeat(64),
    line: true,
    width: 2.5,
    labels: ['Name'],
    align: 'center',
    blank: false,
  };
  const payload = signaturePayloadFromBlock(block);
  const attrs = { blockId: 'sig-1', payload: JSON.stringify(payload) };
  const parsed = parseSignaturePayload(attrs);
  assert.deepEqual(parsed, block);
});

test('draw export crop includes ink drawn near the bottom of the pad', () => {
  const pad = { width: 480, height: 144 };
  const bottomY = pad.height - 4;
  const strokes = [{
    points: [
      { x: 60, y: bottomY - 12 },
      { x: 220, y: bottomY },
      { x: 380, y: bottomY - 6 },
    ],
    width: 3,
  }];
  const bounds = signatureInkCropBounds(strokes, pad.width, pad.height);
  assert.ok(bounds !== null);
  assert.equal(bounds.maxY, pad.height, 'crop includes the pad bottom edge');
  assert.ok(bounds.maxY > 120, 'crop extends past the former 120px export height');
  assert.ok(bounds.minY < bottomY, 'crop includes the lowest stroke point');
});

test('signature block json preserves width limits', () => {
  const json = signatureBlockJsonFromAttrs('sig-2', {
    blockId: 'sig-2',
    payload: JSON.stringify({
      type: 'signature',
      id: 'sig-2',
      sha256: 'b'.repeat(64),
      line: false,
      width: 3,
      labels: [],
      align: 'right',
      blank: true,
    }),
  });
  assert.equal(json.width, 3);
  assert.equal(json.blank, true);
  assert.equal(json.align, 'right');
});

test('AC-26 signature options clamp to the reference limits', () => {
  const attrs = {
    blockId: 'sig-opt',
    payload: JSON.stringify({
      type: 'signature',
      id: 'sig-opt',
      sha256: 'c'.repeat(64),
      line: true,
      width: 99,
      labels: ['Name', 'Title', 'Extra'],
      align: 'center',
      blank: true,
    }),
  };
  const parsed = parseSignaturePayload(attrs);
  assert.ok(parsed);
  assert.equal(parsed.width, SIGNATURE_WIDTH_MAX_IN);
  const narrow = parseSignaturePayload({
    ...attrs,
    payload: JSON.stringify({
      ...JSON.parse(attrs.payload),
      width: 0.5,
      align: 'bogus',
      labels: ['Only'],
      blank: false,
    }),
  });
  assert.equal(narrow.width, SIGNATURE_WIDTH_MIN_IN);
  assert.equal(narrow.align, 'left');
  assert.deepEqual(narrow.labels, ['Only']);
  assert.equal(narrow.blank, false);
  assert.equal(parsed.blank, true);
  assert.equal(parsed.line, true);
});

test('signature block commands cover blank mode and width reset', () => {
  for (const id of [
    'insert-signature',
    'signature-change',
    'signature-edit-labels',
    'signature-blank-mode',
    'signature-reset-size',
  ]) {
    assert.equal(typeof signatureMenuCommand(id), 'function', id);
  }
});

test('insert signature command replaces an empty paragraph with a pending block', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const state = createTabEditorState();
  let applied = false;
  const tr = insertSignaturePlaceholderCommand()(state, (next) => {
    applied = true;
    assert.equal(next.doc.childCount, 1);
    assert.equal(next.doc.child(0).attrs.blockType, 'signature');
    assert.equal(JSON.parse(next.doc.child(0).attrs.payload).sha256, '');
  });
  assert.equal(applied, true);
  assert.ok(tr);
});

test('signature draw UI uses the shared drawing toolbar for ink tools', async () => {
  const dialog = await readFile(new URL('../../../src/renderer/blocks/signature/SignatureDialog.tsx', import.meta.url), 'utf8');
  assert.match(dialog, /SignatureInkToolbar/);
  const inkToolbar = await readFile(new URL('../../../src/renderer/blocks/signature/SignatureInkToolbar.tsx', import.meta.url), 'utf8');
  assert.match(inkToolbar, /inkOnly:\s*true/);
  const bubble = await readFile(new URL('../../../src/renderer/blocks/signature/signature-bubble.ts', import.meta.url), 'utf8');
  assert.match(bubble, /registerSharedTextFormatTools/);
  assert.match(bubble, /hostToolbar:\s*this\.toolbar/);
  assert.doesNotMatch(bubble, /inkOnly:\s*true/);
});

test('signature block view opens shell dialog instead of inline composer', async () => {
  const viewSource = await readFile(new URL('../../../src/renderer/blocks/signature/view.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(viewSource, /SignatureComposer/);
  assert.doesNotMatch(viewSource, /signature-block-placeholder/);
  assert.match(viewSource, /insert-signature|signature-change/);
});

test('AC-26 Markdown export embeds a signature as an image link', async () => {
  const bytes = pngHeader(80, 30);
  const hash = sha256(bytes);
  const document = minimalDocument([{
    type: 'signature',
    id: blockId(51),
    sha256: hash,
    line: true,
    width: 3,
    labels: ['Signed'],
    align: 'center',
    blank: false,
  }]);
  const { markdown } = buildMarkdownExport(document, {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [],
    images: [Buffer.from(bytes).toString('base64')],
  }, '/tmp/export/signed.md');
  assert.match(markdown, /!\[Signature\]\(/);
  assert.doesNotMatch(markdown, /Signed/);
});

test('signature PNG is stored in manifest images and round-trips through .obk', async () => {
  const bytes = pngHeader(120, 40);
  const hash = sha256(bytes);
  const id = blockId(42);
  const document = minimalDocument([{
    type: 'signature',
    id,
    sha256: hash,
    line: true,
    width: 2.5,
    labels: ['Signed'],
    align: 'left',
    blank: false,
  }]);
  const manifest = buildManifestForSave(document, '0.1.66.0', [{
    sha256: hash,
    type: 'png',
    bytes,
    pixelWidth: 120,
    pixelHeight: 40,
    frames: 1,
  }]);
  const encoded = await encodeObk(document, manifest, [{ sha256: hash, bytes }]);
  assert.equal(encoded.ok, true, JSON.stringify(encoded));
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-signature-'));
  const file = path.join(dir, 'signature.obk');
  try {
    await writeFile(file, encoded.bytes);
    const decoded = await decodeObk(file);
    assert.equal(decoded.ok, true, JSON.stringify(decoded));
    assert.equal(decoded.packedImages.length, 1);
    assert.equal(decoded.packedImages[0].sha256, hash);
    const reopened = decoded.document.blocks.find((block) => block.type === 'signature');
    assert.ok(reopened);
    assert.equal(reopened.sha256, hash);
    assert.deepEqual(reopened.labels, ['Signed']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});