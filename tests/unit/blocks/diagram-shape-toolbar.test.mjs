import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('shape diagram canvas Enter inserts a paragraph below the block', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/diagram/canvas-editor.ts'), 'utf8');
  assert.match(source, /enterAfterSelectedBlockCommand/);
  assert.match(source, /event\.key === 'Enter' && !event\.shiftKey/);
});

test('signature insert menu command does not auto-open the shell dialog', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/signature/commands.ts'), 'utf8');
  const menu = source.slice(source.indexOf("menuId === 'insert-signature'"), source.indexOf("menuId === 'signature-change'"));
  assert.doesNotMatch(menu, /requestShellCommand/);
  assert.match(menu, /view\.focus\(\)/);
});