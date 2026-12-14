import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('empty-hint layout chrome is scoped to paragraph hosts only', async () => {
  const layoutCss = await readFile(
    path.join(root, 'src/renderer/editor/block-handle-layout.css'),
    'utf8',
  );
  assert.match(layoutCss, /^p\.block-empty-hint\s*\{/m);
  assert.doesNotMatch(layoutCss, /^\.block-empty-hint\s*\{/m);
});

test('structured block styles are not targeted by the empty-hint overlay rules', async () => {
  const layoutCss = await readFile(
    path.join(root, 'src/renderer/editor/block-handle-layout.css'),
    'utf8',
  );
  assert.doesNotMatch(layoutCss, /\.structured-block/);
  assert.doesNotMatch(layoutCss, /\.image-block/);
  assert.doesNotMatch(layoutCss, /\.drawing-block/);
  assert.doesNotMatch(layoutCss, /\.signature-block/);
  const imageCss = await readFile(path.join(root, 'src/renderer/blocks/image/image.css'), 'utf8');
  assert.match(imageCss, /\.image-block-frame\s*\{[^}]*min-height:/);
});