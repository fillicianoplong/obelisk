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

const COUNT_STATE = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const status = document.querySelector('[data-region="status-bar"]');
  if (!editor || !editor.editorCommands || !status) return null;
  const table = {
    type: 'table',
    id: '00000000-0000-4000-8000-000000000021',
    headerRow: false,
    columnWidths: [2, 2],
    rows: [{
      cells: [
        { kind: 'text', content: [{ type: 'text', text: 'Alpha table cell' }] },
        { kind: 'text', content: [{ type: 'text', text: 'Beta' }] },
      ],
    }],
  };
  editor.editorCommands.pasteBlock(table, 0);
  return true;
})()`;

const READ_COUNTS = `(() => {
  const status = document.querySelector('[data-region="status-bar"]');
  if (!status) return null;
  const item = (name) => (status.querySelector('[data-status-item="' + name + '"]')?.textContent || '').replace(/\\s+/g, ' ').trim();
  return {
    words: item('words'),
    characters: item('characters'),
  };
})()`;

async function launchReady(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-word-count-table-'));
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
  await sleep(150);
  return session;
}

test('word and character counts include text in table cells', { timeout: 45_000 }, async (t) => {
  const session = await launchReady(t);
  assert.ok(await evaluate(session.client, COUNT_STATE));
  // Status counts update on a short debounce after an edit.
  let state = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await sleep(50);
    state = await evaluate(session.client, READ_COUNTS);
    if (state?.words === '4 words') break;
  }
  assert.ok(state);
  assert.equal(state.words, '4 words');
  assert.equal(state.characters, '22 characters');
});