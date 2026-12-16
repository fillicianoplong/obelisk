import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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

test('image resize shows outline during drag and commits on release', { timeout: 90_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-resize-int-'));
  const pngPath = path.join(work, 'chart.png');
  await writeFile(pngPath, landscapeSamplePng(320, 200));
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-resize-app-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const client = await launchEditor(session, port, { OBELISK_IMAGE_PICK_PATH: pngPath });
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.editorCommands.runMenuCommand('insert-image');
      editor.focus();
    })()`);
  await waitFor(
      session.child,
      async () => {
        const blocks = await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot()`);
        return blocks.some((block) => block.type === 'image') ? true : null;
      },
      20_000,
    );
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const index = editor.editorCommands.blockSnapshot().findIndex((block) => block.type === 'image');
      editor.editorCommands.selectNodeBlock(index);
    })()`);
    const drag = await evaluate(client, `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      const handle = document.querySelector('.image-resize-se');
      const frame = document.querySelector('.image-block-frame');
      if (!handle || !frame || !view) {
        return { ok: false, reason: 'missing image chrome' };
      }
      let beforeWidth = 0;
      view.state.doc.forEach((node) => {
        if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
          beforeWidth = JSON.parse(node.attrs.payload).width;
        }
      });
      const rect = handle.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const orient = document.querySelector('.image-block-orient');
      const layoutDuringDrag = [];
      handle.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 11,
      }));
      handle.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, clientX: x + 40, clientY: y + 20, pointerId: 11,
      }));
      layoutDuringDrag.push(orient?.style.width ?? '');
      let widthDuring = beforeWidth;
      view.state.doc.forEach((node) => {
        if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
          widthDuring = JSON.parse(node.attrs.payload).width;
        }
      });
      const outline = document.querySelector('.image-resize-outline');
      const outlineVisible = outline instanceof HTMLElement && !outline.hidden;
      const resizing = frame.classList.contains('image-block-frame--resizing');
      handle.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, clientX: x + 40, clientY: y + 20, pointerId: 11,
      }));
      let afterWidth = beforeWidth;
      view.state.doc.forEach((node) => {
        if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
          afterWidth = JSON.parse(node.attrs.payload).width;
        }
      });
      return {
        ok: true,
        beforeWidth,
        widthDuring,
        afterWidth,
        outlineVisible,
        resizingDuring: resizing,
        layoutDuringDrag,
      };
    })()`);
    assert.equal(drag.ok, true, drag.reason);
    assert.equal(drag.widthDuring, drag.beforeWidth, 'document size should not update mid-drag');
    assert.equal(drag.outlineVisible, true);
    assert.equal(drag.resizingDuring, true);
    assert.ok(drag.afterWidth > drag.beforeWidth, JSON.stringify(drag));
  } finally {
    await finish();
    await rm(work, { recursive: true, force: true });
  }
});

test('canvas frame resize keeps object coordinates', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-drawing-resize-app-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const client = await launchEditor(session, port);
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.editorCommands.replaceText('');
      editor.editorCommands.runMenuCommand('insert-canvas');
    })()`);
    await waitFor(
      session.child,
      async () => {
        const blocks = await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot()`);
        return blocks.some((block) => block.type === 'canvas') ? true : null;
      },
      20_000,
    );
    await evaluate(client, `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      let canvasNode = null;
      view.state.doc.forEach((node) => {
        if (node.type.name === 'structured_block' && node.attrs.blockType === 'canvas') {
          canvasNode = node;
        }
      });
      if (!canvasNode) {
        throw new Error('canvas block missing');
      }
      const payload = JSON.parse(canvasNode.attrs.payload);
      payload.objects = [{
        kind: 'stroke',
        points: [{ x: 80, y: 40 }, { x: 120, y: 60 }],
        width: 3,
        color: '#112233',
      }];
      let blockPos = 0;
      view.state.doc.forEach((node, offset) => {
        if (node === canvasNode) {
          blockPos = offset;
        }
      });
      const tr = view.state.tr.setNodeMarkup(blockPos, undefined, {
        ...canvasNode.attrs,
        payload: JSON.stringify(payload),
      });
      view.dispatch(tr);
    })()`);
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const index = editor.editorCommands.blockSnapshot().findIndex((block) => block.type === 'canvas');
      editor.editorCommands.selectNodeBlock(index);
    })()`);
    const result = await evaluate(client, `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      const handle = document.querySelector('.structured-content-frame .structured-frame-s');
      const host = document.querySelector('.structured-content-frame');
      if (!handle || !host) {
        return { ok: false, reason: 'canvas resize handle missing' };
      }
      let beforePoint = null;
      view.state.doc.forEach((node) => {
        if (node.type.name === 'structured_block' && node.attrs.blockType === 'canvas') {
          const payload = JSON.parse(node.attrs.payload);
          beforePoint = payload.objects?.[0]?.points?.[0] ?? null;
        }
      });
      const rect = handle.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      handle.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 31,
      }));
      handle.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, clientX: x, clientY: y + 48, pointerId: 31,
      }));
      const outline = host.querySelector('.structured-resize-outline');
      const outlineVisible = outline instanceof HTMLElement && !outline.hidden;
      handle.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, clientX: x, clientY: y + 48, pointerId: 31,
      }));
      let afterPoint = null;
      let heightAfter = null;
      view.state.doc.forEach((node) => {
        if (node.type.name === 'structured_block' && node.attrs.blockType === 'canvas') {
          const payload = JSON.parse(node.attrs.payload);
          afterPoint = payload.objects?.[0]?.points?.[0] ?? null;
          heightAfter = payload.height;
        }
      });
      return { ok: true, outlineVisible, beforePoint, afterPoint, heightAfter };
    })()`);
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.outlineVisible, true);
    assert.deepEqual(result.afterPoint, result.beforePoint);
    assert.ok(result.heightAfter > 120, JSON.stringify(result));
  } finally {
    await finish();
  }
});