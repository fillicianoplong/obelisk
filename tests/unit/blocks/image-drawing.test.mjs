import assert from 'node:assert/strict';
import { NodeSelection } from 'prosemirror-state';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { createHash } from 'node:crypto';
import { buildManifestForSave } from '../../../dist/shared/manifest/build.js';
import { loadRenderer } from '../editor/load-renderer.mjs';

const imageDocUrl = new URL('../../../src/renderer/blocks/image/document.ts', import.meta.url);
const imageCommandsUrl = new URL('../../../src/renderer/blocks/image/commands.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const blockIdUrl = new URL('../../../src/renderer/editor/block-id.ts', import.meta.url);

const imageDocument = await loadRenderer(imageDocUrl);
const imageCommands = await loadRenderer(imageCommandsUrl);
const mapping = await loadRenderer(mappingUrl);
const { createTabEditorState } = await loadRenderer(stateUrl);
const { newBlockId } = await loadRenderer(blockIdUrl);

const PNG = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
), (c) => c.charCodeAt(0));

test('image drawing layer round-trips in payload mapping', () => {
  const blockId = newBlockId();
  const payload = imageDocument.imagePayloadString({
    sha256: 'a'.repeat(64),
    width: 2,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: 'Diagram',
    drawing: {
      width: 1,
      height: 1,
      strokes: [{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], width: 2, color: '#111111' }],
    },
  });
  const image = imageDocument.parseImagePayload({ blockId, payload });
  assert.ok(image);
  assert.equal(image.drawing.strokes.length, 1);
  const json = imageCommands.imageBlockJsonFromAttrs(blockId, { blockId, blockType: 'image', payload });
  assert.equal(json.drawing.strokes.length, 1);
});

test('image drawing strokes survive encode and decode', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-draw-'));
  const filePath = path.join(dir, 'image-draw.obk');
  const id = newBlockId();
  const sha = createHash('sha256').update(PNG).digest('hex');
  const document = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'image',
      id,
      sha256: sha,
      width: 1,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Photo',
      drawing: {
        width: 1,
        height: 1,
        strokes: [{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], width: 2, color: '#112233' }],
      },
    }],
  };
  const manifest = buildManifestForSave(document, '0.1.75.0', [{
    sha256: sha,
    type: 'png',
    bytes: PNG,
    pixelWidth: 1,
    pixelHeight: 1,
    frames: 1,
  }]);
  const encoded = await encodeObk(document, manifest, [{ sha256: sha, bytes: PNG }]);
  assert.equal(encoded.ok, true, encoded.ok ? '' : encoded.message);
  await writeFile(filePath, encoded.bytes);
  const decoded = await decodeObk(filePath);
  assert.equal(decoded.ok, true);
  const block = decoded.document.blocks[0];
  assert.equal(block.type, 'image');
  assert.equal(block.drawing.strokes.length, 1);
  await rm(dir, { recursive: true, force: true });
});

test('image drawing clear and toggle commands edit the layer', () => {
  let state = createTabEditorState();
  const blockId = newBlockId();
  const payload = imageDocument.imagePayloadString({
    sha256: 'c'.repeat(64),
    width: 2,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: '',
    drawing: {
      width: 10,
      height: 10,
      strokes: [{ points: [{ x: 1, y: 1 }, { x: 5, y: 5 }], width: 2, color: '#000000' }],
    },
  });
  const node = state.schema.nodes.structured_block.create({
    blockId,
    blockType: 'image',
    payload,
  });
  state = state.apply(state.tr.insert(1, node));
  let pos = 0;
  for (let index = 0; index < 1; index += 1) {
    pos += state.doc.child(index).nodeSize;
  }
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
  const clear = imageCommands.imageMenuCommand('image-drawing-clear');
  assert.ok(clear(state, (tr) => { state = state.apply(tr); }));
  const hiddenToggle = imageCommands.imageMenuCommand('image-drawing-toggle');
  assert.ok(hiddenToggle(state, (tr) => { state = state.apply(tr); }));
  const built = mapping.documentFromEditorDoc({
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [],
  }, state.doc, newBlockId);
  const image = built.document.blocks[1];
  assert.equal(image.drawing.strokes.length, 0);
  assert.equal(image.drawingHidden, true);
});

test('drawing maps pointer coordinates through rotation', async () => {
  const { mapClientThroughCtm } = await loadRenderer(new URL('../../../src/renderer/blocks/drawing/stroke-surface.ts', import.meta.url));
  // 90deg clockwise around the origin, then shifted to (10, 20):
  // x' = -y + 10, y' = x + 20. Inverse: x = y' - 20, y = 10 - x'.
  const ctm = {
    a: 0, b: 1, c: -1, d: 0, e: 10, f: 20,
    inverse() {
      return { a: 0, b: -1, c: 1, d: 0, e: -20, f: 10 };
    },
  };
  const local = mapClientThroughCtm(10, 20, ctm);
  assert.equal(local.x, 0);
  assert.equal(local.y, 0);
  const rotated = mapClientThroughCtm(10 - 4, 20 + 3, ctm);
  assert.equal(rotated.x, 3);
  assert.equal(rotated.y, 4);
});
