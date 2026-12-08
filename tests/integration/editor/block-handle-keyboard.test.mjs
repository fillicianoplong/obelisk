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

const MOD_CTRL = 2;
const MOD_SHIFT = 8;
const MOD_CTRL_SHIFT = MOD_CTRL | MOD_SHIFT;

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const LINES = 'Alpha block\\nBeta block\\nGamma block\\nDelta block';

async function launchApp(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-block-handle-kbd-'));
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
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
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
  await evaluate(client, `window.resizeTo(1280, 800)`);
  await sleep(100);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('${LINES}');
  })()`);
  await sleep(150);
  return { client };
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  const event = { key, code, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey, modifiers };
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  await sleep(120);
}

function linePoint(index, dx = 30) {
  return `(() => {
    const block = document.querySelectorAll('[data-region="page-editor"] > p')[${index}];
    const rect = block.getBoundingClientRect();
    return { x: Math.round(rect.left + ${dx}), y: Math.round(rect.top + rect.height / 2) };
  })()`;
}

async function click(client, point) {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(100);
}

async function readCaret(client) {
  return evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const selection = editor.editorView.state.selection;
    return {
      anchor: selection.anchor,
      block: selection.$from.index(0),
      empty: selection.empty,
    };
  })()`);
}

async function readHandle(client) {
  return evaluate(client, `(() => {
    const grip = document.querySelector('.block-gutter-grip');
    const menu = document.querySelector('.block-menu');
    const gutter = document.querySelector('.block-handle');
    const context = document.querySelector('[data-region="context-menu"]');
    return {
      activeGrip: document.activeElement === grip,
      activeEditor: document.activeElement === document.querySelector('[data-region="page-editor"]'),
      gripLabel: grip?.getAttribute('aria-label') ?? null,
      gripShortcut: grip?.getAttribute('aria-keyshortcuts') ?? null,
      gutterBlock: gutter ? Number(gutter.getAttribute('data-block-index')) : null,
      menuOpen: menu !== null && menu.isConnected && !menu.hidden,
      contextKind: context ? context.getAttribute('data-context-kind') : null,
    };
  })()`);
}

async function waitForHandle(client, predicate, label) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    last = await readHandle(client);
    if (predicate(last)) {
      return last;
    }
    await sleep(30);
  }
  throw new Error(`${label}: ${JSON.stringify(last)}`);
}

test('Ctrl+Shift+. focuses the grip, Enter selects the block, and context menu opens from right-click', { timeout: 90_000 }, async (t) => {
  const { client } = await launchApp(t);
  const point = await evaluate(client, linePoint(1));
  await click(client, point);
  const before = await readCaret(client);
  assert.equal(before.block, 1);
  assert.equal(before.empty, true);

  await evaluate(client, `document.querySelector('[data-region="page-editor"]').focus()`);
  await pressKey(client, '.', 'Period', 190, MOD_CTRL_SHIFT);
  const focused = await waitForHandle(client, (state) => state.activeGrip, 'grip is focused');
  assert.equal(focused.gripLabel, 'Block menu');
  assert.equal(focused.gripShortcut, 'Ctrl+Shift+.');
  assert.equal(focused.gutterBlock, 1);
  assert.equal(focused.menuOpen, false);

  await pressKey(client, 'Enter', 'Enter', 13);
  const selected = await evaluate(client, `(() => {
    const sel = document.querySelector('[data-region="page-editor"]').editorView.state.selection;
    return {
      blockNode: sel.node != null,
      contextKind: document.querySelector('[data-region="context-menu"]')?.getAttribute('data-context-kind') ?? null,
    };
  })()`);
  assert.equal(selected.blockNode, true);
  assert.equal(selected.contextKind, null);

  const grip = await evaluate(client, `(() => {
    const g = document.querySelector('.block-gutter-grip');
    const r = g.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: grip.x, y: grip.y, button: 'right', clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: grip.x, y: grip.y, button: 'right', clickCount: 1,
  });
  const open = await waitForHandle(client, (state) => state.contextKind === 'block', 'block context menu open');
  assert.equal(open.menuOpen, false);

  await pressKey(client, 'Escape', 'Escape', 27);
  await waitForHandle(client, (state) => state.contextKind === null, 'menu closed');
  await sleep(150);
  const after = await readCaret(client);
  const end = await readHandle(client);
  assert.equal(end.activeEditor, true);
  assert.equal(after.block, before.block);
  assert.equal(after.empty, true);
});