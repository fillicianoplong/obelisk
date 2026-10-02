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
  const sel = editor?.editorCommands?.selection?.();
  return sel ? { anchor: sel.anchor, head: sel.head } : null;
})()`;

async function launchEditor(t) {
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-owner-bugs-')) };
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

test('bug 1: clicking a second empty block keeps the caret there', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  await evaluateOnSession(port, session, `(() => {
    const page = document.querySelector('[data-region="page-editor"]');
  const cmds = page?.editorCommands;
  if (!cmds) return false;
  cmds.replaceText('');
  cmds.insertBlock('paragraph');
  cmds.insertBlock('paragraph');
  cmds.setSelection(1, 1);
  return true;
})()`);
  const target = await evaluateOnSession(
    port,
    session,
    `(() => {
      const blocks = [...document.querySelectorAll('[data-region="page-editor"] > *')];
      const second = blocks[1];
      if (!second) return null;
      const rect = second.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(target);
  await clickAt(session.client, target.x, target.y);
  await sleep(120);
  const caret = await evaluateOnSession(port, session, CARET);
  assert.ok(caret && caret.anchor >= 3, 'caret should stay in the second block, not snap back to the first');
});

test('bugs 3–4/8: docked global toolbar shows table tools', { timeout: 120_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  const chrome = await evaluateOnSession(
    port,
    session,
    `(() => ({
      toolbar: document.querySelector('[data-global-toolbar-right]') !== null,
      leftBtns: document.querySelectorAll('[data-global-toolbar-left] .block-toolbar-btn').length,
    }))()`,
  );
  assert.ok(chrome.toolbar);
  assert.ok(chrome.leftBtns >= 8);
});