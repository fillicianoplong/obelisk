import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('grip context menus anchor at the pointer, not the handle box edge', async () => {
  const source = await readFile(
    path.join(root, 'src/renderer/shell/contextmenu/editor-plugin.ts'),
    'utf8',
  );
  assert.match(source, /clientX:\s*event\.clientX/);
  assert.match(source, /clientY:\s*event\.clientY/);
  assert.doesNotMatch(source, /clientX:\s*rect\.right/);
});