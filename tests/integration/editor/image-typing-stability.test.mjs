import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  bindLaunchedApp,
  electronBinary,
  evaluateOnSession,
  freePort,
  launchWithSandboxFallback,
  waitFor,
} from '../electron-launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fullTestObk = path.join(root, 'tests', 'fixtures', 'layered-sample.obk');

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  if (!view) return null;
  const imgs = [...editor.querySelectorAll('.image-block-img')];
  return imgs.length >= 2 ? imgs.map((img) => img.src) : null;
})()`;

const TYPE_AND_SAMPLE = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  const commands = editor?.editorCommands;
  if (!view || !commands) return { error: 'no editor' };
  const before = [...editor.querySelectorAll('.image-block-img')];
  for (const img of before) {
    if (!img.dataset.obeliskStableId) {
      img.dataset.obeliskStableId = String(Math.random());
    }
  }
  const paragraph = [...Array(view.state.doc.childCount)].findIndex((_, i) => view.state.doc.child(i).type.name === 'paragraph');
  if (paragraph < 0) return { error: 'no paragraph' };
  commands.focusBlock(paragraph);
  for (let step = 0; step < 32; step += 1) {
    view.dispatch(view.state.tr.insertText('x', view.state.selection.from));
  }
  const after = [...editor.querySelectorAll('.image-block-img')];
  return {
    sameNodes: after.length === before.length && after.every((img, index) => img === before[index]),
    sameSrc: after.every((img, index) => img.src === before[index]?.src),
    idsMatch: after.every((img, index) => img.dataset.obeliskStableId === before[index]?.dataset.obeliskStableId),
  };
})()`;

test('OBL-336: typing in the layered sample keeps image elements and blob URLs stable', { timeout: 180_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-type-'));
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
        return waitFor(running, async () => evaluateOnSession(port, session, READY), 90_000);
      },
    });
    const sample = await evaluateOnSession(port, session, TYPE_AND_SAMPLE);
    assert.equal(sample.error, undefined, sample.error);
    assert.equal(sample.sameNodes, true, 'image elements were recreated');
    assert.equal(sample.sameSrc, true, 'image object URLs were regenerated');
    assert.equal(sample.idsMatch, true);
    t.diagnostic(`full-test image typing sample: ${JSON.stringify(sample)}`);
  } finally {
    await finish();
  }
});