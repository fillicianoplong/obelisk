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
  STEP_TIMEOUT_MS,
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

const CANVAS_PAYLOAD = `(() => {
  const view = document.querySelector('[data-region="page-editor"]').editorView;
  for (let index = 0, pos = 0; index < view.state.doc.childCount; index += 1) {
    const node = view.state.doc.child(index);
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'canvas') {
      const payload = typeof node.attrs.payload === 'string' ? JSON.parse(node.attrs.payload) : null;
      return payload;
    }
    pos += node.nodeSize;
  }
  return null;
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-canvas-graphics-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
        if (!page) return null;
        const client = openCdp(page.webSocketDebuggerUrl);
        const ready = await evaluate(client, READY);
        if (ready !== true) return null;
        session.client = client;
        return true;
      }, 120_000);
    },
  });
  return session.client;
}

async function prepareCanvas(client, { select = true } = {}) {
  await evaluate(client, 'window.resizeTo(1024, 768)');
  await evaluate(client, `(() => {
    document.documentElement.dataset.theme = 'dark';
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    editor.editorCommands.runMenuCommand('insert-canvas');
    return document.querySelector('.canvas-block') !== null;
  })()`);
  await sleep(350);
  if (select) {
    const center = await stageCenter(client);
    if (center) {
      await clickAt(client, center);
      await sleep(250);
    }
  }
}

async function stageCenter(client) {
  return evaluate(client, `(() => {
    const stage = document.querySelector('.canvas-block .canvas-objects-stage');
    if (!stage) return null;
    stage.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = stage.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width * 0.55), y: Math.round(rect.top + rect.height * 0.45) };
  })()`);
}

async function clickAt(client, point) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
}

async function dragAt(client, from, to) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: from.x,
    y: from.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: to.x, y: to.y, button: 'left', buttons: 1 });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: to.x,
    y: to.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
}

test(
  'graphics toolbar fits within the shell strip at 1024px',
  { timeout: STEP_TIMEOUT_MS },
  async (t) => {
    const client = await launchEditor(t);
    await prepareCanvas(client);
    const layout = await evaluate(client, `(() => {
      const row = document.querySelector('[data-global-toolbar-row]');
      const bubble = document.querySelector('.bubble[aria-label="Graphics"].bubble--shown');
      if (!row || !bubble) return null;
      const rowRect = row.getBoundingClientRect();
      const bubbleRect = bubble.getBoundingClientRect();
      const spilled = [];
      for (const el of bubble.querySelectorAll('button, select, label')) {
        if (!(el instanceof HTMLElement)) continue;
        if (el.closest('.bubble-slot--hidden, [hidden], .overflow-menu') !== null) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        if (rect.right > rowRect.right + 1 || rect.left < rowRect.left - 1) {
          spilled.push((el.getAttribute('aria-label') || el.textContent || '').trim());
        }
      }
      return {
        rowWidth: Math.round(rowRect.width),
        bubbleWidth: Math.round(bubbleRect.width),
        spilled,
      };
    })()`);
    assert.ok(layout, 'graphics toolbar layout missing');
    assert.ok(layout.bubbleWidth <= layout.rowWidth + 1, 'toolbar wider than shell strip');
    assert.deepEqual(layout.spilled, [], 'visible graphics controls should stay inside the shell strip');
  },
);

test(
  'graphics canvas creates a shape with the rectangle tool',
  { timeout: STEP_TIMEOUT_MS },
  async (t) => {
    const client = await launchEditor(t);
    await prepareCanvas(client);
    const rectClicked = await evaluate(client, `(() => {
      const toolbar = document.querySelector('.bubble[aria-label="Graphics"]');
      const btn = toolbar?.querySelector('button[aria-label="Rectangle"]');
      if (!(btn instanceof HTMLButtonElement)) {
        return false;
      }
      btn.click();
      return true;
    })()`);
    assert.equal(rectClicked, true, 'rectangle tool missing from graphics toolbar');
    await sleep(300);
    const surface = await evaluate(client, `(() => {
      const svg = document.querySelector('.canvas-block .diagram-surface');
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      return {
        x: Math.round(rect.left + rect.width * 0.5),
        y: Math.round(rect.top + rect.height * 0.5),
      };
    })()`);
    assert.ok(surface, 'diagram surface missing after rectangle tool');
    await dragAt(
      client,
      { x: surface.x - 40, y: surface.y - 30 },
      { x: surface.x + 80, y: surface.y + 60 },
    );
    await sleep(400);
    const shapes = await evaluate(client, `(() => {
      const payload = (${CANVAS_PAYLOAD});
      const diagram = payload?.objects?.find((object) => object.kind === 'diagram');
      return diagram?.canvas?.shapes?.length ?? 0;
    })()`);
    assert.ok(shapes >= 1, `expected at least one shape on the canvas diagram, got ${shapes}`);
  },
);

test(
  'select-drag on empty canvas does not pan the ink layer',
  { timeout: STEP_TIMEOUT_MS },
  async (t) => {
    const client = await launchEditor(t);
    await prepareCanvas(client);
    const selectBtn = await evaluate(client, `(() => {
      const toolbar = document.querySelector('.bubble[aria-label="Graphics"]');
      const btn = toolbar?.querySelector('button[aria-label="Select"]');
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    if (selectBtn) {
      await clickAt(client, selectBtn);
      await sleep(150);
    }
    const before = await evaluate(client, `(() => {
      const payload = (${CANVAS_PAYLOAD});
      const ink = payload?.objects?.find((object) => object.kind === 'ink');
      const stage = document.querySelector('.canvas-block .canvas-objects-stage');
      const frame = document.querySelector('.canvas-block .canvas-frame-host');
      if (!ink || !stage || !frame) return null;
      const stageRect = stage.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();
      return {
        inkX: ink.x,
        inkY: ink.y,
        offsetLeft: Math.round((stageRect.left - frameRect.left) * 10) / 10,
        offsetTop: Math.round((stageRect.top - frameRect.top) * 10) / 10,
      };
    })()`);
    assert.ok(before, 'canvas ink snapshot missing');
    const center = await stageCenter(client);
    assert.ok(center, 'stage center missing');
    await dragAt(client, center, { x: center.x + 120, y: center.y + 80 });
    await sleep(350);
    const after = await evaluate(client, `(() => {
      const payload = (${CANVAS_PAYLOAD});
      const ink = payload?.objects?.find((object) => object.kind === 'ink');
      const stage = document.querySelector('.canvas-block .canvas-objects-stage');
      const frame = document.querySelector('.canvas-block .canvas-frame-host');
      if (!ink || !stage || !frame) return null;
      const stageRect = stage.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();
      return {
        inkX: ink.x,
        inkY: ink.y,
        offsetLeft: Math.round((stageRect.left - frameRect.left) * 10) / 10,
        offsetTop: Math.round((stageRect.top - frameRect.top) * 10) / 10,
      };
    })()`);
    assert.ok(after, 'canvas ink snapshot after drag missing');
    assert.equal(after.inkX, before.inkX, 'ink object X should not move when panning empty canvas');
    assert.equal(after.inkY, before.inkY, 'ink object Y should not move when panning empty canvas');
    assert.equal(after.offsetLeft, before.offsetLeft, 'stage should stay aligned with the frame');
    assert.equal(after.offsetTop, before.offsetTop, 'stage should stay aligned with the frame');
  },
);

test(
  'clicking inside the canvas shows the graphics toolbar in the shell strip',
  { timeout: STEP_TIMEOUT_MS },
  async (t) => {
    const client = await launchEditor(t);
    await prepareCanvas(client, { select: false });
    await clickAt(client, { x: 40, y: 120 });
    await sleep(200);
    const center = await stageCenter(client);
    assert.ok(center, 'stage center missing');
    await clickAt(client, center);
    await sleep(300);
    const toolbar = await evaluate(client, `(() => {
      const block = document.querySelector('.canvas-block');
      const row = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"]');
      const inline = document.querySelector('.canvas-block .bubble[aria-label="Graphics"]');
      const bubble = row instanceof HTMLElement && row.classList.contains('bubble--shown') ? row : inline;
      const style = bubble ? getComputedStyle(bubble) : null;
      return {
        selectedNode: block?.classList.contains('ProseMirror-selectednode') === true,
        bubbleShown: bubble?.classList.contains('bubble--shown') === true,
        display: style?.display ?? 'none',
        docked: bubble?.classList.contains('bubble--docked') === true,
      };
    })()`);
    assert.equal(toolbar.selectedNode, true, 'canvas block should be selected after surface click');
    assert.equal(toolbar.bubbleShown, true, 'graphics bubble should be marked shown');
    assert.equal(toolbar.display, 'flex', 'graphics toolbar should be visible');
    assert.equal(toolbar.docked, true, 'graphics toolbar should dock in the global strip');
  },
);