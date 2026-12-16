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
  if (document.querySelector('[data-page="start"]') && !document.querySelector('[data-region="page-editor"]')) {
    document.querySelector('.start-action-primary')?.click();
  }
  const editor = document.querySelector('[data-region="page-editor"]');
  const region = document.querySelector('.page-region');
  return editor?.editorCommands && region ? true : null;
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-outside-menu-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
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
  return session.client;
}

test('right-click beside the page opens the menu and leaves the toolbar in place', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('Beside the page');
  })()`);
  await sleep(200);

  const before = await evaluate(client, `(() => {
    const region = document.querySelector('.page-region');
    const sheet = document.querySelector('.page-sheet');
    const row = document.querySelector('[data-global-toolbar-row]');
    const regionRect = region.getBoundingClientRect();
    const sheetRect = sheet.getBoundingClientRect();
    const x = Math.round(regionRect.left + 6);
    const y = Math.round(Math.min(sheetRect.top + 36, regionRect.bottom - 8));
    const hit = document.elementFromPoint(x, y);
    const bubble = row?.querySelector('.bubble.bubble--shown');
    bubble?.setAttribute('data-toolbar-stamp', 'outside-page');
    window.__toolbarMutationLog = [];
    const observer = new MutationObserver((records) => {
      window.__toolbarMutations = (window.__toolbarMutations ?? 0) + records.length;
      for (const record of records) {
        const el = record.target;
        const label = el.getAttribute?.('aria-label') || el.className || el.nodeName;
        window.__toolbarMutationLog.push({
          type: record.type,
          label: String(label).slice(0, 80),
          attr: record.attributeName ?? null,
          added: record.addedNodes.length,
          removed: record.removedNodes.length,
        });
      }
    });
    window.__toolbarMutations = 0;
    window.__toolbarObserver = observer;
    if (row) observer.observe(row, { childList: true, subtree: true, attributes: true, characterData: true });
    const selection = editorSelection();
    return {
      x,
      y,
      hit: hit ? hit.className + ' ' + hit.tagName : null,
      outsideSheet: hit !== null && !sheet.contains(hit),
      insideRegion: region.contains(hit),
      label: bubble?.getAttribute('aria-label') ?? null,
      selection,
    };
    function editorSelection() {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      return { anchor: view.state.selection.anchor, head: view.state.selection.head };
    }
  })()`);
  assert.ok(before.outsideSheet, `point is on the page: ${JSON.stringify(before)}`);
  assert.equal(before.insideRegion, true, JSON.stringify(before));

  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: before.x,
    y: before.y,
    button: 'right',
    buttons: 2,
    clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: before.x,
    y: before.y,
    button: 'right',
    buttons: 0,
    clickCount: 1,
  });
  await sleep(400);

  const after = await evaluate(client, `(() => {
    const menu = document.querySelector('[data-region="context-menu"]');
    const panel = menu?.querySelector('.menu-panel--root');
    const menuRect = panel?.getBoundingClientRect() ?? null;
    const row = document.querySelector('[data-global-toolbar-row]');
    const bubble = row?.querySelector('.bubble.bubble--shown');
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    window.__toolbarObserver?.disconnect();
    return {
      open: menu !== null,
      kind: menu?.getAttribute('data-context-kind') ?? null,
      menuLeft: menuRect ? Math.round(menuRect.left) : null,
      menuTop: menuRect ? Math.round(menuRect.top) : null,
      label: bubble?.getAttribute('aria-label') ?? null,
      stamp: bubble?.getAttribute('data-toolbar-stamp') ?? null,
      mutations: window.__toolbarMutations ?? 0,
      mutationLog: window.__toolbarMutationLog ?? [],
      anchor: view.state.selection.anchor,
      head: view.state.selection.head,
    };
  })()`);

  assert.equal(after.open, true, `menu did not open: ${JSON.stringify({ before, after })}`);
  assert.ok(
    after.menuLeft !== null && Math.abs(after.menuLeft - before.x) < 24 && Math.abs(after.menuTop - before.y) < 24,
    `menu is not beside the pointer: ${JSON.stringify({ before, after })}`,
  );
  assert.equal(after.label, before.label, `toolbar mode changed: ${JSON.stringify({ before, after })}`);
  assert.equal(after.stamp, 'outside-page', `toolbar node was replaced: ${JSON.stringify({ before, after })}`);
  assert.equal(after.mutations, 0, `toolbar DOM changed: ${JSON.stringify({ before, after })}`);
  assert.equal(after.anchor, before.selection.anchor, JSON.stringify({ before, after }));
  assert.equal(after.head, before.selection.head, JSON.stringify({ before, after }));
});
