import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
globalThis.document = document;
globalThis.HTMLElement = window.HTMLElement;
if (typeof globalThis.PointerEvent !== 'function') {
  globalThis.PointerEvent = class PointerEvent extends window.Event {
    constructor(type, init = {}) {
      super(type, init);
      this.clientX = init.clientX ?? 0;
      this.clientY = init.clientY ?? 0;
      this.button = init.button ?? 0;
      this.pointerId = init.pointerId ?? 1;
    }
  };
}

const strokesUrl = new URL('../../../src/shared/drawing/strokes.ts', import.meta.url);
const contentWidthUrl = new URL('../../../src/renderer/blocks/structured/content-width.ts', import.meta.url);
const frameUrl = new URL('../../../src/renderer/blocks/structured/frame-resize-handles.ts', import.meta.url);

const { scaleStrokes } = await loadRenderer(strokesUrl);

test('scaleStrokes scales ink when a drawing pad is resized', () => {
  const strokes = [{
    points: [{ x: 100, y: 50 }],
    width: 4,
    color: '#000000',
  }];
  const scaled = scaleStrokes(strokes, 200, 100, 400, 200);
  assert.equal(scaled[0].points[0].x, 200);
  assert.equal(scaled[0].points[0].y, 100);
  assert.ok(scaled[0].width > 4);
});

test('structured frame resize exposes corner and edge handles', async () => {
  const { attachStructuredFrameResize, FRAME_EDGES, FRAME_CORNERS } = await loadRenderer(frameUrl);
  assert.equal(FRAME_CORNERS.length, 4);
  assert.equal(FRAME_EDGES.length, 4);
  const host = document.createElement('div');
  const detach = attachStructuredFrameResize({
    host,
    minWidth: 80,
    maxWidth: 800,
    minHeight: 60,
    maxHeight: 600,
    readSize: () => ({ width: 200, height: 100 }),
    onPreview: () => {},
    onCommit: () => {},
  });
  assert.equal(host.querySelectorAll('.structured-frame-handle').length, 8);
  detach();
});

test('pointercancel removes structured-frame-resizing and reverts preview', async () => {
  const { attachStructuredFrameResize } = await loadRenderer(frameUrl);
  let committed = null;
  let lastPreview = null;
  const host = document.createElement('div');
  document.body.append(host);
  Object.defineProperty(host, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      top: 100,
      left: 40,
      bottom: 200,
      right: 240,
      width: 200,
      height: 100,
    }),
  });
  const detach = attachStructuredFrameResize({
    host,
    minWidth: 80,
    maxWidth: 800,
    minHeight: 60,
    maxHeight: 600,
    readSize: () => ({ width: 200, height: 100 }),
    onPreview: (size) => {
      lastPreview = size;
    },
    onCommit: (size) => {
      committed = size;
    },
  });
  const south = host.querySelector('.structured-frame-s');
  assert.ok(south instanceof HTMLElement);
  south.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  assert.ok(host.classList.contains('structured-frame-resizing'));
  south.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 250 }));
  assert.equal(lastPreview.height, 150);
  south.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
  assert.ok(!host.classList.contains('structured-frame-resizing'));
  assert.equal(committed, null);
  assert.deepEqual(lastPreview, { width: 200, height: 100, offsetTop: 0, offsetLeft: 0 });
  detach();
});

test('north edge frame resize keeps bottom fixed via offsetTop preview', async () => {
  const { attachStructuredFrameResize } = await loadRenderer(frameUrl);
  let preview = null;
  const host = document.createElement('div');
  document.body.append(host);
  Object.defineProperty(host, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      top: 100,
      left: 40,
      bottom: 200,
      right: 240,
      width: 200,
      height: 100,
    }),
  });
  const detach = attachStructuredFrameResize({
    host,
    minWidth: 80,
    maxWidth: 800,
    minHeight: 60,
    maxHeight: 600,
    readSize: () => ({ width: 200, height: 100, offsetTop: 0, offsetLeft: 0 }),
    onPreview: (size) => {
      preview = size;
    },
    onCommit: () => {},
  });
  const north = host.querySelector('.structured-frame-n');
  assert.ok(north instanceof HTMLElement);
  north.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 100 }));
  north.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 130 }));
  assert.ok(preview !== null);
  assert.equal(preview.height, 70);
  assert.equal(preview.offsetTop, 30);
  detach();
});

test('image payload stores explicit display height', async () => {
  const imageDocUrlFixed = new URL('../../../src/renderer/blocks/image/document.ts', import.meta.url);
  const { imageBlockFromPayload, imagePayloadFromBlock } = await loadRenderer(imageDocUrlFixed);
  const block = imageBlockFromPayload('img-1', {
    sha256: 'a'.repeat(64),
    width: 3,
    height: 1.5,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: '',
  });
  assert.equal(block.height, 1.5);
  const payload = imagePayloadFromBlock(block);
  assert.equal(payload.height, 1.5);
});

test('structuredColumnWidthPx reads page sheet inner width', async () => {
  const { structuredColumnWidthPx } = await loadRenderer(contentWidthUrl);
  const sheet = document.createElement('div');
  sheet.className = 'page-sheet';
  sheet.style.width = '700px';
  sheet.style.padding = '20px';
  document.body.append(sheet);
  const host = document.createElement('div');
  sheet.append(host);
  try {
    Object.defineProperty(sheet, 'clientWidth', { value: 700, configurable: true });
    const width = structuredColumnWidthPx(host, 624);
    assert.ok(width >= 650, `expected inner width near 660, got ${width}`);
  } finally {
    sheet.remove();
  }
});