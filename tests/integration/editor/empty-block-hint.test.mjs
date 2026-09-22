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
  if (!editor || editor.getAttribute('contenteditable') !== 'true') return null;
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const HINT_STATE = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || !editor.editorCommands) return null;
  const table = {
    type: 'table',
    id: '00000000-0000-4000-8000-000000000021',
    headerRow: false,
    columnWidths: [2],
    rows: [{ cells: [{ kind: 'text', content: [{ type: 'text', text: 'Cell text' }] }] }],
  };
  editor.editorCommands.pasteBlock(table, 0);
  editor.editorCommands.focusBlock(0, 0);
  return {
    hint: document.querySelector('.block-empty-hint') !== null,
    blockCount: editor.querySelectorAll(':scope > p, :scope > [data-structured-block]').length,
  };
})()`;

async function launchReady(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-empty-hint-'));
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
          const page = (await debuggerTargets(port)).find(
            (target) => target.type === 'page' && target.webSocketDebuggerUrl,
          );
          if (!page) return null;
          session.client = openCdp(page.webSocketDebuggerUrl);
          const ready = await evaluate(session.client, READY);
          return ready ? true : null;
        },
        25_000,
      );
    },
  });
  await sleep(100);
  return session;
}

test('an empty first paragraph above a table does not show the slash hint', { timeout: 45_000 }, async (t) => {
  const session = await launchReady(t);
  const state = await evaluate(session.client, HINT_STATE);
  assert.ok(state);
  assert.equal(state.hint, false);
});