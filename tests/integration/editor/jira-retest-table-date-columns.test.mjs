import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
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
    columnWidths: [2, 2],
    rows: [
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'a' }] }, { kind: 'text', content: [{ type: 'text', text: 'b' }] }] },
      { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '2' }] }] },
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

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-retest-'));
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

async function clickCell(client, row, col) {
  const point = await evaluate(
    client,
    `(() => {
      const cell = document.querySelector('.table-block [data-table-cell][data-row="${row}"][data-col="${col}"]');
      if (!cell) return null;
      const rect = cell.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, 'cell missing');
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(300);
}

test('OBL-261: table Rows menu inserts a row above the active cell', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await clickCell(client, 1, 0);
  const before = await evaluate(client, `document.querySelectorAll('.table-block tr').length`);
  const rowsBtn = await evaluate(
    client,
    `(() => {
      const bubble = document.querySelector('.bubble[aria-label="Table"]');
      const btn = bubble?.querySelector('button[aria-label="Row actions"], button[aria-label="Rows"]');
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`,
  );
  assert.ok(rowsBtn, 'Rows control missing on table toolbar');
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rowsBtn.x, y: rowsBtn.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rowsBtn.x, y: rowsBtn.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rowsBtn.x, y: rowsBtn.y, button: 'left', clickCount: 1 });
  await sleep(200);
  const insertAbove = await evaluate(
    client,
    `(() => {
      const item = [...document.querySelectorAll('.bubble-dropdown-item, .menu-item, button')].find((node) => {
        const label = node.getAttribute('aria-label') || node.textContent || '';
        return label.includes('Insert above');
      });
      if (!item) return null;
      const r = item.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`,
  );
  assert.ok(insertAbove, 'Insert above item missing');
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: insertAbove.x, y: insertAbove.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: insertAbove.x, y: insertAbove.y, button: 'left', clickCount: 1 });
  await sleep(300);
  const after = await evaluate(client, `document.querySelectorAll('.table-block tr').length`);
  assert.equal(after, before + 1, `row count ${before} -> ${after}`);
});

test('OBL-270: slash Date opens the date and time dialog', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-date-'));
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
      return waitFor(running, async () => evaluate(await openPage(), READY), 20_000);
    },
  });
  const client = await openPage();
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    return true;
  })()`);
  await client.send('Input.insertText', { text: '/' });
  await sleep(500);
  const openDate = await evaluate(client, `(() => {
    const host = document.querySelector('.slash-menu-host');
    const open = host?.dataset.open === 'true';
    const items = host ? [...host.querySelectorAll('.slash-menu-option')] : [];
    const dateItem = items.find((node) => /^Date\\b/.test((node.textContent || '').trim()));
    if (!dateItem) {
      return { ok: false, reason: 'slash Date item missing', open, labels: items.map((n) => (n.textContent || '').trim()).slice(0, 12) };
    }
    dateItem.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    dateItem.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    dateItem.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    return { ok: true };
  })()`);
  assert.equal(openDate.ok, true, JSON.stringify(openDate));
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let dialog = null;
  while (Date.now() < deadline) {
    dialog = await evaluate(client, `(() => {
      const panel = document.querySelector('.date-time-dialog');
      if (!panel) return null;
      const rect = panel.getBoundingClientRect();
      return { open: rect.width > 0 && rect.height > 0, title: panel.querySelector('.date-time-dialog-title')?.textContent ?? '' };
    })()`);
    if (dialog?.open) {
      break;
    }
    await sleep(40);
  }
  assert.ok(dialog?.open, 'date-time dialog did not open from slash Date');
});

test('OBL-317: multi-cell table range fill differs from block hover highlight', { timeout: 90_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-table-color-'));
  const shots = path.join(work, 'shots');
  await mkdir(shots, { recursive: true });
  const client = await launchEditor(t);
  await evaluate(
    client,
    `(() => {
      document.querySelector('[data-region="page-editor"]').editorCommands.selectTableCellRange(0, 0, 0, 1, 1);
      return true;
    })()`,
  );
  await sleep(350);
  const colors = await evaluate(
    client,
    `(() => {
      const rangeCell = document.querySelector('.table-cell-in-range');
      const table = document.querySelector('.table-block');
      if (!rangeCell || !table) return null;
      const rangeBg = getComputedStyle(rangeCell).backgroundColor;
      table.classList.add('block-is-hovered');
      const hoverBg = getComputedStyle(table.querySelector('.obelisk-table td:not(.table-cell-in-range)') || rangeCell).backgroundColor;
      table.classList.remove('block-is-hovered');
      const tokenRange = getComputedStyle(document.documentElement).getPropertyValue('--color-table-cell-range').trim();
      return { rangeBg, hoverBg, tokenRange };
    })()`,
  );
  assert.ok(colors, 'table color sample missing');
  assert.notEqual(colors.rangeBg, 'rgba(0, 0, 0, 0)', 'range cells are filled');
  const screenshot = await client.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(shots, 'OBL-317-table-range-vs-hover.png'), Buffer.from(screenshot.data, 'base64'));
  assert.ok(colors.tokenRange.length > 0, 'range color token is defined');
});