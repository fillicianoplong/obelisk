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
  STEP_TIMEOUT_MS,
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
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A1' }] }, { kind: 'text', content: [{ type: 'text', text: 'B1' }] }, { kind: 'text', content: [{ type: 'text', text: 'C1' }] }] },
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A2' }] }, { kind: 'text', content: [{ type: 'text', text: 'B2' }] }, { kind: 'text', content: [{ type: 'text', text: 'C2' }] }] },
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A3' }] }, { kind: 'text', content: [{ type: 'text', text: 'B3' }] }, { kind: 'text', content: [{ type: 'text', text: 'C3' }] }] },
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

const CELL_POINT = (row, col) => `(() => {
  const cell = document.querySelector('.table-block [data-table-cell][data-row="${row}"][data-col="${col}"]');
  if (!cell) {
    return null;
  }
  const rect = cell.getBoundingClientRect();
  return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
})()`;

const CARET_CELL = `(() => {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.classList.contains('table-cell-input')) {
    return { ok: false, reason: 'caret not in a table cell' };
  }
  const cell = active.closest('[data-table-cell]');
  if (!(cell instanceof HTMLElement)) {
    return { ok: false, reason: 'active element not inside a cell' };
  }
  return { ok: true, row: cell.dataset.row, col: cell.dataset.col };
})()`;

const RANGE_CELL_COUNT = `document.querySelectorAll('.table-block [data-table-cell].table-cell-in-range').length`;

async function launch(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-table-drag-click-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  const openPage = async () => {
    const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
    assert.ok(page, 'page DevTools socket missing');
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
  await sleep(300);
  return client;
}

async function mouse(client, type, point, button = 'none') {
  const leftHeld = button === 'left' && (type === 'mousePressed' || type === 'mouseMoved');
  await client.send('Input.dispatchMouseEvent', {
    type,
    x: point.x,
    y: point.y,
    button: type === 'mouseMoved' && button === 'none' ? 'none' : button,
    clickCount: type === 'mousePressed' || type === 'mouseReleased' ? 1 : 0,
    buttons: leftHeld ? 1 : 0,
  });
}

async function clickCell(client, row, col) {
  const point = await evaluate(client, CELL_POINT(row, col));
  assert.ok(point, `cell ${row},${col} missing`);
  await mouse(client, 'mouseMoved', point);
  await mouse(client, 'mousePressed', point, 'left');
  await mouse(client, 'mouseReleased', point, 'left');
  await sleep(150);
  const caret = await evaluate(client, CARET_CELL);
  assert.equal(caret.ok, true, `first click caret in ${row},${col}: ${caret.reason ?? ''}`);
  assert.equal(caret.row, String(row));
  assert.equal(caret.col, String(col));
}

async function dragCellRange(client, fromRow, fromCol, toRow, toCol) {
  const from = await evaluate(client, CELL_POINT(fromRow, fromCol));
  const to = await evaluate(client, CELL_POINT(toRow, toCol));
  assert.ok(from && to, 'drag endpoints missing');
  await mouse(client, 'mouseMoved', from);
  await mouse(client, 'mousePressed', from, 'left');
  const steps = 8;
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    const point = {
      x: Math.round(from.x + (to.x - from.x) * t),
      y: Math.round(from.y + (to.y - from.y) * t),
    };
    await mouse(client, 'mouseMoved', point, 'left');
    await sleep(30);
  }
  await mouse(client, 'mouseReleased', to, 'left');
  await sleep(250);
}

async function waitForRangeCells(client, minCells) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const count = await evaluate(client, RANGE_CELL_COUNT);
    if (count >= minCells) {
      return count;
    }
    await sleep(40);
  }
  const last = await evaluate(client, RANGE_CELL_COUNT);
  throw new Error(`expected at least ${minCells} cells in range, saw ${last}`);
}

test('OBL-245: each cell receives the caret on the first click', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await clickCell(client, 0, 0);
  await clickCell(client, 1, 1);
  await clickCell(client, 2, 0);
});

test('OBL-318: drag A1 to B2 selects a range and Ctrl+B bolds every cell', { timeout: 90_000 }, async (t) => {
  const client = await launch(t);
  await dragCellRange(client, 0, 0, 1, 1);
  const count = await waitForRangeCells(client, 4);
  assert.ok(count >= 4, `range cell count ${count}`);
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'b',
    code: 'KeyB',
    windowsVirtualKeyCode: 66,
    modifiers: 2,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'b',
    code: 'KeyB',
    windowsVirtualKeyCode: 66,
    modifiers: 2,
  });
  await sleep(350);
  const boldResult = await evaluate(client, `(() => {
    const boldIn = (row, col) => {
      const input = document.querySelector('.table-block [data-table-cell][data-row="' + row + '"][data-col="' + col + '"] .table-cell-input');
      if (!(input instanceof HTMLElement)) return false;
      const weight = getComputedStyle(input).fontWeight;
      if (weight === 'bold' || weight === '700' || Number(weight) >= 700) return true;
      return input.querySelector('b, strong') !== null;
    };
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    let payload = null;
    for (let index = 0; index < view.state.doc.childCount; index += 1) {
      const child = view.state.doc.child(index);
      if (child.attrs.blockType === 'table') {
        payload = JSON.parse(child.attrs.payload);
        break;
      }
    }
    const modelBold = (row, col) => {
      const cell = payload?.rows?.[row]?.cells?.[col];
      return (cell?.content ?? []).some((run) => run.type === 'text' && run.marks?.bold === true);
    };
    const cells = [[0, 0], [0, 1], [1, 0], [1, 1]];
    return {
      dom: Object.fromEntries(cells.map(([row, col]) => [row + ',' + col, boldIn(row, col)])),
      model: Object.fromEntries(cells.map(([row, col]) => [row + ',' + col, modelBold(row, col)])),
    };
  })()`);
  for (const key of ['0,0', '0,1', '1,0', '1,1']) {
    assert.equal(boldResult.dom[key], true, `DOM bold ${key}: ${JSON.stringify(boldResult)}`);
    assert.equal(boldResult.model[key], true, `model bold ${key}: ${JSON.stringify(boldResult)}`);
  }
});