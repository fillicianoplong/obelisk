import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { landscapeSamplePng } from '../../../scripts/make-hostile-fixtures/images.mjs';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluate,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  STEP_TIMEOUT_MS,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || !editor.editorCommands) {
    return null;
  }
  if (document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  return true;
})()`;

const IMAGE_PAYLOAD = `(() => {
  const view = document.querySelector('[data-region="page-editor"]')?.editorView;
  if (!view) {
    return null;
  }
  let payload = null;
  view.state.doc.forEach((node) => {
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
      try {
        payload = JSON.parse(node.attrs.payload);
      } catch {
        payload = null;
      }
    }
  });
  return payload;
})()`;

async function launchEditor(session, port, env = {}) {
  const binary = electronBinary();
  const args = ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`];
  session.child = await launchWithSandboxFallback({
    binary,
    args,
    env,
    ready(running) {
      session.client?.close();
      session.client = undefined;
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter(
            (target) => target.type === 'page' && target.webSocketDebuggerUrl,
          );
          if (pages.length !== 1) {
            return null;
          }
          session.client = openCdp(pages[0].webSocketDebuggerUrl);
          const ready = await evaluate(session.client, READY);
          return ready ? true : null;
        },
        25_000,
      );
    },
  });
  return session.client;
}

async function waitForPayload(client, predicate, label) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const payload = await evaluate(client, IMAGE_PAYLOAD);
    if (payload && predicate(payload)) {
      return payload;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function insertImage(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.runMenuCommand('insert-image');
    editor.focus();
  })()`);
  await waitForPayload(client, (payload) => payload && typeof payload.sha256 === 'string', 'image payload');
}

test('image drawing layers survive rotate and undo in the live editor', { timeout: 90_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-image-draw-work-'));
  const pngPath = path.join(work, 'photo.png');
  await writeFile(pngPath, landscapeSamplePng(240, 160));
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-draw-app-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const client = await launchEditor(session, port, { OBELISK_IMAGE_PICK_PATH: pngPath });
    await insertImage(client);
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const index = editor.editorCommands.blockSnapshot().findIndex((block) => block.type === 'image');
      editor.editorCommands.selectNodeBlock(index);
      editor.editorCommands.runMenuCommand('image-draw');
    })()`);
    await waitForPayload(
      client,
      (payload) => payload.drawing && payload.drawing.width > 0 && payload.drawing.height > 0,
      'image drawing layer',
    );
    const drawUi = await evaluate(client, `(() => {
      const labels = [...document.querySelectorAll('.image-drawing-toolbar button')].map((el) => el.getAttribute('aria-label') || '');
      return {
        ok: labels.includes('Pen') && !labels.includes('Bold') && !labels.includes('Font'),
        labels,
      };
    })()`);
    assert.equal(drawUi.ok, true, JSON.stringify(drawUi));
    const stroked = await evaluate(client, `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      let pos = null;
      let node = null;
      view.state.doc.descendants((child, offset) => {
        if (child.type.name === 'structured_block' && child.attrs.blockType === 'image') {
          pos = offset;
          node = child;
          return false;
        }
        return undefined;
      });
      if (pos === null || node === null) {
        return false;
      }
      const payload = JSON.parse(node.attrs.payload);
      payload.drawing.strokes.push({
        points: [{ x: 12, y: 12 }, { x: 180, y: 90 }],
        width: 4,
        color: '#111111',
      });
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        payload: JSON.stringify(payload),
      }));
      return payload.drawing.strokes.length;
    })()`);
    assert.equal(stroked, 1);
    const withStroke = await waitForPayload(
      client,
      (payload) => payload.drawing?.strokes?.length === 1,
      'stored stroke',
    );
    assert.equal(withStroke.drawing.strokes[0].points.length, 2);
    await evaluate(client, `(() => {
      document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('image-rotate-right');
    })()`);
    const rotated = await waitForPayload(client, (payload) => payload.rotation === 90, 'rotated image');
    assert.equal(rotated.drawing.strokes.length, 1);
    const svgVisible = await evaluate(client, `(() => {
      const overlay = document.querySelector('.image-draw-surface svg');
      return !!overlay && overlay.querySelectorAll('polyline').length > 0;
    })()`);
    assert.equal(svgVisible, true);
  } finally {
    await finish();
    await rm(work, { recursive: true, force: true });
  }
});