import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const geometryUrl = new URL('../../../src/shared/canvas/connector-geometry.ts', import.meta.url);
const placementUrl = new URL('../../../src/renderer/blocks/canvas/placement.ts', import.meta.url);

const geometry = await loadRenderer(geometryUrl);
const placement = await loadRenderer(placementUrl);

function sampleBody() {
  return {
    width: 400,
    height: 300,
    grid: { size: 8, visible: false, snap: true },
    objects: [
      {
        kind: 'shape',
        id: 's1',
        shape: 'rectangle',
        x: 40,
        y: 40,
        width: 80,
        height: 60,
        text: '',
        fill: '#ffffff',
        stroke: '#000000',
        textColor: '#000000',
      },
      {
        kind: 'shape',
        id: 's2',
        shape: 'rectangle',
        x: 200,
        y: 120,
        width: 80,
        height: 60,
        text: '',
        fill: '#ffffff',
        stroke: '#000000',
        textColor: '#000000',
      },
    ],
  };
}

test('moving a shape does not change canvas width or height', () => {
  const body = sampleBody();
  const shape = body.objects[0];
  const moved = placement.moveCanvasObject(shape, 24, 16, body);
  const next = {
    ...body,
    objects: body.objects.map((object) => (object.id === shape.id ? moved : object)),
  };
  assert.equal(next.width, 400);
  assert.equal(next.height, 300);
  assert.equal(moved.x, 64);
  assert.equal(moved.y, 56);
});

test('linked connectors follow shape move via reconcile', () => {
  let body = sampleBody();
  body = geometry.connectCanvasShapes(body, 's1', 's2', {
    id: 'c1',
    label: '4',
    stroke: '#112233',
    strokeWidth: 2,
    arrow: 'end',
  });
  const connectorBefore = body.objects.find((object) => object.kind === 'connector');
  assert.ok(connectorBefore);

  const shape = body.objects.find((object) => object.id === 's1');
  const moved = placement.moveCanvasObject(shape, 30, 0, body);
  const objects = body.objects.map((object) => (object.id === 's1' ? moved : object));
  body = geometry.reconcileCanvasConnectors({ ...body, objects }, objects);
  const connectorAfter = body.objects.find((object) => object.kind === 'connector');
  assert.ok(connectorAfter);
  assert.equal(connectorAfter.from, 's1');
  assert.equal(connectorAfter.to, 's2');
  assert.notEqual(connectorAfter.x1, connectorBefore.x1);
  assert.notEqual(connectorAfter.y1, connectorBefore.y1);
});

test('shape resize updates anchored connector endpoints', () => {
  let body = sampleBody();
  body = geometry.connectCanvasShapes(body, 's1', 's2', {
    id: 'c1',
    stroke: '#000000',
    strokeWidth: 2,
    arrow: 'end',
  });
  const objects = body.objects.map((object) => (
    object.id === 's1' && object.kind === 'shape'
      ? { ...object, x: 10, width: 160, height: 90 }
      : object
  ));
  const connectorBefore = body.objects.find((object) => object.kind === 'connector');
  assert.ok(connectorBefore);
  const before = geometry.resolveCanvasConnector(body, connectorBefore, body.objects);
  const after = geometry.resolveCanvasConnector(body, connectorBefore, objects);
  assert.ok(after.x1 !== before.x1 || after.y1 !== before.y1 || after.x2 !== before.x2 || after.y2 !== before.y2);
});

test('connector labels edit and clear through setCanvasConnectorLabel', () => {
  let body = sampleBody();
  body = {
    ...body,
    objects: [
      ...body.objects,
      {
        kind: 'connector',
        id: 'c1',
        x1: 120,
        y1: 70,
        x2: 200,
        y2: 150,
        label: '4',
        stroke: '#000000',
        strokeWidth: 2,
        arrow: 'end',
      },
    ],
  };
  body = geometry.setCanvasConnectorLabel(body, 'c1', '12');
  assert.equal(body.objects.find((object) => object.id === 'c1')?.label, '12');
  body = geometry.setCanvasConnectorLabel(body, 'c1', '');
  assert.equal(body.objects.find((object) => object.id === 'c1')?.label, '');
});

test('autobind links connector endpoints that touch shapes', () => {
  const body = sampleBody();
  const connector = {
    kind: 'connector',
    id: 'c1',
    x1: 80,
    y1: 70,
    x2: 240,
    y2: 150,
    label: '',
    stroke: '#000000',
    strokeWidth: 2,
    arrow: 'end',
  };
  const bound = geometry.autobindCanvasConnector(body, connector);
  assert.equal(bound.from, 's1');
  assert.equal(bound.to, 's2');
});