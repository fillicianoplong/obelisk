import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { emptyManifest, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluate,
  evaluateOnSession,
  focusPage,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || document.documentElement.dataset.shellCommands !== 'ready') return null;
  return true;
})()`;

const NOTICE = `(() => {
  const notice = document.querySelector('[data-open-notice] .open-notice-text');
  return notice ? notice.textContent.trim() : null;
})()`;

async function writeObk(filePath) {
  const encoded = await encodeObk(
    minimalDocument([paragraph(3, [textRun('Saved once')])]),
    emptyManifest('0.1.91.0'),
  );
  assert.equal(encoded.ok, true);
  await writeFile(filePath, encoded.bytes);
}

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  assert.ok(page, 'page DevTools socket');
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function pressSave(client) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 's',
    code: 'KeyS',
    modifiers: 2,
    windowsVirtualKeyCode: 83,
    nativeVirtualKeyCode: 83,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 's',
    code: 'KeyS',
    modifiers: 2,
    windowsVirtualKeyCode: 83,
    nativeVirtualKeyCode: 83,
  });
}

test('OBL-239: Save shows why the document is invalid', { timeout: 120_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-save-invalid-'));
  const file = path.join(userDataDir, 'Valid.obk');
  await writeObk(file);
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, file],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          const client = await openPage(port, session);
          return evaluate(client, READY);
        },
        60_000,
      );
    },
  });
  const client = await openPage(port, session);
  await focusPage(client);
  const pasted = await evaluateOnSession(
    port,
    session,
    `(() => {
      const editor = document.querySelector('.page-sheet');
      if (!editor?.editorCommands?.pasteBlock) return false;
      editor.editorCommands.pasteBlock({
        type: 'drawing',
        id: '00000000-0000-4000-8000-000000000099',
        width: 48,
        height: 24,
        strokes: [{ points: [{ x: 200, y: 12 }], width: 4, color: '#112233' }],
      }, 1);
      return document.querySelectorAll('.drawing-block').length === 1;
    })()`,
  );
  assert.equal(pasted, true, 'invalid drawing block was inserted');
  await pressSave(client);
  const message = await waitFor(
    session.child,
    async () => {
      const text = await evaluateOnSession(port, session, NOTICE);
      return text && /could not be saved/i.test(text) && /drawing pad/i.test(text) ? text : null;
    },
    20_000,
  );
  assert.match(message, /could not be saved/i);
  assert.match(message, /outside the drawing pad/i);
});