import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { blockId, emptyManifest, minimalDocument } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluate,
  focusPage,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const PNG = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
), (char) => char.charCodeAt(0));

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

const PAYLOAD = `(() => {
  const view = document.querySelector('[data-region="page-editor"]')?.editorView;
  if (!view) return null;
  for (let index = 0; index < view.state.doc.childCount; index += 1) {
    const node = view.state.doc.child(index);
    if (node.attrs.blockType === 'canvas') {
      return JSON.parse(node.attrs.payload);
    }
  }
  return null;
})()`;

async function launchEditor(t, extraArgs = [], env = {}) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-canvas-scene-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', ...extraArgs, `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ELECTRON_DISABLE_GPU: '1', ...env },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (!page || page.title !== 'Obelisk') return null;
        const client = openCdp(page.webSocketDebuggerUrl);
        const ready = await evaluate(client, READY);
        if (ready !== true) return null;
        session.client = client;
        return true;
      }, 25_000);
    },
  });
  await focusPage(session.client);
  return session;
}

async function drag(client, from, to, modifiers = 0) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y, button: 'none', modifiers });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1, modifiers,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: to.x, y: to.y, button: 'left', buttons: 1, modifiers,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1, modifiers,
  });
}

async function click(client, point, { clickCount = 1, modifiers = 0 } = {}) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount, modifiers,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount, modifiers,
  });
}

test('one canvas surface keeps every tool and selects the top of a shape', { timeout: 90_000 }, async (t) => {
  const session = await launchEditor(t);
  const client = session.client;
  const inserted = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    editor.editorCommands.runMenuCommand('insert-canvas');
    return document.querySelector('.canvas-block .canvas-surface') !== null;
  })()`);
  assert.equal(inserted, true, 'single canvas surface missing');
  await sleep(300);
  const stage = await evaluate(client, `(() => {
    const node = document.querySelector('.canvas-block .canvas-objects-stage');
    const rect = node.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  })()`);
  await click(client, { x: Math.round(stage.x + stage.width / 2), y: Math.round(stage.y + stage.height / 2) });
  await sleep(200);
  const rectTool = await evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown');
    toolbar?.querySelector('button[aria-label="Rectangle"]')?.click();
    return toolbar?.getAttribute('aria-label') ?? null;
  })()`);
  assert.equal(rectTool, 'Graphics');
  const selectButtons = await evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown');
    return toolbar ? toolbar.querySelectorAll('button[aria-label="Select"]').length : null;
  })()`);
  assert.equal(selectButtons, 1, 'graphics toolbar should expose one Select control');
  const box = (xRatio, yRatio) => ({
    x: Math.round(stage.x + stage.width * xRatio),
    y: Math.round(stage.y + stage.height * yRatio),
  });
  await drag(client, box(0.2, 0.15), box(0.42, 0.42));
  await sleep(200);
  await drag(client, box(0.55, 0.5), box(0.8, 0.8));
  await sleep(200);
  const pen = await evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown');
    const button = toolbar?.querySelector('button[aria-label="Pen"]');
    button?.click();
    return {
      label: toolbar?.getAttribute('aria-label') ?? null,
      pressed: button?.getAttribute('aria-pressed') ?? null,
      diagram: document.querySelector('.bubble[aria-label="Diagram"].bubble--shown') !== null,
      nested: document.querySelector('.canvas-block .diagram-surface') !== null,
    };
  })()`);
  assert.equal(pen.label, 'Graphics', JSON.stringify(pen));
  assert.equal(pen.pressed, 'true', JSON.stringify(pen));
  assert.equal(pen.diagram, false);
  assert.equal(pen.nested, false);
  await drag(client, box(0.08, 0.7), box(0.18, 0.85));
  await sleep(250);
  const payload = await evaluate(client, PAYLOAD);
  const kinds = payload.objects.map((object) => object.kind);
  assert.equal(kinds.filter((kind) => kind === 'shape').length, 2, JSON.stringify(kinds));
  assert.equal(kinds.filter((kind) => kind === 'stroke').length, 1, JSON.stringify(kinds));
  assert.equal(kinds.some((kind) => kind === 'ink' || kind === 'diagram'), false);

  await evaluate(client, `document.querySelector('[data-global-toolbar-row] button[aria-label="Select"]')?.click()`);
  await sleep(150);
  const shapeBox = await evaluate(client, `(() => {
    const rect = document.querySelector('.canvas-block .canvas-surface rect');
    if (!rect) return null;
    const box = rect.getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  })()`);
  assert.ok(shapeBox && shapeBox.height > 8, 'shape was not painted on the canvas surface');
  const topPoint = {
    x: Math.round(shapeBox.x + shapeBox.width / 2),
    y: Math.round(shapeBox.y + Math.min(6, shapeBox.height * 0.2)),
  };
  await click(client, topPoint);
  await sleep(200);
  const selected = await evaluate(client, `(() => {
    const frame = document.querySelector('.canvas-select-frame');
    const shape = document.querySelector('.canvas-block .canvas-surface rect');
    if (!frame || !shape) return null;
    const frameBox = frame.getBoundingClientRect();
    const shapeRect = shape.getBoundingClientRect();
    return {
      frames: document.querySelectorAll('.canvas-select-frame').length,
      topDelta: Math.round(frameBox.top - shapeRect.top),
      handles: document.querySelectorAll('.canvas-objects-stage .structured-frame-handle').length,
    };
  })()`);
  assert.ok(selected, 'top of the shape was not selectable');
  assert.equal(selected.frames, 1);
  assert.ok(Math.abs(selected.topDelta) <= 8, `selection frame missed the shape top: ${selected.topDelta}`);
  assert.equal(selected.handles, 0, 'shape selection still has a second handle outline');

  const other = await evaluate(client, `(() => {
    const rects = [...document.querySelectorAll('.canvas-block .canvas-surface rect')];
    const box = rects[1]?.getBoundingClientRect();
    if (!box) return null;
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + 6) };
  })()`);
  assert.ok(other, 'second shape missing');
  await click(client, other, { modifiers: 8 });
  await sleep(150);
  const multi = await evaluate(client, `document.querySelectorAll('.canvas-select-frame').length`);
  assert.equal(multi, 2, 'shift-click did not add to the selection');

  await drag(client, box(0.02, 0.02), box(0.95, 0.95));
  await sleep(200);
  const marquee = await evaluate(client, `document.querySelectorAll('.canvas-select-frame').length`);
  assert.ok(marquee >= 2, `marquee selected ${marquee}`);

  const liveShape = await evaluate(client, `(() => {
    const rect = document.querySelector('.canvas-block .canvas-surface rect');
    if (!rect) return null;
    const box = rect.getBoundingClientRect();
    return {
      x: Math.round(box.left + box.width / 2),
      y: Math.round(box.top + Math.min(box.height / 2, 12)),
    };
  })()`);
  assert.ok(liveShape, 'shape moved before the text edit');
  await click(client, liveShape);
  const selectedForEdit = await waitFor(session.child, async () => evaluate(client, `(() => {
    const frame = document.querySelector('.canvas-select-frame');
    const shape = document.querySelector('.canvas-block .canvas-surface rect');
    if (!frame || !shape) return null;
    const frameBox = frame.getBoundingClientRect();
    const shapeRect = shape.getBoundingClientRect();
    return Math.abs(frameBox.top - shapeRect.top) <= 8 ? true : null;
  })()`), 5_000);
  assert.equal(selectedForEdit, true, 'shape was not selected before the double-click');
  const editPoint = await evaluate(client, `(() => {
    const rect = document.querySelector('.canvas-block .canvas-surface rect');
    const box = rect.getBoundingClientRect();
    return {
      x: Math.round(box.left + box.width / 2),
      y: Math.round(box.top + Math.min(box.height / 2, 12)),
    };
  })()`);
  await click(client, editPoint);
  await click(client, editPoint, { clickCount: 2 });
  await sleep(200);
  const editorBox = await evaluate(client, `(() => {
    const field = document.querySelector('.canvas-inline-text');
    const shape = document.querySelector('.canvas-block .canvas-surface rect');
    const stage = document.querySelector('.canvas-objects-stage');
    if (!(field instanceof HTMLTextAreaElement) || field.hidden || !shape || !stage) return null;
    const fieldBox = field.getBoundingClientRect();
    const shapeRect = shape.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    return {
      stray: document.querySelector('.diagram-inline-text') !== null,
      topDelta: Math.round(fieldBox.top - shapeRect.top),
      belowStageTop: fieldBox.top > stageRect.top + 12,
    };
  })()`);
  assert.ok(editorBox, 'double-click did not open the shape text editor');
  assert.equal(editorBox.stray, false);
  assert.ok(Math.abs(editorBox.topDelta) <= 8, `text editor missed the shape: ${editorBox.topDelta}`);
  assert.equal(editorBox.belowStageTop, true, 'text editor opened at the top of the canvas');
});

test('a layered canvas reopens as one scene and keeps its image in the obk', { timeout: 90_000 }, async (t) => {
  const hash = createHash('sha256').update(PNG).digest('hex');
  const document = minimalDocument([{
    type: 'canvas',
    id: blockId(3),
    width: 400,
    height: 240,
    grid: { size: 8, visible: false, snap: true },
    objects: [
      {
        kind: 'ink',
        id: 'ink-layer',
        x: 0,
        y: 0,
        width: 400,
        height: 240,
        strokes: [{ points: [{ x: 12, y: 18 }, { x: 48, y: 36 }], width: 3, color: '#112233' }],
      },
      {
        kind: 'diagram',
        id: 'diagram-layer',
        x: 0,
        y: 0,
        width: 320,
        height: 160,
        canvas: {
          width: 320,
          height: 160,
          shapes: [
            {
              id: 's1',
              kind: 'rectangle',
              x: 40,
              y: 80,
              width: 120,
              height: 60,
              text: 'A',
              fill: '#FFFFFF',
              stroke: '#000000',
              textColor: '#000000',
            },
            {
              id: 's2',
              kind: 'ellipse',
              x: 200,
              y: 80,
              width: 80,
              height: 60,
              text: '',
              fill: '#EEEEEE',
              stroke: '#111111',
              textColor: '#111111',
            },
          ],
          connectors: [{
            id: 'c1',
            from: 's1',
            to: 's2',
            label: 'go',
            stroke: '#222222',
            strokeWidth: 2,
            arrow: 'end',
          }],
        },
      },
      {
        kind: 'image',
        id: 'img-layer',
        x: 16,
        y: 16,
        width: 48,
        height: 48,
        sha256: hash,
        alt: 'mark',
      },
    ],
  }]);
  const manifest = {
    ...emptyManifest('0.1.93.0'),
    images: [{ sha256: hash, type: 'png', bytes: PNG.length, width: 1, height: 1, frames: 1 }],
  };
  const encoded = await encodeObk(document, manifest, [{ sha256: hash, bytes: PNG }]);
  assert.equal(encoded.ok, true, JSON.stringify(encoded));
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-canvas-scene-obk-'));
  const file = path.join(dir, 'scene.obk');
  const pickPath = path.join(dir, 'pick.png');
  await writeFile(file, encoded.bytes);
  await writeFile(pickPath, PNG);

  const session = await launchEditor(t, [file], { OBELISK_IMAGE_PICK_PATH: pickPath });
  let painted = null;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    painted = await evaluate(session.client, `(() => {
      const surface = document.querySelector('.canvas-block .canvas-surface');
      const payload = (${PAYLOAD});
      return {
        surfaces: document.querySelectorAll('.canvas-block .canvas-surface').length,
        nested: document.querySelector('.canvas-block .diagram-surface, .canvas-block .canvas-ink-surface') !== null,
        kinds: payload?.objects?.map((object) => object.kind) ?? null,
        marks: {
          line: surface?.querySelector('polyline, line') !== null,
          shape: surface?.querySelector('rect, ellipse, polygon') !== null,
        },
      };
    })()`);
    if (painted?.marks?.shape === true && painted?.marks?.line === true) {
      break;
    }
    await sleep(200);
  }
  assert.equal(painted.surfaces, 1, JSON.stringify(painted));
  assert.equal(painted.nested, false, JSON.stringify(painted));
  assert.equal(painted.marks.line, true, JSON.stringify(painted));
  assert.equal(painted.marks.shape, true, JSON.stringify(painted));

  const flat = await evaluate(session.client, PAYLOAD);
  const kinds = new Set(flat.objects.map((object) => object.kind));
  assert.equal(kinds.has('ink'), false);
  assert.equal(kinds.has('diagram'), false);
  assert.equal(kinds.has('stroke'), true);
  assert.equal(kinds.has('shape'), true);
  assert.equal(kinds.has('connector'), true);
  assert.equal(kinds.has('image'), true);

  const stage = await evaluate(session.client, `(() => {
    const node = document.querySelector('.canvas-block .canvas-objects-stage');
    const rect = node?.getBoundingClientRect();
    if (!rect) return null;
    return { x: Math.round(rect.left + 12), y: Math.round(rect.top + 12) };
  })()`);
  assert.ok(stage, 'migrated canvas has no stage');
  await click(session.client, stage);
  await sleep(200);
  const imagesBefore = flat.objects.filter((object) => object.kind === 'image').length;
  await evaluate(session.client, `document.querySelector('[data-global-toolbar-row] button[aria-label="Image"], .canvas-graphics-toolbar button[aria-label="Image"]')?.click()`);
  let imagesAfter = imagesBefore;
  const imageDeadline = Date.now() + 8_000;
  while (Date.now() < imageDeadline) {
    const payload = await evaluate(session.client, PAYLOAD);
    imagesAfter = payload?.objects?.filter((object) => object.kind === 'image').length ?? imagesBefore;
    if (imagesAfter > imagesBefore) {
      break;
    }
    await sleep(150);
  }
  assert.ok(imagesAfter > imagesBefore, 'Image toolbar button did not insert the picked image');
  await evaluate(session.client, `document.querySelector('[data-global-toolbar-row] button[aria-label="Signature"], .canvas-graphics-toolbar button[aria-label="Signature"]')?.click()`);
  await sleep(250);
  const signatureDialog = await evaluate(session.client, `[...document.querySelectorAll('h2')].some((node) => (node.textContent || '').trim() === 'Signature')`);
  assert.equal(signatureDialog, true, 'Signature button did not open the signature dialog');
  await evaluate(session.client, `(() => {
    const buttons = [...document.querySelectorAll('button')];
    buttons.find((button) => button.textContent?.trim() === 'Cancel')?.click();
  })()`);
  await sleep(100);

  await evaluate(session.client, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))`);
  await sleep(800);
  const decoded = await decodeObk(file);
  assert.equal(decoded.ok, true, JSON.stringify(decoded));
  const saved = decoded.document.blocks.find((block) => block.type === 'canvas');
  const savedKinds = new Set(saved.objects.map((object) => object.kind));
  assert.equal(savedKinds.has('stroke'), true, JSON.stringify([...savedKinds]));
  assert.equal(savedKinds.has('shape'), true, JSON.stringify([...savedKinds]));
  assert.equal(savedKinds.has('connector'), true, JSON.stringify([...savedKinds]));
  assert.equal(savedKinds.has('image'), true, JSON.stringify([...savedKinds]));
  assert.equal(savedKinds.has('ink') || savedKinds.has('diagram'), false);
  assert.equal(decoded.manifest.images.some((image) => image.sha256 === hash), true);
  assert.equal(decoded.packedImages.some((image) => image.sha256 === hash), true);
});
