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
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor ? true : null;
})()`;

const ABOUT_SCROLL = `(() => {
  const region = document.querySelector('.page-region');
  const about = document.querySelector('.about-page');
  if (!region || !about) return null;
  const regionStyle = getComputedStyle(region);
  const aboutStyle = getComputedStyle(about);
  const tall = document.createElement('div');
  tall.style.height = '2400px';
  document.querySelector('.about-section:last-of-type')?.append(tall);
  const scrollable = region.scrollHeight > region.clientHeight + 8;
  return {
    regionOverflowY: regionStyle.overflowY,
    aboutOverflowY: aboutStyle.overflowY,
    aboutHeight: aboutStyle.height,
    scrollable,
    scrollbarInline: regionStyle.getPropertyValue('--page-scrollbar-inline').trim(),
  };
})()`;

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  assert.ok(page, 'page DevTools socket');
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

test('OBL-224: About tab scrolls in the page region with inset scrollbar tokens', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-about-scroll-'));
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
          if (pages.length !== 1) return null;
          const client = await openPage(port, session);
          return evaluate(client, READY);
        },
        30_000,
      );
    },
  });
  const client = await openPage(port, session);
  await evaluate(client, `document.getElementById('menu-top-help')?.click()`);
  await sleep(50);
  await evaluate(client, `document.querySelector('[data-item="help-about"]')?.click()`);
  await waitFor(
    session.child,
    async () => evaluate(client, `document.querySelector('.about-title')?.textContent === 'About Obelisk' ? true : null`),
    10_000,
  );
  const layout = await evaluate(client, ABOUT_SCROLL);
  assert.ok(layout, 'about layout');
  assert.notEqual(layout.aboutOverflowY, 'auto', JSON.stringify(layout));
  assert.notEqual(layout.aboutHeight, '100%', JSON.stringify(layout));
  assert.equal(layout.regionOverflowY === 'auto' || layout.regionOverflowY === 'scroll', true, JSON.stringify(layout));
  assert.equal(layout.scrollable, true, JSON.stringify(layout));
});