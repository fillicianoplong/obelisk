import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const strokes = await import('../../../dist/shared/drawing/strokes.js');
const render = await import('../../../dist/shared/drawing/render.js');

test('a highlighter stroke is wide, translucent, flat-tipped and multiplies', () => {
  const stroke = { points: [{ x: 0, y: 0 }, { x: 40, y: 0 }], width: 16, color: '#FACC15', highlighter: true };
  const attrs = render.strokeSvgAttributes(stroke, { useDocumentColors: true });
  assert.equal(attrs['stroke-linecap'], 'butt');
  assert.ok(Number(attrs['stroke-opacity']) < 1);
  assert.match(attrs.style, /mix-blend-mode:\s*multiply/);
  const pen = render.strokeSvgAttributes({ points: stroke.points, width: 3, color: '#FF0000' }, { useDocumentColors: true });
  assert.equal(pen['stroke-linecap'], 'round');
  assert.equal(pen['stroke-opacity'], '1');
});

test('highlighter strokes are drawn under pen strokes', () => {
  const { document } = parseHTML('<div></div>');
  const list = [
    { points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], width: 2, color: '#000000' },
    { points: [{ x: 0, y: 2 }, { x: 5, y: 2 }], width: 16, color: '#FACC15', highlighter: true },
  ];
  const svg = render.renderStrokesSvg(document, 10, 10, list);
  const order = [...svg.querySelectorAll('polyline')].map((el) => el.getAttribute('data-stroke-index'));
  assert.deepEqual(order, ['1', '0']);
});

test('the eraser removes every stroke crossed while dragging', () => {
  const list = [
    { points: [{ x: 0, y: 0 }, { x: 0, y: 100 }], width: 2, color: '#000000' },
    { points: [{ x: 50, y: 0 }, { x: 50, y: 100 }], width: 2, color: '#000000' },
    { points: [{ x: 100, y: 0 }, { x: 100, y: 100 }], width: 2, color: '#000000' },
    { points: [{ x: 0, y: 200 }, { x: 100, y: 200 }], width: 2, color: '#000000' },
  ];
  const hits = strokes.strokeIndicesAlongPath(list, { x: -5, y: 50 }, { x: 105, y: 53 });
  assert.deepEqual(hits, [0, 1, 2]);
  assert.deepEqual(strokes.strokeIndicesAlongPath(list, { x: 20, y: 50 }, { x: 30, y: 50 }), []);
});

test('pen and highlighter are split buttons with color and size menus', async () => {
  const { DrawingToolbar } = await loadRenderer(new URL('../../../src/renderer/blocks/drawing/toolbar.ts', import.meta.url));
  const { document } = parseHTML('<div id="host"></div>');
  const state = { tool: 'pen', color: '#000000', widthKey: 'medium', width: 3 };
  const toolbar = new DrawingToolbar({
    getState: () => state,
    setState: (patch) => Object.assign(state, patch),
    onUndo() {},
    onRedo() {},
    onClear() {},
    ownerDocument: document,
  });
  const label = (text) => toolbar.root.querySelector(`[aria-label="${text}"]`);
  assert.ok(label('Pen'));
  assert.ok(label('Pen color and size'));
  assert.ok(label('Highlighter'));
  assert.ok(label('Highlighter color and size'));
  assert.equal(label('Color'), null);
  assert.equal(label('Stroke width'), null);
  label('Highlighter').click();
  assert.equal(state.tool, 'highlighter');
  assert.ok(state.width >= 8);
  assert.equal(state.color.toLowerCase(), '#facc15');
  label('Pen').click();
  assert.equal(state.tool, 'pen');
  assert.equal(state.width, 3);
});

test('drawing code uses no hand-drawn svg icons', async () => {
  const dir = path.join(root, 'src/renderer/blocks/drawing');
  for (const name of await readdir(dir)) {
    if (!name.endsWith('.ts')) continue;
    const source = await readFile(path.join(dir, name), 'utf8');
    assert.doesNotMatch(source, /<path\s|M\d+ \d+L|createElementNS\([^)]*'path'\)/, name);
  }
});
