import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

test.afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 2000));
});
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
import { typeText } from './cdp-editor.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || !editor.editorCommands) return null;
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

async function launchFresh(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-owner-'));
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
        async () => {
          const pages = (await debuggerTargets(port)).filter((p) => p.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          return evaluate(await openPage(), READY);
        },
        20_000,
      );
    },
  });
  return openPage();
}

async function mouseClick(client, point, button = 'left') {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button, clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button, clickCount: 1,
  });
  await sleep(button === 'none' ? 80 : 180);
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey, modifiers,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey, modifiers,
  });
}

const PASTE_TEST_TABLE = `(() => {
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
      { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
      { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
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

async function insertEmptyTable(client, { headerRow = true } = {}) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    const table = {
      type: 'table',
      id: '00000000-0000-4000-8000-0000000000b1',
      headerRow: ${headerRow},
      columnWidths: [2, 2, 2],
      rows: [
        { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
        { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
        { cells: [{ kind: 'text', content: [] }, { kind: 'text', content: [] }, { kind: 'text', content: [] }] },
      ],
    };
    editor.editorCommands.pasteBlock(table);
    const view = editor.editorView;
    const first = view.state.doc.child(0);
    if (first.type.name === 'paragraph' && view.state.doc.childCount > 1) {
      view.dispatch(view.state.tr.delete(0, first.nodeSize));
    }
    return document.querySelector('.table-block') !== null;
  })()`);
  await sleep(350);
}

async function showTableGrip(client) {
  await mouseClick(client, await cellPoint(client, 0, 0));
  await sleep(250);
}

async function cellPoint(client, row, col) {
  return evaluate(
    client,
    `(() => {
      const cell = document.querySelector('.table-block [data-table-cell][data-row="${row}"][data-col="${col}"]');
      if (!cell) return null;
      const rect = cell.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
}

async function waitForMenu(client) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const menu = await evaluate(client, `(() => {
      const host = document.querySelector('[data-region="context-menu"]');
      if (!host) return null;
      const labels = [...host.querySelectorAll('.menu-label')].map((n) => n.textContent);
      return { open: true, labels };
    })()`);
    if (menu?.open) return menu;
    await sleep(40);
  }
  return null;
}

async function activeTableBubble(client) {
  await sleep(200);
  return evaluate(client, `(() => {
    const bubble = document.querySelector('.bubble[aria-label="Table"].bubble--shown');
    if (!bubble) return null;
    const labels = [...bubble.querySelectorAll('button, select')]
      .map((el) => el.getAttribute('aria-label') || el.textContent?.trim() || '');
    const divider = bubble.querySelector('.bubble-divider');
    const section = bubble.querySelector('[data-bubble-section="Table"]');
    return { labels, hasDivider: !!divider, sectionLabel: section?.textContent ?? null };
  })()`);
}

async function openSlashAfterDateChip(client, { pressEnterAfterDate }) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    return true;
  })()`);
  await client.send('Input.insertText', { text: '/' });
  await sleep(500);
  const openDate = await evaluate(client, `(() => {
    const dateItem = [...document.querySelectorAll('.slash-menu-option')].find((node) => /^Date\\b/.test((node.textContent || '').trim()));
    if (!dateItem) {
      return { ok: false };
    }
    dateItem.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    dateItem.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    dateItem.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    return { ok: true };
  })()`);
  assert.equal(openDate.ok, true, 'slash Date item missing');
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let dialogOpen = false;
  while (Date.now() < deadline) {
    dialogOpen = await evaluate(client, `(() => {
      const panel = document.querySelector('.date-time-dialog');
      if (!panel) return false;
      const rect = panel.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    })()`);
    if (dialogOpen) break;
    await sleep(40);
  }
  assert.equal(dialogOpen, true, 'date and time dialog did not open');
  await evaluate(client, `(() => {
    document.querySelector('[data-date-time-ok]')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  })()`);
  await sleep(400);
  if (pressEnterAfterDate) {
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await sleep(150);
  }
  const chip = await evaluate(client, `(() => {
    const chipEl = document.querySelector('.date-time-item');
    if (!chipEl) return null;
    const rect = chipEl.getBoundingClientRect();
    return { x: Math.round(rect.right + 6), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(chip, 'date chip missing after insert');
  await mouseClick(client, chip);
  await client.send('Input.insertText', { text: '/' });
  await sleep(400);
  return evaluate(client, `(() => ({
    slashOpen: document.querySelector('.slash-menu-host')?.dataset.open === 'true',
    paragraphCount: document.querySelectorAll('[data-region="page-editor"] > p').length,
  }))()`);
}

test('OBL-234: right-click in a table cell opens row and column actions', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await insertEmptyTable(client);
  const point = await cellPoint(client, 1, 1);
  await mouseClick(client, point, 'right');
  const menu = await waitForMenu(client);
  assert.ok(menu, 'context menu never opened');
  assert.ok(menu.labels.includes('Insert row above'), `menu labels: ${menu.labels.join(', ')}`);
});

test('OBL-245: clicking a second table cell does not block-select the table', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await insertEmptyTable(client);
  await mouseClick(client, await cellPoint(client, 0, 0));
  await mouseClick(client, await cellPoint(client, 1, 1));
  const chrome = await evaluate(client, `(() => {
    const table = document.querySelector('.table-block');
    return {
      blockIsSelected: table?.classList.contains('block-is-selected'),
      selectedNode: table?.classList.contains('ProseMirror-selectednode'),
    };
  })()`);
  assert.equal(chrome.blockIsSelected, false);
  assert.equal(chrome.selectedNode, false);
});

test('OBL-261: table toolbar actions beyond Rows and Columns work', { timeout: 120_000 }, async (t) => {
  const client = await launchFresh(t);
  await insertEmptyTable(client, { headerRow: false });
  await mouseClick(client, await cellPoint(client, 0, 0));
  const bubble = await activeTableBubble(client);
  assert.ok(bubble, 'table toolbar missing');
  assert.equal(await evaluate(client, `document.querySelectorAll('.table-block th').length`), 0);
  const headerBtn = await evaluate(client, `(() => {
    const bubble = document.querySelector('.bubble[aria-label="Table"].bubble--shown');
    const btn = [...bubble.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').startsWith('Header row'));
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  assert.ok(headerBtn, 'Header row control missing');
  await mouseClick(client, headerBtn);
  await sleep(300);
  const headerCells = await evaluate(client, `document.querySelectorAll('.table-block th').length`);
  assert.ok(headerCells > 0, 'Header row did not turn on header cells');

  const colsBtn = await evaluate(client, `(() => {
    const bubble = document.querySelector('.bubble[aria-label="Table"].bubble--shown');
    const btn = bubble?.querySelector('button[aria-label="Column actions"], button[aria-label="Columns"]');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  assert.ok(colsBtn, 'Columns control missing');
  const colsBefore = await evaluate(client, `document.querySelectorAll('.table-block tr:first-child td, .table-block tr:first-child th').length`);
  await mouseClick(client, colsBtn);
  await sleep(150);
  const insertRight = await evaluate(client, `(() => {
    const item = [...document.querySelectorAll('.bubble-dropdown-item')].find((n) => (n.textContent || '').includes('Insert right'));
    if (!item) return null;
    const r = item.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  assert.ok(insertRight, 'Insert column right missing');
  await mouseClick(client, insertRight);
  await sleep(250);
  const colsAfter = await evaluate(client, `document.querySelectorAll('.table-block tr:first-child td, .table-block tr:first-child th').length`);
  assert.equal(colsAfter, colsBefore + 1);
});

test('OBL-282: table toolbar uses a vertical divider, not a Table section label', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await insertEmptyTable(client);
  await mouseClick(client, await cellPoint(client, 0, 0));
  const bubble = await activeTableBubble(client);
  assert.ok(bubble?.hasDivider, 'structure divider missing');
  assert.equal(bubble.sectionLabel, null);
  const sectionInBar = bubble.labels.filter((label) => label === 'Table');
  assert.equal(sectionInBar.length, 0, 'toolbar must not show Table as a separator label');
});

test('OBL-262/OBL-283: Tab into the next cell accepts typing without jumping to the first cell', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await insertEmptyTable(client);
  await mouseClick(client, await cellPoint(client, 0, 0));
  await sleep(100);
  await typeText(client, 'A');
  await pressKey(client, 'Tab', 'Tab', 9);
  await sleep(120);
  const typed = await evaluate(client, `(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !active.classList.contains('table-cell-input')) {
      return { ok: false, reason: 'caret not in a cell after Tab' };
    }
    document.execCommand('insertText', false, 'B');
    const inputs = [...document.querySelectorAll('.table-cell-input')].map((c) => c.textContent);
    return { ok: true, inputs, activeText: active.textContent };
  })()`);
  assert.equal(typed.ok, true, typed.reason);
  assert.equal(typed.inputs[1], 'B');
  assert.ok(!String(typed.inputs[0]).includes('B') || typed.inputs[0] === 'AB', JSON.stringify(typed.inputs));
});

test('OBL-316: hovering the bottom row still shows the block grip', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await insertEmptyTable(client);
  await showTableGrip(client);
  const bottom = await evaluate(client, `(() => {
    const rows = document.querySelectorAll('.table-block [data-table-cell]');
    const last = rows[rows.length - 1];
    const rect = last.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.bottom - 4) };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bottom.x, y: bottom.y, button: 'none' });
  await sleep(400);
  const grip = await evaluate(client, `(() => {
    const grip = document.querySelector('.block-gutter-grip, .block-handle');
    if (!grip) return null;
    const r = grip.getBoundingClientRect();
    return { visible: r.width > 0 && r.height > 0 && !grip.hidden };
  })()`);
  assert.equal(grip?.visible, true, 'block grip should show when the pointer is on the bottom row');
});

test('OBL-318: Ctrl+B bolds every cell in a multi-cell selection', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await evaluate(client, PASTE_TEST_TABLE);
  await sleep(350);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.selectTableCellRange(0, 0, 0, 0, 1);
    editor.editorCommands.runMenuCommand('format-bold');
    return true;
  })()`);
  await sleep(300);
  const boldResult = await evaluate(client, `(() => {
    const cellBold = (col) => {
      const input = document.querySelector('.table-block [data-table-cell][data-row="0"][data-col="' + col + '"] .table-cell-input');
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
    const modelBold = payload?.rows?.[0]?.cells?.slice(0, 2).every((cell) =>
      (cell.content ?? []).some((run) => run.type === 'text' && run.marks?.bold === true));
    return {
      ok: cellBold(0) && cellBold(1),
      modelBold,
      html: [0, 1].map((col) => document.querySelector('.table-block [data-table-cell][data-row="0"][data-col="' + col + '"] .table-cell-input')?.innerHTML ?? null),
    };
  })()`);
  assert.equal(boldResult.ok, true, JSON.stringify(boldResult));
});

test('OBL-317: selected table cells use a different fill than hovered non-selected cells', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await insertEmptyTable(client);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.selectTableCellRange(0, 0, 0, 0, 1)`);
  await sleep(300);
  const point = await cellPoint(client, 1, 1);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await sleep(250);
  const colors = await evaluate(client, `(() => {
    const range = document.querySelector('.table-cell-in-range');
    const plain = document.querySelector('.table-block [data-table-cell]:not(.table-cell-in-range)');
  if (!range || !plain) return null;
    return {
      rangeBg: getComputedStyle(range).backgroundColor,
      plainBg: getComputedStyle(plain).backgroundColor,
    };
  })()`);
  assert.ok(colors);
  assert.notEqual(colors.rangeBg, 'rgba(0, 0, 0, 0)');
  assert.notEqual(colors.rangeBg, colors.plainBg);
});

test('OBL-270: slash opens after a date chip without pressing Enter first', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  const state = await openSlashAfterDateChip(client, { pressEnterAfterDate: false });
  assert.equal(state.slashOpen, true, 'slash menu should open on / after the date chip');
});

test('OBL-270: slash opens on a new empty line after Enter past a date chip', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  const state = await openSlashAfterDateChip(client, { pressEnterAfterDate: true });
  assert.equal(state.slashOpen, true);
  assert.ok(state.paragraphCount >= 2, 'Enter should leave a new empty line after the date chip');
});

test('OBL-344: a selected date chip shows the Date and time toolbar with Edit', { timeout: 90_000 }, async (t) => {
  const client = await launchFresh(t);
  await openSlashAfterDateChip(client, { pressEnterAfterDate: false });
  const chip = await evaluate(client, `(() => {
    const chipEl = document.querySelector('.date-time-item');
    if (!chipEl) return null;
    const rect = chipEl.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  await mouseClick(client, chip);
  await sleep(250);
  const toolbar = await evaluate(client, `(() => {
    const bubble = document.querySelector('.bubble[aria-label="Date and time"].bubble--shown');
    if (!bubble) return null;
    const labels = [...bubble.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    return { labels };
  })()`);
  assert.ok(toolbar?.labels.includes('Edit'), `date toolbar labels: ${toolbar?.labels?.join(', ')}`);
});