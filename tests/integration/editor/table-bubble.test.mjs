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
  const candidates = [...document.querySelectorAll('.bubble[aria-label="Table"]')];
  const bubble = candidates.find((node) => node.classList.contains('bubble--shown') && !node.hidden)
    ?? candidates[0];
  if (!table || !bubble) {
    return table
      ? {
        toolbarDisplay: 'none',
        bubbleShown: false,
        portaled: false,
        docked: false,
        gapAboveTable: 0,
        bubbleCenter: 0,
        tableCenter: 0,
        layerParent: layer?.parentElement?.className ?? '',
        bubbleParent: '',
        sizeValue: null,
      }
      : null;
  }
  const tableRect = table.getBoundingClientRect();
  const bubbleRect = bubble.getBoundingClientRect();
  const bubbleStyle = getComputedStyle(bubble);
  const size = bubble.querySelector('.bubble-select--size');
  return {
    toolbarDisplay: bubbleStyle.display,
    bubbleShown: bubble.classList.contains('bubble--shown'),
    portaled: bubble.classList.contains('bubble--portaled'),
    docked: bubble.classList.contains('bubble--docked'),
    gapAboveTable: Math.round((tableRect.top - bubbleRect.bottom) * 10) / 10,
    bubbleCenter: Math.round((bubbleRect.left + bubbleRect.width / 2) * 10) / 10,
    tableCenter: Math.round((tableRect.left + tableRect.width / 2) * 10) / 10,
    layerParent: layer?.parentElement?.className ?? '',
    bubbleParent: bubble.parentElement?.className ?? '',
    sizeValue: size?.value ?? null,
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
      editor.editorCommands.replaceText('');
      const table = {
        type: 'table',
        id: '00000000-0000-4000-8000-0000000000b1',
        headerRow: true,
        columnWidths: [2, 2],
        rows: [
          { cells: [{ kind: 'text', content: [{ type: 'text', text: 'a' }] }, { kind: 'text', content: [{ type: 'text', text: 'b' }] }] },
          { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '2' }] }] },
        ],
      };
      editor.editorCommands.pasteBlock(table, 0);
      return document.querySelector('.table-block') !== null;
    })()`,
  );
  await sleep(200);
  return client;
}

async function clickTableCell(client) {
  const point = await evaluate(
    client,
    `(() => {
      const cell = document.querySelector('.table-block [data-table-cell][data-row="0"][data-col="0"]');
      if (!cell) {
        return null;
      }
      const rect = cell.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, 'table cell missing');
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const ready = await evaluate(
      client,
      `(() => {
        const bubble = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Table"], .bubble-layer .bubble[aria-label="Table"]');
        return bubble !== null && bubble.classList.contains('bubble--shown');
      })()`,
    );
    if (ready) {
      break;
    }
    await sleep(100);
  }
  await sleep(200);
}

async function waitForActiveTableBubble(client, attempts = 30) {
  for (let index = 0; index < attempts; index += 1) {
    const state = await evaluate(client, TABLE_BUBBLE);
    if (
      state !== null
      && state.bubbleShown === true
      && state.toolbarDisplay === 'flex'
      && (state.docked === true || state.portaled === true)
    ) {
      return state;
    }
    await sleep(100);
  }
  return evaluate(client, TABLE_BUBBLE);
}

test(
  'OBL-261: table bubble toolbar appears when a cell is active',
  { timeout: 60_000 },
  async (t) => {
    const client = await launchWithTable(t);
    await clickTableCell(client);
    const state = await waitForActiveTableBubble(client);
    assert.ok(state, 'table or toolbar missing');
    assert.equal(state.toolbarDisplay, 'flex');
    assert.equal(state.bubbleShown, true);
    assert.ok(state.docked === true || state.portaled === true);
    if (state.docked) {
      assert.match(state.bubbleParent, /block-toolbar/);
    } else {
      assert.match(state.bubbleParent, /bubble-layer/);
      assert.ok(state.gapAboveTable >= 6 && state.gapAboveTable <= 14, `gap ${state.gapAboveTable}px`);
      assert.ok(Math.abs(state.bubbleCenter - state.tableCenter) < 8, 'toolbar should be centered on the table block');
    }
    assert.equal(state.sizeValue, 'format-size-12', 'size control should reflect default body size');
  },
);

test(
  'table bubble hides after a click outside the table',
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
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: away.x,
      y: away.y,
      button: 'left',
      clickCount: 1,
    });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: away.x,
      y: away.y,
      button: 'left',
      clickCount: 1,
    });
    await sleep(200);
    const after = await waitForActiveTableBubble(client, 15);
    assert.equal(after?.bubbleShown, false, 'table toolbar hides after click outside the table');
  },
);