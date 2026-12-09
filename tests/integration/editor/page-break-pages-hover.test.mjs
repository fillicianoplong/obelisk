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

const MEASURE_AFTER_BREAK = `(() => {
  const sheet = document.querySelector('.page-sheet');
  const breakEl = sheet?.querySelector('.page-break');
  if (!breakEl) return null;
  let after = breakEl.nextElementSibling;
  while (after instanceof HTMLElement && after.classList.contains('page-flow-spacer')) {
    after = after.nextElementSibling;
  }
  if (!(after instanceof HTMLElement)) return null;
  const spacer = breakEl.nextElementSibling;
  const spacerHeight = spacer instanceof HTMLElement && spacer.classList.contains('page-flow-spacer')
    ? Math.round(spacer.getBoundingClientRect().height)
    : 0;
  const frames = [...document.querySelectorAll('.page-frame')].map((frame) => frame.getBoundingClientRect().top);
  const padTop = Number.parseFloat(getComputedStyle(document.querySelector('.page-canvas')).getPropertyValue('--page-pad-top')) || 96;
  const afterTop = Math.round(after.getBoundingClientRect().top);
  const topDelta = frames.reduce((best, top) => {
    const delta = Math.abs(afterTop - Math.round(top + padTop));
    return best === null || delta < best ? delta : best;
  }, null);
  const onPageTop = topDelta !== null && topDelta <= 8;
  return {
    breakHeight: Math.round(breakEl.getBoundingClientRect().height),
    breakStyleHeight: breakEl.style.height,
    afterTop,
    topDelta,
    spacerHeight,
    onPageTop,
  };
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-page-break-hover-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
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

async function layout(client) {
  return evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);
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

test('OBL-348: page break hover does not shift blocks on the next page', { timeout: 90_000 }, async (t) => {
  const session = await launchEditor(t);
  try {
    const { client } = session;
    await evaluate(
      client,
      `(() => {
        const line = 'Cool roofs and street trees lower heat on a long city block. ';
        const parts = [];
        for (let index = 0; index < 40; index += 1) parts.push(line);
        document.querySelector('.page-sheet').editorCommands.replaceText(parts.join('\\n'));
        return true;
      })()`,
    );
    await layout(client);
    await evaluate(
      client,
      `(() => {
        const view = document.querySelector('.page-sheet').editorView;
        const block = view.state.doc.child(8);
        document.querySelector('.page-sheet').editorCommands.setParagraphCaret(8, block.textContent.length);
        return true;
      })()`,
    );
    await pressKey(client, 'Enter', 'Enter', 13, 2);
    await sleep(200);
    await layout(client);
    const baseline = await evaluate(client, MEASURE_AFTER_BREAK);
    assert.ok(baseline, 'page break layout');
    assert.ok(baseline.breakHeight <= 8, JSON.stringify(baseline));
    assert.equal(baseline.breakStyleHeight, '');
    assert.ok(baseline.spacerHeight > 100, JSON.stringify(baseline));
    assert.equal(baseline.onPageTop, true, JSON.stringify(baseline));

    await evaluate(
      client,
      `(() => {
        const row = document.querySelector('.page-break');
        if (row) row.classList.add('block-is-hovered');
        return true;
      })()`,
    );
    await sleep(80);
    await layout(client);
    const hovered = await evaluate(client, MEASURE_AFTER_BREAK);
    await evaluate(
      client,
      `document.querySelector('.page-break')?.classList.remove('block-is-hovered')`,
    );
    assert.ok(hovered, 'hover measure');
    assert.equal(hovered.afterTop, baseline.afterTop, JSON.stringify({ baseline, hovered }));
    assert.equal(hovered.breakHeight, baseline.breakHeight);

    await evaluate(
      client,
      `(() => {
        const view = document.querySelector('.page-sheet').editorView;
        let breakIndex = -1;
        view.state.doc.forEach((node, _offset, index) => {
          if (node.type.name === 'page_break') breakIndex = index;
        });
        let pos = 0;
        for (let index = 0; index < breakIndex + 1; index += 1) {
          pos += view.state.doc.child(index).nodeSize;
        }
        pos += 1;
        const caret = Math.min(pos, view.state.doc.content.size - 1);
        view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, caret)));
        view.focus();
        return caret;
      })()`,
    );
    await pressKey(client, 'a', 'KeyA', 65);
    await sleep(150);
    await layout(client);
    const typed = await evaluate(client, MEASURE_AFTER_BREAK);
    assert.ok(typed, 'typed measure');
    assert.equal(typed.afterTop, baseline.afterTop, JSON.stringify({ baseline, typed }));
    assert.equal(typed.breakHeight, baseline.breakHeight);
  } finally {
    // bindLaunchedApp finishes the session
  }
});