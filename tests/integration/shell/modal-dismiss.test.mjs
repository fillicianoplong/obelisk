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
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const menu = document.querySelector('[role="menubar"]');
  if (!editor || !menu || editor.getAttribute('contenteditable') !== 'true') {
    return null;
  }
  if (document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  return true;
})()`;

const MODAL_STATE = `(() => {
  const backdrop = [...document.querySelectorAll('[data-dir-modal]')].at(-1) ?? null;
  const panel = backdrop?.querySelector('.dir-dialog') ?? null;
  const active = document.activeElement;
  return {
    open: backdrop !== null,
    activeInPanel: Boolean(panel && active instanceof Node && panel.contains(active)),
    export: Boolean(document.querySelector('[data-export-dialog]')),
    pageSetup: Boolean(document.querySelector('[data-page-setup]')),
  };
})()`;

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  assert.ok(page, 'the page has no DevTools socket');
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  const event = {
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers,
  };
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
}

async function click(client, x, y) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
}


async function openExport(port, session, child) {
  await focusPage(session.client);
  await pressKey(session.client, 'F10', 'F10', 121);
  await pressKey(session.client, 'f', 'KeyF', 70);
  await pressKey(session.client, 'e', 'KeyE', 69);
  const state = await waitFor(
    child,
    async () => {
      const next = await evaluateOnSession(port, session, MODAL_STATE);
      return next.export ? next : null;
    },
    10_000,
  );
  assert.equal(state.export, true, 'Export dialog opens');
  return state;
}

test('OBL-236: Export dialog Escape and backdrop does not dismiss after focus leaves the modal', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-modal-dismiss-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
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
          const ready = await evaluateOnSession(port, session, READY);
          return ready ? true : null;
        },
        20_000,
      );
    },
  });
  const client = await openPage(port, session);
  await focusPage(client);

  await openExport(port, session, session.child);
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const panel = document.querySelector('[data-export-dialog]')?.closest('.dir-dialog');
      const active = document.activeElement;
      if (active instanceof HTMLElement && panel?.contains(active)) {
        active.blur();
      }
      document.body.tabIndex = -1;
      document.body.focus();
      return !panel?.contains(document.activeElement);
    })()`,
  );
  await sleep(80);
  let state = await evaluateOnSession(port, session, MODAL_STATE);
  assert.equal(state.open, true, 'modal stays open after blur');
  assert.equal(state.activeInPanel, false, 'focus is outside the panel');
  await pressKey(client, 'Escape', 'Escape', 27);
  state = await waitFor(
    session.child,
    async () => {
      const next = await evaluateOnSession(port, session, MODAL_STATE);
      return next.open ? null : next;
    },
    10_000,
  );
  assert.equal(state.open, false, 'Escape closes without clicking back into the dialog');

  await openExport(port, session, session.child);
  const backdropPoint = await evaluateOnSession(
    port,
    session,
    `(() => {
      const backdrop = [...document.querySelectorAll('[data-dir-modal]')].at(-1);
      const dialog = backdrop?.querySelector('.dir-dialog');
      if (!backdrop || !dialog) return null;
      const back = backdrop.getBoundingClientRect();
      const panel = dialog.getBoundingClientRect();
      return { x: Math.round(back.left + 16), y: Math.round((back.top + panel.top) / 2) };
    })()`,
  );
  assert.ok(backdropPoint, 'backdrop point is available');
  await click(client, backdropPoint.x, backdropPoint.y);
  await sleep(60);
  state = await evaluateOnSession(port, session, MODAL_STATE);
  assert.equal(state.open, true, 'backdrop click does not cancel the dialog');

  await openExport(port, session, session.child);
  await evaluateOnSession(port, session, `window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus'));`);
  await sleep(80);
  state = await evaluateOnSession(port, session, MODAL_STATE);
  assert.equal(state.open, true, 'modal stays open after window focus');
  assert.equal(state.activeInPanel, true, 'window focus returns to the dialog');
  await pressKey(client, 'Escape', 'Escape', 27);
  state = await waitFor(
    session.child,
    async () => {
      const next = await evaluateOnSession(port, session, MODAL_STATE);
      return next.open ? null : next;
    },
    10_000,
  );
  assert.equal(state.open, false, 'Escape works after window focus returns');
});