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
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || !editor.editorCommands) {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const TABLE_BUBBLE = `(() => {
  const table = document.querySelector('.table-block');
  const mount = table?.closest('.page-canvas, .pageless-canvas, .editor-host, [data-region="page"]');
  const layer = mount?.querySelector(':scope > .bubble-layer');
  const bubble = layer?.querySelector('.bubble.bubble--portaled')
    ?? document.querySelector('.bubble.bubble--portaled')
    ?? table?.querySelector(':scope > .bubble');
  if (!table || !bubble) {
    return null;
  }
  const tableRect = table.getBoundingClientRect();
  const bubbleRect = bubble.getBoundingClientRect();
  const bubbleStyle = getComputedStyle(bubble);
  const size = bubble.querySelector('.bubble-select--size');
  return {
    toolbarDisplay: bubbleStyle.display,
    bubbleShown: bubble.classList.contains('bubble--shown'),
    portaled: bubble.classList.contains('bubble--portaled'),
    gapAboveTable: Math.round((tableRect.top - bubbleRect.bottom) * 10) / 10,
    bubbleCenter: Math.round((bubbleRect.left + bubbleRect.width / 2) * 10) / 10,
    tableCenter: Math.round((tableRect.left + tableRect.width / 2) * 10) / 10,
    layerParent: layer?.parentElement?.className ?? '',
    bubbleParent: bubble.parentElement?.className ?? '',
    sizeValue: size instanceof HTMLSelectElement ? size.value : '',
    bubbleRight: Math.round(bubbleRect.right * 10) / 10,
    bubbleMaxWidth: bubbleStyle.maxWidth,
  };
})()`;

async function launchWithTable(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-table-bubble-'));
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
      const table = {
        type: 'table',
        id: '00000000-0000-4000-8000-0000000000a1',
        headerRow: true,
        columnWidths: [2.167, 2.167, 2.167],
        rows: [
          { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
          { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
          { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
          { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
        ],
      };
      editor.editorCommands.pasteBlock(table, 0);
      return document.querySelectorAll('.table-block').length;
    })()`,
  );
  await sleep(400);
  const tables = await evaluate(client, `document.querySelectorAll('.table-block').length`);
  assert.equal(tables, 1, 'pasteBlock should insert a table');
  return client;
}

const ACTIVATE_CELL = `(() => {
  const input = document.querySelector('.table-block [data-table-cell][data-row="1"][data-col="1"] .table-cell-input');
  const cell = input?.closest('[data-table-cell]');
  if (!(input instanceof HTMLElement) || !(cell instanceof HTMLElement)) {
    return false;
  }
  const rect = input.getBoundingClientRect();
  const opts = {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: rect.left + Math.min(8, Math.max(2, rect.width / 2)),
    clientY: rect.top + Math.max(4, rect.height / 2),
  };
  cell.dispatchEvent(new MouseEvent('mousedown', opts));
  document.dispatchEvent(new MouseEvent('mouseup', opts));
  input.focus();
  return document.querySelector('.table-block.table-block--cell-active') !== null;
})()`;

async function clickTableCell(client) {
  const active = await evaluate(client, ACTIVATE_CELL);
  assert.equal(active, true, 'table cell selection should be active after click');
  await sleep(300);
}

async function waitForActiveTableBubble(client, attempts = 30) {
  for (let index = 0; index < attempts; index += 1) {
    const state = await evaluate(client, TABLE_BUBBLE);
    if (
      state !== null
      && state.bubbleShown === true
      && state.toolbarDisplay === 'flex'
      && state.portaled === true
    ) {
      return state;
    }
    await sleep(100);
  }
  return evaluate(client, TABLE_BUBBLE);
}

test(
  'table bubble toolbar appears when a cell is active',
  { timeout: 60_000 },
  async (t) => {
    const client = await launchWithTable(t);
    await clickTableCell(client);
    const state = await waitForActiveTableBubble(client);
    assert.ok(state, 'table or toolbar missing');
    assert.equal(state.toolbarDisplay, 'flex');
    assert.equal(state.bubbleShown, true);
    assert.equal(state.portaled, true);
    assert.match(state.bubbleParent, /bubble-layer/);
    assert.ok(state.gapAboveTable >= 6 && state.gapAboveTable <= 14, `gap ${state.gapAboveTable}px`);
    assert.ok(Math.abs(state.bubbleCenter - state.tableCenter) < 8, 'toolbar should be centered on the table block');
    assert.equal(state.sizeValue, 'format-size-12', 'size control should reflect default body size');
  },
);

test(
  'portaled table bubble stays visible when the pointer leaves the table',
  { timeout: 60_000 },
  async (t) => {
    const client = await launchWithTable(t);
    await clickTableCell(client);
    const ready = await waitForActiveTableBubble(client);
    assert.ok(ready?.bubbleShown, 'toolbar should show before pointer leaves');
    const away = await evaluate(
      client,
      `(() => {
        const editor = document.querySelector('[data-region="page-editor"]');
        const rect = editor.getBoundingClientRect();
        return { x: Math.round(rect.left + 12), y: Math.round(rect.top + 12) };
      })()`,
    );
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: away.x, y: away.y, button: 'none' });
    await sleep(150);
    const state = await waitForActiveTableBubble(client);
    assert.ok(state, 'table or toolbar missing after pointer leave');
    assert.equal(state.toolbarDisplay, 'flex');
    assert.equal(state.bubbleShown, true);
    assert.match(state.bubbleParent, /bubble-layer/);
  },
);