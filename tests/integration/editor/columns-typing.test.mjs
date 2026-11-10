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
  if (!editor || !editor.editorCommands || editor.getAttribute('contenteditable') !== 'true') {
    return null;
  }
  if (document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  return true;
})()`;

async function pageTarget(port) {
  const pages = (await debuggerTargets(port)).filter(
    (target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string',
  );
  if (pages.length !== 1) {
    return null;
  }
  return pages[0].webSocketDebuggerUrl;
}

test('OBL-83/OBL-345: typing in column 2 keeps the caret after twenty characters', async (t) => {
  const port = await freePort();
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obk-columns-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const binary = electronBinary();
  const args = ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`];
  session.child = await launchWithSandboxFallback({
    binary,
    args,
    ready(running) {
      session.client?.close();
      session.client = undefined;
      return waitFor(
        running,
        async () => {
          const url = await pageTarget(port);
          if (!url) {
            return null;
          }
          session.client = openCdp(url);
          const ready = await evaluate(session.client, READY);
          return ready ? true : null;
        },
        20_000,
      );
    },
  });
  const client = session.client;

  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-columns')`);
  await sleep(300);

  const result = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const field = editor.querySelectorAll('.column-stack')[1]?.querySelector('[data-nested-editable]');
    if (!field) {
      throw new Error('column field missing');
    }
    field.focus();
    const typed = 'abcdefghijklmnopqrst';
    for (let index = 0; index < typed.length; index += 1) {
      const ch = typed[index];
      field.textContent = (field.textContent || '') + ch;
      field.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch }));
      if ((field.textContent || '').length !== index + 1) {
        return { ok: false, at: index, text: field.textContent, active: document.activeElement === field };
      }
    }
    const range = document.createRange();
    range.selectNodeContents(field);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const measure = document.createRange();
    measure.selectNodeContents(field);
    measure.setEnd(sel.anchorNode, sel.anchorOffset);
    return {
      ok: true,
      text: field.textContent,
      caret: measure.toString().length,
      active: document.activeElement === field,
    };
  })()`);

  assert.equal(result.ok, true, `typing failed at ${result.at}: ${result.text}`);
  assert.equal(result.text, 'abcdefghijklmnopqrst');
  assert.equal(result.caret, 20);
  assert.equal(result.active, true);

  // Column edits commit on a debounce, and status counts update on their own short debounce.
  let counts = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await sleep(100);
    counts = await evaluate(client, `(() => ({
      words: document.querySelector('[data-status-item="words"]')?.textContent ?? '',
      characters: document.querySelector('[data-status-item="characters"]')?.textContent ?? '',
    }))()`);
    if (counts.words === '1 word') break;
  }
  assert.match(counts.words, /^1 word$/);
  const characterCount = Number(counts.characters.match(/(\d+)/)?.[1] ?? '0');
  assert.ok(characterCount >= 20, `expected at least 20 characters, got ${counts.characters}`);
});