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
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  if (document.querySelector('[data-page="start"]') && !document.querySelector('[data-region="page-editor"]')) {
    document.querySelector('.start-action-primary')?.click();
  }
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-owner-hand-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
        if (!page) return null;
        session.client = openCdp(page.webSocketDebuggerUrl);
        return evaluate(session.client, READY);
      }, 25_000);
    },
  });
  return session.client;
}

async function centerOf(client, selector) {
  return evaluate(client, `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  })()`);
}

async function click(client, point, button = 'left') {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button,
    clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button,
    clickCount: 1,
  });
  await sleep(80);
}

test('insert table focuses the first cell without a trailing paragraph', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-table')`);
  await sleep(200);
  const state = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    const tableIndex = [...Array(view.state.doc.childCount)].findIndex(
      (_, i) => view.state.doc.child(i).attrs.blockType === 'table',
    );
    const last = view.state.doc.child(view.state.doc.childCount - 1);
    const tableSel = view.state.plugins
      .map((plugin) => plugin.getState(view.state))
      .find((state) => state && 'active' in state && 'anchor' in state);
    const cell = view.dom.querySelector('[data-table-cell][data-selected="true"]')
      ?? view.dom.querySelector('.table-cell-input:focus')
      ?? view.dom.querySelector('.table-cell-input');
    return {
      tableIndex,
      childCount: view.state.doc.childCount,
      lastBlockType: last.attrs.blockType,
      activeCell: tableSel?.active ?? null,
      hasFocusedCell: cell instanceof HTMLElement && document.activeElement === cell,
    };
  })()`);
  assert.ok(state.tableIndex >= 0);
  assert.equal(state.childCount, state.tableIndex + 1, 'no trailing paragraph after the table');
  assert.equal(state.lastBlockType, 'table');
  assert.deepEqual(state.activeCell, { blockIndex: state.tableIndex, row: 0, col: 0 });
  assert.equal(state.hasFocusedCell, true);
});

test('grip left click selects the block and does not open Search actions', { timeout: 60_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Line one.')`);
  const line = await centerOf(client, '[data-region="page-editor"] > p');
  assert.ok(line);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: line.x, y: line.y });
  await sleep(100);
  const grip = await centerOf(client, '.block-gutter-grip');
  assert.ok(grip);
  await click(client, grip, 'left');
  const snap = await evaluate(client, `(() => {
    const menu = document.querySelector('.block-menu');
    const search = menu?.querySelector('.block-menu-search');
    return {
      menuVisible: menu !== null && menu.isConnected && !menu.hidden,
      searchLabel: search?.getAttribute('aria-label') ?? null,
      gripFrom: document.querySelector('[data-region="page-editor"]').editorView.state.selection.$anchor.index(0),
    };
  })()`);
  assert.equal(snap.menuVisible, false);
  assert.ok(snap.gripFrom >= 0);
});

test('File Export is a single command that opens the export dialog', { timeout: 60_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-menu="file"]')?.click()`);
  await sleep(200);
  const menus = await evaluate(client, `(() => {
    const items = [...document.querySelectorAll('.menu-panel [data-item]')].map((n) => ({
      id: n.getAttribute('data-item'),
      label: n.textContent?.trim() ?? '',
      hasSubmenu: n.getAttribute('aria-haspopup') === 'menu',
    }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return items.filter((i) => i.id?.startsWith('file-export'));
  })()`);
  assert.equal(menus.length, 1, `expected one Export item, got ${JSON.stringify(menus)}`);
  assert.equal(menus[0].id, 'file-export');
  assert.equal(menus[0].hasSubmenu, false);
});

test('drawing colour popover lists saturated primaries', { timeout: 60_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-drawing')`);
  await sleep(250);
  const pad = await centerOf(client, '.drawing-block .drawing-pad-host');
  assert.ok(pad, 'drawing pad host missing');
  await click(client, pad);
  await sleep(200);
  const colorBtn = await centerOf(client, '.bubble[aria-label="Drawing tools"] button[aria-label="Pen"]');
  assert.ok(colorBtn, 'pen colour control missing from the drawing toolbar');
  await click(client, colorBtn);
  await sleep(80);
  const swatches = await evaluate(client, `(() => {
    const nodes = [...document.querySelectorAll('.bubble[aria-label="Drawing tools"] .bubble-color-swatch, .drawing-popover .bubble-color-swatch')];
    return nodes.map((node) => ({
      label: node.getAttribute('aria-label'),
      bg: node.style.backgroundColor,
    }));
  })()`);
  const has = (hex) => swatches.some((s) => s.label?.toUpperCase() === hex || s.bg?.toUpperCase() === hex);
  assert.ok(has('#FF0000'), swatches);
  assert.ok(has('#0000FF'), swatches);
});

test('text format bubble appears with the caret in a paragraph', { timeout: 60_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Format me.')`);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').focus()`);
  let buttons = 0;
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    buttons = await evaluate(client, `(() => {
      const bubble = document.querySelector('.text-format-bubble');
      if (!bubble || bubble.hidden) return 0;
      return bubble.querySelectorAll('.bubble-btn').length;
    })()`);
    if (buttons >= 3) break;
    await sleep(40);
  }
  assert.ok(buttons >= 3, `expected format bubble buttons, got ${buttons}`);
});