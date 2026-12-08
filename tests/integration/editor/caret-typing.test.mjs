import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluateOnSession,
  focusPage,
  freePort,
  launchWithSandboxFallback,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') return null;
  return true;
})()`;

const CARET = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  if (!view) return null;
  const sel = view.state.selection;
  const dom = document.getSelection();
  const anchor = dom?.anchorNode ?? null;
  return {
    empty: sel.empty,
    isNode: sel.node != null,
    index: sel.$from.index(0),
    parent: sel.$from.parent.type.name,
    parentText: sel.$from.parent.textContent,
    offset: sel.$from.parentOffset,
    domInEditor: anchor !== null && editor.contains(anchor),
    domCollapsed: dom ? dom.isCollapsed : false,
    active: document.activeElement === editor || editor.contains(document.activeElement),
    types: Array.from({ length: view.state.doc.childCount }, (_, i) => view.state.doc.child(i).type.name),
  };
})()`;

async function launchEditor(t) {
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-caret-')) };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`, '--force-device-scale-factor=1'],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          return evaluateOnSession(port, session, READY);
        },
        25_000,
      );
    },
  });
  await focusPage(session.client);
  return { port, session };
}

async function clickAt(client, x, y) {
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  const shift = (modifiers & 8) !== 0;
  const ctrl = (modifiers & 2) !== 0;
  if (shift) {
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16, modifiers: 8,
    });
  }
  if (ctrl) {
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17, modifiers: 2,
    });
  }
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers,
  });
  if (ctrl) {
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17, modifiers: 0,
    });
  }
  if (shift) {
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16, modifiers: 0,
    });
  }
}

async function typeText(client, text) {
  await client.send('Input.insertText', { text });
}

test('OBL-260: Enter adds a line inside a column, and a click under the column does not select it', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  const inserted = await evaluateOnSession(
    port,
    session,
    `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-columns') || true`,
  );
  assert.equal(inserted, true);
  await sleep(200);

  const fieldPoint = await evaluateOnSession(
    port,
    session,
    `(() => {
      const field = document.querySelector('.column-stack [data-nested-editable]');
      if (!field) return null;
      const rect = field.getBoundingClientRect();
      return { x: Math.round(rect.left + 12), y: Math.round(rect.top + rect.height / 2), w: rect.width, h: rect.height };
    })()`,
  );
  assert.ok(fieldPoint && fieldPoint.w > 2, `column field is missing: ${JSON.stringify(fieldPoint)}`);
  await clickAt(session.client, fieldPoint.x, fieldPoint.y);
  await sleep(80);
  const focused = await evaluateOnSession(
    port,
    session,
    `(() => {
      const field = document.querySelector('.column-stack [data-nested-editable]');
      field?.focus();
      return document.activeElement === field;
    })()`,
  );
  assert.equal(focused, true, 'column field did not take focus');
  await typeText(session.client, 'Left');
  await sleep(80);
  await pressKey(session.client, 'Enter', 'Enter', 13);
  await sleep(120);

  const lines = await evaluateOnSession(
    port,
    session,
    `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const stack = document.querySelector('.column-stack');
      const fields = stack ? [...stack.querySelectorAll('[data-nested-editable]')] : [];
      return {
        count: fields.length,
        texts: fields.map((field) => field.textContent ?? ''),
        active: document.activeElement?.className ?? document.activeElement?.tagName ?? '',
        doc: editor?.editorView?.state.doc.textContent ?? '',
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        field: document.querySelector('.column-stack [data-nested-editable]')?.getBoundingClientRect(),
      };
    })()`,
  );
  assert.equal(lines.count, 2, JSON.stringify({ lines, fieldPoint }));
  assert.deepEqual(lines.texts, ['Left', ''], JSON.stringify(lines));

  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const block = document.querySelector('.columns-block');
      if (!block) return null;
      const rect = block.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.bottom + 14) };
    })()`,
  );
  assert.ok(point, 'column block is missing');
  await clickAt(session.client, point.x, point.y);
  await sleep(200);

  const caret = await evaluateOnSession(port, session, CARET);
  assert.equal(caret.isNode, false, JSON.stringify(caret));
  assert.equal(caret.parent, 'paragraph');
  assert.equal(caret.domCollapsed, true, JSON.stringify(caret));
  const selectedColumn = await evaluateOnSession(
    port,
    session,
    `(() => {
      const block = document.querySelector('.columns-block');
      const sel = document.getSelection();
      if (!block || !sel || sel.isCollapsed || sel.rangeCount === 0) return false;
      return block.contains(sel.anchorNode);
    })()`,
  );
  assert.equal(selectedColumn, false, 'clicking under the column selected its contents');
});

test('OBL-262/OBL-283: Tab into a table cell accepts typing without jumping to the first cell', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  await evaluateOnSession(
    port,
    session,
    `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-table')`,
  );
  await sleep(250);
  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const cell = document.querySelector('.table-cell-input');
      if (!cell) return null;
      const rect = cell.getBoundingClientRect();
      return { x: Math.round(rect.left + 8), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, 'table cell is missing');
  await clickAt(session.client, point.x, point.y);
  await sleep(80);
  const cellFocused = await evaluateOnSession(
    port,
    session,
    `(() => {
      const cell = document.querySelector('.table-cell-input');
      cell?.focus();
      return document.activeElement === cell;
    })()`,
  );
  assert.equal(cellFocused, true, 'table cell did not take focus');
  await typeText(session.client, 'A');
  const typed = await evaluateOnSession(
    port,
    session,
    `(() => {
      function tab(shift) {
        const before = document.activeElement;
        if (!(before instanceof HTMLElement)) return 'no-focus';
        before.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Tab', code: 'Tab', shiftKey: shift, bubbles: true, cancelable: true,
        }));
        return document.activeElement?.className || '';
      }
      function typeIntoActive(text) {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || !active.classList.contains('table-cell-input')) {
          return false;
        }
        active.focus();
        document.execCommand('insertText', false, text);
        return active.textContent;
      }
      const afterTab = tab(false);
      const b = typeIntoActive('B');
      const afterShift = tab(true);
      const c = typeIntoActive('C');
      tab(false);
      return { afterTab, b, afterShift, c };
    })()`,
  );

  const cells = await evaluateOnSession(
    port,
    session,
    `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const view = editor?.editorView;
      const names = [];
      view?.state.doc.forEach((node) => names.push(node.type.name + ':' + (node.attrs.blockType ?? '')));
      return {
        inputs: [...document.querySelectorAll('.table-cell-input')].slice(0, 3).map((cell) => cell.textContent),
        tables: document.querySelectorAll('.table-block').length,
        names,
        active: document.activeElement?.className || document.activeElement?.tagName || '',
      };
    })()`,
  );
  assert.equal(cells.inputs[1], 'B', JSON.stringify({ cells, typed }));
  assert.equal(String(cells.inputs[0]).includes('C'), true, JSON.stringify({ cells, typed }));
});

test('OBL-272: horizontal line and page break leave a caret on the line underneath', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  const editorFocused = await evaluateOnSession(
    port,
    session,
    `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.focus();
      return document.activeElement === editor;
    })()`,
  );
  assert.equal(editorFocused, true);
  await typeText(session.client, 'Above');
  await evaluateOnSession(
    port,
    session,
    `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-horizontal')`,
  );
  await sleep(150);
  await typeText(session.client, 'Under');
  await sleep(100);
  const afterRule = await evaluateOnSession(
    port,
    session,
    `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      const names = [];
      const texts = [];
      view.state.doc.forEach((node) => {
        names.push(node.type.name);
        texts.push(node.textContent);
      });
      return { names, texts };
    })()`,
  );
  assert.deepEqual(afterRule.names, ['paragraph', 'horizontal_rule', 'paragraph'], JSON.stringify(afterRule));
  assert.deepEqual(afterRule.texts, ['Above', '', 'Under'], JSON.stringify(afterRule));

  await evaluateOnSession(
    port,
    session,
    `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      const end = view.state.doc.content.size;
      const caret = Math.max(1, end - 1);
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, caret)));
      view.focus();
      return true;
    })()`,
  );
  await pressKey(session.client, 'Enter', 'Enter', 13, 2);
  await sleep(200);
  await typeText(session.client, 'Next');
  await sleep(100);
  const afterBreak = await evaluateOnSession(port, session, CARET);
  const doc = await evaluateOnSession(
    port,
    session,
    `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      const names = [];
      const texts = [];
      view.state.doc.forEach((node) => {
        names.push(node.type.name);
        texts.push(node.textContent);
      });
      return { names, texts };
    })()`,
  );
  const breakAt = doc.names.indexOf('page_break');
  assert.ok(breakAt >= 0, JSON.stringify(doc));
  assert.equal(doc.texts[0].includes('Next'), false, JSON.stringify(doc));
  assert.equal(doc.texts.slice(breakAt + 1).some((text) => text.includes('Next')), true, JSON.stringify(doc));
  assert.equal(afterBreak.domInEditor, true, JSON.stringify(afterBreak));
  assert.notEqual(afterBreak.parent, 'page_break');
});
