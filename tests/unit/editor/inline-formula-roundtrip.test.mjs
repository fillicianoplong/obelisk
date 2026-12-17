import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';

const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const inlineJsonUrl = new URL('../../../src/renderer/editor/schema/inline-json.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function baseDocument(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

test('inlineFormula in obk JSON hydrates into editor inline_formula nodes', async () => {
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const doc = editorDocFromDocument(baseDocument([
    {
      type: 'paragraph',
      id: id(3),
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [
        { type: 'text', text: 'Energy ' },
        { type: 'inlineFormula', latex: 'E = mc^2' },
        { type: 'text', text: ' here.' },
      ],
    },
  ]));
  const block = doc.child(0);
  assert.equal(block.type.name, 'paragraph');
  const kinds = [];
  block.content.forEach((child) => kinds.push(child.type.name));
  assert.deepEqual(kinds, ['text', 'inline_formula', 'text']);
  assert.equal(block.child(1).attrs.latex, 'E = mc^2');
});

test('inline_formula nodes serialize back to inlineFormula in document JSON', async () => {
  const { documentFromEditorDoc, editorDocFromDocument } = await loadRenderer(mappingUrl);
  const opened = baseDocument([
    {
      type: 'paragraph',
      id: id(4),
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [{ type: 'inlineFormula', latex: 'x^2' }],
    },
  ]);
  const { EditorState } = await import('prosemirror-state');
  const pmDoc = editorDocFromDocument(opened);
  const state = EditorState.create({ doc: pmDoc });
  const saved = documentFromEditorDoc(opened, state.doc, () => id(99));
  assert.equal(saved.document.blocks[0].content.length, 1);
  assert.equal(saved.document.blocks[0].content[0].type, 'inlineFormula');
  assert.equal(saved.document.blocks[0].content[0].latex, 'x^2');
});

test('inlineContentFromJson round-trips inlineFormula', async () => {
  const { inlineContentFromJson, inlineRunsFromFragment } = await loadRenderer(inlineJsonUrl);
  const { editorSchema: schema } = await loadRenderer(new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url));
  const nodes = inlineContentFromJson([
    { type: 'inlineFormula', latex: '\\alpha' },
  ], schema);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type.name, 'inline_formula');
  const runs = inlineRunsFromFragment(schema.nodes.paragraph.create(null, nodes).content);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].type, 'inlineFormula');
  assert.equal(runs[0].latex, '\\alpha');
});