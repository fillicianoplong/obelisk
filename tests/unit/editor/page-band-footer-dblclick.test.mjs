import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('pages layout handles footer margin double-click the same way as header', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/layout/paginate-plugin.ts'), 'utf8');
  assert.match(source, /dblclick\(view, event\)/);
  assert.match(source, /pageBandMarginAtPoint\(view, event\.clientX, event\.clientY\)/);
  assert.match(source, /requestShellBandEdit\(marginBand\.part, marginBand\.page/);
});

test('page bands still wire footer double-click into edit mode', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/header/PageBands.tsx'), 'utf8');
  assert.match(source, /onDoubleClick=\{\(event\) =>/);
  assert.match(source, /onEdit\(part, page\)/);
});