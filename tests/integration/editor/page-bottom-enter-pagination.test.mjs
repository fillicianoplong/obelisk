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
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const sheet = document.querySelector('.page-sheet');
  if (!sheet?.editorCommands) return null;
  if (document.querySelector('[data-page="start"]')) {
    document.querySelector('.start-action-primary')?.click();
  }
  return Boolean(document.querySelector('.page-sheet'));
})()`;

const PAGE_GEOMETRY = `(() => {
  const canvas = document.querySelector('.page-canvas');
  const sheet = document.querySelector('.page-sheet');
  if (!canvas || !sheet) return null;
  const padTop = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-top')) || 96;
  const padBottom = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-bottom')) || 96;
  const overflowsOnPage = (pageNumber) => {
    const frame = document.querySelector('.page-frame[data-page="' + pageNumber + '"]');
    if (!(frame instanceof HTMLElement)) return [];
    const f = frame.getBoundingClientRect();
    const contentTop = f.top + padTop;
    const contentBottom = f.bottom - padBottom;
    const problems = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, pre, blockquote, ol, ul')) {
        if (!(el instanceof HTMLElement) || el.classList.contains('page-flow-spacer')) continue;
        if (el.closest('.page-band-layer, .page-band')) continue;
        const r = el.getBoundingClientRect();
        if (r.height < 1) continue;
        const center = (r.top + r.bottom) / 2;
        if (center < f.top || center > f.bottom) continue;
        if (r.top < contentTop - 1 || r.bottom > contentBottom + 1) {
          problems.push({
            tag: el.tagName,
            page: pageNumber,
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            contentTop: Math.round(contentTop),
            contentBottom: Math.round(contentBottom),
          });
        }
      }
    };
    walk(sheet);
    return problems;
  };
  return { padTop, padBottom, overflowsOnPage };
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-page-bottom-enter-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1', '--window-position=-2400,-2400'],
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
  return session;
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers,
  });
}

test('repeated Enter at the bottom of page 2 reflows without footer overlap', { timeout: 120_000 }, async (t) => {
  const { client } = await launchEditor(t);
  await evaluate(
    client,
    `(() => {
      const line = 'Urban forestry notes on a long block with shade and wind. ';
      document.querySelector('.page-sheet').editorCommands.replaceText(Array(48).fill(line).join('\\n'));
      return true;
    })()`,
  );
  await evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);
  await sleep(200);

  const caretAtPage2Bottom = await evaluate(
    client,
    `(() => {
      const geo = ${PAGE_GEOMETRY};
      const view = document.querySelector('.page-sheet').editorView;
      if (!geo || !view) return null;
      const frame = document.querySelector('.page-frame[data-page="2"]');
      if (!(frame instanceof HTMLElement)) return null;
      const bandBottom = frame.getBoundingClientRect().bottom - geo.padBottom;
      let targetPos = null;
      view.state.doc.forEach((node, offset) => {
        if (targetPos !== null || node.type.name !== 'paragraph') return;
        const dom = view.nodeDOM(offset);
        if (!(dom instanceof HTMLElement)) return;
        const r = dom.getBoundingClientRect();
        if (r.bottom >= bandBottom - 48 && r.bottom <= bandBottom + 8) {
          targetPos = offset + node.nodeSize - 1;
        }
      });
      if (targetPos === null) return null;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(targetPos))));
      view.focus();
      return targetPos;
    })()`,
  );
  assert.ok(caretAtPage2Bottom, 'expected a paragraph near the page 2 text band bottom');

  for (let index = 0; index < 8; index += 1) {
    await pressKey(client, 'Enter', 'Enter', 13);
    await sleep(80);
    await evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);
  }

  const check = await evaluate(
    client,
    `(() => {
      const geo = ${PAGE_GEOMETRY};
      const layout = document.querySelector('.page-sheet').editorCommands.layoutPages();
      const problems = [];
      for (let page = 1; page <= Math.min(5, layout.pageCount); page += 1) {
        problems.push(...(geo?.overflowsOnPage(page) ?? []));
      }
      return { pageCount: layout.pageCount, problems };
    })()`,
  );
  t.diagnostic(JSON.stringify(check));
  assert.equal(check.problems.length, 0, JSON.stringify(check.problems));
  assert.ok(check.pageCount >= 2);
});