import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('left-clicking the grip selects without opening the legacy search menu', async () => {
  const source = await readFile(
    path.join(root, 'src/renderer/editor/block-handle-plugin.ts'),
    'utf8',
  );
  assert.match(source, /blockHandleMouseDown\(view, event, blockIndex, null\)/);
  assert.doesNotMatch(source, /openOnClick/);
  assert.doesNotMatch(source, /\(\) => openMenu\(blockIndex\)/);
});
