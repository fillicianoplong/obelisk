import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const modelUrl = new URL('../../../src/shared/diagram/shape-model.ts', import.meta.url);
const svgUrl = new URL('../../../src/shared/diagram/shape-svg.ts', import.meta.url);
const schemaUrl = new URL('../../../src/shared/schema/index.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const editorSchemaUrl = new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/blocks/diagram/commands.ts', import.meta.url);
const documentUrl = new URL('../../../src/renderer/blocks/diagram/document.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function shell(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: emptyBand(id(1)),
    footer: emptyBand(id(2)),
    blocks,
  };
}

function emptyBand(blockId) {
  return {
    id: blockId,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
}

function canvasOf(state) {
  const payload = JSON.parse(state.doc.child(0).attrs.payload);
  return payload.canvas;
}

test('shape diagrams create, move, resize, connect, and follow a moved shape', async () => {
  const model = await loadRenderer(modelUrl);
  let canvas = model.emptyDiagramCanvas();
  assert.equal(canvas.shapes.length, 0);
  assert.equal(model.dragCreatesShape(4, 40), false);

  const box = model.boxFromDrag(100, 80, 20, 40);
  assert.deepEqual(box, { x: 20, y: 40, width: 80, height: 40 });
  canvas = model.createShape(canvas, { kind: 'rectangle', ...box, id: 's1', text: 'Start' });
  canvas = model.createShape(canvas, { kind: 'ellipse', x: 220, y: 40, width: 80, height: 40, id: 's2' });
  assert.equal(canvas.shapes[0].text, 'Start');
  assert.equal(canvas.shapes[0].fill, '#FFFFFF');

  const linked = model.connectShapes(canvas, 's1', 's2', { id: 'c1', label: 'Yes' });
  assert.ok(linked);
  assert.equal(model.connectShapes(canvas, 's1', 's1'), null);
  assert.equal(model.connectShapes(canvas, 's1', 'missing'), null);
  const geometry = model.connectorGeometry(linked, linked.connectors[0]);
  assert.deepEqual(
    { x1: geometry.x1, y1: geometry.y1, x2: geometry.x2, y2: geometry.y2 },
    { x1: 100, y1: 60, x2: 220, y2: 60 },
  );

  const moved = model.moveShape(linked, 's2', 220, 160);
  assert.equal(moved.connectors[0].from, 's1');
  assert.equal(moved.connectors[0].to, 's2');
  assert.equal(moved.shapes[1].y, 160);
  const followed = model.connectorGeometry(moved, moved.connectors[0]);
  assert.notEqual(followed.y2, geometry.y2);
  assert.ok(followed.y2 > geometry.y2);

  const resized = model.resizeShape(moved, 's1', { x: 16, y: 40, width: 120, height: 48 });
  assert.equal(resized.shapes[0].width, 120);
  assert.equal(resized.shapes[0].height, 48);

  const colored = model.setShapeColors(resized, 's1', { fill: '#dbeafe', textColor: '#112233' });
  assert.equal(colored.shapes[0].fill, '#DBEAFE');
  assert.equal(colored.shapes[0].textColor, '#112233');
  const labeled = model.setConnectorLabel(colored, 'c1', 'Go');
  assert.equal(labeled.connectors[0].label, 'Go');

  const removed = model.deleteShape(labeled, 's1');
  assert.equal(removed.shapes.length, 1);
  assert.equal(removed.connectors.length, 0);
  assert.equal(removed.shapes[0].id, 's2');
});

test('shape diagram save data round-trips and drops a broken canvas', async () => {
  const model = await loadRenderer(modelUrl);
  const svg = await loadRenderer(svgUrl);
  let canvas = model.emptyDiagramCanvas();
  canvas = model.createShape(canvas, {
    kind: 'diamond',
    x: 40,
    y: 40,
    width: 100,
    height: 80,
    id: 's1',
    text: 'Ready?',
  });
  canvas = model.createShape(canvas, { kind: 'cylinder', x: 240, y: 40, width: 90, height: 70, id: 's2' });
  canvas = model.connectShapes(canvas, 's1', 's2', { id: 'c1', label: 'next' });
  const json = JSON.parse(JSON.stringify(model.diagramCanvasToJson(canvas)));
  const parsed = model.parseDiagramCanvas(json);
  assert.deepEqual(parsed, canvas);
  assert.equal(model.diagramCanvasesEqual(parsed, canvas), true);
  assert.equal(model.parseDiagramCanvas({ width: 100, height: 100, shapes: [], connectors: [{ id: 'c1', from: 'nope', to: 's1', label: '', stroke: '#000000' }] }), null);

  const picture = svg.diagramCanvasToSvg(canvas);
  assert.match(picture, /Ready\?/);
  assert.match(picture, /<line /);
  assert.match(picture, /polygon/);
  assert.doesNotMatch(picture, /<script/i);
});

test('editor documents keep shape data and still open Mermaid source', async () => {
  const model = await loadRenderer(modelUrl);
  const { documentFromEditorDoc, editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { editorSchema } = await loadRenderer(editorSchemaUrl);
  const { newShapeDiagramPayload } = await loadRenderer(documentUrl);
  const fresh = newShapeDiagramPayload();
  assert.equal(fresh.canvas.shapes.length, 0);
  assert.equal(fresh.source, 'shape');

  let canvas = model.createShape(fresh.canvas, {
    kind: 'rounded-rect',
    x: 16,
    y: 16,
    width: 120,
    height: 48,
    id: 'box',
    text: 'Step',
  });
  const shapeDoc = shell([{
    type: 'diagram',
    id: id(3),
    source: 'shape',
    canvas,
  }]);
  const shapePm = editorDocFromDocument(shapeDoc, editorSchema);
  const shapeOut = documentFromEditorDoc(shapeDoc, shapePm, () => id(9));
  assert.equal(shapeOut.document.blocks[0].type, 'diagram');
  assert.equal(shapeOut.document.blocks[0].source, 'shape');
  assert.equal(shapeOut.document.blocks[0].canvas.shapes[0].text, 'Step');
  assert.equal(shapeOut.document.blocks[0].canvas.shapes[0].kind, 'rounded-rect');

  const mermaidDoc = shell([{
    type: 'diagram',
    id: id(4),
    source: 'flowchart LR\n  A-->B',
  }]);
  const mermaidPm = editorDocFromDocument(mermaidDoc, editorSchema);
  const mermaidOut = documentFromEditorDoc(mermaidDoc, mermaidPm, () => id(9));
  assert.equal(mermaidOut.document.blocks[0].source, 'flowchart LR\n  A-->B');
  assert.equal(mermaidOut.document.blocks[0].canvas, undefined);
});

test('schema accepts an empty shape diagram and rejects a connector with one end', async () => {
  const { checkDocument } = await loadRenderer(schemaUrl);
  const empty = checkDocument(shell([{
    type: 'diagram',
    id: id(3),
    source: 'shape',
    canvas: { width: 720, height: 420, shapes: [], connectors: [] },
  }]));
  assert.equal(empty.ok, true);

  const broken = checkDocument(shell([{
    type: 'diagram',
    id: id(3),
    source: 'shape',
    canvas: {
      width: 720,
      height: 420,
      shapes: [],
      connectors: [{ id: 'c1', from: 's1', to: 's2', label: '', stroke: '#1F2630' }],
    },
  }]));
  assert.equal(broken.ok, false);
  assert.equal(broken.reason, 'invalid');
});

test('undo and redo restore shape diagram edits one step at a time', async () => {
  const model = await loadRenderer(modelUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { editorSchema } = await loadRenderer(editorSchemaUrl);
  const { createTabEditorState, undoLastChange, redoLastChange } = await loadRenderer(stateUrl);
  const { replaceDiagramPayload } = await loadRenderer(commandsUrl);
  const empty = model.emptyDiagramCanvas();
  const doc = editorDocFromDocument(shell([{
    type: 'diagram',
    id: id(3),
    source: 'shape',
    canvas: empty,
  }]), editorSchema);
  let state = createTabEditorState(doc);
  const created = model.createShape(empty, { kind: 'text', x: 12, y: 12, width: 80, height: 32, id: 's1', text: 'Note' });
  state = state.apply(replaceDiagramPayload(state.tr, 0, state.doc.child(0).attrs, { source: 'shape', canvas: created }));
  const moved = model.moveShape(created, 's1', 40, 24);
  state = state.apply(replaceDiagramPayload(state.tr, 0, state.doc.child(0).attrs, { source: 'shape', canvas: moved }));
  assert.equal(canvasOf(state).shapes[0].x, 40);

  const undoneMove = undoLastChange(state);
  assert.ok(undoneMove);
  assert.equal(canvasOf(undoneMove).shapes[0].x, 12);
  const undoneCreate = undoLastChange(undoneMove);
  assert.ok(undoneCreate);
  assert.equal(canvasOf(undoneCreate).shapes.length, 0);
  const redone = redoLastChange(undoneCreate);
  assert.ok(redone);
  assert.equal(canvasOf(redone).shapes[0].text, 'Note');
  assert.equal(canvasOf(redone).shapes[0].x, 12);
});

test('dragging on the canvas places a shape and delete removes it', async () => {
  const { parseHTML } = await import('linkedom');
  const { EditorView } = await import('prosemirror-view');
  const { prepareEditorDom } = await import('../editor/dom-test-helpers.mjs');
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { editorSchema } = await loadRenderer(editorSchemaUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { ShapeDiagramSession } = await loadRenderer(new URL('../../../src/renderer/blocks/diagram/canvas-editor.ts', import.meta.url));
  const model = await loadRenderer(modelUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  document.hasFocus = () => true;
  const host = document.createElement('div');
  document.body.append(host);
  const canvas = model.emptyDiagramCanvas();
  const state = createTabEditorState(editorDocFromDocument(shell([{
    type: 'diagram',
    id: id(3),
    source: 'shape',
    canvas,
  }]), editorSchema));
  const view = new EditorView(host, { state });
  const session = new ShapeDiagramSession(view.state.doc.child(0), view, () => 0);
  const svg = session.dom.querySelector('.diagram-surface');
  svg.getBoundingClientRect = () => ({
    x: 0, y: 0, left: 0, top: 0, right: 720, bottom: 420, width: 720, height: 420, toJSON() { return {}; },
  });
  const point = (type, x, y) => {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    event.clientX = x;
    event.clientY = y;
    event.button = 0;
    event.pointerId = 1;
    svg.dispatchEvent(event);
  };
  session.setToolForTest('rectangle');
  point('pointerdown', 40, 50);
  point('pointermove', 180, 140);
  point('pointerup', 180, 140);
  const placed = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(placed.shapes.length, 1);
  assert.equal(placed.shapes[0].kind, 'rectangle');
  assert.equal(placed.shapes[0].x, 40);
  assert.equal(placed.shapes[0].y, 50);
  assert.ok(placed.shapes[0].width >= 100);

  session.setToolForTest('select');
  const edit = new window.Event('dblclick', { bubbles: true, cancelable: true });
  edit.clientX = placed.shapes[0].x + 8;
  edit.clientY = placed.shapes[0].y + 8;
  svg.dispatchEvent(edit);
  const inline = session.dom.querySelector('.diagram-inline-text');
  assert.equal(inline.hidden, false);
  inline.value = 'Hello';
  inline.dispatchEvent(new window.Event('input'));
  inline.value = 'Hello world';
  inline.dispatchEvent(new window.Event('blur'));
  const typed = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(typed.shapes[0].text, 'Hello world');
  session.setToolForTest('select');
  const reedit = new window.Event('dblclick', { bubbles: true, cancelable: true });
  reedit.clientX = typed.shapes[0].x + 12;
  reedit.clientY = typed.shapes[0].y + 12;
  svg.dispatchEvent(reedit);
  const inlineAgain = session.dom.querySelector('.diagram-inline-text');
  assert.equal(inlineAgain.hidden, false);
  inlineAgain.value = 'Hello world!';
  inlineAgain.dispatchEvent(new window.Event('blur'));
  const retyped = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(retyped.shapes[0].text, 'Hello world!');
  session.dom.querySelector('[aria-label="Fill"]').click();
  document.querySelector('[aria-label="#DBEAFE"]').click();
  const filled = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(filled.shapes[0].fill, '#DBEAFE');
  const cornerX = filled.shapes[0].x + filled.shapes[0].width;
  const cornerY = filled.shapes[0].y + filled.shapes[0].height;
  point('pointerdown', cornerX, cornerY);
  point('pointermove', cornerX + 24, cornerY + 16);
  point('pointerup', cornerX + 24, cornerY + 16);
  const resized = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(resized.shapes[0].width, filled.shapes[0].width + 24);
  assert.equal(resized.shapes[0].height, filled.shapes[0].height + 16);

  const centerX = resized.shapes[0].x + resized.shapes[0].width / 2;
  const centerY = resized.shapes[0].y + resized.shapes[0].height / 2;
  point('pointerdown', centerX, centerY);
  point('pointermove', centerX + 30, centerY + 20);
  point('pointerup', centerX + 30, centerY + 20);
  const moved = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(moved.shapes[0].x, resized.shapes[0].x + 30);
  assert.equal(moved.shapes[0].y, resized.shapes[0].y + 20);

  session.setToolForTest('ellipse');
  point('pointerdown', 300, 60);
  point('pointermove', 400, 150);
  point('pointerup', 400, 150);
  session.setToolForTest('connector');
  const shapes = JSON.parse(view.state.doc.child(0).attrs.payload).canvas.shapes;
  point('pointerdown', shapes[0].x + 10, shapes[0].y + 10);
  point('pointermove', shapes[1].x + 20, shapes[1].y + 20);
  point('pointerup', shapes[1].x + 20, shapes[1].y + 20);
  const linked = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(linked.connectors.length, 1);
  assert.equal(linked.connectors[0].from, shapes[0].id);
  assert.equal(linked.connectors[0].to, shapes[1].id);

  session.setToolForTest('select');
  point('pointerdown', shapes[0].x + 10, shapes[0].y + 10);
  point('pointerup', shapes[0].x + 10, shapes[0].y + 10);
  session.dom.querySelector('[aria-label="Delete shape"]').click();
  const cleared = JSON.parse(view.state.doc.child(0).attrs.payload).canvas;
  assert.equal(cleared.shapes.length, 1);
  assert.equal(cleared.shapes[0].id, shapes[1].id);
  assert.equal(cleared.connectors.length, 0);
  session.destroy();
  view.destroy();
  restore();
});
