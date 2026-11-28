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
import {
  applyParagraphDialogLineSpacingToSelection,
  applyParagraphDialogWholeDocumentAfterZero,
  paragraphPitchMetrics,
  selectBlockRangeWithGutter,
  typeParagraphLines,
} from './cdp-editor.mjs';

async function launchEditor(session, port, width = 1280) {
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (!page) return null;
        session.client = openCdp(page.webSocketDebuggerUrl);
        await session.client.send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 800,
          deviceScaleFactor: 1,
          mobile: false,
        });
        return evaluate(session.client, `(() => {
          const editor = document.querySelector('[data-region="page-editor"]');
          return Boolean(editor?.editorCommands && document.documentElement.dataset.shellCommands === 'ready');
        })()`);
      }, 20_000);
    },
  });
  return session.client;
}

test('Format Paragraph Whole document After 0 removes paragraph gaps', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-para-after-zero-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const client = await launchEditor(session, await freePort());
    await typeParagraphLines(client, ['Line one.', 'Line two.', 'Line three.']);
    const before = await paragraphPitchMetrics(client);
    assert.ok(before.minGap >= 10, `expected default gap, got ${before.minGap}px`);
    await applyParagraphDialogWholeDocumentAfterZero(client);
    await sleep(200);
    const after = await paragraphPitchMetrics(client);
    assert.ok(after.minGap < 4, `expected no paragraph gap, got ${after.minGap}px`);
    assert.ok(after.medianParagraphGap < 4, `expected collapsed gap, got ${after.medianParagraphGap}px`);
  } finally {
    await finish();
  }
});

test('Format Paragraph 1.5 line spacing on selected blocks increases line pitch', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-para-line-space-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  const lines = [
    'First selected block for line spacing.',
    'Second selected block for line spacing.',
    'Third block is left alone.',
  ];
  try {
    const client = await launchEditor(session, await freePort());
    await typeParagraphLines(client, lines);
    const lineHeightBefore = await evaluate(
      client,
      `(() => parseFloat(getComputedStyle(document.querySelector('[data-region="page-editor"] > p')).lineHeight))()`,
    );
    await selectBlockRangeWithGutter(client, 0, 1);
    await applyParagraphDialogLineSpacingToSelection(client, '1.5');
    await sleep(200);
    const lineHeightAfter = await evaluate(
      client,
      `(() => {
        const ps = [...document.querySelectorAll('[data-region="page-editor"] > p')];
        return ps.map((p) => parseFloat(getComputedStyle(p).lineHeight));
      })()`,
    );
    assert.ok(lineHeightAfter[0] > lineHeightBefore + 4, `expected taller line 0: ${lineHeightBefore} -> ${lineHeightAfter[0]}`);
    assert.ok(lineHeightAfter[1] > lineHeightBefore + 4, `expected taller line 1: ${lineHeightBefore} -> ${lineHeightAfter[1]}`);
    assert.ok(lineHeightAfter[2] <= lineHeightBefore + 2, `expected untouched line 2: ${lineHeightAfter[2]}`);
    const attrs = await evaluate(client, `(() => [
      ...document.querySelectorAll('[data-region="page-editor"] > p'),
    ].map((p) => p.getAttribute('data-line-spacing')))()`);
    assert.equal(attrs[0], '1.5');
    assert.equal(attrs[1], '1.5');
    assert.equal(attrs[2], null);
  } finally {
    await finish();
  }
});