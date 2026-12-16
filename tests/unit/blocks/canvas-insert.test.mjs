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
const { armCanvasForInsert, rememberCanvasSelection } = await loadRenderer(selectionUrl);
const { TextSelection } = await import('prosemirror-state');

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

test('a signature with nothing selected uses the first free spot', () => {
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
  assert.equal(signature.x, placement.CANVAS_PLACE_MARGIN);
  assert.equal(signature.y, placement.CANVAS_PLACE_MARGIN);
  assert.ok(signature.x + signature.width <= before.width + 0.5);
  assert.ok(signature.y + signature.height <= before.height + 0.5);
});

test('a new signature avoids an image that already occupies the free spot', () => {
  let state = canvasState();
  state = apply(state, commands.insertCanvasImageAssetCommand(asset(200, 120)));
  const image = bodyOf(state).objects[0];
  state = apply(state, commands.applyCanvasSignatureAssetCommand(asset(800, 280)));
  const body = bodyOf(state);
  const signature = body.objects.find((object) => object.kind === 'signature');
  assert.ok(signature, JSON.stringify(body.objects));
  const overlaps = signature.x < image.x + image.width
    && signature.x + signature.width > image.x
    && signature.y < image.y + image.height
    && signature.y + signature.height > image.y;
  assert.equal(overlaps, false, JSON.stringify({ image, signature }));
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
  assert.ok(image.x >= 0 && image.y >= 0);
  assert.ok(image.x + image.width <= before.width + 0.5);
  const strokeRight = 80 + 3;
  const strokeBottom = 90 + 3;
  const gap = placement.CANVAS_PLACE_MARGIN;
  const clear = image.x >= strokeRight + gap
    || 20 - 3 >= image.x + image.width + gap
    || image.y >= strokeBottom + gap
    || 30 - 3 >= image.y + image.height + gap;
  assert.equal(clear, true, JSON.stringify(image));
});

test('a small image stays at its natural pixel size', () => {
  let state = canvasState();
  const before = bodyOf(state);
  state = apply(state, commands.insertCanvasImageAssetCommand(asset(40, 20)));
  const image = bodyOf(state).objects[0];
  assert.equal(image.width, 40);
  assert.equal(image.height, 20);
  assert.equal(image.x, placement.CANVAS_PLACE_MARGIN);
  assert.equal(image.y, placement.CANVAS_PLACE_MARGIN);
  assert.equal(bodyOf(state).width, before.width);
  assert.equal(bodyOf(state).height, before.height);
});

test('a new image uses the first free spot instead of covering a signature and a shape', () => {
  let state = canvasState();
  const before = bodyOf(state);
  const centre = {
    ...before,
    objects: [
      {
        kind: 'signature',
        id: 'sig',
        x: Math.round(before.width / 2 - 80),
        y: Math.round(before.height / 2 - 40),
        width: 160,
        height: 80,
        sha256: HASH,
      },
      {
        kind: 'shape',
        id: 'shape',
        shape: 'rectangle',
        x: Math.round(before.width / 2 - 40),
        y: Math.round(before.height / 2 - 24),
        width: 80,
        height: 48,
        text: '',
        fill: '#FFFFFF',
        stroke: '#111111',
        textColor: '#111111',
      },
    ],
  };
  state = state.apply(commands.replaceCanvasPayload(state.tr, 1, centre));
  state = apply(state, commands.insertCanvasImageAssetCommand(asset(120, 80)));
  const body = bodyOf(state);
  assert.equal(body.width, before.width);
  assert.equal(body.height, before.height);
  const image = body.objects[body.objects.length - 1];
  assert.equal(image.kind, 'image');
  assert.equal(image.width, 120);
  assert.equal(image.height, 80);
  const gap = placement.CANVAS_PLACE_MARGIN;
  for (const object of centre.objects) {
    const overlaps = image.x < object.x + object.width + gap
      && image.x + image.width + gap > object.x
      && image.y < object.y + object.height + gap
      && image.y + image.height + gap > object.y;
    assert.equal(overlaps, false, JSON.stringify({ image, object }));
  }
  assert.ok(image.x <= gap + 8);
  assert.ok(image.y <= gap + 8);
});

test('a large image moves below objects that already fill the canvas instead of covering them', () => {
  let state = canvasState();
  const before = bodyOf(state);
  const crowded = {
    ...before,
    objects: [
      {
        kind: 'stroke',
        id: 'pen',
        points: [
          { x: Math.round(before.width * 0.35), y: Math.round(before.height * 0.4) },
          { x: Math.round(before.width * 0.62), y: Math.round(before.height * 0.58) },
        ],
        width: 4,
        color: '#000000',
      },
      {
        kind: 'shape',
        id: 'box',
        shape: 'rectangle',
        x: 24,
        y: 20,
        width: Math.round(before.width * 0.7),
        height: Math.round(before.height * 0.55),
        text: '',
        fill: '#FFFFFF',
        stroke: '#1F2630',
        textColor: '#1F2630',
      },
      {
        kind: 'signature',
        id: 'sig',
        x: Math.round(before.width / 2 - 140),
        y: Math.round(before.height / 2 - 50),
        width: 280,
        height: 100,
        sha256: HASH,
      },
    ],
  };
  state = state.apply(commands.replaceCanvasPayload(state.tr, 1, crowded));
  state = apply(state, commands.insertCanvasImageAssetCommand(asset(900, 560)));
  const body = bodyOf(state);
  const image = body.objects[body.objects.length - 1];
  assert.equal(image.kind, 'image');
  assert.ok(image.width >= 200, JSON.stringify(image));
  for (const object of crowded.objects) {
    const bounds = object.kind === 'stroke'
      ? {
        x: Math.min(...object.points.map((point) => point.x)) - object.width,
        y: Math.min(...object.points.map((point) => point.y)) - object.width,
        width: Math.max(...object.points.map((point) => point.x)) - Math.min(...object.points.map((point) => point.x)) + object.width * 2,
        height: Math.max(...object.points.map((point) => point.y)) - Math.min(...object.points.map((point) => point.y)) + object.width * 2,
      }
      : object;
    const overlaps = image.x < bounds.x + bounds.width
      && image.x + image.width > bounds.x
      && image.y < bounds.y + bounds.height
      && image.y + image.height > bounds.y;
    assert.equal(overlaps, false, JSON.stringify({ image, bounds, kind: object.kind }));
  }
});

test('the canvas toolbar still inserts when the caret has left that canvas', () => {
  let state = canvasState();
  const blockId = state.doc.child(1).attrs.blockId;
  armCanvasForInsert(blockId);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1)));
  state = apply(state, commands.insertCanvasImageAssetCommand(asset(40, 20)));
  assert.equal(state.doc.childCount, 2);
  const image = bodyOf(state).objects[0];
  assert.equal(image.kind, 'image');
  assert.equal(image.sha256, HASH);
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
