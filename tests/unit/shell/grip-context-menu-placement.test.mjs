import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('grip context menus anchor at the pointer, not the handle box edge', async () => {
  const gripMenu = await readFile(
    path.join(root, 'src/renderer/editor/block-handle-plugin.ts'),
    'utf8',
  );
  assert.match(gripMenu, /clientX:\s*event\.clientX/);
  assert.match(gripMenu, /clientY:\s*event\.clientY/);

  const placeMenu = await readFile(
    path.join(root, 'src/renderer/shell/menus/place-menu.ts'),
    'utf8',
  );
  assert.match(placeMenu, /readMenuViewport/);
});
