import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('OBL-236: DirModal listens on the document so Escape works after focus leaves the panel', async () => {
  const source = await readFile(
    path.join(root, 'src/renderer/shell/dialog/DirModal.tsx'),
    'utf8',
  );
  assert.match(source, /doc\.addEventListener\('keydown', onDocumentKeyDown, true\)/);
  assert.match(source, /topmostDirModalBackdrop/);
  assert.match(source, /restoreDialogFocus/);
});