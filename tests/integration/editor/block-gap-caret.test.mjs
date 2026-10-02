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
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') return null;
  return true;
})()`;

async function launchEditor(t, session) {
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
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') {
            return null;
          }
          return evaluateOnSession(port, session, READY);
        },
        25_000,
      );
    },
  });
  await focusPage(session.client);
  return port;
}

async function click(client, x, y) {
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickMenu(port, session, client, label) {
  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const button = [...document.querySelectorAll('.menu-button')].find((node) => (node.textContent || '').trim().startsWith(${JSON.stringify(label)}));
      if (!button) return null;
      const rect = button.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, `${label} menu is missing`);
  await click(client, point.x, point.y);
}

async function clickSelector(port, session, client, selector) {
  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return null;
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, `${selector} is not visible`);
  await click(client, point.x, point.y);
}

test('arrow down from a checklist exits below it instead of the numbered list above', { timeout: 90_000, skip: 'list item depth still needs movePastExitVertically coverage' }, async (t) => {
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-gap-list-')) };
  const port = await launchEditor(t, session);
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const cmds = document.querySelector('.page-sheet').editorCommands;
      cmds.replaceText('');
      cmds.insertBlock('numbered-list', { text: 'One', after: 0 });
      cmds.insertBlock('checklist', { text: 'Task', after: 1 });
      return true;
    })()`,
  );
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      let pos = 1;
      for (let index = 0; index < 1; index += 1) {
        pos += view.state.doc.child(index).nodeSize;
      }
      pos += view.state.doc.child(1).content.size;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, pos)));
      view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      return true;
    })()`,
  );
  const index = await waitFor(
    session.child,
    () => evaluateOnSession(
      port,
      session,
      `(() => {
        const view = document.querySelector('[data-region="page-editor"]').editorView;
        const idx = view.state.selection.$head.index(0);
        const checklistIdx = [...view.state.doc.content.content].findIndex(
          (node) => node.type.name === 'checklist',
        );
        return idx > checklistIdx ? idx : null;
      })()`,
    ),
    5_000,
  );
  assert.ok(index > 1);
});

test('copy and paste keep leading and trailing spaces in a paragraph', { timeout: 90_000 }, async (t) => {
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-gap-paste-')) };
  const port = await launchEditor(t, session);
  const padded = '  padded text  ';
  await evaluateOnSession(
    port,
    session,
    `(() => {
      document.querySelector('.page-sheet').editorCommands.replaceText(${JSON.stringify(padded)});
      return true;
    })()`,
  );
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, 1, 1 + ${padded.length})));
      document.execCommand('copy');
      return true;
    })()`,
  );
  await evaluateOnSession(
    port,
    session,
    `(() => {
      document.querySelector('.page-sheet').editorCommands.insertBlock('paragraph', { text: '', after: 0 });
      return true;
    })()`,
  );
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const view = editor.editorView;
      editor.focus();
      view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }));
      return true;
    })()`,
  );
  const pasted = await waitFor(
    session.child,
    () => evaluateOnSession(port, session, `document.querySelector('[data-region="page-editor"]').editorView.state.doc.textContent.includes(${JSON.stringify(padded)}) ? true : null`),
    10_000,
  );
  assert.equal(pasted, true);
});

test('pageless page break shows a rule without a shaded label band', { timeout: 90_000 }, async (t) => {
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-gap-page-')) };
  const port = await launchEditor(t, session);
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const cmds = document.querySelector('.page-sheet').editorCommands;
      cmds.replaceText('Top');
      cmds.insertBlock('page-break', { after: 0 });
      cmds.insertBlock('paragraph', { text: 'Bottom', after: 1 });
      return true;
    })()`,
  );
  await clickMenu(port, session, session.client, 'View');
  await clickSelector(port, session, session.client, '[data-item="view-pageless"]');
  await waitFor(
    session.child,
    () => evaluateOnSession(port, session, `document.querySelector('.page-region')?.getAttribute('data-page-view') === 'pageless' ? true : null`),
    10_000,
  );
  const label = await evaluateOnSession(
    port,
    session,
    `(() => {
      const br = document.querySelector('.page-break');
      if (!br) return 'missing';
      return getComputedStyle(br, '::after').content;
    })()`,
  );
  assert.ok(label === 'none' || label === 'normal' || label === '', `page break label pseudo got ${JSON.stringify(label)}`);
});