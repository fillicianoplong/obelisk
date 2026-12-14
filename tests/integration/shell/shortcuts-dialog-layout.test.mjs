import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  closeElectron,
  debuggerTargets,
  electronBinary,
  evaluate,
  freePort,
  killElectronTree,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const VIEWPORT_WIDTH = 1280;
const VIEWPORT_HEIGHT = 800;
const MIN_MARGIN_PX = 48;
const MAX_HEIGHT_VH = 0.8;

const READY = `(() => document.documentElement.dataset.shellCommands === 'ready' ? true : null)()`;

const LAYOUT = `(() => {
  const dialog = document.querySelector('[data-shortcuts-dialog]');
  if (!dialog) return null;
  const rect = dialog.getBoundingClientRect();
  const style = getComputedStyle(dialog);
  const vh = window.innerHeight;
  return {
    top: rect.top,
    bottom: rect.bottom,
    height: rect.height,
    maxHeight: style.maxHeight,
    marginTop: rect.top,
    marginBottom: vh - rect.bottom,
    viewportHeight: vh,
  };
})()`;

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  if (!page) {
    return null;
  }
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  await session.client.send('Page.enable');
  await session.client.send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT_WIDTH,
    height: VIEWPORT_HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  });
  return session.client;
}

async function openShortcuts(client) {
  await evaluate(client, `document.querySelector('[data-menu="help"]').click()`);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const opened = await evaluate(
      client,
      `(() => {
        const item = document.querySelector('[data-item="help-shortcuts"]');
        if (!item) return false;
        item.click();
        return true;
      })()`,
    );
    if (opened) break;
    await sleep(50);
  }
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await evaluate(client, `!!document.querySelector('[data-shortcuts-dialog]')`)) {
      return true;
    }
    await sleep(50);
  }
  return false;
}

test('shortcuts dialog height is capped and clears the window edges at 1280x800', { timeout: 90_000 }, async (t) => {
  const port = await freePort();
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-shortcuts-layout-'));
  const session = { client: null, child: null };
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: [
      '.',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      `--window-size=${VIEWPORT_WIDTH},${VIEWPORT_HEIGHT}`,
    ],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const client = await openPage(port, session);
          if (!client) {
            return null;
          }
          return evaluate(client, READY);
        },
        20_000,
      );
    },
  });
  const finish = async () => {
    session.client?.close?.();
    killElectronTree(session.child);
    await closeElectron(session.child, userDataDir);
  };
  t.after(finish);
  const client = await openPage(port, session);
  assert.ok(await openShortcuts(client), 'shortcuts dialog did not open');
  await sleep(200);
  const layout = await evaluate(client, LAYOUT);
  assert.ok(layout, 'dialog layout missing');
  assert.ok(layout.marginTop >= MIN_MARGIN_PX - 1, `top margin ${layout.marginTop}px`);
  assert.ok(layout.marginBottom >= MIN_MARGIN_PX - 1, `bottom margin ${layout.marginBottom}px`);
  assert.ok(
    layout.height <= layout.viewportHeight * MAX_HEIGHT_VH + 2,
    `height ${layout.height} exceeds 80vh`,
  );
  assert.match(layout.maxHeight, /80vh|640|min\(/);
});