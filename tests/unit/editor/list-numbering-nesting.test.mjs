import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('numbered lists restart markers per nesting level', async () => {
  const css = (await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.match(css, /ol\[data-list-style='numbered'\][\s\S]*counter-reset:\s*obl-num-0/);
  assert.match(css, /li\[data-list-item\]\[data-level='0'\][\s\S]*counter-increment:\s*obl-num-0/);
  assert.match(css, /li\[data-list-item\]\[data-level='0'\]::before[\s\S]*counter\(obl-num-0\)/);
  assert.match(css, /li\[data-list-item\]\[data-level='1'\][\s\S]*counter-increment:\s*obl-num-1/);
  assert.match(css, /li\[data-list-item\]\[data-level='1'\]::before[\s\S]*counter\(obl-num-1,\s*lower-alpha\)/);
  assert.match(css, /li\[data-list-item\]\[data-level='2'\]::before[\s\S]*counter\(obl-num-2,\s*lower-roman\)/);
  assert.match(css, /li\[data-list-item\]\[data-level='0'\][\s\S]*counter-reset:\s*obl-num-1/);
});