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
  if (!editor || editor.getAttribute('contenteditable') !== 'true' || !editor.editorCommands) {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const TABLE = `{
  type: 'table',
  id: '00000000-0000-4000-8000-0000000000c1',
  headerRow: true,
  columnWidths: [3, 3],
  rows: [
    { cells: [
      { kind: 'text', content: [{ type: 'text', text: 'Alpha' }] },
      { kind: 'text', content: [{ type: 'text', text: 'Beta' }] },
    ] },
    { cells: [
      { kind: 'text', content: [{ type: 'text', text: '1' }] },
      { kind: 'formula', source: '=A2+1' },
    ] },
  ],
}`;

async function launchApp(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-block-clipboard-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  const openPage = async () => {
    const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
    assert.ok(page, 'the page has no DevTools socket');
    if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
      session.client?.close();
      session.client = openCdp(page.webSocketDebuggerUrl);
    }
    return session.client;
  };
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') {
            return null;
          }
          return evaluate(await openPage(), READY);
        },
        20_000,
      );
    },
  });
  const client = await openPage();
  await evaluate(client, 'window.resizeTo(1280, 800)');
  await sleep(100);
  return client;
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  const event = { key, code, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey, modifiers };
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  await sleep(80);
}

function editorScript(body) {
  return `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    if (!editor || !editor.editorCommands) {
      return null;
    }
    ${body}
  })()`;
}

test('AC-15: copy a table to another tab, with rich HTML and plain text on the clipboard', async (t) => {
  const client = await launchApp(t);
  const source = await evaluate(client, editorScript(`
    editor.editorCommands.replaceText('Keep');
    editor.editorCommands.pasteBlock(${TABLE}, 0);
    const blocks = editor.editorCommands.blockSnapshot();
    const tableIndex = blocks.findIndex((block) => block.type === 'table');
    editor.editorCommands.selectBlockAtIndex(tableIndex);
    editor.focus();
    const table = blocks[tableIndex];
    return { tableIndex, id: table?.id ?? null, selected: editor.editorCommands.selectedBlockCount() };
  `));
  assert.equal(source.tableIndex >= 0, true);
  assert.ok(source.id);
  await sleep(80);
  const held = await evaluate(client, editorScript(`return editor.editorCommands.selectedBlockCount();`));
  assert.equal(held > 0, true, 'the block selection did not last until Ctrl+C');

  await pressKey(client, 'c', 'KeyC', 67, MOD_CTRL);

  let clipboard = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    clipboard = await evaluate(client, `window.obelisk['clipboard:read']()`);
    if (clipboard && clipboard.status === 'ok' && typeof clipboard.text === 'string' && clipboard.text.includes('Alpha')) {
      break;
    }
    await sleep(100);
  }
  assert.equal(clipboard?.status, 'ok');
  assert.equal(clipboard.text.includes('Alpha'), true, JSON.stringify(clipboard));
  assert.equal(clipboard.text.includes('Beta'), true);
  assert.equal(clipboard.text.includes('\t'), true);
  assert.equal(clipboard.text.includes('<'), false);
  assert.match(clipboard.html, /<table[\s>]/);
  assert.match(clipboard.html, /<th[\s>]/);
  assert.match(clipboard.html, /Alpha/);
  assert.equal(clipboard.html.includes('<script'), false);

  const stillThere = await evaluate(client, editorScript(`
    return editor.editorCommands.blockSnapshot().some((block) => block.id === ${JSON.stringify(source.id)});
  `));
  assert.equal(stillThere, true);

  await pressKey(client, 'n', 'KeyN', 78, MOD_CTRL);
  let tabs = 1;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    tabs = await evaluate(client, `document.querySelectorAll('[role="tab"]').length`);
    const ready = await evaluate(client, READY);
    if (tabs >= 2 && ready === true) {
      break;
    }
    await sleep(100);
  }
  assert.equal(tabs >= 2, true);

  const fresh = await evaluate(client, editorScript(`
    editor.focus();
    return editor.editorCommands.blockSnapshot().some((block) => block.type === 'table');
  `));
  assert.equal(fresh, false);

  await pressKey(client, 'v', 'KeyV', 86, MOD_CTRL);
  let pasted = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    pasted = await evaluate(client, editorScript(`
      const blocks = editor.editorCommands.blockSnapshot();
      const table = blocks.find((block) => block.type === 'table');
      const cell = editor.querySelector('.table-cell-input');
      if (!table) {
        return null;
      }
      return { id: table.id, cell: cell ? cell.textContent : '' };
    `));
    if (pasted && pasted.cell && pasted.cell.includes('Alpha')) {
      break;
    }
    await sleep(100);
  }
  assert.ok(pasted, 'the table did not arrive in the other tab');
  assert.equal(pasted.cell.includes('Alpha'), true);
  assert.notEqual(pasted.id, source.id);
});
