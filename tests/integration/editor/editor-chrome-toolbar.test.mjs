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
  return editor?.editorCommands ? true : null;
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-chrome-toolbar-'));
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

function toolbarLabel(client) {
  return evaluate(client, `(() => {
    const row = document.querySelector('[data-global-toolbar-row]');
    const bubble = row?.querySelector('.bubble.bubble--shown');
    return bubble ? bubble.getAttribute('aria-label') : null;
  })()`);
}

test('OBL-379: body caret keeps document formatting toolbar without a flash on gray right-click', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('Toolbar steady');
  })()`);
  await sleep(200);
  const before = await toolbarLabel(client);
  assert.equal(before, 'Document formatting');

  await evaluate(client, `(() => {
    const region = document.querySelector('.page-region');
    const sheet = document.querySelector('.page-sheet');
    const regionRect = region.getBoundingClientRect();
    const sheetRect = sheet.getBoundingClientRect();
    const x = Math.round(regionRect.left + 6);
    const y = Math.round(Math.min(sheetRect.top + 36, regionRect.bottom - 8));
    sheet.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
  })()`);
  await sleep(120);
  const after = await toolbarLabel(client);
  assert.equal(after, before, `toolbar changed after context menu: ${JSON.stringify({ before, after })}`);
});

test('OBL-379: switching to a code block updates the docked toolbar label', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.runMenuCommand('insert-code');
  })()`);
  await sleep(350);
  const label = await toolbarLabel(client);
  assert.equal(label, 'Code');
});