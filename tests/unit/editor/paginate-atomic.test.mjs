import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);

function box() {
  return {
    pageWidth: 816,
    pageHeight: 1056,
    marginTop: 96,
    marginRight: 96,
    marginBottom: 96,
    marginLeft: 96,
    gap: 24,
  };
}

test('spacerPosForUnit keeps atomic blocks and code hosts outside inner content', async () => {
  const { spacerPosForUnit } = await loadRenderer(paginateUrl);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: false,
    atomic: true,
  }), 30);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: false,
    spacerAtBlock: true,
  }), 30);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: true,
  }), 30);
  assert.equal(spacerPosForUnit({
    pos: 40,
    blockPos: 30,
    height: 10,
    kind: 'line',
    startsBlock: false,
  }), 40);
});

test('an atomic image block moves to the next page before the block position', async () => {
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const page = box();
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: 800, kind: 'line', startsBlock: true },
    {
      pos: 12,
      blockPos: 10,
      height: 120,
      kind: 'line',
      startsBlock: true,
      atomic: true,
      spacerAtBlock: true,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers.length, 1);
  assert.equal(layout.spacers[0].pos, 10);
  assert.equal(layout.spacers[0].where, 'widget');
});

test('a code block that fits on one page moves whole before the block', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const used = limit - 40;
  const codeHeight = 80;
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: used, kind: 'line', startsBlock: true },
    {
      pos: 20,
      blockPos: 18,
      height: codeHeight / 2,
      kind: 'line',
      startsBlock: true,
      blockFitsOnePage: true,
      blockHeight: codeHeight,
      spacerAtBlock: true,
    },
    {
      pos: 25,
      blockPos: 18,
      height: codeHeight / 2,
      kind: 'line',
      startsBlock: false,
      blockFitsOnePage: true,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers[0].pos, 18);
});

test('long code splits at line boundaries using the line position for the gap', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const layout = paginateFlow([
    {
      pos: 20,
      blockPos: 18,
      height: limit - 50,
      kind: 'line',
      startsBlock: true,
    },
    {
      pos: 30,
      blockPos: 18,
      height: 100,
      kind: 'line',
      startsBlock: false,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers[0].pos, 30);
});

test('each table row is paginated as an atomic unit', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: limit - 60, kind: 'line', startsBlock: true },
    {
      pos: 10,
      blockPos: 8,
      height: 80,
      kind: 'line',
      startsBlock: true,
      atomic: true,
      spacerAtBlock: true,
    },
    {
      pos: 10,
      blockPos: 8,
      height: 80,
      kind: 'line',
      startsBlock: false,
      atomic: true,
      spacerAtBlock: true,
    },
  ], page);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.spacers[0].pos, 8);
});

test('paragraph spacing on pages scales with zoom in the format sheet', async () => {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const css = await readFile(path.join(root, 'src/renderer/editor/format/csp-format.css'), 'utf8');
  assert.match(
    css,
    /\.page-sheet :is\(p, li\[data-list-item\][\s\S]*\[data-effective-space-after="12"\][\s\S]*var\(--page-zoom/,
  );
});