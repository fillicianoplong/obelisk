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
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-diagram-shape-edit-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1', '--window-position=-2400,-2400'],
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
  return session;
}

async function click(client, point, { clickCount = 1 } = {}) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount,
  });
}

async function key(client, key, code, keyCode) {
  await focusPage(client);
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
}

async function typeText(client, text) {
  await focusPage(client);
  await client.send('Input.insertText', { text });
}

test('diagram shape text, resize, and toolbar select', { timeout: 120_000 }, async (t) => {
  const session = await launchEditor(t);
  const client = session.client;

  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    editor.editorCommands.runMenuCommand('insert-diagram');
    const view = editor.editorView;
    let pos = 0;
    for (let index = 0; index < view.state.doc.childCount; index += 1) {
      const node = view.state.doc.child(index);
      if (node.attrs.blockType === 'diagram') {
        const canvas = {
          width: 720,
          height: 420,
          shapes: [{
            id: 's1',
            kind: 'rectangle',
            x: 120,
            y: 100,
            width: 200,
            height: 80,
            text: 'Sync gateway',
            fill: '#FFFFFF',
            stroke: '#1F2630',
            textColor: '#1F2630',
          }],
          connectors: [],
        };
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          payload: JSON.stringify({ source: 'shape', canvas }),
        }));
        return true;
      }
      pos += node.nodeSize;
    }
    return false;
  })()`);
  await sleep(400);

  const diagramSelectCount = await evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Diagram"].bubble--shown')
      ?? document.querySelector('.diagram-block .bubble[aria-label="Diagram"]');
  return toolbar ? toolbar.querySelectorAll('button[aria-label="Select"]').length : null;
  })()`);
  assert.equal(diagramSelectCount, 1, 'diagram toolbar should expose one Select control');

  const geom = await evaluate(client, `(() => {
    const surface = document.querySelector('.diagram-block .diagram-surface');
    const group = document.querySelector('.diagram-block .diagram-surface g[data-shape-id="s1"]');
    const rect = group?.querySelector('rect');
    if (!surface || !rect) return null;
    const r = rect.getBoundingClientRect();
    return {
      cx: Math.round(r.left + r.width / 2),
      cy: Math.round(r.top + r.height / 2),
      right: Math.round(r.right),
      midY: Math.round(r.top + r.height / 2),
      width: r.width,
    };
  })()`);
  assert.ok(geom, 'diagram shape geometry missing');

  await click(client, { x: geom.cx, y: geom.cy });
  await sleep(150);
  await click(client, { x: geom.cx, y: geom.cy }, { clickCount: 2 });
  await sleep(200);

  let editing = await evaluate(client, `(() => {
    const field = document.querySelector('.diagram-inline-text');
    return {
      open: field instanceof HTMLTextAreaElement && !field.hidden,
      focused: document.activeElement?.classList?.contains('diagram-inline-text') === true,
    };
  })()`);
  assert.equal(editing.open, true);
  assert.equal(editing.focused, true);

  await typeText(client, 's');
  await sleep(120);
  editing = await evaluate(client, `(() => {
    const field = document.querySelector('.diagram-inline-text');
    return {
      open: field instanceof HTMLTextAreaElement && !field.hidden,
      focused: document.activeElement === field,
      value: field instanceof HTMLTextAreaElement ? field.value : '',
      payload: (() => {
        const view = document.querySelector('[data-region="page-editor"]').editorView;
        const node = view.state.doc.child(0);
        return JSON.parse(node.attrs.payload).canvas.shapes[0].text;
      })(),
    };
  })()`);
  assert.equal(editing.open, true, 'inline editor closed after the first keystroke');
  assert.equal(editing.focused, true, 'caret left the inline editor after the first keystroke');
  assert.match(editing.value, /s/);
  assert.equal(editing.payload, 'Sync gateway', 'payload should not commit until blur');

  await key(client, 'ArrowLeft', 'ArrowLeft', 37);
  await key(client, 'ArrowRight', 'ArrowRight', 39);
  await sleep(80);
  const afterArrows = await evaluate(client, `(() => {
    const field = document.querySelector('.diagram-inline-text');
    return field instanceof HTMLTextAreaElement && !field.hidden && document.activeElement === field;
  })()`);
  assert.equal(afterArrows, true, 'arrow keys ejected inline text editing');

  await evaluate(client, `(() => {
    const field = document.querySelector('.diagram-inline-text');
    field?.blur();
    return true;
  })()`);
  await sleep(150);
  const committed = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    const node = view.state.doc.child(0);
    return JSON.parse(node.attrs.payload).canvas.shapes[0].text;
  })()`);
  assert.match(committed, /s/);

  await click(client, { x: geom.cx, y: geom.cy });
  await sleep(200);

  const handle = await evaluate(client, `(() => {
    const knob = document.querySelector('.diagram-handle[data-handle="e"]');
    if (!knob) return null;
    const box = knob.getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  })()`);
  assert.ok(handle, 'east resize handle missing');

  const dragTo = { x: handle.x + 60, y: handle.y };
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: handle.x, y: handle.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: handle.x, y: handle.y, button: 'left', buttons: 1, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragTo.x, y: dragTo.y, button: 'left', buttons: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragTo.x, y: dragTo.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(200);

  const resized = await evaluate(client, `(() => {
    const node = document.querySelector('[data-region="page-editor"]').editorView.state.doc.child(0);
    const width = JSON.parse(node.attrs.payload).canvas.shapes[0].width;
    const rect = document.querySelector('.diagram-block .diagram-surface g[data-shape-id="s1"] rect');
    const rendered = rect ? Number(rect.getAttribute('width')) : 0;
    return { width, rendered };
  })()`);
  assert.ok(resized.width > 200, `shape width did not persist after resize: ${resized.width}`);
  assert.equal(resized.rendered, resized.width, 'visible shape width should match payload');

  const canvasSelectCount = await evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown');
    return toolbar ? toolbar.querySelectorAll('button[aria-label="Select"]').length : null;
  })()`);
  if (canvasSelectCount !== null) {
    assert.equal(canvasSelectCount, 1, 'graphics toolbar should expose one Select control');
  }
});