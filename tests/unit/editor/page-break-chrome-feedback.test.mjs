import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const handlePath = path.join(root, 'src/renderer/editor/block-handle-plugin.ts');
const pointerPath = path.join(root, 'src/renderer/editor/page-break-pointer.ts');

test('page break chrome height is not synced from measured band height', async () => {
  const source = await readFile(handlePath, 'utf8');
  assert.doesNotMatch(
    source,
    /setProperty\('--page-break-chrome-height',\s*`\$\{band\.height/,
  );
});

test('page break pointer band ignores flow spacers', async () => {
  const source = await readFile(pointerPath, 'utf8');
  assert.doesNotMatch(source, /page-flow-spacer/);
  assert.match(source, /pageBreakChromeHeightPx/);
});