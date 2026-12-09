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
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || !editor.editorCommands) {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const CANVAS_TOP = `(() => {
  const block = document.querySelector('.drawing-block');
  const surface = block?.querySelector('.drawing-surface');
  const globalOn = document.querySelector('.shell[data-global-toolbar="on"]') !== null;
  const rowToolbar = globalOn
    ? document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Drawing tools"]')
    : null;
  const inlineToolbar = block?.querySelector(':scope > .bubble.drawing-toolbar, :scope > .bubble');
  const selected = block.classList.contains('ProseMirror-selectednode');
  const rowActive = rowToolbar instanceof HTMLElement && rowToolbar.classList.contains('bubble--shown');
  const toolbar = rowActive
    ? rowToolbar
    : (selected ? inlineToolbar : null);
  if (!block || !surface) {
    return null;
  }
  const rect = surface.getBoundingClientRect();
  const toolbarStyle = toolbar ? getComputedStyle(toolbar) : null;
  return {
    top: Math.round(rect.top * 10) / 10,
    toolbarDisplay: toolbar && toolbarStyle ? toolbarStyle.display : 'none',
    focusWithin: block.matches(':focus-within'),
    selectedNode: block.classList.contains('ProseMirror-selectednode'),
    hovered: block.matches(':hover'),
  };
})()`;

const launchSession = { child: undefined, client: undefined, userDataDir: undefined };

async function launchApp(t) {
  launchSession.userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-drawing-toolbar-'));
  bindLaunchedApp(t, launchSession);
  const port = await freePort();
  const openPage = async () => {
    const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
    assert.ok(page, 'the page has no DevTools socket');
    if (!launchSession.client || launchSession.client.url !== page.webSocketDebuggerUrl) {
      launchSession.client?.close();
      launchSession.client = openCdp(page.webSocketDebuggerUrl);
    }
    return launchSession.client;
  };
  launchSession.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${launchSession.userDataDir}`, '--force-device-scale-factor=1'],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') {
            return null;
          }
          return evaluate(await openPage(), READY);
        },
        20_000,
      );
    },
  });
  const client = await openPage();
  await evaluate(client, 'window.resizeTo(1280, 800)');
  await sleep(100);
  await evaluate(
    client,
    `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    editor.editorCommands.runMenuCommand('insert-drawing');
  })()`,
  );
  await sleep(250);
  return client;
}

async function mouseMove(client, x, y) {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
}

test.before(async (t) => {
  await launchApp(t);
}, { timeout: 60_000 });

test(
  'the drawing canvas keeps the same top edge when the toolbar appears on focus',
  { timeout: STEP_TIMEOUT_MS },
  async () => {
    const client = launchSession.client;
    assert.ok(client, 'electron client missing');

    await evaluate(
      client,
      `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.focus();
    })()`,
    );
    await mouseMove(client, 1200, 700);
    await sleep(200);
    await evaluate(
      client,
      `(() => {
      const view = document.querySelector('[data-region="page-editor"]')?.editorView;
      if (view) {
        view.updateState(view.state);
      }
      return true;
    })()`,
    );
    const atRest = await evaluate(client, CANVAS_TOP);
    assert.ok(atRest, 'drawing block is missing');
    assert.equal(atRest.toolbarDisplay, 'none', 'toolbar should be hidden at rest');
    assert.equal(atRest.focusWithin, false);
    assert.equal(atRest.selectedNode, false, 'drawing block should not be selected at rest');

    const surfacePoint = await evaluate(
      client,
      `(() => {
      const surface = document.querySelector('.drawing-block .drawing-surface');
      if (!surface) return null;
      surface.scrollIntoView({ block: 'center', inline: 'nearest' });
      const rect = surface.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
    );
    assert.ok(surfacePoint, 'drawing surface missing');
    await focusPage(client);
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: surfacePoint.x, y: surfacePoint.y, button: 'none' });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: surfacePoint.x,
      y: surfacePoint.y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: surfacePoint.x,
      y: surfacePoint.y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    await sleep(250);

    const focused = await evaluate(client, CANVAS_TOP);
    assert.ok(focused, 'drawing block is missing after focus');
    assert.equal(focused.selectedNode, true, 'drawing block should be selected after surface click');
    assert.equal(focused.toolbarDisplay, 'flex', 'toolbar should be visible when focused');
    assert.equal(
      focused.top,
      atRest.top,
      `canvas top shifted from ${atRest.top} to ${focused.top} when the toolbar appeared`,
    );
  },
);