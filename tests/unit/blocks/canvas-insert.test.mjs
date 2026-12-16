import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/blocks/canvas/commands.ts', import.meta.url);
const documentUrl = new URL('../../../src/renderer/blocks/canvas/document.ts', import.meta.url);
const placementUrl = new URL('../../../src/renderer/blocks/canvas/placement.ts', import.meta.url);
const selectionUrl = new URL('../../../src/renderer/blocks/canvas/selection.ts', import.meta.url);

const { createTabEditorState } = await loadRenderer(stateUrl);
const commands = await loadRenderer(commandsUrl);
const { parseCanvasPayload } = await loadRenderer(documentUrl);
const placement = await loadRenderer(placementUrl);
const { rememberCanvasSelection } = await loadRenderer(selectionUrl);

const HASH = 'ab'.repeat(32);
const OTHER = 'cd'.repeat(32);

function asset(pixelWidth, pixelHeight, sha256 = HASH) {
  return {
    sha256,
    type: 'png',
    bytes: new Uint8Array([1]),
    pixelWidth,
    pixelHeight,
    frames: 1,
  };
}

function canvasState() {
  let state = createTabEditorState();
  assert.equal(commands.insertCanvasCommand()(state, (transaction) => {
    state = state.apply(transaction);
  }), true);
  return state;
}

function bodyOf(state) {
  return parseCanvasPayload(state.doc.child(1).attrs);
}

function apply(state, command) {
  let next = state;
  assert.equal(command(state, (transaction) => {
    next = state.apply(transaction);
  }), true);
  return next;
}

test('a signature with nothing selected is created at the canvas centre', () => {
  let state = canvasState();
  const before = bodyOf(state);
  state = apply(state, commands.applyCanvasSignatureAssetCommand(asset(800, 280)));
  const body = bodyOf(state);
  assert.equal(body.width, before.width);
  assert.equal(body.height, before.height);
  assert.equal(body.objects.length, 1);
  const signature = body.objects[0];
  assert.equal(signature.kind, 'signature');
  assert.equal(signature.sha256, HASH);
  assert.ok(signature.width <= before.width * 0.5 + 1);
  assert.ok(signature.x >= 0 && signature.y >= 0);
  assert.ok(signature.x + signature.width <= before.width + 0.5);
  assert.ok(signature.y + signature.height <= before.height + 0.5);
  assert.ok(Math.abs(signature.x + signature.width / 2 - before.width / 2) <= 1);
  assert.ok(Math.abs(signature.y + signature.height / 2 - before.height / 2) <= 1);
});

test('a selected signature keeps its place and receives the new ink', () => {
  let state = canvasState();
  state = apply(state, commands.applyCanvasSignatureAssetCommand(asset(400, 140)));
  const first = bodyOf(state);
  rememberCanvasSelection(first.id, [first.objects[0].id]);
  state = apply(state, commands.applyCanvasSignatureAssetCommand(asset(400, 140, OTHER)));
  const body = bodyOf(state);
  assert.equal(body.objects.length, 1);
  assert.equal(body.objects[0].id, first.objects[0].id);
  assert.equal(body.objects[0].sha256, OTHER);
  assert.equal(body.objects[0].x, first.objects[0].x);
  assert.equal(body.objects[0].y, first.objects[0].y);
  assert.equal(body.width, first.width);
  assert.equal(body.height, first.height);
});

test('an inserted image keeps its natural size, stays on top, and does not resize the canvas', () => {
  let state = canvasState();
  const before = bodyOf(state);
  const withStroke = {
    ...before,
    objects: [{
      kind: 'stroke',
      id: 'stroke-1',
      points: [{ x: 20, y: 30 }, { x: 80, y: 90 }],
      width: 3,
      color: '#112233',
    }],
  };
  state = state.apply(commands.replaceCanvasPayload(state.tr, 1, withStroke));
  const wide = asset(2000, 1000);
  state = apply(state, commands.insertCanvasImageAssetCommand(wide));
  const body = bodyOf(state);
  assert.equal(body.width, before.width);
  assert.equal(body.height, before.height);
  assert.equal(body.objects[0].kind, 'stroke');
  assert.equal(body.objects[0].id, 'stroke-1');
  const image = body.objects[body.objects.length - 1];
  assert.equal(image.kind, 'image');
  const fitted = placement.fittedCanvasImageSize(before, wide);
  assert.equal(image.width, fitted.width);
  assert.equal(image.height, fitted.height);
  assert.ok(image.width <= before.width * 0.5 + 1);
  assert.ok(image.width < before.width);
  assert.ok(Math.abs(image.x + image.width / 2 - before.width / 2) <= 1);
  assert.ok(Math.abs(image.y + image.height / 2 - before.height / 2) <= 1);
});

test('a small image stays at its natural pixel size', () => {
  let state = canvasState();
  const before = bodyOf(state);
  state = apply(state, commands.insertCanvasImageAssetCommand(asset(40, 20)));
  const image = bodyOf(state).objects[0];
  assert.equal(image.width, 40);
  assert.equal(image.height, 20);
  assert.equal(bodyOf(state).width, before.width);
  assert.equal(bodyOf(state).height, before.height);
});

test('a dropped image is placed at the drop point and clamped inside the canvas', () => {
  let state = canvasState();
  const before = bodyOf(state);
  state = apply(state, commands.insertCanvasImageAssetCommand(asset(80, 40), undefined, { x: 600, y: 20 }));
  const image = bodyOf(state).objects[0];
  assert.equal(image.width, 80);
  assert.equal(image.height, 40);
  assert.equal(image.x + image.width, before.width);
  assert.ok(image.y >= 0);
  assert.equal(bodyOf(state).width, before.width);
  assert.equal(bodyOf(state).height, before.height);
});

test('dragging an image does not shrink the canvas or leave the canvas', () => {
  const body = {
    width: 624,
    height: 281,
    grid: { size: 8, visible: false, snap: true },
    objects: [{
      kind: 'image',
      id: 'img',
      x: 100,
      y: 40,
      width: 300,
      height: 150,
      sha256: HASH,
      alt: '',
    }],
  };
  const moved = placement.commitCanvasMove(body, 'img', 5000, -500);
  assert.equal(moved.width, 624);
  assert.equal(moved.height, 281);
  const image = moved.objects[0];
  assert.equal(image.width, 300);
  assert.equal(image.height, 150);
  assert.equal(image.x, 624 - 300);
  assert.equal(image.y, 0);
});

test('the visible centre is the part of the canvas inside the page', () => {
  const center = placement.visibleCanvasCenter(
    { left: 0, top: 0, right: 624, bottom: 400, width: 624, height: 400 },
    { left: 0, top: 250, right: 800, bottom: 400 },
    { width: 624, height: 400 },
  );
  assert.ok(Math.abs(center.x - 312) < 1);
  assert.ok(center.y > 300);
  assert.ok(center.y < 400);
});
