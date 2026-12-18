import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('embedded diagram toolbar does not register a second Select button', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/diagram/diagram-bubble.ts'), 'utf8');
  assert.match(source, /if \(this\.ownsToolbar\) \{[\s\S]*tool-select/);
  assert.match(source, /hostToolbar\?:/);
});

test('shape diagram canvas Enter inserts a paragraph below the block', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/diagram/canvas-editor.ts'), 'utf8');
  assert.match(source, /enterAfterSelectedBlockCommand/);
  assert.match(source, /event\.key === 'Enter' && !event\.shiftKey/);
});

test('diagram move and resize snap to the shared grid', async () => {
  const { moveShape, resizeShape, emptyDiagramCanvas, createShape, snapDiagramCoord, DIAGRAM_GRID_SIZE } = await import(
    '../../../dist/shared/diagram/shape-model.js'
  );
  assert.equal(DIAGRAM_GRID_SIZE, 8);
  assert.equal(snapDiagramCoord(9), 8);
  let canvas = emptyDiagramCanvas();
  canvas = createShape(canvas, { kind: 'rectangle', x: 0, y: 0, width: 40, height: 40, id: 's1' });
  const moved = moveShape(canvas, 's1', 11, 19);
  assert.equal(moved.shapes[0].x, 8);
  assert.equal(moved.shapes[0].y, 16);
  const resized = resizeShape(moved, 's1', { x: 0, y: 0, width: 51, height: 41 });
  assert.equal(resized.shapes[0].width, 48);
  assert.equal(resized.shapes[0].height, 40);
});

test('diagram canvas deletes the block when nothing inside is selected', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/diagram/canvas-editor.ts'), 'utf8');
  assert.match(source, /deleteSelectedBlocksCommand/);
  assert.match(source, /selection\.kind !== 'none'/);
});

test('shape diagram surface fills block width', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/diagram/diagram.css'), 'utf8');
  const editor = await readFile(path.join(root, 'src/renderer/blocks/diagram/canvas-editor.ts'), 'utf8');
  assert.match(css, /aspect-ratio:\s*12 \/ 7/);
  assert.match(editor, /setAttribute\('width', '100%'\)/);
});

test('signature insert menu command does not auto-open the shell dialog', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/signature/commands.ts'), 'utf8');
  const menu = source.slice(source.indexOf("menuId === 'insert-signature'"), source.indexOf("menuId === 'signature-change'"));
  assert.doesNotMatch(menu, /requestShellCommand/);
  assert.match(menu, /insertSignaturePlaceholderCommand/);
});