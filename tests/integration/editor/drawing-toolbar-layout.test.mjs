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
  const block = document.querySelector('.canvas-block');
  const surface = block?.querySelector('.canvas-objects-stage');
  const globalOn = document.querySelector('.shell[data-global-toolbar="on"]') !== null;
  const rowToolbar = globalOn
    ? document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"]')
    : null;
  const inlineToolbar = block?.querySelector(':scope > .canvas-toolbar-row .bubble, :scope .bubble[aria-label="Graphics"]');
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
  await waitFor(
    launchSession.child,
    async () => {
      const next = await evaluate(client, CANVAS_TOP);
      return next?.toolbarDisplay === 'flex' && next.selectedNode ? next : null;
    },
    8_000,
  );
  return client;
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

    const selected = await evaluate(client, CANVAS_TOP);
    assert.ok(selected, 'graphics canvas is missing');
    assert.equal(selected.toolbarDisplay, 'flex', 'graphics toolbar should be visible when the canvas is inserted');
    assert.equal(selected.selectedNode, true, 'graphics canvas should stay selected after insert');
    const paragraphPoint = await evaluate(
      client,
      `(() => {
      const para = document.querySelector('[data-region="page-editor"] p');
      if (!para) return null;
      const rect = para.getBoundingClientRect();
      return { x: Math.round(rect.left + 12), y: Math.round(rect.top + Math.min(12, rect.height / 2)) };
    })()`,
    );
    if (paragraphPoint) {
      await focusPage(client);
      await client.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: paragraphPoint.x,
        y: paragraphPoint.y,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });
      await client.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: paragraphPoint.x,
        y: paragraphPoint.y,
        button: 'left',
        buttons: 0,
        clickCount: 1,
      });
      await sleep(200);
    }
    const atRest = await waitFor(
      launchSession.child,
      async () => {
        const next = await evaluate(client, CANVAS_TOP);
        return next && !next.selectedNode && next.toolbarDisplay === 'none' ? next : null;
      },
      8_000,
    );
    assert.ok(atRest, 'graphics canvas is missing at rest');
    assert.equal(atRest.selectedNode, false, 'graphics canvas should not stay selected after a text click');
    assert.equal(atRest.toolbarDisplay, 'none', 'graphics toolbar should hide when the canvas is not selected');
    assert.equal(atRest.top, selected.top, 'canvas top should not move when the docked toolbar hides');

    const surfacePoint = await evaluate(
      client,
      `(() => {
      const surface = document.querySelector('.canvas-block .canvas-objects-stage');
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
    const focused = await waitFor(
      launchSession.child,
      async () => {
        const next = await evaluate(client, CANVAS_TOP);
        return next?.toolbarDisplay === 'flex' && next.selectedNode ? next : null;
      },
      8_000,
    );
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