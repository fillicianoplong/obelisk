import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const stageUrl = new URL('../../../src/renderer/blocks/canvas/stage.ts', import.meta.url);
const documentUrl = new URL('../../../src/renderer/blocks/canvas/document.ts', import.meta.url);
const payloadUrl = new URL('../../../src/renderer/blocks/structured/payload.ts', import.meta.url);

const { defaultDiagramObject, addCanvasObject } = await loadRenderer(stageUrl);
const { defaultCanvasBody, parseCanvasPayload, canvasPayloadFromBlock } = await loadRenderer(documentUrl);
const { stringifyPayload } = await loadRenderer(payloadUrl);

test('default diagram object round-trips through canvas payload', () => {
  const base = defaultCanvasBody();
  const diagram = defaultDiagramObject(base.width, base.height);
  const next = addCanvasObject(base, diagram);
  const payload = stringifyPayload(canvasPayloadFromBlock(next));
  const parsed = parseCanvasPayload({ blockId: 'canvas-1', payload });
  assert.equal(parsed?.objects.filter((object) => object.kind === 'diagram').length, 1);
});