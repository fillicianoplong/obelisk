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
  const sheet = document.querySelector('.page-sheet');
  const band = document.querySelector('[data-page-part="header"]');
  if (!sheet || !sheet.editorCommands || !band) return null;
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  return true;
})()`;

const SNAPSHOT = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  const blocks = [];
  if (view) {
    view.state.doc.forEach((node) => {
      blocks.push({ type: node.type.name, text: node.textContent });
    });
  }
  const active = document.activeElement;
  const header = document.querySelector('[data-header-editor="true"]');
  const band = document.querySelector('[data-page-band-page="1"][data-page-part="header"]');
  return {
    blocks,
    activeTag: active ? active.tagName : '',
    activeInHeader: header !== null && active instanceof HTMLElement && header.contains(active),
    activeInPage: editor !== null && active instanceof HTMLElement && editor.contains(active),
    editing: band?.getAttribute('data-editing') === 'true',
    headerPresent: header !== null,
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

async function launchApp(session, port) {
  const binary = electronBinary();
  session.child = await launchWithSandboxFallback({
    binary,
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`, '--force-device-scale-factor=1'],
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
  return openPage(port, session);
}

async function click(client, x, y, clickCount = 1) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount,
  });
}

async function clickSelector(client, selector) {
  const point = await evaluate(
    client,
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

async function doubleClickSelector(client, selector) {
  const point = await evaluate(
    client,
    `(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return null;
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, `${selector} is not visible`);
  await click(client, point.x, point.y, 1);
  await click(client, point.x, point.y, 2);
}

async function clickMenu(client, label) {
  const point = await evaluate(
    client,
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

async function openHeaderFromMenu(client, session, menuLabel, itemSelector) {
  await clickMenu(client, menuLabel);
  await sleep(40);
  await clickSelector(client, itemSelector);
  return waitFor(
    session.child,
    async () => {
      const snap = await evaluate(client, SNAPSHOT);
      return snap.headerPresent && snap.editing ? snap : null;
    },
    5_000,
  );
}

function assertHeaderFocused(snap, label) {
  assert.equal(snap.editing, true, `${label} band ${JSON.stringify(snap)}`);
  assert.equal(snap.headerPresent, true, `${label} editor ${JSON.stringify(snap)}`);
  assert.equal(snap.activeInHeader, true, `${label} focus ${JSON.stringify(snap)}`);
  assert.equal(snap.activeTag, 'DIV', `${label} active ${JSON.stringify(snap)}`);
  assert.notEqual(snap.activeTag, 'BODY', `${label} focus stayed on the page body`);
}

test('Insert and View header commands and a double-click focus the page header', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-header-focus-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const port = await freePort();
    const client = await launchApp(session, port);
    await evaluate(
      client,
      `(() => {
        document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('First paragraph');
        return true;
      })()`,
    );
    const before = await evaluate(client, SNAPSHOT);
    assert.equal(before.blocks.length, 1, JSON.stringify(before));

    const fromInsert = await openHeaderFromMenu(client, session, 'Insert', '[data-item="insert-header-footer"]');
    await sleep(80);
    const insertFocus = await evaluate(client, SNAPSHOT);
    assert.deepEqual(insertFocus.blocks, before.blocks, `insert added a block ${JSON.stringify(insertFocus)}`);
    assertHeaderFocused(insertFocus, 'insert');
    assert.equal(fromInsert.headerPresent, true);
    await client.send('Input.insertText', { text: 'Campus' });
    await sleep(60);
    const typed = await evaluate(
      client,
      `(() => {
        const header = document.querySelector('[data-header-editor="true"]')?.textContent || '';
        const body = document.querySelector('[data-region="page-editor"]')?.textContent || '';
        return { header, body };
      })()`,
    );
    assert.match(typed.header, /Campus/, `typed into the header ${JSON.stringify(typed)}`);
    assert.equal(typed.body.includes('Campus'), false, `typed into the body ${JSON.stringify(typed)}`);

    await clickSelector(client, '[data-insert-close]');
    await waitFor(
      session.child,
      async () => {
        const snap = await evaluate(client, SNAPSHOT);
        return snap.headerPresent ? null : snap;
      },
      5_000,
    );

    const fromView = await openHeaderFromMenu(client, session, 'View', '[data-item="view-header-footer"]');
    await sleep(80);
    const viewFocus = await evaluate(client, SNAPSHOT);
    assert.deepEqual(viewFocus.blocks, before.blocks, `view added a block ${JSON.stringify(viewFocus)}`);
    assertHeaderFocused(viewFocus, 'view');
    assert.equal(fromView.headerPresent, true);

    await clickSelector(client, '[data-insert-close]');
    await waitFor(
      session.child,
      async () => {
        const snap = await evaluate(client, SNAPSHOT);
        return snap.headerPresent ? null : true;
      },
      5_000,
    );
    await clickSelector(client, '[data-region="page-editor"] p');
    await sleep(40);
    const body = await evaluate(client, SNAPSHOT);
    assert.equal(body.activeInPage, true, JSON.stringify(body));

    await doubleClickSelector(client, '[data-page-band-page="1"][data-page-part="header"] .page-band-hit');
    const doubled = await waitFor(
      session.child,
      async () => {
        const snap = await evaluate(client, SNAPSHOT);
        return snap.headerPresent && snap.activeInHeader ? snap : null;
      },
      5_000,
    );
    assert.deepEqual(doubled.blocks, before.blocks, JSON.stringify(doubled));
    assertHeaderFocused(doubled, 'double-click');
  } finally {
    await finish();
  }
});
