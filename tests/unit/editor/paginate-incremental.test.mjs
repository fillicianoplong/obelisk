import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from './load-renderer.mjs';

const incrementalUrl = new URL('../../../src/renderer/editor/layout/paginate-incremental.ts', import.meta.url);
const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);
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

function line(pos, height, startsBlock = false, blockPos = pos - (startsBlock ? 1 : 0)) {
  return {
    pos,
    blockPos,
    height,
    kind: 'line',
    startsBlock,
  };
}

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

async function schemaBundle() {
  const { editorSchema } = await loadRenderer(schemaUrl);
  const paragraph = (n, text) => editorSchema.nodes.paragraph.create(
    { blockId: id(n) },
    text ? editorSchema.text(text) : null,
  );
  const pageBreak = (n) => editorSchema.nodes.page_break.create({ blockId: id(n) });
  return { editorSchema, paragraph, pageBreak };
}

test('firstChangedBlockIndex finds the edited block', async () => {
  const { firstChangedBlockIndex } = await loadRenderer(incrementalUrl);
  const { editorSchema, paragraph } = await schemaBundle();
  const before = editorSchema.node('doc', null, [
    paragraph(1, 'Alpha'),
    paragraph(2, 'Beta'),
    paragraph(3, 'Gamma'),
  ]);
  const afterStart = editorSchema.node('doc', null, [
    paragraph(1, 'Alpha!'),
    paragraph(2, 'Beta'),
    paragraph(3, 'Gamma'),
  ]);
  const afterMiddle = editorSchema.node('doc', null, [
    paragraph(1, 'Alpha'),
    paragraph(2, 'Beta!'),
    paragraph(3, 'Gamma'),
  ]);
  const afterEnd = editorSchema.node('doc', null, [
    paragraph(1, 'Alpha'),
    paragraph(2, 'Beta'),
    paragraph(3, 'Gamma!'),
  ]);
  assert.equal(firstChangedBlockIndex(before, afterStart), 0);
  assert.equal(firstChangedBlockIndex(before, afterMiddle), 1);
  assert.equal(firstChangedBlockIndex(before, afterEnd), 2);
  assert.equal(firstChangedBlockIndex(before, before), 3);
});

test('tailBlocksUnchanged tracks size-neutral edits', async () => {
  const { tailBlocksUnchanged } = await loadRenderer(incrementalUrl);
  const { editorSchema, paragraph } = await schemaBundle();
  const before = editorSchema.node('doc', null, [
    paragraph(1, 'Lead'),
    paragraph(2, 'Tail one'),
    paragraph(3, 'Tail two'),
  ]);
  const sized = editorSchema.node('doc', null, [
    paragraph(1, 'Head'),
    paragraph(2, 'Tail one'),
    paragraph(3, 'Tail two'),
  ]);
  const resized = editorSchema.node('doc', null, [
    paragraph(1, 'Lead'),
    paragraph(2, 'Tail one changed'),
    paragraph(3, 'Tail two'),
  ]);
  assert.equal(tailBlocksUnchanged(before, sized, 0), true);
  assert.equal(tailBlocksUnchanged(before, resized, 0), false);
});

test('pageBreaksStableForPrefix compares spacer keys through a cut', async () => {
  const { pageBreakKeysThrough, pageBreaksStableForPrefix } = await loadRenderer(incrementalUrl);
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const page = box();
  const units = [
    line(1, 800, true),
    line(40, 100),
    line(80, 50, true, 79),
  ];
  const layout = paginateFlow(units, page);
  const keys = pageBreakKeysThrough(units, layout, 1);
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^widget:/);
  const stable = pageBreaksStableForPrefix(layout, units, layout, units, 1);
  assert.equal(stable, true);
  const shifted = paginateFlow([...units, line(120, 800, true, 119)], page);
  assert.equal(pageBreaksStableForPrefix(layout, units, shifted, [...units, line(120, 800, true, 119)], 1), true);
  const reshaped = paginateFlow([line(1, 400, true), line(40, 100)], page);
  assert.equal(pageBreaksStableForPrefix(layout, units, reshaped, [line(1, 400, true), line(40, 100)], 1), false);
});

test('measureThroughStableBlock remeasures tail after caret block changes', async () => {
  const { measureThroughStableBlock } = await loadRenderer(incrementalUrl);
  const { paginateFlow } = await loadRenderer(paginateUrl);
  const page = box();
  const headUnits = [line(1, 200, true)];
  const middleUnits = [line(50, 100, true, 49)];
  const tailUnits = [line(200, 100, true, 199)];
  const previousUnits = [...headUnits, ...middleUnits, ...tailUnits];
  const previousLayout = paginateFlow(previousUnits, page);
  const prefix = [{
    blockIndex: 0,
    blockPos: 0,
    units: headUnits,
    cursorAfter: 300,
  }];
  const tailSegments = [
    prefix[0],
    { blockIndex: 1, blockPos: 20, units: middleUnits, cursorAfter: 450 },
    { blockIndex: 2, blockPos: 90, units: tailUnits, cursorAfter: 600 },
  ];
  const measuredMiddle = [line(50, 102, true, 49)];
  let measureCalls = 0;
  const result = measureThroughStableBlock(
    page,
    3,
    1,
    1,
    previousLayout,
    previousUnits,
    tailSegments,
    true,
    (blockIndex) => {
      measureCalls += 1;
      if (blockIndex === 1) {
        return { blockIndex: 1, blockPos: 20, units: measuredMiddle, cursorAfter: 452 };
      }
      return tailSegments[blockIndex];
    },
    0,
    prefix,
  );
  assert.equal(measureCalls, 2);
  assert.equal(result.stoppedEarly, false);
  assert.equal(result.units.length, previousUnits.length);
});

test('measureThroughStableBlock keeps measuring when page count must grow', async () => {
  const { measureThroughStableBlock } = await loadRenderer(incrementalUrl);
  const { paginateFlow, textAreaHeight } = await loadRenderer(paginateUrl);
  const page = box();
  const limit = textAreaHeight(page);
  const shortUnits = [
    line(1, 22, true),
    line(20, 22),
    line(40, 22),
  ];
  const previousUnits = [...shortUnits, line(60, 22, true, 59)];
  const previousLayout = paginateFlow(previousUnits, page);
  assert.equal(previousLayout.pageCount, 1);
  const prefix = [{
    blockIndex: 0,
    blockPos: 0,
    units: shortUnits,
    cursorAfter: 120,
  }];
  const tall = line(80, limit * 3, true, 79);
  const result = measureThroughStableBlock(
    page,
    2,
    1,
    1,
    previousLayout,
    previousUnits,
    prefix,
    false,
    () => ({ blockIndex: 1, blockPos: 60, units: [tall], cursorAfter: 4000 }),
    0,
    prefix,
  );
  const layout = paginateFlow(result.units, page);
  assert.ok(layout.pageCount > 1, `expected multiple pages, got ${layout.pageCount}`);
});