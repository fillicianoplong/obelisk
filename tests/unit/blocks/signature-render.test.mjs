import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const paintUrl = new URL('../../../src/renderer/blocks/signature/signature-paint.ts', import.meta.url);
const rasterUrl = new URL('../../../src/renderer/blocks/signature/raster.ts', import.meta.url);

test('signature view keeps the same object url when only selection changes', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/signature/view.ts'), 'utf8');
  assert.match(source, /displayedSha256/);
  assert.match(source, /objectUrl !== null/);
});

test('dark mode shows light signature ink on screen while PNG export keeps stored colours', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/signature/signature.css'), 'utf8');
  assert.match(css, /html\[data-theme='dark'\][\s\S]*\.signature-block-img[\s\S]*filter:\s*invert\(1\)/);
  assert.match(css, /@media print[\s\S]*\.signature-block-img[\s\S]*filter:\s*none/);
  const raster = await readFile(path.join(root, 'src/renderer/blocks/signature/raster.ts'), 'utf8');
  assert.doesNotMatch(raster, /darkTheme/);
  const { paintSignatureStrokes } = await loadRenderer(paintUrl);
  const strokes = [{
    points: [{ x: 0, y: 0 }, { x: 12, y: 0 }],
    width: 2,
    color: '#000000',
  }];
  let strokeStyle = '';
  const ctx = {
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    set lineJoin(_value) {},
    set lineCap(_value) {},
    set globalAlpha(_value) {},
    set globalCompositeOperation(_value) {},
    set lineWidth(_value) {},
    set strokeStyle(value) {
      strokeStyle = value;
    },
  };
  paintSignatureStrokes(ctx, strokes, 100, 48, { darkTheme: true });
  assert.equal(strokeStyle, '#DADADA');
  strokeStyle = '';
  paintSignatureStrokes(ctx, strokes, 100, 48);
  assert.equal(strokeStyle, '#000000');
});