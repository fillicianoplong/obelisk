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

const PANEL_RECT = `(() => {
  const panel = document.querySelector('[data-export-dialog]')?.closest('.dir-dialog')
    ?? document.querySelector('.dir-dialog');
  if (!panel) return null;
  const r = panel.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
})()`;

const TITLE_POINT = `(() => {
  const header = document.querySelector('[data-export-dialog]')?.closest('.dir-dialog')?.querySelector('.dir-header')
    ?? document.querySelector('.dir-dialog .dir-header');
  if (!header) return null;
  const r = header.getBoundingClientRect();
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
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

async function pressKey(client, key, code, virtualKey) {
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKey });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKey });
}

async function drag(client, from, to) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: from.x, y: from.y, button: 'none',
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: from.x, y: from.y, button: 'left', clickCount: 1,
  });
  const steps = 10;
  for (let step = 1; step <= steps; step += 1) {
    const x = from.x + ((to.x - from.x) * step) / steps;
    const y = from.y + ((to.y - from.y) * step) / steps;
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x, y, button: 'left',
    });
    await sleep(10);
  }
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: to.x, y: to.y, button: 'left', clickCount: 1,
  });
}

async function openExport(client) {
  await pressKey(client, 'F10', 'F10', 121);
  await sleep(40);
  await pressKey(client, 'f', 'KeyF', 70);
  await sleep(40);
  await pressKey(client, 'e', 'KeyE', 69);
  await sleep(120);
  const open = await evaluate(client, `Boolean(document.querySelector('[data-export-dialog]'))`);
  assert.equal(open, true, 'Export dialog opens');
}

test('dialog drag moves the panel and clamps at window edges', { timeout: 120_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-dialog-drag-'));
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
          const client = await openPage(port, session);
          return evaluate(client, READY);
        },
        20_000,
      );
    },
  });
  const client = await openPage(port, session);
  await openExport(client);
  const before = await evaluate(client, PANEL_RECT);
  const title = await evaluate(client, TITLE_POINT);
  assert.ok(before && title, 'panel and title bar are measurable');
  await drag(client, title, { x: title.x + 80, y: title.y + 60 });
  await sleep(100);
  const after = await evaluate(client, PANEL_RECT);
  assert.ok(after, 'panel remains after drag');
  const moved = Math.abs(after.x - before.x) > 8 || Math.abs(after.y - before.y) > 8;
  assert.ok(moved, 'title-bar drag moves the dialog');

  const farLeft = { x: 4, y: title.y };
  await drag(client, title, farLeft);
  await sleep(100);
  const clamped = await evaluate(client, PANEL_RECT);
  assert.ok(clamped, 'panel after clamp drag');
  assert.ok(clamped.x > -clamped.width + 40, 'dialog is clamped so the title bar stays reachable off the left edge');
});