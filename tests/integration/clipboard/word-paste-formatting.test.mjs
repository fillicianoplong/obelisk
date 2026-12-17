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

const MOD_CTRL = 2;

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands && document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const PNG_1X1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function launch(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-word-paste-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  const openPage = async () => {
    const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
    assert.ok(page?.webSocketDebuggerUrl);
    if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
      session.client?.close();
      session.client = openCdp(page.webSocketDebuggerUrl);
    }
    return session.client;
  };
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    ready(running) {
      return waitFor(
        running,
        async () => evaluate(await openPage(), READY),
        25_000,
      );
    },
  });
  return { client: await openPage(), session };
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey });
  await sleep(60);
}

async function readClipboard(client) {
  const deadline = Date.now() + 8_000;
  let phase = '';
  while (Date.now() < deadline && phase !== 'ready' && phase !== 'failed') {
    phase = await evaluate(client, `document.documentElement.dataset.clipboardWrite || ''`);
    if (phase !== 'ready' && phase !== 'failed') {
      await sleep(40);
    }
  }
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const clip = await evaluate(client, `window.obelisk['clipboard:read']()`);
    if (clip?.status === 'ok' && typeof clip.html === 'string' && clip.html.length > 20) {
      return clip;
    }
    await sleep(80);
  }
  return null;
}

test('OBL-304: Copy to clipboard keeps Word formatting for mixed blocks', { timeout: 120_000 }, async (t) => {
  const { client } = await launch(t);
  await evaluate(client, 'window.resizeTo(1280, 800)');
  const setup = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.replaceText('');
    editor.editorCommands.insertBlock('heading', { level: 2, text: 'Section' });
    editor.editorCommands.pasteBlock({
      type: 'paragraph',
      id: '00000000-0000-4000-8000-000000000021',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [{
        type: 'text',
        text: 'Bold link',
        marks: { bold: true, color: '#c62828' },
      }],
    }, 2);
    editor.editorCommands.pasteBlock({
      type: 'list',
      id: '00000000-0000-4000-8000-000000000022',
      style: 'numbered',
      items: [{ level: 0, content: [{ type: 'text', text: 'Step one' }] }],
    }, 3);
    editor.editorCommands.pasteBlock({
      type: 'list',
      id: '00000000-0000-4000-8000-000000000025',
      style: 'checklist',
      items: [
        { level: 0, checked: true, content: [{ type: 'text', text: 'Checklist done' }] },
      ],
    }, 4);
    editor.editorCommands.pasteBlock({
      type: 'code',
      id: '00000000-0000-4000-8000-000000000023',
      language: 'javascript',
      text: 'const ok = true;\\n',
    }, 5);
    editor.editorCommands.pasteBlock({
      type: 'drawing',
      id: '00000000-0000-4000-8000-000000000024',
      width: 48,
      height: 24,
      strokes: [{ points: [{ x: 4, y: 12 }, { x: 44, y: 12 }], width: 3, color: '#112233' }],
    }, 6);
    const blocks = editor.editorCommands.blockSnapshot();
    return { count: blocks.length };
  })()`);
  assert.ok(setup.count >= 6);

  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const last = editor.editorCommands.blockSnapshot().length - 1;
    editor.editorCommands.selectBlockAtIndex(0);
    for (let index = 1; index <= last; index += 1) {
      editor.editorCommands.selectBlock(index, true);
    }
    editor.focus();
    return editor.editorCommands.selectedBlockCount();
  })()`);
  await sleep(80);
  await pressKey(client, 'c', 'KeyC', 67, MOD_CTRL);
  const clip = await readClipboard(client);
  assert.equal(clip?.status, 'ok', JSON.stringify(clip));
  const html = clip.html;
  assert.match(html, /<h2[^>]*font-weight: bold/i);
  assert.match(html, /Section/);
  assert.match(html, /<b>/);
  assert.match(html, /color: #c62828|#C62828/i);
  assert.match(html, /<ol[^>]*>/);
  assert.match(html, /Step one/);
  assert.match(html, /<span style="color: #0000FF; font-family: Consolas/);
  assert.match(html, /const<\/span>/);
  assert.match(html, /<td[^>]*background-color: #F4F6F9/);
  assert.match(html, /<input type="checkbox" checked[^>]*style="/);
  assert.match(html, /font-family: 'Segoe UI Symbol'/);
  assert.match(html, /Checklist done/);
  assert.match(html, /data:image\/svg\+xml/);
});