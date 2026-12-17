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

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-list-hanging-'));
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

test('numbered list markers leave a gap before text and wraps align under text', { timeout: 90_000 }, async (t) => {
  const { client } = await launchEditor(t);
  await evaluate(
    client,
    `document.querySelector('.page-sheet').editorCommands.replaceText('')`,
  );
  await evaluate(
    client,
    `(() => {
      document.querySelector('.page-sheet').editorCommands.insertBlock('numbered-list', {
        text: 'If the protocol changes after approval, stage a long wrap that should continue aligned under the start of this sentence instead of under the list marker column.',
        after: 0,
      });
      return true;
    })()`,
  );
  await evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);

  const layout = await evaluate(
    client,
    `(() => {
      const li = document.querySelector('ol[data-list-style="numbered"] > li[data-list-item]');
      if (!(li instanceof HTMLElement)) return null;
      const range = li.ownerDocument.createRange();
      const walker = li.ownerDocument.createTreeWalker(li, NodeFilter.SHOW_TEXT);
      const textNode = walker.nextNode();
      if (textNode === null) return null;
      range.setStart(textNode, 0);
      range.setEnd(textNode, 1);
      const style = getComputedStyle(li);
      const beforeStyle = getComputedStyle(li, '::before');
      const liLeft = li.getBoundingClientRect().left;
      const paddingStart = parseFloat(style.paddingInlineStart) || 0;
      const markerColumnWidth = parseFloat(beforeStyle.width) || 0;
      const textLeft = range.getBoundingClientRect().left;
      const lineTops = [];
      const full = textNode.textContent ?? '';
      for (let index = 0; index < full.length; index += 1) {
        range.setStart(textNode, index);
        range.setEnd(textNode, index + 1);
        const top = Math.round(range.getBoundingClientRect().top);
        if (lineTops.length === 0 || lineTops[lineTops.length - 1].top !== top) {
          lineTops.push({ top, left: range.getBoundingClientRect().left });
        }
      }
      const wrapLeft = lineTops.length > 1 ? Math.round(lineTops[lineTops.length - 1].left) : null;
      const markerColumnEnd = liLeft + markerColumnWidth;
      const gapPx = textLeft - markerColumnEnd;
      return {
        gap: Math.round(gapPx),
        paddingStart: Math.round(paddingStart),
        textInset: Math.round(textLeft - liLeft),
        textLeft: Math.round(textLeft),
        wrapLeft,
        markerColumnWidth: Math.round(markerColumnWidth),
      };
    })()`,
  );
  t.diagnostic(JSON.stringify(layout));
  assert.ok(layout, 'expected a numbered list item');
  assert.ok(layout.gap >= 4, `marker column to text gap ${layout.gap}px (want visible separation, not "1.If")`);
  assert.ok(Math.abs(layout.textInset - layout.paddingStart) <= 2, JSON.stringify(layout));
  if (layout.wrapLeft !== null) {
    assert.ok(Math.abs(layout.wrapLeft - layout.textLeft) <= 2, JSON.stringify(layout));
  }
});