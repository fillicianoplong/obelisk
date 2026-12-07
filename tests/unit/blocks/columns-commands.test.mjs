import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const commandsUrl = new URL('../../../src/renderer/blocks/columns/commands.ts', import.meta.url);
const modelUrl = new URL('../../../src/renderer/blocks/columns/model.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);

function blockId(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(id, text) {
  return {
    type: 'paragraph',
    id,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [{ type: 'text', text }],
  };
}

function headerFooter() {
  const blank = {
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
  return {
    header: { id: blockId(1), ...blank },
    footer: { id: blockId(2), ...blank },
  };
}

function shell(blocks) {
  return {
    view: 'pageless',
    page: {
      paper: 'letter',
      orientation: 'portrait',
      margins: { top: 1, right: 1, bottom: 1, left: 1 },
    },
    ...headerFooter(),
    blocks,
  };
}

test('AC-24 edge drop builds a two-column row from two blocks', async () => {
  const { createColumnRowFromPair } = await loadRenderer(commandsUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const doc = shell([
    paragraph(blockId(3), 'Left side'),
    paragraph(blockId(4), 'Right side'),
  ]);
  const state = createTabEditorState(editorDocFromDocument(doc));
  const tr = createColumnRowFromPair(state, 0, 1, 'right');
  assert.ok(tr);
  const next = state.apply(tr);
  assert.equal(next.doc.childCount, 1);
  const row = next.doc.child(0);
  assert.equal(row.attrs.blockType, 'columns');
});

test('AC-24 dragging the last nested block out leaves one plain block', async () => {
  const { moveNestedBlockToTopLevel } = await loadRenderer(commandsUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const mapped = shell([
    paragraph(blockId(9), 'Above'),
    {
      type: 'columns',
      id: blockId(5),
      columns: [
        { share: 0.5, blocks: [paragraph(blockId(6), 'Keep')] },
        { share: 0.5, blocks: [paragraph(blockId(7), 'Move out')] },
      ],
    },
  ]);
  const state = createTabEditorState(editorDocFromDocument(mapped));
  const tr = moveNestedBlockToTopLevel(state, 1, 1, 0, 0);
  assert.ok(tr);
  const next = state.apply(tr);
  assert.equal(next.doc.childCount, 2);
  assert.equal(next.doc.child(0).textContent, 'Keep');
  assert.equal(next.doc.child(1).textContent, 'Above');
});

test('unsplitToSingleBlock returns the lone nested block', async () => {
  const { unsplitToSingleBlock } = await loadRenderer(modelUrl);
  const columns = {
    type: 'columns',
    id: blockId(10),
    columns: [
      { share: 1, blocks: [paragraph(blockId(11), 'Only')] },
    ],
  };
  const block = unsplitToSingleBlock(columns);
  assert.ok(block);
  assert.equal(block.type, 'paragraph');
  assert.equal(block.content[0].text, 'Only');
});