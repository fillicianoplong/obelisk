import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('Settings tabpanel is labelled by its tab, not as Document', async () => {
  const source = await readFile(path.join(root, 'src/renderer/shell/PageArea.tsx'), 'utf8');
  const settingsBlock = source.slice(source.indexOf("kind === 'settings'"), source.indexOf("kind === 'about'"));
  assert.match(settingsBlock, /aria-labelledby=\{`tab-\$\{tabId\}`\}/);
  assert.doesNotMatch(settingsBlock, /DOCUMENT_LABEL/);
  assert.doesNotMatch(settingsBlock, /aria-label=\{DOCUMENT_LABEL\}/);
});