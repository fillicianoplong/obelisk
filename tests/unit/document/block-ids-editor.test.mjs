import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDocument } from '../../../dist/shared/schema/index.js';
import { loadRenderer } from '../editor/load-renderer.mjs';

const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/editor/block-commands.ts', import.meta.url);
const idUrl = new URL('../../../src/renderer/editor/block-id.ts', import.meta.url);

const para = (id, text) => ({
  type: 'paragraph', id, align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 8,
  indents: { left: 0, first: 0, hanging: 0 }, content: [{ type: 'text', text }],
});
const shell = (id) => ({
  id, align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0,
  indents: { left: 0, first: 0, hanging: 0 }, content: [],
});
const baseDocument = (blocks) => ({
  view: 'pages',
  page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
  header: shell('11111111-1111-4111-8111-111111111111'),
  footer: shell('22222222-2222-4222-8222-222222222222'),
  blocks,
});
const columnsBlock = {
  type: 'columns', id: '33333333-3333-4333-8333-333333333333',
  columns: [
    { share: 0.5, blocks: [para('44444444-4444-4444-8444-444444444444', 'Left')] },
    { share: 0.5, blocks: [para('55555555-5555-4555-8555-555555555555', 'Right')] },
  ],
};

test('duplicating a columns block does not repeat the ids of the blocks inside it', async () => {
  const { editorDocFromDocument, documentFromEditorDoc } = await loadRenderer(mappingUrl);
  const { duplicateBlockAt } = await loadRenderer(commandsUrl);
  const { newBlockId } = await loadRenderer(idUrl);
  const base = baseDocument([columnsBlock]);
  const state = { doc: editorDocFromDocument(base) };
  const { EditorState } = await import('prosemirror-state');
  const editor = EditorState.create({ doc: state.doc });
  const next = duplicateBlockAt(editor.tr, 0, newBlockId).doc;
  const saved = documentFromEditorDoc(base, next, newBlockId).document;
  assert.equal(saved.blocks.length, 2);
  const result = checkDocument(saved);
  assert.equal(result.ok, true, JSON.stringify(result));
});

test('a document opened with repeated ids is repaired before it reaches the editor', async () => {
  const { editorDocFromDocument, documentFromEditorDoc } = await loadRenderer(mappingUrl);
  const { newBlockId } = await loadRenderer(idUrl);
  const clash = para('66666666-6666-4666-8666-666666666666', 'Same id');
  const base = baseDocument([clash, { ...clash, content: [{ type: 'text', text: 'Twice' }] }]);
  assert.equal(checkDocument(base).ok, false);
  const doc = editorDocFromDocument(base);
  const saved = documentFromEditorDoc(base, doc, newBlockId).document;
  assert.equal(checkDocument(saved).ok, true);
  assert.notEqual(doc.child(0).attrs.blockId, doc.child(1).attrs.blockId);
});
