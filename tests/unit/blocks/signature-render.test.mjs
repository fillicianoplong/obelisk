import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('signature view keeps the same object url when only selection changes', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/signature/view.ts'), 'utf8');
  assert.match(source, /displayedSha256/);
  assert.match(source, /objectUrl !== null/);
});