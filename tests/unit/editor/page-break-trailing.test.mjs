import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';

const trailingUrl = new URL('../../../src/renderer/editor/structured-block-trailing.ts', import.meta.url);
const keysUrl = new URL('../../../src/renderer/editor/keymap/editor-keys.ts', import.meta.url);
const schemaUrl = new URL('../../../src/renderer/editor/schema.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const moveUrl = new URL('../../../src/renderer/editor/block-move-commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('pageBreakNeedsTrailingParagraph skips when the next block is an image', async () => {
  const { pageBreakNeedsTrailingParagraph } = await loadRenderer(trailingUrl);
  const { editorSchema } = await loadRenderer(schemaUrl);
  const paragraph = editorSchema.nodes.paragraph.create({ blockId: id(1) }, editorSchema.text('Hello'));
  const pageBreak = editorSchema.nodes.page_break.create({ blockId: id(2) });
  const image = editorSchema.nodes.structured_block.create({
    blockId: id(3),
    blockType: 'image',
    payload: '{"type":"image","id":"x"}',
  });
  const doc = editorSchema.node('doc', null, [paragraph, pageBreak, image]);
  assert.equal(pageBreakNeedsTrailingParagraph(doc, 1), false);
});

test('pageBreakNeedsTrailingParagraph keeps a trailing block at document end', async () => {
  const { pageBreakNeedsTrailingParagraph } = await loadRenderer(trailingUrl);
  const { editorSchema } = await loadRenderer(schemaUrl);
  const paragraph = editorSchema.nodes.paragraph.create({ blockId: id(4) }, editorSchema.text('Hello'));
  const doc = editorSchema.node('doc', null, [paragraph]);
  assert.equal(pageBreakNeedsTrailingParagraph(doc, 0), true);
});

test('inserting a page break at paragraph end before an image does not add an empty paragraph', async () => {
  const { insertPageBreakCommand } = await loadRenderer(keysUrl);
  const { editorSchema } = await loadRenderer(schemaUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const paragraph = editorSchema.nodes.paragraph.create({ blockId: id(5) }, editorSchema.text('Hello'));
  const image = editorSchema.nodes.structured_block.create({
    blockId: id(6),
    blockType: 'image',
    payload: '{"type":"image","id":"img"}',
  });
  let state = createTabEditorState(editorSchema.node('doc', null, [paragraph, image]));
  const end = 1 + 'Hello'.length;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, end)));
  let next = null;
  insertPageBreakCommand()(state, (tr) => {
    next = state.apply(tr);
  });
  assert.deepEqual(
    Array.from({ length: next.doc.childCount }, (_, index) => next.doc.child(index).type.name),
    ['paragraph', 'page_break', 'structured_block'],
  );
});

test('activeBlockIndices uses a selected page break node', async () => {
  const { activeBlockIndices } = await loadRenderer(moveUrl);
  const { editorSchema } = await loadRenderer(schemaUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { NodeSelection } = await import('prosemirror-state');
  const pageBreak = editorSchema.nodes.page_break.create({ blockId: id(7) });
  const paragraph = editorSchema.nodes.paragraph.create({ blockId: id(8) }, editorSchema.text('After'));
  const doc = editorSchema.node('doc', null, [pageBreak, paragraph]);
  let state = createTabEditorState(doc);
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 0)));
  assert.deepEqual(activeBlockIndices(state), [0]);
});