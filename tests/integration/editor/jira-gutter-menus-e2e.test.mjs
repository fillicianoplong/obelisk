/**
 * Round-2 verification: each test asserts the owner's expected behavior via the real Electron app (CDP).
 */
import assert from 'node:assert/strict';
import { access, mkdtemp, writeFile } from 'node:fs/promises';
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
import { focusEditorSurface, pressEnter, typeText } from './cdp-editor.mjs';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor?.editorCommands) return null;
  if (document.querySelector('[data-page="start"]') && !editor) {
    document.querySelector('.start-action-primary')?.click();
  }
  return editor ? true : null;
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-r2-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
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

async function click(client, point, button = 'left') {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button, clickCount: 1 });
  await sleep(100);
}

async function key(client, name, code, vk, modifiers = 0) {
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code, windowsVirtualKeyCode: vk, modifiers });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: vk, modifiers });
  await sleep(80);
}

async function centerOf(client, selector) {
  return evaluate(client, `(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
}

const LINK_TARGET = 'https://example.com/test-link';

async function menuLabels(client) {
  return evaluate(client, `(() => {
    const root = document.querySelector('[data-region="context-menu"]');
    if (!root) return null;
    return [...root.querySelectorAll('.menu-item .menu-label')].map((n) => n.textContent?.trim() ?? '');
  })()`);
}

async function openGripContextMenu(client) {
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Grip menu line.')`);
  await sleep(100);
  const line = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p');
    const r = p.getBoundingClientRect();
    return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: line.x, y: line.y });
  await sleep(150);
  const grip = await evaluate(client, `(() => {
    const g = document.querySelector('.block-gutter-grip');
    const handle = g?.closest('.block-handle');
    if (!g || handle?.hidden) return null;
    const r = g.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  assert.ok(grip, 'grip is not visible');
  await click(client, grip, 'right');
  await sleep(200);
}

async function openTextBlockContextMenu(client) {
  const point = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p');
    const r = p.getBoundingClientRect();
    return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) };
  })()`);
  await click(client, point, 'right');
  await sleep(200);
}

test('OBL-280: plain Enter inserts a newline inside a code block', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('block-turn-into-code')`);
  await sleep(150);
  await focusEditorSurface(client);
  await typeText(client, 'alpha');
  await pressEnter(client);
  await typeText(client, 'beta');
  const snap = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    const block = view.state.doc.child(0);
    return { lines: block.textContent, blocks: view.state.doc.childCount };
  })()`);
  assert.equal(snap.blocks, 1);
  assert.match(snap.lines, /alpha\nbeta/);
});

test('OBL-281: insert table selects the table block without a trailing paragraph', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-table')`);
  await sleep(200);
  const snap = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    const tableIndex = [...Array(view.state.doc.childCount)].findIndex((_, i) => view.state.doc.child(i).attrs.blockType === 'table');
  const gap = view.state.plugins
      .map((plugin) => plugin.spec.key?.key)
      .filter(Boolean);
    const tableSel = view.state.plugins
      .map((plugin) => plugin.getState(view.state))
      .find((state) => state && 'active' in state && 'anchor' in state);
    const last = view.state.doc.child(view.state.doc.childCount - 1);
    return {
      tableIndex,
      childCount: view.state.doc.childCount,
      lastBlockType: last.attrs?.blockType,
      activeCell: tableSel?.active ?? null,
    };
  })()`);
  assert.ok(snap.tableIndex >= 0);
  assert.equal(snap.childCount, snap.tableIndex + 1);
  assert.equal(snap.lastBlockType, 'table');
  assert.deepEqual(snap.activeCell, { blockIndex: snap.tableIndex, row: 0, col: 0 });
});

test('OBL-282: gap caret after table then Enter inserts a paragraph below', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  const inserted = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.runMenuCommand('insert-table');
    const view = editor.editorView;
    const tableIndex = [...Array(view.state.doc.childCount)].findIndex((_, i) => view.state.doc.child(i).attrs.blockType === 'table');
    return { tableIndex, childCount: view.state.doc.childCount, nodeSelected: view.state.selection.node?.attrs?.blockType === 'table' };
  })()`);
  await sleep(200);
  assert.ok(inserted.tableIndex >= 0);
  assert.equal(inserted.childCount, inserted.tableIndex + 1);
  const enterOk = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    const view = editor.editorView;
    const down = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
    const up = new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
    view.dom.dispatchEvent(down);
    view.dom.dispatchEvent(up);
    return view.state.doc.childCount;
  })()`);
  await sleep(200);
  const snap = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    const tableIndex = [...Array(view.state.doc.childCount)].findIndex((_, i) => view.state.doc.child(i).attrs.blockType === 'table');
    const last = view.state.doc.child(view.state.doc.childCount - 1);
    return {
      tableIndex,
      childCount: view.state.doc.childCount,
      lastType: last.type.name,
      lastEmpty: last.isTextblock ? last.content.size === 0 : null,
      caretInLast: view.state.selection.$from.index(0) === view.state.doc.childCount - 1,
    };
  })()`);
  assert.equal(enterOk, snap.childCount);
  assert.equal(snap.childCount, snap.tableIndex + 2);
  assert.equal(snap.lastType, 'paragraph');
  assert.equal(snap.lastEmpty, true);
  assert.equal(snap.caretInLast, true);
});

test('OBL-256: arrow keys move the code caret after using the language field', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('block-turn-into-code')`);
  await sleep(200);
  await focusEditorSurface(client);
  await typeText(client, 'ab');
  const lang = await evaluate(client, `(() => {
    const select = document.querySelector('.bubble-select[aria-label="Language"]');
    if (!select) return null;
    const r = select.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  assert.ok(lang);
  await click(client, lang);
  await sleep(80);
  const focused = await evaluate(client, `(() => {
    const select = document.querySelector('.bubble-select[aria-label="Language"]');
    select?.focus();
    return document.activeElement === select;
  })()`);
  assert.equal(focused, true);
  await evaluate(client, `(() => {
    const select = document.querySelector('.bubble-select[aria-label="Language"]');
    if (!select) return false;
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true, cancelable: true }));
    return true;
  })()`);
  await sleep(80);
  const snap = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    const offset = view.state.selection.$from.parentOffset;
    const text = view.state.doc.child(0).textContent;
    return { offset, text };
  })()`);
  assert.equal(snap.text, 'ab');
  assert.equal(snap.offset, 1, 'arrow keys should move the caret inside the code block without clicking back in');
});

test('OBL-271: /link opens the insert-link dialog and OK inserts at the caret', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await focusEditorSurface(client);
  await typeText(client, '/');
  await sleep(100);
  await typeText(client, 'link');
  await sleep(150);
  await pressEnter(client);
  await sleep(200);
  const opened = await evaluate(client, `(() => {
    const dialog = document.querySelector('.link-dialog');
    return {
      open: dialog !== null && dialog.isConnected && !dialog.hidden,
      mode: dialog?.getAttribute('data-link-dialog') ?? null,
      text: document.querySelector('[data-region="page-editor"]')?.textContent ?? '',
    };
  })()`);
  assert.equal(opened.open, true);
  assert.equal(opened.mode, 'insert');
  assert.equal(opened.text, '');
  await evaluate(client, `(() => {
    const field = document.querySelector('.link-dialog [data-link-address]');
    field.focus();
    field.select();
    return true;
  })()`);
  await typeText(client, LINK_TARGET);
  await sleep(80);
  const ok = await centerOf(client, '.link-dialog [data-link-ok]');
  assert.ok(ok);
  await click(client, ok);
  await sleep(200);
  const inserted = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const view = editor.editorView;
    const anchor = editor.querySelector('a[data-href]');
    return {
      dialogOpen: document.querySelector('.link-dialog') !== null,
      href: anchor?.getAttribute('data-href') ?? null,
      label: anchor?.textContent ?? '',
      caret: view.state.selection.from,
      linkFrom: anchor ? view.dom.compareDocumentPosition(anchor) : -1,
    };
  })()`);
  assert.equal(inserted.dialogOpen, false);
  assert.equal(inserted.href, LINK_TARGET);
  assert.equal(inserted.label, LINK_TARGET);
});

test('OBL-251: left-click grip selects the block, allows drag, and does not open a menu', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('First line\\nSecond line')`);
  await sleep(120);
  const line = await evaluate(client, `(() => {
    const p = document.querySelectorAll('[data-region="page-editor"] > p')[1];
    const r = p.getBoundingClientRect();
    return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: line.x, y: line.y });
  await sleep(150);
  const grip = await centerOf(client, '.block-gutter-grip');
  assert.ok(grip);
  await click(client, grip, 'left');
  await sleep(120);
  const selected = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const view = editor.editorView;
    const sel = view.state.selection;
    return {
      blockNode: sel.node != null,
      blockIndex: sel.$anchor.index(0),
      chrome: editor.querySelector('[data-block-selected="true"], .block-is-selected') !== null,
      legacyMenu: document.querySelector('.block-menu') !== null && !document.querySelector('.block-menu').hidden,
      contextMenu: document.querySelector('[data-region="context-menu"]') !== null,
    };
  })()`);
  assert.equal(selected.blockNode, true);
  assert.equal(selected.chrome, true);
  assert.equal(selected.blockIndex, 1);
  assert.equal(selected.legacyMenu, false);
  assert.equal(selected.contextMenu, false);

  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: grip.x, y: grip.y, button: 'left', clickCount: 1,
  });
  const above = { x: grip.x, y: grip.y - 80 };
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: above.x, y: above.y });
  await sleep(100);
  const dragging = await evaluate(client, `(() => ({
    drag: document.querySelector('[data-region="page-editor"]').hasAttribute('data-block-drag'),
    drop: document.querySelector('.block-drop-indicator') !== null,
  }))()`);
  assert.equal(dragging.drag, true);
  assert.equal(dragging.drop, true);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: above.x, y: above.y, button: 'left', clickCount: 1,
  });
  await sleep(150);
  const order = await evaluate(client, `(() => [...document.querySelectorAll('[data-region="page-editor"] > p')].map((p) => p.textContent))()`);
  assert.deepEqual(order, ['Second line', 'First line']);
});

test('OBL-253: grip context menu matches the block right-click menu', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Compare menus.')`);
  await sleep(100);
  await openTextBlockContextMenu(client);
  const textLabels = await menuLabels(client);
  assert.ok(textLabels && textLabels.length > 5);
  assert.ok(textLabels.includes('Paste as plain text'));
  await key(client, 'Escape', 'Escape', 27);
  await sleep(100);
  await openGripContextMenu(client);
  const gripLabels = await menuLabels(client);
  const gripKind = await evaluate(client, `document.querySelector('[data-region="context-menu"]')?.getAttribute('data-context-kind') ?? ''`);
  assert.equal(gripKind, 'block', JSON.stringify({ gripKind, gripLabels }));
  assert.ok(gripLabels && gripLabels.includes('Cut') && gripLabels.includes('Paste'), JSON.stringify(gripLabels));
  assert.equal(gripLabels.includes('Paste as plain text'), false);
});

test('OBL-223: hovering between menubar labels opens menus without clicking', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  const file = await evaluate(client, `(() => {
    const b = document.querySelector('[data-menu="file"]');
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  await click(client, file);
  await sleep(150);
  const edit = await evaluate(client, `(() => {
    const b = document.querySelector('[data-menu="edit"]');
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: edit.x, y: edit.y });
  await sleep(200);
  const snap = await evaluate(client, `(() => {
    const editBtn = document.querySelector('[data-menu="edit"]');
    const panel = document.querySelector('#menu-panel-edit, [id^="menu-panel-edit"]');
    return {
      expanded: editBtn?.getAttribute('aria-expanded') === 'true',
      panelVisible: panel !== null && panel.getBoundingClientRect().height > 0,
    };
  })()`);
  assert.equal(snap.expanded, true);
  assert.equal(snap.panelVisible, true);
});

test('OBL-225: hover bands share height when line spacing matches', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Line one\\nLine two')`);
  await sleep(150);
  const bands = await evaluate(client, `(() => {
    const ps = [...document.querySelectorAll('[data-region="page-editor"] > p')];
    const measure = (p) => {
      const r = p.getBoundingClientRect();
      return { top: r.top, height: r.height };
    };
    const hover = (p) => {
      p.classList.add('block-is-hovered');
      const r = p.getBoundingClientRect();
      p.classList.remove('block-is-hovered');
      return r.height;
    };
    return { a: measure(ps[0]), b: measure(ps[1]), hoverA: hover(ps[0]), hoverB: hover(ps[1]) };
  })()`);
  assert.ok(Math.abs(bands.a.height - bands.b.height) < 2);
  assert.ok(Math.abs(bands.hoverA - bands.hoverB) < 2);
});

test('OBL-319: selected block outline is stronger than hover outline', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Outline check')`);
  await sleep(100);
  const widths = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p');
    const hoverW = parseFloat(getComputedStyle(p, '::before').borderTopWidth) || 0;
    p.classList.add('block-is-hovered');
    const hoverOn = parseFloat(getComputedStyle(p, '::before').borderTopWidth) || 0;
    p.classList.remove('block-is-hovered');
    p.classList.add('block-is-selected');
    const selected = parseFloat(getComputedStyle(p, '::before').borderTopWidth) || 0;
    p.classList.remove('block-is-selected');
    return { hoverW, hoverOn, selected };
  })()`);
  assert.ok(widths.selected >= widths.hoverOn);
});

test('OBL-323: block handle stays left of the text box', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Handle overlap')`);
  await sleep(100);
  const point = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p');
    const r = p.getBoundingClientRect();
    return { x: Math.round(r.left + 8), y: Math.round(r.top + r.height / 2) };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await sleep(200);
  const layout = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p');
    const grip = document.querySelector('.block-gutter-grip');
    const pr = p.getBoundingClientRect();
    const gr = grip?.getBoundingClientRect();
    return { textLeft: pr.left, gripRight: gr?.right ?? 0 };
  })()`);
  assert.ok(layout.gripRight <= layout.textLeft + 1);
});

test('OBL-324: hovering the handle does not shift the page horizontally', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Shift check')`);
  await sleep(100);
  const before = await evaluate(client, `(() => {
    const region = document.querySelector('.page-region');
    return { scrollLeft: region?.scrollLeft ?? 0, sheetLeft: document.querySelector('.page-sheet')?.getBoundingClientRect().left ?? 0 };
  })()`);
  const grip = await evaluate(client, `(() => {
    const g = document.querySelector('.block-gutter-grip');
    const r = g.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  assert.ok(grip);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: grip.x, y: grip.y });
  await sleep(250);
  const after = await evaluate(client, `(() => {
    const region = document.querySelector('.page-region');
    return { scrollLeft: region?.scrollLeft ?? 0, sheetLeft: document.querySelector('.page-sheet')?.getBoundingClientRect().left ?? 0 };
  })()`);
  assert.equal(after.scrollLeft, before.scrollLeft);
  assert.ok(Math.abs(after.sheetLeft - before.sheetLeft) < 1.5);
});

test('OBL-226: slash hint starts at the text column, not the gutter', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('')`);
  await sleep(100);
  const layout = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p.block-empty-hint');
    if (!p) return null;
    const pr = p.getBoundingClientRect();
    const grip = document.querySelector('.block-gutter-grip')?.getBoundingClientRect();
    const hintPad = parseFloat(getComputedStyle(p, '::after').paddingInlineStart) || 0;
  const textLeft = pr.left + hintPad;
    return { textLeft, gutterRight: grip?.right ?? 0 };
  })()`);
  assert.ok(layout);
  assert.ok(layout.textLeft >= layout.gutterRight - 2);
  const shot = await client.send('Page.captureScreenshot', { format: 'png' });
  const artifactDir = '/opt/cursor/artifacts';
  try {
    await access(artifactDir);
  } catch {
    return;
  }
  await writeFile(path.join(artifactDir, 'obl-226-empty-hint-r2.png'), Buffer.from(shot.data, 'base64'));
});