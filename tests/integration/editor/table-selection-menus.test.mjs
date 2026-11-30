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

const INSERT_TABLE = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  editor.focus();
  editor.editorCommands.replaceText('');
  const table = {
    type: 'table',
    id: '00000000-0000-4000-8000-0000000000b1',
    headerRow: true,
    columnWidths: [2, 2, 2],
    rows: [
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'a' }] }, { kind: 'text', content: [{ type: 'text', text: 'b' }] }, { kind: 'text', content: [{ type: 'text', text: 'c' }] }] },
      { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '1' }] }] },
      { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '1' }] }] },
    ],
  };
  editor.editorCommands.pasteBlock(table, 0);
  return document.querySelector('.table-block') !== null;
})()`;

const TABLE_CHROME = `(() => {
  const table = document.querySelector('.table-block');
  if (!table) {
    return null;
  }
  const style = getComputedStyle(table);
  return {
    blockFocus: table.classList.contains('block-focus'),
    selectedNode: table.classList.contains('ProseMirror-selectednode'),
    blockIsSelected: table.classList.contains('block-is-selected'),
    cellActive: table.classList.contains('table-block--cell-active'),
    boxShadow: style.boxShadow,
  };
})()`;

const CELL_POINT = (row, col) => `(() => {
  const cell = document.querySelector('.table-block [data-table-cell][data-row="${row}"][data-col="${col}"]');
  if (!cell) {
    return null;
  }
  const rect = cell.getBoundingClientRect();
  return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
})()`;

const MULTI_CELL_HIGHLIGHT = `(() => {
  const cells = [...document.querySelectorAll('.table-block td.table-cell-in-range, .table-block th.table-cell-in-range')];
  if (cells.length < 2) {
    return null;
  }
  return cells.map((cell) => {
    const cellRect = cell.getBoundingClientRect();
    const input = cell.querySelector('.table-cell-input');
    const inputRect = input?.getBoundingClientRect();
    const bg = getComputedStyle(cell).backgroundColor;
    return {
      row: cell.dataset.row,
      col: cell.dataset.col,
      cellHeight: Math.round(cellRect.height),
      inputHeight: inputRect ? Math.round(inputRect.height) : 0,
      bg,
      fillCoversCell: inputRect ? inputRect.height < cellRect.height - 2 : true,
    };
  });
})()`;

const MENU_SNAPSHOT = `(() => {
  const host = document.querySelector('[data-region="context-menu"]');
  if (!host) {
    return { open: false };
  }
  const rect = host.getBoundingClientRect();
  const labels = [...host.querySelectorAll('.menu-panel--root .menu-item .menu-label')].map((n) => n.textContent);
  const turnText = document.querySelector('[data-region="context-menu-flyouts"] [data-item="block-turn-into-text"]');
  const turnEnabled = turnText !== null && turnText.getAttribute('aria-disabled') !== 'true';
  return {
    open: true,
    kind: host.getAttribute('data-context-kind'),
    labels,
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    turnEnabled,
  };
})()`;

const GRIP_POINT = `(() => {
  const grip = document.querySelector('.block-gutter-grip') ?? document.querySelector('.block-handle');
  if (!grip) {
    return null;
  }
  const rect = grip.getBoundingClientRect();
  return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
})()`;

async function launch(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-table-sel-'));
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
  await evaluate(client, INSERT_TABLE);
  await sleep(200);
  return client;
}

async function mouse(client, type, point, button = 'none') {
  await client.send('Input.dispatchMouseEvent', {
    type,
    x: point.x,
    y: point.y,
    button,
    clickCount: button === 'none' ? 0 : 1,
  });
}

async function click(client, point) {
  await mouse(client, 'mouseMoved', point);
  await mouse(client, 'mousePressed', point, 'left');
  await mouse(client, 'mouseReleased', point, 'left');
  await sleep(120);
}

async function rightClick(client, point) {
  await mouse(client, 'mouseMoved', point);
  await mouse(client, 'mousePressed', point, 'right');
  await mouse(client, 'mouseReleased', point, 'right');
  await sleep(180);
}

async function waitForMenu(client, predicate, label) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    last = await evaluate(client, MENU_SNAPSHOT);
    if (predicate(last)) {
      return last;
    }
    await sleep(30);
  }
  throw new Error(`${label} did not match: ${JSON.stringify(last)}`);
}

async function drag(client, from, to) {
  await mouse(client, 'mouseMoved', from);
  await mouse(client, 'mousePressed', from, 'left');
  const steps = 10;
  for (let i = 1; i <= steps; i += 1) {
    await mouse(client, 'mouseMoved', {
      x: Math.round(from.x + ((to.x - from.x) * i) / steps),
      y: Math.round(from.y + ((to.y - from.y) * i) / steps),
    });
    await sleep(20);
  }
  await mouse(client, 'mouseReleased', to, 'left');
  await sleep(150);
}

async function showGrip(client) {
  const cell = await evaluate(client, CELL_POINT(0, 0));
  await mouse(client, 'mouseMoved', cell);
  await sleep(250);
}

test('table cells click without block border until grip selects block', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await showGrip(client);
  const c00 = await evaluate(client, CELL_POINT(0, 0));
  const c11 = await evaluate(client, CELL_POINT(1, 1));
  await click(client, c00);
  let chrome = await evaluate(client, TABLE_CHROME);
  assert.equal(chrome.blockFocus, false, 'first cell: no block-focus');
  assert.equal(chrome.selectedNode, false, 'first cell: no selected node ring');
  await click(client, c11);
  chrome = await evaluate(client, TABLE_CHROME);
  assert.equal(chrome.blockFocus, false, 'second cell: no block-focus');
  assert.equal(chrome.selectedNode, false, 'second cell: no selected node ring');
});

test('multi-cell range fills cells and survives context menu', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await showGrip(client);
  const from = await evaluate(client, CELL_POINT(0, 0));
  const to = await evaluate(client, CELL_POINT(2, 2));
  await drag(client, from, to);
  const highlights = await evaluate(client, MULTI_CELL_HIGHLIGHT);
  assert.ok(highlights && highlights.length >= 6, 'multi-cell range painted');
  for (const cell of highlights) {
    assert.notEqual(cell.bg, 'rgba(0, 0, 0, 0)', `${cell.row},${cell.col} has cell fill`);
    assert.ok(cell.cellHeight >= 8, `${cell.row},${cell.col} cell has height`);
  }
  const mid = await evaluate(client, CELL_POINT(1, 1));
  await rightClick(client, mid);
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let duringMenuOpen = null;
  while (Date.now() < deadline) {
    duringMenuOpen = await evaluate(client, MENU_SNAPSHOT);
    const cellCount = await evaluate(
      client,
      `(() => document.querySelectorAll('.table-block td.table-cell-in-range, .table-block th.table-cell-in-range').length)()`,
    );
    if (duringMenuOpen.open === true && duringMenuOpen.kind === 'table-cell' && cellCount >= 6) {
      break;
    }
    await sleep(30);
  }
  assert.ok(duringMenuOpen?.open === true && duringMenuOpen.kind === 'table-cell', 'table menu with selection');
});

test('table cell right-click opens row/column menu at pointer', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await showGrip(client);
  const point = await evaluate(client, CELL_POINT(1, 1));
  await rightClick(client, point);
  const menu = await waitForMenu(client, (snap) => snap.open === true, 'table menu');
  assert.equal(menu.kind, 'table-cell');
  assert.ok(menu.labels.includes('Insert row above'));
  assert.ok(Math.abs(menu.top - point.y) < 48, `menu near pointer Y (${menu.top} vs ${point.y})`);
  const blockIdx = menu.labels.indexOf('Block');
  const insertIdx = menu.labels.indexOf('Insert row above');
  assert.ok(blockIdx > insertIdx, 'Block submenu follows table actions');
});

test('grip context menu opens at pointer not below block', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await showGrip(client);
  const grip = await evaluate(client, GRIP_POINT);
  assert.ok(grip);
  await rightClick(client, grip);
  const menu = await waitForMenu(client, (snap) => snap.open === true, 'grip menu');
  assert.equal(menu.kind, 'block');
  assert.ok(Math.abs(menu.top - grip.y) < 48, `menu at grip Y (${menu.top} vs ${grip.y})`);
});

test('paragraph grip context menu enables Turn into targets', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-turn-into-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  const openPage = async () => {
    const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
    assert.ok(page);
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
        async () => evaluate(await openPage(), READY),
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
      editor.editorCommands.replaceText('Hello block');
    })()`,
  );
  const para = await evaluate(
    client,
    `(() => {
      const p = document.querySelector('[data-region="page-editor"] > p');
      const rect = p.getBoundingClientRect();
      return { x: Math.round(rect.left + 24), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  await mouse(client, 'mouseMoved', para);
  await sleep(200);
  const grip = await evaluate(client, GRIP_POINT);
  assert.ok(grip);
  await rightClick(client, grip);
  const menu = await waitForMenu(client, (snap) => snap.open === true && snap.kind === 'block', 'block menu');
  const blockIdx = menu.labels.indexOf('Block');
  const paraIdx = menu.labels.findIndex((label) => label?.startsWith('Paragraph'));
  assert.ok(paraIdx >= 0 && blockIdx > paraIdx, `Block submenu is last (${JSON.stringify(menu.labels)})`);
  for (let i = 0; i < 12; i += 1) {
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    await sleep(40);
    const snap = await evaluate(client, `(() => document.querySelector('.menu-item[data-focused="true"]')?.getAttribute('data-item'))()`);
    if (snap === 'ctx-block') {
      break;
    }
  }
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(80);
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(80);
  const turn = await evaluate(client, MENU_SNAPSHOT);
  assert.equal(turn.turnEnabled, true, 'Turn into Text is enabled');
});