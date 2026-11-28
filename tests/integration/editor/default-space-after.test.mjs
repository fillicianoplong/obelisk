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
  paragraphDomState,
  typeParagraphLines,
} from './cdp-editor.mjs';

async function launchEditor(session, port) {
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (!page) return null;
        session.client = openCdp(page.webSocketDebuggerUrl);
        return evaluate(session.client, `(() => {
          const editor = document.querySelector('[data-region="page-editor"]');
          return editor && editor.editorCommands && document.documentElement.dataset.shellCommands === 'ready';
        })()`);
      }, 20_000);
    },
  });
  return session.client;
}

const BODY_LINES = [
  'First body paragraph.',
  'Second body paragraph.',
  'Third body paragraph.',
  'Fourth body paragraph.',
  'Fifth body paragraph.',
];

test('default space after leaves at least 10px between typed paragraphs', { timeout: 60_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-default-space-after-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const port = await freePort();
    const client = await launchEditor(session, port);
    await typeParagraphLines(client, BODY_LINES);
    const sample = await paragraphDomState(client);
    assert.equal(sample.editorParagraphs, 5, 'expected five sibling paragraphs on the page');
    assert.equal(sample.proseMirrorParagraphs, 5, 'expected five sibling paragraphs in .ProseMirror');
    assert.equal(sample.effectiveAfter[0], '8', `expected effective 8pt, got ${sample.effectiveAfter[0]}`);
    assert.ok(sample.gaps.every((gap) => gap >= 10), `expected each gap >= 10px, got ${sample.gaps.join(',')}`);
    assert.ok(sample.minGap >= 10, `expected gap >= 10px, got ${sample.minGap}px (gaps=${sample.gaps.join(',')})`);
  } finally {
    await finish();
  }
});
