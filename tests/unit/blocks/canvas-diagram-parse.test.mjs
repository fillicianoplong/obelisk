import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const documentUrl = new URL('../../../src/renderer/blocks/canvas/document.ts', import.meta.url);
const payloadUrl = new URL('../../../src/renderer/blocks/structured/payload.ts', import.meta.url);
const manifestUrl = new URL('../../../src/shared/manifest/build.ts', import.meta.url);

const { defaultCanvasBody, parseCanvasPayload, canvasPayloadFromBlock, canvasBlockFromDocument } = await loadRenderer(documentUrl);
const { stringifyPayload } = await loadRenderer(payloadUrl);
const { imageHashesInDocument } = await loadRenderer(manifestUrl);

const HASH = 'ab'.repeat(32);

test('layered ink and diagram flatten into one scene and round-trip', () => {
  const layered = {
    width: 400,
    height: 240,
    grid: { size: 8, visible: false, snap: true },
    objects: [
      {
        kind: 'ink',
        id: 'ink-1',
        x: 10,
        y: 20,
        width: 200,
        height: 120,
        strokes: [{ points: [{ x: 4, y: 6 }, { x: 30, y: 40 }], width: 3, color: '#112233' }],
      },
      {
        kind: 'diagram',
        id: 'diagram-1',
        x: 0,
        y: 0,
        width: 320,
        height: 160,
        canvas: {
          width: 320,
          height: 160,
          shapes: [{
            id: 's1',
            kind: 'rectangle',
            x: 8,
            y: 8,
            width: 64,
            height: 32,
            text: 'A',
            fill: '#FFFFFF',
            stroke: '#000000',
            textColor: '#000000',
          }],
          connectors: [],
        },
      },
      {
        kind: 'image',
        id: 'img-1',
        x: 12,
        y: 12,
        width: 40,
        height: 40,
        sha256: HASH,
        alt: 'mark',
      },
    ],
  };
  const fromDocument = canvasBlockFromDocument(layered);
  assert.equal(fromDocument.objects.some((object) => object.kind === 'shape'), true);
  assert.equal(fromDocument.objects.some((object) => object.kind === 'ink'), false);
  const parsed = parseCanvasPayload({
    blockId: 'canvas-1',
    payload: stringifyPayload(layered),
  });
  assert.ok(parsed);
  assert.equal(parsed.objects.some((object) => object.kind === 'ink' || object.kind === 'diagram'), false);
  const stroke = parsed.objects.find((object) => object.kind === 'stroke');
  assert.equal(stroke.points[0].x, 14);
  assert.equal(stroke.points[0].y, 26);
  const shape = parsed.objects.find((object) => object.kind === 'shape');
  assert.equal(shape.shape, 'rectangle');
  assert.equal(shape.x, 8);
  assert.equal(shape.text, 'A');
  const image = parsed.objects.find((object) => object.kind === 'image');
  assert.equal(image.sha256, HASH);

  const again = parseCanvasPayload({
    blockId: 'canvas-1',
    payload: stringifyPayload(canvasPayloadFromBlock(parsed)),
  });
  assert.equal(again.objects.filter((object) => object.kind === 'shape').length, 1);
  assert.equal(again.objects.filter((object) => object.kind === 'stroke').length, 1);
  assert.equal(defaultCanvasBody().objects.length, 0);

  const hashes = imageHashesInDocument({
    blocks: [{ type: 'canvas', objects: again.objects }],
  });
  assert.equal(hashes.has(HASH), true);
});
