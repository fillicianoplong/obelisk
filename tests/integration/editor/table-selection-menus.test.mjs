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
  editor.editorCommands.pasteBlock(table);
  const view = editor.editorView;
  const first = view.state.doc.child(0);
  if (first.type.name === 'paragraph' && view.state.doc.childCount > 1) {
    view.dispatch(view.state.tr.delete(0, first.nodeSize));
  }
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
  const cells = [...document.querySelectorAll('.table-block [data-table-cell].table-cell-in-range')];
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
  const rootLabels = [...host.querySelectorAll('.menu-panel--root .menu-item .menu-label')].map((n) => n.textContent);
  const flyoutLabels = [...document.querySelectorAll('[data-region="context-menu-flyouts"] .menu-label')].map((n) => n.textContent);
  const labels = [...rootLabels, ...flyoutLabels];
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

async function waitForMultiCellHighlight(client, minCells, label) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    last = await evaluate(client, MULTI_CELL_HIGHLIGHT);
    if (last && last.length >= minCells) {
      return last;
    }
    await sleep(40);
  }
  throw new Error(`${label} did not match: ${JSON.stringify(last)}`);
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
  await evaluate(
    client,
  `(() => {
    document.querySelector('[data-region="page-editor"]').editorCommands.selectTableCellRange(0, 0, 0, 2, 2);
    return true;
  })()`,
  );
  await sleep(400);
  const highlights = await waitForMultiCellHighlight(client, 6, 'multi-cell range paint');
  assert.ok(highlights.length >= 6, 'multi-cell range painted');
  for (const cell of highlights) {
    assert.notEqual(cell.bg, 'rgba(0, 0, 0, 0)', `${cell.row},${cell.col} has cell fill`);
    assert.ok(cell.cellHeight >= 8, `${cell.row},${cell.col} cell has height`);
  }
  const mid = await evaluate(client, CELL_POINT(1, 1));
  await rightClick(client, mid);
  const menu = await waitForMenu(
    client,
    (snap) => snap.open === true && snap.kind === 'table-cell',
    'table menu with selection',
  );
  assert.ok(menu.labels.includes('Table') || menu.labels.includes('Insert row above'), 'table cell menu actions present');
});

test('table cell right-click opens row/column menu at pointer', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await showGrip(client);
  const point = await evaluate(client, CELL_POINT(1, 1));
  await rightClick(client, point);
  const menu = await waitForMenu(client, (snap) => snap.open === true, 'table menu');
  assert.equal(menu.kind, 'table-cell');
  assert.ok(menu.labels.includes('Table'), 'table block submenu on unified menu');
  const hostHeight = await evaluate(client, `(() => {
    const host = document.querySelector('[data-region="context-menu"]');
    return host ? Math.round(host.getBoundingClientRect().height) : 0;
  })()`);
  assert.ok(
    menu.top <= point.y + 4 && point.y <= menu.top + hostHeight + 4,
    `menu covers pointer Y (${menu.top}..${menu.top + hostHeight} vs ${point.y})`,
  );
  const tableMenuIdx = menu.labels.indexOf('Table');
  const blockMenuIdx = menu.labels.indexOf('Block');
  assert.ok(tableMenuIdx >= 0 && blockMenuIdx > tableMenuIdx, 'Block submenu follows table items');
});

test('grip context menu opens at pointer not below block', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await showGrip(client);
  const grip = await evaluate(
    client,
    `(() => {
      const btn = document.querySelector('.block-gutter-grip');
      if (!btn) {
        return null;
      }
      const rect = btn.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(grip, 'block grip visible on the table');
  const cell = await evaluate(client, CELL_POINT(0, 0));
  await mouse(client, 'mouseMoved', cell);
  await sleep(200);
  await mouse(client, 'mouseMoved', grip);
  await sleep(120);
  await evaluate(
    client,
    `(() => {
      const btn = document.querySelector('.block-gutter-grip');
      const rect = btn.getBoundingClientRect();
      btn.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }));
      return true;
    })()`,
  );
  await sleep(150);
  const menu = await waitForMenu(client, (snap) => snap.open === true, 'grip menu');
  assert.ok(
    menu.kind === 'table-cell' || (menu.kind === 'block' && menu.labels.includes('Table')),
    `table grip menu (${menu.kind}: ${menu.labels.join(', ')})`,
  );
  const gripHostHeight = await evaluate(client, `(() => {
    const host = document.querySelector('[data-region="context-menu"]');
    return host ? Math.round(host.getBoundingClientRect().height) : 0;
  })()`);
  assert.ok(
    menu.top <= grip.y + 4 && grip.y <= menu.top + gripHostHeight + 4,
    `menu covers grip Y (${menu.top}..${menu.top + gripHostHeight} vs ${grip.y})`,
  );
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
  const paraMenuIdx = menu.labels.indexOf('Paragraph');
  const blockMenuIdx = menu.labels.indexOf('Block');
  assert.ok(paraMenuIdx >= 0 && blockMenuIdx > paraMenuIdx, `Block submenu follows Paragraph (${JSON.stringify(menu.labels)})`);
  for (let i = 0; i < 16; i += 1) {
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    await sleep(40);
    const snap = await evaluate(client, `(() => document.querySelector('.menu-item[data-focused="true"]')?.getAttribute('data-item'))()`);
    if (snap === 'block-turn-into' || snap === 'ctx-block') {
      break;
    }
  }
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(40);
  const openedBlock = await evaluate(client, `(() => document.querySelector('.menu-item[data-focused="true"]')?.getAttribute('data-item'))()`);
  if (openedBlock === 'block-turn-into') {
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  }
  await sleep(120);
  const turn = await evaluate(client, MENU_SNAPSHOT);
  assert.equal(turn.turnEnabled, true, 'Turn into Text is enabled');
});