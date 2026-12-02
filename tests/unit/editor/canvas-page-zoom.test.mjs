import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cssPath = path.join(root, 'src/renderer/blocks/canvas/canvas.css');
const viewPath = path.join(root, 'src/renderer/blocks/canvas/view.ts');

test('canvas frame host scales with page zoom like text', async () => {
  const css = await readFile(cssPath, 'utf8');
  assert.match(css, /\.canvas-frame-host[\s\S]*var\(--page-zoom,\s*1\)/);
  assert.match(css, /--canvas-frame-height/);
  const view = await readFile(viewPath, 'utf8');
  assert.match(view, /--canvas-frame-height/);
  assert.doesNotMatch(view, /frameHost\.style\.height = `\$\{/);
});