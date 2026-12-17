import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/blocks/equation/commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text = 'Line') {
  return {
    type: 'paragraph',
    id: id(10 + text.length),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [{ type: 'text', text }],
  };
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

test('Enter on page-2 paragraph does not use stale equation NodeSelection', async () => {
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { createEquationNode } = await loadRenderer(commandsUrl);
  const { editorSchema: schema } = await loadRenderer(new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url));
  const equationId = id(5);
  const equation = createEquationNode(schema, { type: 'formula', id: equationId, latex: '' }, equationId);
  const body = editorDocFromDocument(baseDocument([
    { type: 'formula', id: equationId, latex: '' },
    { type: 'pageBreak', id: id(6) },
    paragraph('End page two'),
  ]));
  let state = createTabEditorState(body);
  const eqPos = 0;
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, eqPos)));
  const paraIndex = 2;
  let paraPos = 0;
  for (let i = 0; i < paraIndex; i += 1) {
    paraPos += state.doc.child(i).nodeSize;
  }
  const textPos = paraPos + 1 + 'End page two'.length;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, textPos)).setMeta('pointer', true));
  assert.ok(state.selection instanceof TextSelection);
  assert.equal(state.selection.$from.index(0), paraIndex);
  const { splitParagraphKeepingFormat } = await loadRenderer(new URL('../../../src/renderer/editor/paragraph-format-commands.ts', import.meta.url));
  let applied = false;
  splitParagraphKeepingFormat()(state, (tr) => {
    applied = true;
    state = state.apply(tr);
  });
  assert.equal(applied, true);
  assert.ok(state.selection instanceof TextSelection);
  assert.equal(state.selection.$from.index(0), paraIndex + 1);
});

test('block gap Enter requires the structured block to stay selected', async () => {
  const source = await readFile(path.join(root, 'src/renderer/editor/block-gap-caret-plugin.ts'), 'utf8');
  assert.match(source, /selectionMatchesGapBlock\(view\.state\.tr, gap\.blockIndex\)/);
});

test('equation initial edit clears the editing payload before opening the dialog', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/equation/view.ts'), 'utf8');
  assert.match(source, /beginPendingInitialEdit/);
  assert.match(source, /clearEditingFlag/);
});