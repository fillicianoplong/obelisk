import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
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

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  if (document.querySelector('[data-page="start"]') && !document.querySelector('[data-region="page-editor"]')) {
    document.querySelector('.start-action-primary')?.click();
  }
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

const TOOLBAR = `(() => {
  const row = document.querySelector('[data-global-toolbar-row]');
  const shown = row?.querySelector('.bubble.bubble--shown');
  const pen = shown?.querySelector('button[aria-label="Pen"]');
  const diagram = document.querySelector('.bubble[aria-label="Diagram"].bubble--shown');
  return {
    label: shown?.getAttribute('aria-label') ?? null,
    penInShown: pen instanceof HTMLButtonElement,
    penPressed: pen?.getAttribute('aria-pressed') ?? null,
    diagramShown: diagram !== null,
  };
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-canvas-toolbar-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ELECTRON_DISABLE_GPU: '1' },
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
  return session.client;
}

test('shape tool keeps the pen on the graphics toolbar', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  const inserted = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    editor.editorCommands.runMenuCommand('insert-canvas');
    return document.querySelector('.canvas-block') !== null;
  })()`);
  assert.equal(inserted, true, 'canvas block missing');
  await sleep(300);
  const center = await evaluate(client, `(() => {
    const stage = document.querySelector('.canvas-block .canvas-objects-stage');
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(center, 'canvas stage missing');
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: center.x, y: center.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: center.x, y: center.y, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(250);

  const before = await evaluate(client, TOOLBAR);
  assert.equal(before.label, 'Graphics', `graphics toolbar missing before a shape tool: ${JSON.stringify(before)}`);
  assert.equal(before.penInShown, true, 'pen missing before a shape tool');

  const usedShape = await evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown');
    const btn = toolbar?.querySelector('button[aria-label="Rectangle"]');
    if (!(btn instanceof HTMLButtonElement)) return false;
    btn.click();
    return true;
  })()`);
  assert.equal(usedShape, true, 'rectangle tool missing from the graphics toolbar');
  await sleep(400);

  const afterShape = await evaluate(client, TOOLBAR);
  assert.equal(afterShape.label, 'Graphics', `toolbar left graphics mode: ${JSON.stringify(afterShape)}`);
  assert.equal(afterShape.penInShown, true, `pen left the graphics toolbar: ${JSON.stringify(afterShape)}`);
  assert.equal(afterShape.diagramShown, false, `diagram toolbar replaced graphics: ${JSON.stringify(afterShape)}`);
  const shapeEditing = await evaluate(client, `(() => ({
    nested: document.querySelector('.canvas-block .diagram-surface') !== null,
    surface: document.querySelector('.canvas-block .canvas-surface') !== null,
  }))()`);
  assert.equal(shapeEditing.nested, false, 'shape tool opened a nested diagram surface');
  assert.equal(shapeEditing.surface, true, 'canvas is missing its single surface');

  const usedPen = await evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown');
    const btn = toolbar?.querySelector('button[aria-label="Pen"]');
    if (!(btn instanceof HTMLButtonElement)) return false;
    btn.click();
    return true;
  })()`);
  assert.equal(usedPen, true, 'pen could not be clicked after the shape tool');
  await sleep(300);

  const afterPen = await evaluate(client, TOOLBAR);
  assert.equal(afterPen.label, 'Graphics', `pen click left graphics mode: ${JSON.stringify(afterPen)}`);
  assert.equal(afterPen.penInShown, true, 'pen missing after returning to ink');
  assert.equal(afterPen.penPressed, 'true', `pen is not the active tool: ${JSON.stringify(afterPen)}`);
  assert.equal(afterPen.diagramShown, false, 'diagram toolbar came back after pen');
  const inkEditing = await evaluate(client, `document.querySelector('.canvas-block .diagram-surface') !== null`);
  assert.equal(inkEditing, false, 'pen opened a nested diagram surface');
});
