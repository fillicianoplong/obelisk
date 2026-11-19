import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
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
  waitFor,
} from '../electron-launch.mjs';

const READ_START = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  const strip = document.querySelector('[data-region="tab-strip"]');
  const start = document.querySelector('[data-page="start"]');
  const list = document.querySelector('[role="tablist"]');
  const tabs = list ? [...list.querySelectorAll('[role="tab"]')] : [];
  const startPage = document.querySelector('.start-page');
  const shell = document.querySelector('.shell');
  const startRect = startPage ? startPage.getBoundingClientRect() : null;
  const shellRect = shell ? shell.getBoundingClientRect() : null;
  const status = document.querySelector('[data-region="status-bar"]');
  const statusRect = status ? status.getBoundingClientRect() : null;
  const startStyle = startPage ? getComputedStyle(startPage) : null;
  return {
    start: start !== null,
    tabCount: tabs.length,
    newTab: Boolean(document.querySelector('[aria-label="New tab"]')),
    stripCount: strip ? strip.getAttribute('data-tab-count') : null,
    startHeight: startRect ? Math.round(startRect.height) : 0,
    contentHeight: shellRect && statusRect
      ? Math.round(statusRect.top - startRect.top)
      : 0,
    gridRow: startStyle ? startStyle.gridRow : '',
    globalToolbar: shell?.getAttribute('data-global-toolbar') ?? '',
    brandVisible: Boolean(document.querySelector('.start-title')),
    ledeVisible: Boolean(document.querySelector('.start-lede')),
    newDocVisible: Boolean(document.querySelector('.start-action-primary')),
  };
})()`;

async function pageTarget(port) {
  const pages = (await debuggerTargets(port)).filter(
    (target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string',
  );
  return pages.length === 1 ? pages[0].webSocketDebuggerUrl : null;
}

async function seedRecents(userDataDir, count) {
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const id = index.toString(16).padStart(32, '0').slice(0, 32);
    entries.push({
      id,
      name: `Recent class document ${index}.obk`,
      path: `/tmp/obelisk-recent-${index}/Recent class document ${index}.obk`,
      openedMs: Date.now() - index * 60_000,
    });
  }
  await writeFile(path.join(userDataDir, 'recents.json'), `${JSON.stringify({ version: 1, entries })}\n`);
}

const MEASURE_START_SCROLL = `(() => {
  const strip = document.querySelector('[data-region="tab-strip"]');
  const start = document.querySelector('.start-page');
  const menu = document.querySelector('[data-region="menu-bar"]');
  if (!(strip instanceof HTMLElement) || !(start instanceof HTMLElement)) {
    return null;
  }
  start.scrollTop = start.scrollHeight;
  const stripRect = strip.getBoundingClientRect();
  const startRect = start.getBoundingClientRect();
  const menuRect = menu instanceof HTMLElement ? menu.getBoundingClientRect() : stripRect;
  const startStyle = getComputedStyle(start);
  const shellStart = document.querySelector('.shell > .start-page');
  const shellStyle = shellStart instanceof HTMLElement ? getComputedStyle(shellStart) : null;
  return {
    itemCount: document.querySelectorAll('.start-recent-item').length,
    startTop: Math.round(startRect.top),
    stripBottom: Math.round(stripRect.bottom),
    menuBottom: Math.round(menuRect.bottom),
    overflowY: startStyle.overflowY,
    shellOverflowY: shellStyle?.overflowY ?? '',
    scrolled: start.scrollTop > 0,
  };
})()`;

test('OBL-255: the start page fills the main window area instead of a tiny scroll box', { timeout: 60_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-start-fill-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    session.child = await launchWithSandboxFallback({
      binary: electronBinary(),
      args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
      startPage: true,
      ready(running) {
        return waitFor(
          running,
          async () => {
            const url = await pageTarget(port);
            if (!url) return null;
            session.client = openCdp(url);
            return evaluate(session.client, READ_START);
          },
          20_000,
        );
      },
    });
    await evaluate(session.client, 'window.resizeTo(1280, 800)');
    const layout = await evaluate(
      session.client,
      `(() => {
        const startPage = document.querySelector('.start-page');
        const shell = document.querySelector('.shell');
        const status = document.querySelector('[data-region="status-bar"]');
        const nested = startPage?.closest('.page-region');
        if (!startPage || !shell || !status) return null;
        const startRect = startPage.getBoundingClientRect();
        const shellRect = shell.getBoundingClientRect();
        const statusRect = status.getBoundingClientRect();
        const region = document.querySelector('.page-region');
        return {
          directChild: startPage.parentElement === shell,
          nestedInPageRegion: nested !== null,
          startHeight: Math.round(startRect.height),
          mainBand: Math.round(statusRect.top - startRect.top),
          shellHeight: Math.round(shellRect.height),
          regionClient: region ? Math.round(region.clientHeight) : 0,
        };
      })()`,
    );
    assert.ok(layout, 'start layout');
    assert.equal(layout.directChild, true);
    assert.equal(layout.nestedInPageRegion, false);
    assert.ok(layout.startHeight > 400, JSON.stringify(layout));
    assert.ok(layout.mainBand > 400, JSON.stringify(layout));
    assert.ok(layout.startHeight >= layout.mainBand - 4, JSON.stringify(layout));
    assert.ok(layout.mainBand / layout.shellHeight > 0.55, JSON.stringify(layout));
  } finally {
    await finish();
  }
});

test('launch with no file shows the start page and an empty tab strip', { timeout: 60_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-start-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    session.child = await launchWithSandboxFallback({
      binary: electronBinary(),
      args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
      startPage: true,
      ready(running) {
        return waitFor(
          running,
          async () => {
            const url = await pageTarget(port);
            if (!url) return null;
            session.client?.close();
            session.client = openCdp(url);
            return evaluate(session.client, READ_START);
          },
          20_000,
        );
      },
    });
    const state = await evaluate(session.client, READ_START);
    assert.equal(state.start, true);
    assert.equal(state.tabCount, 0);
    assert.equal(state.stripCount, '0');
    assert.equal(state.newTab, true);
    assert.equal(state.globalToolbar, 'off');
    assert.ok(state.startHeight > 200, `start page height was ${state.startHeight}px`);
    assert.ok(state.contentHeight > 200, `start content area was ${state.contentHeight}px`);
    assert.equal(state.gridRow, '4', `start page grid row was ${state.gridRow}`);
    assert.equal(state.brandVisible, true);
    assert.equal(state.ledeVisible, true);
    assert.equal(state.newDocVisible, true);

    await evaluate(
      session.client,
      `(() => {
        document.querySelector('.start-action-primary, .page-setup-button-ok').click();
        return document.querySelector('[data-region="page-editor"]') !== null;
      })()`,
    );
    const after = await waitFor(
      session.child,
      async () => {
        const url = await pageTarget(port);
        if (!url) return null;
        session.client = openCdp(url);
        const editor = await evaluate(session.client, `Boolean(document.querySelector('[data-region="page-editor"]'))`);
        const tabs = await evaluate(session.client, `document.querySelectorAll('[role="tab"]').length`);
        return editor && tabs === 1 ? { editor, tabs } : null;
      },
      8_000,
    );
    assert.equal(after.tabs, 1);
  } finally {
    await finish();
  }
});

test('OBL-112: closing the last tab returns to the start page', { timeout: 60_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-start-close-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    session.child = await launchWithSandboxFallback({
      binary: electronBinary(),
      args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
      startPage: true,
      ready(running) {
        return waitFor(
          running,
          async () => {
            const url = await pageTarget(port);
            if (!url) return null;
            session.client = openCdp(url);
            return evaluate(session.client, READ_START);
          },
          20_000,
        );
      },
    });
    await evaluate(
      session.client,
      `document.querySelector('.start-action-primary, .page-setup-button-ok').click();`,
    );
    await waitFor(
      session.child,
      async () => {
        const url = await pageTarget(port);
        if (!url) return null;
        session.client = openCdp(url);
        const tabs = await evaluate(session.client, `document.querySelectorAll('[role="tab"]').length`);
        return tabs === 1 ? true : null;
      },
      8_000,
    );
    await evaluate(
      session.client,
      `(() => {
        const close = document.querySelector('[aria-label="Close tab"]');
        if (close instanceof HTMLElement) close.click();
      })()`,
    );
  const back = await waitFor(
      session.child,
      async () => {
        const state = await evaluate(session.client, READ_START);
        return state?.start === true && state.tabCount === 0 ? state : null;
      },
      8_000,
    );
    assert.equal(back.start, true);
    assert.equal(back.tabCount, 0);
  } finally {
    await finish();
  }
});

test('the start page does not autofocus New document on launch', { timeout: 60_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-start-focus-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    session.child = await launchWithSandboxFallback({
      binary: electronBinary(),
      args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
      startPage: true,
      ready(running) {
        return waitFor(
          running,
          async () => {
            const url = await pageTarget(port);
            if (!url) return null;
            session.client = openCdp(url);
            return evaluate(
              session.client,
              `(() => {
                if (document.documentElement.dataset.shellCommands !== 'ready') return null;
                const button = document.querySelector('.start-action-primary');
                return button !== null;
              })()`,
            );
          },
          20_000,
        );
      },
    });
    const focusState = await evaluate(
      session.client,
      `(() => {
        const button = document.querySelector('.start-action-primary');
        const page = document.querySelector('[data-page="start"]');
        return {
          buttonFocused: button === document.activeElement,
          startFocused: page === document.activeElement,
          bodyFocused: document.body === document.activeElement,
        };
      })()`,
    );
    assert.equal(focusState.buttonFocused, false);
    assert.equal(focusState.startFocused, false);
  } finally {
    await finish();
  }
});

test('OBL-347: a long Recent list scrolls inside the start view without covering tabs', { timeout: 60_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-start-recents-scroll-'));
  await seedRecents(userDataDir, 10);
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    session.child = await launchWithSandboxFallback({
      binary: electronBinary(),
      args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
      startPage: true,
      ready(running) {
        return waitFor(
          running,
          async () => {
            const url = await pageTarget(port);
            if (!url) return null;
            session.client = openCdp(url);
            return evaluate(session.client, READ_START);
          },
          20_000,
        );
      },
    });
    await evaluate(session.client, 'window.resizeTo(1280, 720)');
    await waitFor(
      session.child,
      async () => {
        const count = await evaluate(
          session.client,
          `document.querySelectorAll('.start-recent-item').length`,
        );
        return count >= 10 ? count : null;
      },
      8_000,
    );
    const inflated = await evaluate(session.client, `(() => {
      const list = document.querySelector('.start-recents-list');
      const sample = list?.querySelector('li');
      if (!(list instanceof HTMLElement) || !(sample instanceof HTMLElement)) {
        return false;
      }
      for (let index = 0; index < 5; index += 1) {
        list.append(sample.cloneNode(true));
      }
      return list.querySelectorAll('.start-recent-item').length >= 15;
    })()`);
    assert.equal(inflated, true);
    const layout = await evaluate(session.client, MEASURE_START_SCROLL);
    assert.ok(layout, 'start scroll layout');
    assert.ok(layout.itemCount >= 15, JSON.stringify(layout));
    assert.equal(layout.overflowY, 'auto');
    assert.equal(layout.shellOverflowY, 'auto');
    assert.ok(layout.scrolled, JSON.stringify(layout));
    assert.ok(
      layout.startTop >= layout.stripBottom - 1,
      `start view overlapped tabs: ${JSON.stringify(layout)}`,
    );
    assert.ok(
      layout.startTop >= layout.menuBottom - 1,
      `start view overlapped menu: ${JSON.stringify(layout)}`,
    );
  } finally {
    await finish();
  }
});