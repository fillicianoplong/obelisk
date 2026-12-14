import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const documentUrl = new URL('../../../src/renderer/blocks/canvas/document.ts', import.meta.url);
const payloadUrl = new URL('../../../src/renderer/blocks/structured/payload.ts', import.meta.url);
const manifestUrl = new URL('../../../src/shared/manifest/build.ts', import.meta.url);
const checkUrl = new URL('../../../src/shared/schema/check.ts', import.meta.url);

const { parseCanvasPayload } = await loadRenderer(documentUrl);
const { stringifyPayload } = await loadRenderer(payloadUrl);
const { documentWithoutUnavailableCanvasImages } = await loadRenderer(manifestUrl);
const { checkPair } = await loadRenderer(checkUrl);

const HASH = 'ab'.repeat(32);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function shell(blocks) {
  const fields = {
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
  return {
    view: 'pageless',
    page: {
      paper: 'letter',
      orientation: 'portrait',
      margins: { top: 1, right: 1, bottom: 1, left: 1 },
    },
    header: { id: id(1), ...fields },
    footer: { id: id(2), ...fields },
    blocks,
  };
}

test('migration drops a signature with no bytes and keeps strokes and shapes', () => {
  const parsed = parseCanvasPayload({
    blockId: id(3),
    payload: stringifyPayload({
      width: 400,
      height: 240,
      grid: { size: 8, visible: false, snap: true },
      objects: [
        {
          kind: 'ink',
          id: 'ink-1',
          x: 0,
          y: 0,
          width: 400,
          height: 240,
          strokes: [{ points: [{ x: 4, y: 6 }, { x: 30, y: 40 }], width: 3, color: '#112233' }],
        },
        {
          kind: 'diagram',
          id: 'diagram-1',
          x: 0,
          y: 0,
          width: 200,
          height: 120,
          canvas: {
            width: 200,
            height: 120,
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
          kind: 'signature',
          id: 'sig-missing',
          x: 12,
          y: 12,
          width: 80,
          height: 40,
          sha256: '',
        },
        {
          kind: 'image',
          id: 'img-1',
          x: 16,
          y: 16,
          width: 40,
          height: 40,
          sha256: HASH,
          alt: 'mark',
        },
      ],
    }),
  });
  assert.ok(parsed);
  assert.equal(parsed.objects.some((object) => object.kind === 'signature'), false);
  assert.equal(parsed.objects.some((object) => object.kind === 'stroke'), true);
  assert.equal(parsed.objects.some((object) => object.kind === 'shape'), true);
  assert.equal(parsed.objects.some((object) => object.kind === 'image' && object.sha256 === HASH), true);
});

test('save drops canvas images whose bytes are missing and still writes the scene', () => {
  const document = shell([{
    type: 'canvas',
    id: id(3),
    width: 400,
    height: 240,
    grid: { size: 8, visible: false, snap: true },
    objects: [
      {
        kind: 'shape',
        id: 's1',
        shape: 'rectangle',
        x: 40,
        y: 40,
        width: 80,
        height: 48,
        text: 'A',
        fill: '#FFFFFF',
        stroke: '#111111',
        textColor: '#111111',
      },
      {
        kind: 'image',
        id: 'img-missing',
        x: 16,
        y: 16,
        width: 48,
        height: 48,
        sha256: HASH,
        alt: '',
      },
      {
        kind: 'signature',
        id: 'sig-missing',
        x: 20,
        y: 20,
        width: 80,
        height: 40,
        sha256: '',
      },
    ],
  }]);
  const manifest = { format: 'obelisk', formatVersion: 1, writer: '0.1.93.0', images: [] };
  const before = checkPair(document, manifest);
  assert.equal(before.ok, false);
  const ready = documentWithoutUnavailableCanvasImages(document, new Set());
  assert.deepEqual(ready.blocks[0].objects.map((object) => object.kind), ['shape']);
  const after = checkPair(ready, manifest);
  assert.equal(after.ok, true, JSON.stringify(after));
});
