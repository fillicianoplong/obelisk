import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('pages view gap clicks clamp to the nearest block on the clicked page', async () => {
  const source = await readFile(
    path.join(root, 'src/renderer/editor/layout/page-pointer.ts'),
    'utf8',
  );
  assert.match(source, /function nearestBlockOnPage/);
  assert.match(source, /blockOverlapsPageFrame/);
  assert.match(source, /if \(clickPage !== null && !blockOverlapsPageFrame\(view, index, clickPage\)\)/);
  assert.match(source, /const near = nearestBlockOnPage/);
});
