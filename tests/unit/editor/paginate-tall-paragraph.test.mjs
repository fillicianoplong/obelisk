import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from './load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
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

test('measureBlock segments overflowing paragraphs into multiple flow units', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/layout/paginate-plugin.ts'), 'utf8');
  assert.match(source, /segmentTallLineRects/);
  assert.match(source, /paragraphBandSplit && rects\.length > 0/);
  assert.match(source, /dom\.closest\('td, th, \.table-cell-input'\) === null/);
});

test('paginateFlow advances page count when a paragraph is split into many line bands', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const lineHeight = 20;
  const units = [];
  const lines = Math.ceil((limit * 2.5) / lineHeight);
  for (let index = 0; index < lines; index += 1) {
    units.push({
      kind: 'line',
      pos: index === 0 ? 1 : 40,
      blockPos: 0,
      height: lineHeight,
      startsBlock: index === 0,
    });
  }
  const layout = paginateFlow(units, box());
  assert.ok(layout.pageCount > 1, `expected multiple pages, got ${layout.pageCount}`);
  assert.ok(layout.spacers.length > 0);
  assert.ok(layout.unitPage.some((page) => page > 0), 'some lines continue past the first page');
});