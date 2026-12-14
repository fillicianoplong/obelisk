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
  focusPage,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

const COLORS = `(() => {
  const active = document.querySelector('.tab[aria-selected="true"]');
  const idle = document.querySelector('.tab:not([aria-selected="true"])');
  const strip = document.querySelector('.tab-strip');
  const region = document.querySelector('.page-region');
  if (!(active instanceof HTMLElement) || !(strip instanceof HTMLElement) || !(region instanceof HTMLElement)) {
    return null;
  }
  const style = getComputedStyle(active);
  return {
    theme: document.documentElement.getAttribute('data-theme'),
    view: region.getAttribute('data-page-view'),
    active: style.backgroundColor,
    image: style.backgroundImage,
    shadow: style.boxShadow,
    borderTop: style.borderTopWidth,
    borderRight: style.borderRightWidth,
    borderBottom: style.borderBottomWidth,
    borderLeft: style.borderLeftWidth,
    idle: idle instanceof HTMLElement ? getComputedStyle(idle).backgroundColor : null,
    strip: getComputedStyle(strip).backgroundColor,
    under: getComputedStyle(region).backgroundColor,
  };
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-dark-tab-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (!page || page.title !== 'Obelisk') return null;
        const client = openCdp(page.webSocketDebuggerUrl);
        const ready = await evaluate(client, READY);
        if (ready !== true) return null;
        session.client = client;
        return true;
      }, 25_000);
    },
  });
  await focusPage(session.client);
  return { client: session.client, finish };
}

async function click(client, x, y) {
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickSelector(client, selector) {
  const point = await evaluate(client, `(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(point, `${selector} is not visible`);
  await click(client, point.x, point.y);
}

async function showView(client, view) {
  const current = await evaluate(client, `document.querySelector('.page-region')?.getAttribute('data-page-view')`);
  if (current === view) return;
  const point = await evaluate(client, `(() => {
    const button = [...document.querySelectorAll('.menu-button')].find((node) => (node.textContent || '').trim().startsWith('View'));
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(point, 'View menu is missing');
  await click(client, point.x, point.y);
  await sleep(50);
  await clickSelector(client, `[data-item="view-${view}"]`);
  await sleep(50);
}

function assertFlat(colors, fill, strip, under) {
  assert.equal(colors.active, fill, JSON.stringify(colors));
  assert.equal(colors.under, under, JSON.stringify(colors));
  assert.equal(colors.strip, strip, JSON.stringify(colors));
  assert.equal(colors.image, 'none', JSON.stringify(colors));
  assert.equal(colors.borderTop, '0px');
  assert.equal(colors.borderRight, '0px');
  assert.equal(colors.borderBottom, '0px');
  assert.equal(colors.borderLeft, '0px');
  assert.ok(
    colors.shadow === 'none' || colors.shadow.startsWith('rgba(0, 0, 0, 0)'),
    colors.shadow,
  );
  assert.notEqual(colors.active, colors.strip);
}

test('the dark active tab is flat and joins the canvas under the strip', { timeout: 90_000 }, async (t) => {
  const launched = await launchEditor(t);
  const { client } = launched;
  await evaluate(client, `document.documentElement.setAttribute('data-theme', 'dark')`);
  await showView(client, 'pages');
  await clickSelector(client, '.tab-new');
  await sleep(200);
  const darkPages = await evaluate(client, COLORS);
  assert.equal(darkPages.theme, 'dark');
  assert.equal(darkPages.view, 'pages');
  assert.equal(darkPages.idle, 'rgb(26, 26, 26)');
  assertFlat(darkPages, 'rgb(16, 16, 16)', 'rgb(26, 26, 26)', 'rgb(16, 16, 16)');

  await showView(client, 'pageless');
  const darkPageless = await evaluate(client, COLORS);
  assert.equal(darkPageless.view, 'pageless');
  assert.equal(darkPageless.idle, 'rgb(26, 26, 26)');
  assertFlat(darkPageless, 'rgb(43, 43, 43)', 'rgb(26, 26, 26)', 'rgb(43, 43, 43)');

  await evaluate(client, `document.documentElement.setAttribute('data-theme', 'light')`);
  await sleep(200);
  await showView(client, 'pages');
  const lightPages = await evaluate(client, COLORS);
  assert.equal(lightPages.theme, 'light');
  assert.equal(lightPages.idle, 'rgb(230, 234, 240)');
  assertFlat(lightPages, 'rgb(217, 219, 224)', 'rgb(230, 234, 240)', 'rgb(217, 219, 224)');
  await launched.finish();
});
