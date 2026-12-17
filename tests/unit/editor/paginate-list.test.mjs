import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);
const pluginUrl = new URL('../../../src/renderer/editor/layout/paginate-plugin.ts', import.meta.url);
const schemaUrl = new URL('../../../src/renderer/editor/schema.ts', import.meta.url);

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

test('paginateFlow breaks a long sequence of list-sized lines across pages', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const lineHeight = 24;
  const perPage = Math.floor(limit / lineHeight);
  const units = [];
  let pos = 2;
  for (let index = 0; index < perPage + 3; index += 1) {
    units.push({
      pos,
      blockPos: index === 0 ? 0 : pos - 1,
      height: lineHeight,
      kind: 'line',
      startsBlock: index === 0,
    });
    pos += 4;
  }
  const layout = paginateFlow(units, box());
  assert.ok(layout.pageCount >= 2, JSON.stringify({ pageCount: layout.pageCount, spacers: layout.spacers.length }));
  assert.ok(layout.spacers.length >= 1);
});

test('paginationWidgetPos places list page gaps inside the list item', async () => {
  const { paginationWidgetPos } = await loadRenderer(pluginUrl);
  const { editorSchema } = await loadRenderer(schemaUrl);
  const list = editorSchema.nodes.bullet_list.create({ blockId: '00000000-0000-4000-8000-000000000001' }, [
    editorSchema.nodes.list_item.create({ level: 0 }, editorSchema.text('One')),
    editorSchema.nodes.list_item.create({ level: 0 }, editorSchema.text('Two')),
  ]);
  const doc = editorSchema.node('doc', null, [list]);
  const listNode = doc.child(0);
  const secondItemPos = 1 + listNode.child(0).nodeSize;
  assert.ok(secondItemPos > 1);
  const widgetPos = paginationWidgetPos(doc, secondItemPos);
  assert.equal(widgetPos, secondItemPos + 1);
});

test('paginateFlow moves a list item to the next page when its first line would overlap the footer', async () => {
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const limit = textAreaHeight(box());
  const lineHeight = 24;
  const fill = limit - lineHeight * 2;
  const units = [
    { pos: 1, blockPos: 0, height: fill, kind: 'line', startsBlock: true },
    {
      pos: 40,
      blockPos: 0,
      height: lineHeight * 4,
      kind: 'line',
      startsBlock: false,
      listItemInternal: true,
      listItemFirstLine: true,
      listItemPos: 38,
      listItemFitsOnePage: true,
      listItemHeight: lineHeight * 4,
    },
  ];
  const layout = paginateFlow(units, box());
  assert.ok(layout.spacers.length >= 1);
  const spacerPos = layout.spacers[0].pos;
  assert.equal(spacerPos, 38, 'page gap belongs before the list item, not inside it');
});