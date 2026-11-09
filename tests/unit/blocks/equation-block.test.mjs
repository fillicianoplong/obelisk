import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/blocks/equation/commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function baseDocument(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: {
      id: id(1),
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    footer: {
      id: id(2),
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    blocks,
  };
}

test('a confirmed equation block round-trips through the document builder', async () => {
  const { documentFromEditorDoc } = await loadRenderer(mappingUrl);
  const { createEquationNode } = await loadRenderer(commandsUrl);
  const { EditorState } = await import('prosemirror-state');

  const { editorSchema: schema } = await loadRenderer(
    new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url),
  );
  const blockId = id(7);
  const node = createEquationNode(schema, { type: 'formula', id: blockId, latex: 'x^2' }, blockId);
  const doc = schema.nodes.doc.create({}, [node]);
  const state = EditorState.create({ doc, schema });

  const built = documentFromEditorDoc(baseDocument([]), state.doc, () => id(9));
  assert.equal(built.document.blocks.length, 1);
  assert.equal(built.document.blocks[0].type, 'formula');
  assert.equal(built.document.blocks[0].latex, 'x^2');
});

test('insert equation creates a blank formula payload', async () => {
  const { defaultFormulaLatex } = await loadRenderer(
    new URL('../../../src/renderer/blocks/equation/document.ts', import.meta.url),
  );
  const { createEquationNode } = await loadRenderer(commandsUrl);
  const { editorSchema: schema } = await loadRenderer(
    new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url),
  );
  const blockId = id(8);
  const node = createEquationNode(
    schema,
    { type: 'formula', id: blockId, latex: defaultFormulaLatex(), editing: true },
    blockId,
  );
  const payload = JSON.parse(node.attrs.payload);
  assert.equal(payload.latex, '');
  assert.equal(payload.editing, true);
});