import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluateOnSession,
  freePort,
  launchWithSandboxFallback,
  waitFor,
} from '../electron-launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fullTestObk = path.join(root, 'tests', 'fixtures', 'layered-sample.obk');

const PROBE = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const list = document.querySelector('[role="tablist"]');
  const tab = list?.querySelector('[role="tab"]');
  if (tab?.getAttribute('data-title') !== 'layered-sample.obk') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  if (!view) return null;
  const types = Array.from({ length: view.state.doc.childCount }, (_, index) => view.state.doc.child(index).type.name);
  const bodyText = editor.textContent ?? '';
  return {
    hasQuote: types.includes('blockquote'),
    hasInlineEquationParagraph: bodyText.includes('The energy relation') && bodyText.includes('appears inside this sentence'),
    hasAnimatedGif: editor.querySelector('.image-block-animated .image-block-img') !== null,
    imageCount: editor.querySelectorAll('.image-block').length,
  };
})()`;

test('full-test.obk opens in the editor with quote, inline equation, and animated GIF', { timeout: 120_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-full-test-open-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  const port = await freePort();
  try {
    session.child = await launchWithSandboxFallback({
      binary: electronBinary(),
      args: [
        '.',
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${userDataDir}`,
        '--force-device-scale-factor=1',
        fullTestObk,
      ],
      ready(running) {
        return waitFor(
          running,
          async () => evaluateOnSession(port, session, PROBE),
          90_000,
        );
      },
    });
    const state = await evaluateOnSession(port, session, PROBE);
    assert.ok(state, 'editor did not become ready');
    assert.equal(state.hasQuote, true);
    assert.equal(state.hasInlineEquationParagraph, true);
    assert.equal(state.hasAnimatedGif, true);
    assert.ok(state.imageCount >= 2, 'expected static and animated image blocks');
  } finally {
    await finish();
  }
});