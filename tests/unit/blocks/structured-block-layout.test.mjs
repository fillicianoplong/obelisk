import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { NodeSelection } from 'prosemirror-state';
import { loadRenderer } from '../editor/load-renderer.mjs';

const drawingDocumentUrl = new URL('../../../src/renderer/blocks/drawing/document.ts', import.meta.url);
const drawingCommandsUrl = new URL('../../../src/renderer/blocks/drawing/commands.ts', import.meta.url);
const diagramDocumentUrl = new URL('../../../src/renderer/blocks/diagram/document.ts', import.meta.url);
const diagramCommandsUrl = new URL('../../../src/renderer/blocks/diagram/commands.ts', import.meta.url);
const formatUrl = new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const blockIdUrl = new URL('../../../src/renderer/editor/block-id.ts', import.meta.url);

const drawingDoc = await loadRenderer(drawingDocumentUrl);
const drawingCommands = await loadRenderer(drawingCommandsUrl);
const diagramDoc = await loadRenderer(diagramDocumentUrl);
const diagramCommands = await loadRenderer(diagramCommandsUrl);
const { formatMenuCommand } = await loadRenderer(formatUrl);
const { createTabEditorState } = await loadRenderer(stateUrl);
const mapping = await loadRenderer(mappingUrl);
const { newBlockId } = await loadRenderer(blockIdUrl);

function blockPos(state, index) {
  let pos = 0;
  for (let i = 0; i < index; i += 1) {
    pos += state.doc.child(i).nodeSize;
  }
  return pos;
}

function selectBlock(state, index) {
  return state.apply(state.tr.setSelection(NodeSelection.create(state.doc, blockPos(state, index))));
}

function runCommand(state, command) {
  let next = state;
  const handled = command(state, (tr) => { next = state.apply(tr); });
  return { handled, state: next };
}

test('legacy drawing payload without layout fields stays migration-safe', () => {
  const block = drawingDoc.drawingBlockFromPayload('b1', {
    width: 400,
    height: 300,
    strokes: [],
  });
  assert.equal(block.align, undefined);
  assert.equal(block.indents, undefined);
  const payload = drawingDoc.drawingPayloadFromBlock({
    type: 'drawing',
    id: 'b1',
    width: 400,
    height: 300,
    strokes: [],
  });
  assert.equal(payload.align, undefined);
  assert.equal(payload.indents, undefined);
});

test('drawing align and indent commands update payload with defaults omitted', () => {
  let state = createTabEditorState();
  assert.ok(drawingCommands.insertDrawingCommand()(state, (tr) => { state = state.apply(tr); }));
  const index = 1;
  state = selectBlock(state, index);
  let step = runCommand(state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  let drawing = drawingDoc.parseDrawingPayload(step.state.doc.child(index).attrs);
  assert.ok(Number(drawing.indents?.left ?? 0) > 0);
  state = step.state;
  step = runCommand(state, formatMenuCommand('format-align-center'));
  assert.equal(step.handled, true);
  drawing = drawingDoc.parseDrawingPayload(step.state.doc.child(index).attrs);
  assert.equal(drawing.align, 'center');
  const json = drawingCommands.drawingBlockJsonFromAttrs(drawing.id, step.state.doc.child(index).attrs);
  assert.equal(json.align, 'center');
  assert.ok(Number(json.indents?.left ?? 0) > 0);
});

function diagramBlockIndex(state) {
  for (let i = 0; i < state.doc.childCount; i += 1) {
    const node = state.doc.child(i);
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'diagram') {
      return i;
    }
  }
  return -1;
}

test('shape diagram align and indent round-trip through block json', () => {
  let state = createTabEditorState();
  assert.ok(diagramCommands.insertDiagramCommand()(state, (tr) => { state = state.apply(tr); }));
  const index = diagramBlockIndex(state);
  assert.ok(index >= 0);
  state = selectBlock(state, index);
  let step = runCommand(state, formatMenuCommand('format-align-right'));
  assert.equal(step.handled, true);
  step = runCommand(step.state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  const attrs = step.state.doc.child(index).attrs;
  const json = diagramCommands.diagramBlockJsonFromAttrs('diagram-1', attrs);
  assert.equal(json.align, 'right');
  assert.ok(Number(json.indents?.left ?? 0) > 0);
  const header = {
    id: newBlockId(),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
  const built = mapping.documentFromEditorDoc(
    {
      view: 'pages',
      page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      header,
      footer: { ...header, id: newBlockId() },
      blocks: [],
    },
    step.state.doc,
    newBlockId,
  );
  const saved = built.document.blocks[0];
  assert.equal(saved.type, 'diagram');
  assert.equal(saved.align, 'right');
  assert.ok(Number(saved.indents?.left ?? 0) > 0);
  const payload = diagramDoc.diagramPayloadFromBlock(saved);
  assert.equal(payload.align, 'right');
});

test('drawing and diagram toolbars register shared block layout tools', async () => {
  const drawingView = await readFile(
    new URL('../../../src/renderer/blocks/drawing/view.ts', import.meta.url),
    'utf8',
  );
  const diagramBubble = await readFile(
    new URL('../../../src/renderer/blocks/diagram/diagram-bubble.ts', import.meta.url),
    'utf8',
  );
  assert.match(drawingView, /registerSharedBlockLayoutTools/);
  assert.match(diagramBubble, /registerSharedBlockLayoutTools/);
});