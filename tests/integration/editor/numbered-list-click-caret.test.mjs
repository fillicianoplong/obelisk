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

const SETUP = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const cmds = editor?.editorCommands;
  const view = editor?.editorView;
  if (!cmds || !view) return false;
  cmds.replaceText('numbered list');
  cmds.pasteBlock({
    type: 'list',
    id: '00000000-0000-4000-8000-000000000021',
    style: 'numbered',
    items: [
      { level: 0, content: [{ type: 'text', text: 'item 1' }] },
      { level: 0, content: [{ type: 'text', text: 'item 2' }] },
    ],
  }, 0);
  const list = view.state.doc.child(1);
  if (list.type.name !== 'ordered_list' || list.childCount < 2) return false;
  cmds.setSelection(1, 1);
  return true;
})()`;

const CARET_IN_LIST_ITEM = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  if (!view) return null;
  const sel = editor.editorCommands.selection();
  const $pos = view.state.doc.resolve(Math.max(1, Math.min(sel.head, view.state.doc.content.size - 1)));
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const name = $pos.node(depth).type.name;
    if (name === 'list_item') {
      return { itemText: $pos.parent.textContent };
    }
  }
  const blockIndex = $pos.index(0);
  return { itemText: view.state.doc.child(blockIndex).textContent };
})()`;

async function launchEditor(t) {
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-numlist-click-')) };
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

test('owner #10: clicking beside the second numbered list item keeps the caret there', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  const setupOk = await evaluateOnSession(port, session, SETUP);
  assert.equal(setupOk, true, 'numbered list fixture failed');

  const before = await evaluateOnSession(port, session, CARET_IN_LIST_ITEM);
  assert.ok(before && before.itemText.includes('numbered list'), JSON.stringify(before));

  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const items = document.querySelectorAll('ol[data-list-style="numbered"] > li[data-list-item]');
      const second = items[1];
      if (!second) return null;
      const rect = second.getBoundingClientRect();
      return {
        x: Math.round(rect.left + rect.width * 0.35),
        y: Math.round(rect.top + rect.height / 2),
      };
    })()`,
  );
  assert.ok(point, 'second numbered list item is missing');

  await clickAt(session.client, point.x, point.y);
  await sleep(250);

  const after = await evaluateOnSession(port, session, CARET_IN_LIST_ITEM);
  assert.ok(after, 'caret context missing after click');
  assert.equal(after.itemText, 'item 2', JSON.stringify({ before, after }));
});

test('owner #10: clicking the number beside item 2 does not snap back to the line above', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  const setupOk = await evaluateOnSession(port, session, SETUP);
  assert.equal(setupOk, true, 'numbered list fixture failed');

  const before = await evaluateOnSession(port, session, CARET_IN_LIST_ITEM);
  assert.ok(before && before.itemText.includes('numbered list'), JSON.stringify(before));

  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const items = document.querySelectorAll('ol[data-list-style="numbered"] > li[data-list-item]');
      const second = items[1];
      const list = second?.closest('ol');
      if (!second || !list) return null;
      const itemRect = second.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      const gutter = itemRect.left - listRect.left;
      return {
        x: Math.round(listRect.left + Math.max(4, gutter * 0.45)),
        y: Math.round(itemRect.top + itemRect.height / 2),
        gutter,
      };
    })()`,
  );
  assert.ok(point && point.gutter > 4, `numbered marker gutter is missing: ${JSON.stringify(point)}`);

  await clickAt(session.client, point.x, point.y);
  await sleep(250);

  const after = await evaluateOnSession(port, session, CARET_IN_LIST_ITEM);
  assert.ok(after, 'caret context missing after click');
  assert.equal(after.itemText, 'item 2', JSON.stringify({ before, after, point }));
});