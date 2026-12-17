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
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || !editor.editorCommands) {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

async function launch(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-separate-blocks-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ...process.env },
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') {
            return null;
          }
          session.client = openCdp(pages[0].webSocketDebuggerUrl);
          await focusPage(session.client);
          return evaluate(session.client, READY);
        },
        25_000,
      );
    },
  });
  return session;
}

test('Insert menu adds separate drawing, diagram, and signature blocks', { timeout: 120_000 }, async (t) => {
  const { client } = await launch(t);
  for (const [command, selector, blockType] of [
    ['insert-drawing', '.drawing-block', 'drawing'],
    ['insert-diagram', '.diagram-block', 'diagram'],
    ['insert-signature', '.signature-block', 'signature'],
  ]) {
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.focus();
      editor.editorCommands.replaceText('');
      editor.editorCommands.runMenuCommand('${command}');
    })()`);
    await sleep(800);
    const found = await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const snap = editor.editorCommands.blockSnapshot();
      const last = snap[snap.length - 1];
      return { dom: !!document.querySelector('${selector}'), type: last?.type ?? null };
    })()`);
    assert.equal(found.type, blockType, command);
    assert.ok(found.dom, `${selector} visible for ${command}`);
  }
});