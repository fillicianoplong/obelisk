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

const TAB_DELTA_PX = 44;

const SHELL_READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return false;
  if (document.querySelector('[data-page="start"]') && !document.querySelector('[data-region="page-editor"]')) {
    document.querySelector('.start-action-primary')?.click();
  }
  return Boolean(document.querySelector('[data-region="page-editor"]')?.editorView);
})()`;

function pageTarget(port) {
  return debuggerTargets(port).then((pages) => {
    const matches = pages.filter(
      (target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string',
    );
    return matches.length === 1 ? matches[0].webSocketDebuggerUrl : null;
  });
}

test('one Tab moves paragraph, bullet, numbered, and checkbox text by 44px', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-tab-delta-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);

  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    ready(child) {
      return waitFor(child, async () => {
        const url = await pageTarget(port);
        if (!url) return null;
        if (!session.client) session.client = openCdp(url);
        const ready = await evaluate(session.client, SHELL_READY);
        return ready ? true : null;
      }, 25_000);
    },
  });

  const measured = await evaluate(session.client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const view = editor.editorView;
    const cmds = editor.editorCommands;
    cmds.replaceText('Paragraph words');
    const lists = [
      ['bulleted', 'Bullet words'],
      ['numbered', 'Numbered words'],
      ['checklist', 'Checkbox words'],
    ];
    for (const [style, text] of lists) {
      cmds.pasteBlock({
        type: 'list',
        style,
        items: [{ level: 0, content: [{ type: 'text', text }] }],
      });
    }
    const pressTab = () => {
      let handled = false;
      view.someProp('handleKeyDown', (handler) => {
        const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        const result = handler(view, event);
        if (result) handled = true;
        return result;
      });
      return handled;
    };
    const textLeft = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node && node.textContent.trim() === '') node = walker.nextNode();
      if (!node) return null;
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().left;
    };
    const placeIn = (needle) => {
      let found = null;
      view.state.doc.descendants((node, pos) => {
        if (found !== null) return false;
        if (node.isText && node.text.includes(needle)) {
          found = pos + 1;
          return false;
        }
      });
      if (found === null) return false;
      const Sel = view.state.selection.constructor;
      view.dispatch(view.state.tr.setSelection(Sel.create(view.state.doc, found)));
      return true;
    };
    const step = (needle, selector) => {
      const before = textLeft(selector);
      const placed = placeIn(needle);
      const handled = pressTab();
      const after = textLeft(selector);
      return {
        placed,
        handled,
        before,
        after,
        delta: before === null || after === null ? null : after - before,
      };
    };
    return {
      paragraph: step('Paragraph words', '[data-region="page-editor"] > p'),
      bullet: step('Bullet words', 'ul[data-list-style="bulleted"] > li'),
      numbered: step('Numbered words', 'ol[data-list-style="numbered"] > li'),
      checkbox: step('Checkbox words', 'li[data-checklist-item]'),
    };
  })()`);

  for (const key of ['paragraph', 'bullet', 'numbered', 'checkbox']) {
    const row = measured[key];
    assert.equal(row.placed, true, `${key} caret: ${JSON.stringify(row)}`);
    assert.equal(row.handled, true, `${key} Tab: ${JSON.stringify(row)}`);
    assert.ok(
      row.delta !== null && Math.abs(row.delta - TAB_DELTA_PX) < 1,
      `${key} Tab delta ${row.delta}px, expected ${TAB_DELTA_PX}px (${JSON.stringify(row)})`,
    );
  }
});
