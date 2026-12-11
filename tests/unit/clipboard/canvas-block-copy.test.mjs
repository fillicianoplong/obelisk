import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const copyHtmlUrl = new URL('../../../src/renderer/clipboard/copy-html.ts', import.meta.url);
const blockPngUrl = new URL('../../../src/renderer/clipboard/block-png.ts', import.meta.url);
const shapeModelUrl = new URL('../../../src/shared/diagram/shape-model.ts', import.meta.url);

test('canvas block HTML copy uses rendered PNG instead of muted placeholder', async () => {
  const { blocksRichHtml } = await loadRenderer(copyHtmlUrl);
  const block = {
    type: 'canvas',
    id: 'canvas-copy-1',
    width: 240,
    height: 120,
    objects: [],
    grid: { size: 8, visible: false, snap: true },
  };
  const html = blocksRichHtml([block], {
    blockPngDataUrl: () => 'data:image/png;base64,iVBORw0KGgo=',
  });
  assert.match(html, /<img[^>]+src="data:image\/png;base64,iVBORw0KGgo="/);
  assert.doesNotMatch(html, /color:\s*#5B6574[^<]*>Canvas<\/p>/);
});

test('blockPngDataUrl composites ink strokes inside a canvas block', async () => {
  const { document } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  globalThis.document = document;
  const { blockPngDataUrl } = await loadRenderer(blockPngUrl);
  const { emptyDiagramCanvas } = await loadRenderer(shapeModelUrl);
  const diagram = emptyDiagramCanvas();
  const block = {
    type: 'canvas',
    id: 'canvas-png-1',
    width: diagram.width,
    height: diagram.height,
    objects: [{
      kind: 'ink',
      id: 'ink-1',
      x: 0,
      y: 0,
      width: diagram.width,
      height: diagram.height,
      strokes: [{ points: [{ x: 20, y: 20 }, { x: 80, y: 60 }], width: 3, color: '#112233' }],
    }],
    grid: { size: 8, visible: false, snap: true },
  };
  const dataUrl = blockPngDataUrl(block, document);
  assert.ok(dataUrl !== null && dataUrl.startsWith('data:image/png'));
});