import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const installSource = path.join(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
  'src/main/ipc/install.ts',
);

test('OBL-259 context menus use the native menu popup IPC path', async () => {
  const source = await readFile(installSource, 'utf8');
  assert.match(source, /menu:popup/);
  assert.match(source, /popupNativeMenu/);
});

test('OBL-354 native menu popup uses screen coordinates from the renderer', async () => {
  const source = await readFile(installSource, 'utf8');
  const block = source.slice(source.indexOf("'menu:popup'"), source.indexOf("'clipboard:write'"));
  assert.doesNotMatch(block, /bounds\.x \+ request\.x/);
  assert.match(block, /request\.x/);
});