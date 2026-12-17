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
      this.shiftKey = init.shiftKey ?? false;
    }
  };
}

const blockResizeUrl = new URL('../../../src/renderer/blocks/structured/block-resize.ts', import.meta.url);
const contentWidthUrl = new URL('../../../src/renderer/blocks/structured/content-width.ts', import.meta.url);
const frameUrl = new URL('../../../src/renderer/blocks/structured/frame-resize-handles.ts', import.meta.url);
const scaleBodyUrl = new URL('../../../src/renderer/blocks/canvas/scale-body.ts', import.meta.url);
const imageDocUrlFixed = new URL('../../../src/renderer/blocks/image/document.ts', import.meta.url);

const {
  clampWidthToColumn,
  clampComplexBlockHeightPx,
  computeComplexBlockHeightResize,
  computeStructuredFrameResize,
  shouldLockResizeAspect,
  COLUMN_SNAP_THRESHOLD_PX,
  COMPLEX_BLOCK_MIN_HEIGHT_PX,
} = await loadRenderer(blockResizeUrl);

test('column snap pulls width to the text column when near full width', () => {
  assert.equal(clampWidthToColumn(612, 624, 80), 624);
  assert.equal(clampWidthToColumn(624 - COLUMN_SNAP_THRESHOLD_PX, 624, 80), 624);
  assert.equal(clampWidthToColumn(500, 624, 80), 500);
});

test('media blocks lock corner aspect; structured blocks need Shift', () => {
  assert.equal(shouldLockResizeAspect('media-default', 'se', false), true);
  assert.equal(shouldLockResizeAspect('structured-free', 'se', false), false);
  assert.equal(shouldLockResizeAspect('structured-free', 'se', true), true);
});

test('corner resize keeps aspect ratio for media-default mode', () => {
  const rect = { top: 0, left: 0, right: 200, bottom: 100 };
  const size = computeStructuredFrameResize({
    handle: 'se',
    startWidth: 200,
    startHeight: 100,
    startOffsetTop: 0,
    startOffsetLeft: 0,
    anchorRect: rect,
    clientX: 260,
    clientY: 130,
    minWidth: 80,
    maxWidth: 800,
    minHeight: 60,
    maxHeight: 600,
    aspectMode: 'media-default',
    shiftKey: false,
  });
  assert.ok(Math.abs(size.width / size.height - 2) < 0.05, JSON.stringify(size));
});

test('complex block vertical resize never goes below 120px', () => {
  assert.equal(COMPLEX_BLOCK_MIN_HEIGHT_PX, 120);
  assert.equal(clampComplexBlockHeightPx(0), 120);
  assert.equal(clampComplexBlockHeightPx(-40), 120);
  const height = computeComplexBlockHeightResize({
    anchorRect: { top: 100, bottom: 300 },
    clientY: 110,
    minHeight: 80,
    maxHeight: 800,
  });
  assert.equal(height, 120);
});

test('complex block height resize exposes a single bottom handle', async () => {
  const { attachComplexBlockHeightResize, COMPLEX_BLOCK_MIN_HEIGHT_PX } = await loadRenderer(frameUrl);
  const host = document.createElement('div');
  document.body.append(host);
  Object.defineProperty(host, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      top: 100,
      left: 0,
      bottom: 300,
      right: 400,
      width: 400,
      height: 200,
    }),
  });
  let committed = null;
  const detach = attachComplexBlockHeightResize({
    host,
    columnSnapHost: host,
    columnWidthFallbackPx: 400,
    minHeight: COMPLEX_BLOCK_MIN_HEIGHT_PX,
    maxHeight: 800,
    readHeight: () => 200,
    onCommit: (height, columnWidth) => {
      committed = { height, columnWidth };
    },
  });
  assert.equal(host.querySelectorAll('.structured-frame-handle').length, 1);
  assert.ok(host.querySelector('.complex-block-resize-handle'));
  const south = host.querySelector('.structured-frame-s');
  south.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 300 }));
  south.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 105 }));
  const outline = host.querySelector('.structured-resize-outline');
  assert.equal(outline.style.height, '120px');
  south.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: 105 }));
  assert.deepEqual(committed, { height: 120, columnWidth: 400 });
  detach();
});

test('structured frame resize exposes eight handles and outline preview while dragging', async () => {
  const { attachStructuredFrameResize, FRAME_EDGES, FRAME_CORNERS } = await loadRenderer(frameUrl);
  assert.equal(FRAME_CORNERS.length, 4);
  assert.equal(FRAME_EDGES.length, 4);
  const host = document.createElement('div');
  let preview = null;
  let committed = null;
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
    onCommit: (size) => {
      committed = size;
    },
    aspectMode: 'structured-free',
  });
  assert.equal(host.querySelectorAll('.structured-frame-handle').length, 8);
  const north = host.querySelector('.structured-frame-n');
  assert.ok(north instanceof HTMLElement);
  north.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 100 }));
  north.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 130 }));
  const outline = host.querySelector('.structured-resize-outline');
  assert.ok(outline instanceof HTMLElement);
  assert.equal(outline.style.height, '70px');
  assert.ok(preview !== null);
  assert.equal(preview.height, 70);
  assert.equal(preview.offsetTop, 30);
  assert.equal(host.classList.contains('structured-frame--resizing'), true);
  north.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: 130 }));
  assert.equal(host.classList.contains('structured-frame--resizing'), false);
  assert.ok(committed !== null);
  detach();
});

test('resizeCanvasFrame changes dimensions without scaling object coordinates', async () => {
  const { resizeCanvasFrame } = await loadRenderer(scaleBodyUrl);
  const body = {
    width: 200,
    height: 100,
    grid: { size: 8, visible: false, snap: true },
    objects: [{
      kind: 'stroke',
      points: [{ x: 40, y: 20 }],
      width: 2,
      color: '#112233',
    }],
  };
  const resized = resizeCanvasFrame(body, 320, 100);
  assert.equal(resized.width, 320);
  assert.equal(resized.height, 100);
  assert.deepEqual(resized.objects[0].points, [{ x: 40, y: 20 }]);
});

test('image payload stores explicit display height', async () => {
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