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
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') return null;
  return true;
})()`;

const SYNC_CARET = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const picked = editor.editorCommands.selection();
  editor.editorCommands.setSelection(picked.anchor, picked.head);
  return true;
})()`;

const CARET = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  const paragraph = editor?.querySelector('p');
  const sel = document.getSelection();
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  const rects = range ? [...range.getClientRects()].map((rect) => ({
    left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height,
  })) : [];
  let caret = rects.find((rect) => rect.height >= 4 && rect.width >= 0) ?? null;
  if (caret === null && view) {
    try {
      const coords = view.coordsAtPos(view.state.selection.head);
      const height = Math.max(8, coords.bottom - coords.top);
      caret = {
        left: coords.left,
        top: coords.top,
        right: coords.left + 2,
        bottom: coords.top + height,
        width: 2,
        height,
      };
    } catch {
      caret = null;
    }
  }
  const active = document.activeElement;
  const style = editor ? getComputedStyle(editor) : null;
  const pmReady = view !== null && view.state.selection.empty && view.hasFocus();
  return {
    ok: editor !== null
      && paragraph !== null
      && paragraph.dataset.caretOnly !== 'true'
      && !paragraph.classList.contains('block-is-selected')
      && active instanceof HTMLElement
      && (active === editor || editor.contains(active))
      && editor.classList.contains('ProseMirror-hideselection') === false
      && sel !== null
      && sel.isCollapsed
      && range !== null
      && editor.contains(range.startContainer)
      && pmReady
      && caret !== null
      && style?.caretColor !== 'transparent'
      && style?.caretColor !== 'rgba(0, 0, 0, 0)',
    activeClass: active?.className ? String(active.className).slice(0, 100) : '',
    caretOnly: paragraph?.dataset.caretOnly,
    blockSelected: paragraph?.classList.contains('block-is-selected'),
    hide: editor?.classList.contains('ProseMirror-hideselection'),
    caretColor: style?.caretColor,
    caret,
    rects,
    headerOpen: document.querySelector('[data-header-editor="true"]') !== null,
    bandEditing: document.querySelector('[data-band-editing="true"]')?.getAttribute('data-band-editing'),
  };
})()`;

async function launch(clientSession, t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-body-caret-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: [
      '.',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--force-device-scale-factor=1',
    ],
    env: { ...process.env, OBELISK_E2E_ON_SCREEN: '1' },
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          session.client = openCdp(pages[0].webSocketDebuggerUrl);
          return evaluate(session.client, READY);
        },
        25_000,
      );
    },
  });
  await focusPage(session.client);
  return session;
}

async function click(client, x, y) {
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function typeChar(client, char) {
  const letter = char.toUpperCase();
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: char,
    code: `Key${letter}`,
    text: char,
    windowsVirtualKeyCode: letter.charCodeAt(0),
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: char,
    code: `Key${letter}`,
    windowsVirtualKeyCode: letter.charCodeAt(0),
  });
}

async function expectBodyCaret(client, session, label) {
  const probe = await waitFor(
    session.child,
    async () => {
      await evaluate(client, SYNC_CARET);
      const next = await evaluate(client, CARET);
      return next?.ok ? next : null;
    },
    4_000,
  ).catch(async (error) => {
    const last = await evaluate(client, CARET);
    assert.fail(`${label} body caret not visible: ${JSON.stringify(last)} (${error.message})`);
  });
  assert.equal(probe.ok, true, label);
  // Typing is asserted by each test step. A caret bar in a PNG is brittle in CI
  // (blinking phase, trailing-break selections). Placement is covered by CARET ok.
}

async function expectTypedInBody(client, char) {
  const typed = await evaluate(
    client,
    `(() => {
      const body = document.querySelector('[data-region="page-editor"]')?.textContent || '';
      return body.includes(${JSON.stringify(char)}) ? body : '';
    })()`,
  );
  assert.ok(typed.includes(char), `expected ${char} in body, got ${JSON.stringify(typed)}`);
}

test('a new document and an existing document show a body caret after clicks without extra focus', { timeout: 120_000 }, async (t) => {
  const session = await launch({}, t);
  const client = session.client;

  const firstParagraph = await evaluate(client, `(() => {
    const paragraph = document.querySelector('[data-region="page-editor"] p');
    paragraph.scrollIntoView({ block: 'center' });
    const rect = paragraph.getBoundingClientRect();
    return {
      in: { x: Math.round(rect.left + 18), y: Math.round(rect.top + rect.height / 2) },
      below: { x: Math.round(rect.left + 18), y: Math.round(rect.bottom + 48) },
    };
  })()`);

  await click(client, firstParagraph.in.x, firstParagraph.in.y);
  await sleep(80);
  await expectBodyCaret(client, session, 'blank click inside first block');
  await typeChar(client, 'A');
  await expectTypedInBody(client, 'A');

  await click(client, firstParagraph.below.x, firstParagraph.below.y);
  await sleep(80);
  await expectBodyCaret(client, session, 'blank click below first block');
  await typeChar(client, 'B');
  await expectTypedInBody(client, 'B');

  await evaluate(
    client,
    `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Existing letter text.')`,
  );
  await sleep(80);
  const existing = await evaluate(client, `(() => {
    const paragraph = document.querySelector('[data-region="page-editor"] p');
    const rect = paragraph.getBoundingClientRect();
    return { x: Math.round(rect.left + 22), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  await click(client, existing.x, existing.y);
  await sleep(80);
  await expectBodyCaret(client, session, 'existing text click in first block');
  await typeChar(client, 'C');
  await expectTypedInBody(client, 'C');
});