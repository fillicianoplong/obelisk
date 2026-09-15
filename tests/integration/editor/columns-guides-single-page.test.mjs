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
  if (!editor?.editorCommands || document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  return true;
})()`;

const MEASURE_GUIDES = `(() => {
  const block = document.querySelector('.columns-block');
  const shells = [...document.querySelectorAll('.column-shell')];
  if (!block || shells.length < 2) {
    return { ok: false, reason: 'missing columns' };
  }
  return {
    ok: true,
    shells: shells.map((shell) => {
      const style = getComputedStyle(shell);
      return {
        mask: style.maskImage || style.webkitMaskImage || 'none',
        outlineWidth: style.outlineWidth,
        outlineStyle: style.outlineStyle,
      };
    }),
    preview: block.classList.contains('columns-guide-preview'),
  };
})()`;

async function pageTarget(port) {
  const pages = (await debuggerTargets(port)).filter(
    (target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string',
  );
  return pages[0]?.webSocketDebuggerUrl ?? null;
}

test('column guide preview on a single page keeps dashed shell outlines visible', async (t) => {
  const port = await freePort();
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obk-columns-guides-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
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
          return (await evaluate(session.client, READY)) ? true : null;
        },
        25_000,
      );
    },
  });
  const client = session.client;

  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-columns')`);
  await sleep(400);
  await evaluate(client, `(() => {
    const stacks = document.querySelectorAll('.column-stack');
  const field = stacks[0]?.querySelector('[data-nested-editable]');
    field.textContent = 'Short column copy for guide preview.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  })()`);
  await sleep(400);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
  await sleep(250);
  await evaluate(client, `document.querySelector('.columns-block')?.classList.add('columns-guide-preview')`);
  await sleep(100);

  const result = await evaluate(client, MEASURE_GUIDES);
  assert.equal(result.ok, true, result.reason ?? 'measure failed');
  assert.equal(result.preview, true);
  for (const shell of result.shells) {
    assert.ok(
      !String(shell.mask).includes('linear-gradient'),
      `single-page guides should not mask shells: ${JSON.stringify(shell)}`,
    );
    assert.notEqual(shell.outlineWidth, '0px', `expected visible guide outline: ${JSON.stringify(shell)}`);
    assert.notEqual(shell.outlineStyle, 'none', `expected dashed outline: ${JSON.stringify(shell)}`);
  }
});