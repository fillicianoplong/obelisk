import assert from 'node:assert/strict';
import { NodeSelection } from 'prosemirror-state';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { gifFrames, jpegHeader, pngHeader, stillWebp } from '../../../scripts/make-hostile-fixtures/images.mjs';
import { blockId, minimalDocument } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { buildManifestForSave } from '../../../dist/shared/manifest/build.js';
import { inspectFileImageBytes } from '../../../dist/main/images/inspect.js';
import {
  IMAGE_INSERT_DIMENSIONS,
  IMAGE_INSERT_TOO_LARGE,
} from '../../../dist/shared/images/messages.js';
import { IMAGE_MAX_BYTES } from '../../../dist/shared/schema/index.js';

const commandsUrl = new URL('../../../src/renderer/blocks/image/commands.ts', import.meta.url);
const documentUrl = new URL('../../../src/renderer/blocks/image/document.ts', import.meta.url);
const layoutUrl = new URL('../../../src/renderer/blocks/image/layout.ts', import.meta.url);
const assetsUrl = new URL('../../../src/renderer/blocks/image/assets.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const slashUrl = new URL('../../../src/renderer/editor/slash/slash-commands.ts', import.meta.url);
const {
  insertImageAssetCommand,
  applyPickedImage,
  imageMenuCommand,
} = await loadRenderer(commandsUrl);
const {
  imagePayloadFromBlock,
  imageBlockFromPayload,
} = await loadRenderer(documentUrl);
const { clampImageWidthInches } = await loadRenderer(layoutUrl);
const assets = await loadRenderer(assetsUrl);
const mapping = await loadRenderer(mappingUrl);
const slash = await loadRenderer(slashUrl);
const { createTabEditorState } = await loadRenderer(new URL('../../../src/renderer/editor/state.ts', import.meta.url));
const { newBlockId } = await loadRenderer(new URL('../../../src/renderer/editor/block-id.ts', import.meta.url));

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function sampleAsset(bytes, type) {
  const hash = sha256(bytes);
  return {
    sha256: hash,
    type,
    bytes,
    pixelWidth: type === 'png' ? 8 : 4,
    pixelHeight: type === 'png' ? 8 : 4,
    frames: type === 'gif' ? 2 : 1,
  };
}

test('each supported image type inserts a structured image block', () => {
  const types = [
    ['png', pngHeader(8, 8)],
    ['jpeg', jpegHeader(8, 8)],
    ['gif', gifFrames(4, 4, [{ x: 0, y: 0, width: 4, height: 4 }])],
    ['webp', stillWebp(8, 8)],
  ];
  for (const [type, bytes] of types) {
    assets.setActiveImageTabId(`tab-${type}`);
    const asset = sampleAsset(bytes, type);
    assets.imageStoreForTab(`tab-${type}`).put(asset);
    let state = createTabEditorState();
    let applied = false;
    insertImageAssetCommand(asset)(state, (tr) => {
      state = state.apply(tr);
      applied = true;
    });
    assert.equal(applied, true);
    const block = state.doc.child(1);
    assert.equal(block.type.name, 'structured_block');
    assert.equal(block.attrs.blockType, 'image');
  }
});

test('inspect refuses a 20 MB + 1 byte image and an 8001 pixel header', () => {
  const big = new Uint8Array(IMAGE_MAX_BYTES + 1);
  big.set(pngHeader(4, 4));
  assert.equal(inspectFileImageBytes(big).status, 'refused');
  assert.equal(inspectFileImageBytes(big).message, IMAGE_INSERT_TOO_LARGE);
  const wide = pngHeader(8001, 1);
  const refused = inspectFileImageBytes(wide);
  assert.equal(refused.status, 'refused');
  assert.equal(refused.message, IMAGE_INSERT_DIMENSIONS);
});

test('animated GIF bytes round-trip through encode and decode', async () => {
  const bytes = gifFrames(6, 6, [
    { x: 0, y: 0, width: 6, height: 6 },
    { x: 0, y: 0, width: 6, height: 6 },
  ]);
  const hash = sha256(bytes);
  const document = minimalDocument([{
    type: 'image',
    id: blockId(20),
    sha256: hash,
    width: 2,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: 'spin',
  }]);
  const manifest = buildManifestForSave(document, '0.1.77.0', [{
    sha256: hash,
    type: 'gif',
    bytes,
    pixelWidth: 6,
    pixelHeight: 6,
    frames: 2,
  }]);
  const encoded = await encodeObk(document, manifest, [{ sha256: hash, bytes }]);
  assert.equal(encoded.ok, true, JSON.stringify(encoded));
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-'));
  const file = path.join(dir, 'spin.obk');
  try {
    await writeFile(file, encoded.bytes);
    const decoded = await decodeObk(file);
    assert.equal(decoded.ok, true, JSON.stringify(decoded));
    assert.equal(decoded.packedImages.length, 1);
    assert.equal(decoded.packedImages[0].sha256, hash);
    assert.equal(decoded.manifest.images[0].frames, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Insert > Image uses the main-process image picker', async () => {
  const pickUrl = new URL('../../../src/renderer/blocks/image/pick.ts', import.meta.url);
  const source = await readFile(fileURLToPath(pickUrl), 'utf8');
  assert.match(source, /window\.obelisk\['image:pick'\]/);
  assert.match(source, /applyPickedImage/);
});

test('slash image removes the typed filter', () => {
  const item = { id: 'canvas', label: 'Canvas', block: { kind: 'canvas' } };
  const base = createTabEditorState();
  const state = base.apply(base.tr.insertText('/image'));
  const tr = slash.applySlashMenuItem(state, 1, item, undefined);
  assert.ok(tr);
  assert.equal(tr.doc.textContent, '');
});

test('picked bytes enter the tab store and mapping emits an image block', () => {
  const bytes = pngHeader(16, 16);
  const hash = sha256(bytes);
  assets.setActiveImageTabId('pick-tab');
  const payload = {
    sha256: hash,
    type: 'png',
    data: Buffer.from(bytes).toString('base64'),
    pixelWidth: 16,
    pixelHeight: 16,
    frames: 1,
  };
  let state = createTabEditorState();
  applyPickedImage(payload)(state, (tr) => { state = state.apply(tr); });
  const built = mapping.documentFromEditorDoc(
    {
      view: 'pages',
      page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      blocks: [],
    },
    state.doc,
    newBlockId,
  );
  const canvas = built.document.blocks.find((block) => block.type === 'canvas');
  assert.ok(canvas);
  const imageObject = canvas.objects?.find((object) => object.kind === 'image');
  assert.ok(imageObject);
  assert.equal(imageObject.sha256, hash);
  assert.match(IMAGE_INSERT_TOO_LARGE, /not inserted/);
});

test('image payload serialization clamps width and normalizes rotation', () => {
  const payload = imagePayloadFromBlock({
    sha256: 'deadbeef',
    width: 9,
    rotation: 45,
    flipHorizontal: 1,
    flipVertical: 'true',
    alt: '  Map  ',
  });
  assert.equal(payload.width, 6.5);
  assert.equal(payload.rotation, 0);
  assert.equal(payload.flipHorizontal, false);
  assert.equal(payload.flipVertical, false);
  assert.equal(payload.alt, '  Map  ');
  const block = imageBlockFromPayload('blk-1', payload);
  assert.equal(block.rotation, 0);
  assert.equal(block.flipHorizontal, false);
  assert.equal(block.flipVertical, false);
});

test('clampImageWidthInches keeps aspect sizing within the text column', () => {
  assert.equal(clampImageWidthInches(6.5), 6.5);
  assert.equal(clampImageWidthInches(0.01), 0.25);
  assert.equal(clampImageWidthInches(12), 6.5);
});

test('rotate flip and alt round-trip through encode and decode', async () => {
  const bytes = pngHeader(40, 20);
  const hash = sha256(bytes);
  const document = minimalDocument([{
    type: 'image',
    id: blockId(21),
    sha256: hash,
    width: 3,
    rotation: 90,
    flipHorizontal: true,
    flipVertical: false,
    alt: 'River bend at dawn',
  }]);
  const manifest = buildManifestForSave(document, '0.1.77.0', [{
    sha256: hash,
    type: 'png',
    bytes,
    pixelWidth: 40,
    pixelHeight: 20,
    frames: 1,
  }]);
  const encoded = await encodeObk(document, manifest, [{ sha256: hash, bytes }]);
  assert.equal(encoded.ok, true, JSON.stringify(encoded));
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-tools-'));
  const file = path.join(dir, 'oriented.obk');
  try {
    await writeFile(file, encoded.bytes);
    const decoded = await decodeObk(file);
    assert.equal(decoded.ok, true, JSON.stringify(decoded));
    const image = decoded.document.blocks.find((block) => block.type === 'image');
    assert.ok(image);
    assert.equal(image.rotation, 90);
    assert.equal(image.flipHorizontal, true);
    assert.equal(image.flipVertical, false);
    assert.equal(image.alt, 'River bend at dawn');
    assert.equal(image.width, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('menu rotate and flip update the selected image block', async () => {
  const documentUrl = new URL('../../../src/renderer/blocks/image/document.ts', import.meta.url);
  const { parseImagePayload } = await loadRenderer(documentUrl);
  const bytes = pngHeader(8, 8);
  assets.setActiveImageTabId('rotate-tab');
  assets.imageStoreForTab('rotate-tab').put(sampleAsset(bytes, 'png'));
  let state = createTabEditorState();
  insertImageAssetCommand(sampleAsset(bytes, 'png'))(state, (tr) => { state = state.apply(tr); });
  let imageIndex = -1;
  for (let i = 0; i < state.doc.childCount; i += 1) {
    const node = state.doc.child(i);
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
      imageIndex = i;
      break;
    }
  }
  assert.ok(imageIndex >= 0);
  let pos = 0;
  for (let i = 0; i < imageIndex; i += 1) {
    pos += state.doc.child(i).nodeSize;
  }
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
  imageMenuCommand('image-rotate-right')(state, (tr) => { state = state.apply(tr); });
  const rotated = parseImagePayload(state.doc.child(imageIndex).attrs);
  assert.equal(rotated?.rotation, 90);
  imageMenuCommand('image-flip-horizontal')(state, (tr) => { state = state.apply(tr); });
  const flipped = parseImagePayload(state.doc.child(imageIndex).attrs);
  assert.equal(flipped?.flipHorizontal, true);
});

test('Tab and align move an image inside its block', async () => {
  const formatUrl = new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url);
  const paragraphUrl = new URL('../../../src/renderer/editor/paragraph-format-commands.ts', import.meta.url);
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const documentMod = await loadRenderer(documentUrl);
  const bytes = pngHeader(8, 8);
  assets.setActiveImageTabId('indent-tab');
  assets.imageStoreForTab('indent-tab').put(sampleAsset(bytes, 'png'));
  let state = createTabEditorState();
  insertImageAssetCommand(sampleAsset(bytes, 'png'))(state, (tr) => { state = state.apply(tr); });
  let imageIndex = -1;
  for (let i = 0; i < state.doc.childCount; i += 1) {
    const node = state.doc.child(i);
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
      imageIndex = i;
      break;
    }
  }
  assert.ok(imageIndex >= 0);
  let pos = 0;
  for (let i = 0; i < imageIndex; i += 1) {
    pos += state.doc.child(i).nodeSize;
  }
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
  const run = (command) => {
    let next = state;
    const handled = command(state, (tr) => { next = state.apply(tr); });
    return { handled, state: next };
  };
  let step = run(formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  let image = documentMod.parseImagePayload(step.state.doc.child(imageIndex).attrs);
  assert.ok(Number(image.indents.left) > 0, 'image is indented');
  state = step.state;
  step = run(formatMenuCommand('format-align-center'));
  assert.equal(step.handled, true);
  image = documentMod.parseImagePayload(step.state.doc.child(imageIndex).attrs);
  assert.equal(image.align, 'center');
  const keys = (await loadRenderer(paragraphUrl)).paragraphFormatKeymap();
  state = step.state;
  step = run(keys['Shift-Tab']);
  image = documentMod.parseImagePayload(step.state.doc.child(imageIndex).attrs);
  assert.equal(Number(image.indents?.left ?? 0), 0);
});

test('rotate keeps the selection on the same image when another image follows', async () => {
  const documentMod = await loadRenderer(documentUrl);
  const first = sampleAsset(pngHeader(8, 8), 'png');
  const secondBytes = pngHeader(10, 10);
  const second = sampleAsset(secondBytes, 'png');
  assets.setActiveImageTabId('rotate-stay-tab');
  const store = assets.imageStoreForTab('rotate-stay-tab');
  store.put(first);
  store.put(second);
  let state = createTabEditorState();
  insertImageAssetCommand(first)(state, (tr) => { state = state.apply(tr); });
  insertImageAssetCommand(second)(state, (tr) => { state = state.apply(tr); });
  const indexes = [];
  for (let i = 0; i < state.doc.childCount; i += 1) {
    const node = state.doc.child(i);
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
      indexes.push(i);
    }
  }
  assert.equal(indexes.length >= 2, true);
  let pos = 0;
  for (let i = 0; i < indexes[0]; i += 1) {
    pos += state.doc.child(i).nodeSize;
  }
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
  const rotate = imageMenuCommand('image-rotate-right');
  let next = state;
  assert.equal(rotate(state, (tr) => { next = state.apply(tr); }), true);
  state = next;
  const selected = state.selection;
  assert.equal(selected instanceof NodeSelection, true);
  assert.equal(selected.from, pos);
  const firstImage = documentMod.parseImagePayload(state.doc.child(indexes[0]).attrs);
  const secondImage = documentMod.parseImagePayload(state.doc.child(indexes[1]).attrs);
  assert.equal(firstImage.rotation, 90);
  assert.equal(secondImage.rotation, 0);
  next = state;
  assert.equal(rotate(state, (tr) => { next = state.apply(tr); }), true);
  state = next;
  assert.equal(state.selection.from, pos);
  assert.equal(documentMod.parseImagePayload(state.doc.child(indexes[0]).attrs).rotation, 180);
  assert.equal(documentMod.parseImagePayload(state.doc.child(indexes[1]).attrs).rotation, 0);
});
