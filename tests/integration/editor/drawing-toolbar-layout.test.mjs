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
  // Docked mode moves the bar into the global row when selected; at rest it stays on the block hidden.
  const toolbar = rowToolbar ?? inlineToolbar;
  if (!block || !surface) {
    return null;
  }
  const rect = surface.getBoundingClientRect();
  const toolbarStyle = toolbar ? getComputedStyle(toolbar) : null;
  return {
    top: Math.round(rect.top * 10) / 10,
    toolbarDisplay: toolbarStyle ? toolbarStyle.display : '',
    focusWithin: block.matches(':focus-within'),
    selectedNode: block.classList.contains('ProseMirror-selectednode'),
    hovered: block.matches(':hover'),
  };
})()`;

async function launchApp(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-drawing-toolbar-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  const openPage = async () => {
    const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
    assert.ok(page, 'the page has no DevTools socket');
    if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
      session.client?.close();
      session.client = openCdp(page.webSocketDebuggerUrl);
    }
    return session.client;
  };
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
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

test(
  'the drawing canvas keeps the same top edge when the toolbar appears on focus',
  { timeout: STEP_TIMEOUT_MS },
  async (t) => {
    const client = await launchApp(t);

    await evaluate(
      client,
      `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const snap = editor.editorCommands.blockSnapshot();
      const paragraphIndex = snap.findIndex((block) => block.type === 'paragraph');
      if (paragraphIndex >= 0) {
        editor.editorCommands.selectBlockAtIndex(paragraphIndex);
      }
    })()`,
    );
    await sleep(200);
    const atRest = await evaluate(client, CANVAS_TOP);
    assert.ok(atRest, 'drawing block is missing');
    assert.equal(atRest.toolbarDisplay, 'none', 'toolbar should be hidden at rest');
    assert.equal(atRest.focusWithin, false);

    await evaluate(
      client,
      `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const snap = editor.editorCommands.blockSnapshot();
      const drawingIndex = snap.findIndex((block) => block.type === 'drawing');
      if (drawingIndex < 0) {
        throw new Error('drawing block missing from snapshot');
      }
      editor.editorCommands.selectBlockAtIndex(drawingIndex);
    })()`,
    );
    await sleep(250);

    const focused = await evaluate(client, CANVAS_TOP);
    assert.ok(focused, 'drawing block is missing after focus');
    assert.equal(focused.toolbarDisplay, 'flex', 'toolbar should be visible when focused');
    assert.equal(
      focused.top,
      atRest.top,
      `canvas top shifted from ${atRest.top} to ${focused.top} when the toolbar appeared`,
    );
  },
);