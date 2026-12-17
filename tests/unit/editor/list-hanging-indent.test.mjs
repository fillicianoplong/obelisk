import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('numbered lists use a hanging marker column and text inset', async () => {
  const editor = (await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8')).replaceAll('\r\n', '\n');
  const tokens = (await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.match(tokens, /--list-marker-width:\s*1\.5em/);
  assert.match(tokens, /--list-marker-gap:\s*0\.5em/);
  assert.match(tokens, /--list-text-inset:\s*calc\(var\(--list-marker-width\) \+ var\(--list-marker-gap\)\)/);
  assert.match(
    editor,
    /ol\[data-list-style='numbered'\] > li\[data-list-item\]\s*\{[^}]*padding-inline-start:\s*var\(--list-text-inset\)/,
  );
  assert.match(
    editor,
    /ol\[data-list-style='numbered'\] > li\[data-list-item\]::before\s*\{[^}]*position:\s*absolute/,
  );
  assert.match(
    editor,
    /ol\[data-list-style='numbered'\] > li\[data-list-item\]\[data-level='0'\]::before\s*\{\s*content:\s*counter\(obl-num-0\) "\."/,
  );
  assert.doesNotMatch(editor, /counter\(obl-num-0\) "\. "/);
});