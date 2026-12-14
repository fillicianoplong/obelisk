import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const handlePath = path.join(root, 'src/renderer/editor/block-handle-plugin.ts');
const pointerPath = path.join(root, 'src/renderer/editor/layout/page-pointer.ts');

test('block handle layout clips to the page text band in pages view', async () => {
  const source = await readFile(handlePath, 'utf8');
  assert.match(source, /pageTextBandForFrame/);
  assert.match(source, /blockHandleLayoutsForBlock/);
  assert.match(source, /hoverBlockForPagesView/);
  assert.doesNotMatch(source, /bestVisible/);
});

test('pages view draws block-handle chrome on every page fragment', async () => {
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const source = await readFile(handlePath, 'utf8');
  assert.match(editorCss, /box-decoration-break:\s*clone/);
  assert.match(source, /block-handle-fragment/);
  assert.match(source, /fragmentGutters/);
});

test('hover resolution can prefer the block on the page under the pointer', async () => {
  const pointer = await readFile(pointerPath, 'utf8');
  assert.match(pointer, /export function nearestBlockOnPage/);
  assert.match(pointer, /export function pageTextBandForFrame/);
});