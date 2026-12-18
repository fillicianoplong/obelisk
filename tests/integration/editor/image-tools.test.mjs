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

const SNAPSHOT = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || !editor.editorCommands) {
    return null;
  }
  return editor.editorCommands.blockSnapshot();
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

async function waitForSnapshot(client, predicate, label) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const snapshot = await evaluate(client, SNAPSHOT);
    if (snapshot && predicate(snapshot)) {
      return snapshot;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function waitForImagePayload(client, predicate, label) {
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
  await waitForSnapshot(client, (blocks) => blocks.some((block) => block.type === 'image'), 'image block');
}

async function selectImageBlock(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const index = editor.editorCommands.blockSnapshot().findIndex((block) => block.type === 'image');
    if (index < 0) {
      throw new Error('image block missing');
    }
    editor.editorCommands.selectNodeBlock(index);
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 100));
}

test('FR-50: dragging a corner resizes width within the column', { timeout: 60_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-image-resize-'));
  const pngPath = path.join(work, 'chart.png');
  await writeFile(pngPath, landscapeSamplePng(320, 200));
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-resize-app-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const client = await launchEditor(session, port, { OBELISK_IMAGE_PICK_PATH: pngPath });
    await insertImage(client);
    await waitForSnapshot(
      client,
      (blocks) => blocks.some((block) => block.type === 'image'),
      'image snapshot',
    );
    const imageBefore = await evaluate(client, IMAGE_PAYLOAD);
    const startWidth = imageBefore.width;
    await selectImageBlock(client);
    const resized = await evaluate(client, `(() => {
      const handle = document.querySelector('.image-resize-se');
      if (!handle) {
        return { ok: false, reason: 'handle missing' };
      }
      const rect = handle.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      handle.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 42, pointerType: 'mouse',
      }));
      handle.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, clientX: x + 48, clientY: y, pointerId: 42, pointerType: 'mouse',
      }));
      handle.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, clientX: x + 48, clientY: y, pointerId: 42, pointerType: 'mouse',
      }));
      const editor = document.querySelector('[data-region="page-editor"]');
      const snap = editor.editorCommands.blockSnapshot();
      const img = document.querySelector('.image-block-img');
      return {
        ok: true,
        orientWidth: document.querySelector('.image-block-orient')?.style.width ?? null,
        imgHeightAuto: img?.style.height === 'auto',
      };
    })()`);
    assert.equal(resized.ok, true, resized.reason);
    const payloadAfter = await waitForImagePayload(
      client,
      (payload) => payload.width > startWidth + 0.1,
      'wider image payload',
    );
    const naturalRatio = 200 / 320;
    const startHeight = imageBefore.height ?? imageBefore.width * naturalRatio;
    const endHeight = payloadAfter.height ?? payloadAfter.width * naturalRatio;
    const startRatio = startHeight / imageBefore.width;
    const afterRatio = endHeight / payloadAfter.width;
    assert.ok(Math.abs(afterRatio - startRatio) < 0.02, JSON.stringify({ startRatio, afterRatio }));
    assert.ok(
      resized.orientWidth?.endsWith('in') || resized.orientWidth === '100%',
      resized.orientWidth,
    );
  } finally {
    await finish();
    await rm(work, { recursive: true, force: true });
  }
});

test('FR-51 and FR-52: rotate, flip, and alt text update the image block', { timeout: 60_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-image-orient-'));
  const pngPath = path.join(work, 'photo.png');
  await writeFile(pngPath, landscapeSamplePng(160, 160));
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-orient-app-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const client = await launchEditor(session, port, { OBELISK_IMAGE_PICK_PATH: pngPath });
    await insertImage(client);
    await selectImageBlock(client);
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.editorCommands.runMenuCommand('image-rotate-right');
      editor.editorCommands.runMenuCommand('image-flip-vertical');
    })()`);
    const oriented = await waitForImagePayload(
      client,
      (payload) => payload.rotation === 90 && payload.flipVertical === true,
      'rotated image',
    );
    assert.equal(oriented.rotation, 90);
    assert.equal(oriented.flipVertical, true);
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.editorCommands.applyImageAlt('Figure 2: greenhouse rows in late spring');
    })()`);
    const alt = await evaluate(client, `(() => {
      const img = document.querySelector('.image-block-img');
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      return {
        domAlt: img?.alt ?? null,
        stored: (() => {
          let value = null;
          view.state.doc.forEach((node) => {
            if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
              try {
                value = JSON.parse(node.attrs.payload).alt;
              } catch {
                value = null;
              }
            }
          });
          return value;
        })(),
      };
    })()`);
    assert.equal(alt.domAlt, 'Figure 2: greenhouse rows in late spring');
    assert.equal(alt.stored, 'Figure 2: greenhouse rows in late spring');
  } finally {
    await finish();
    await rm(work, { recursive: true, force: true });
  }
});

const TOOLBAR_LAYOUT = `(() => {
  const pill =
    document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Image"]')
    ?? document.querySelector('.image-block > .bubble:not(.image-drawing-toolbar)');
  const frame = document.querySelector('.image-block-frame');
  const caretHidden = document.querySelector('[data-hide-caret="image"]') !== null;
  if (!pill || !frame) {
    return { ok: false, reason: 'toolbar or frame missing' };
  }
  const docked = pill.classList.contains('bubble--docked') || pill.closest('[data-global-toolbar-row]') !== null;
  const shown = pill.classList.contains('bubble--shown') && getComputedStyle(pill).display !== 'none';
  const pillRect = pill.getBoundingClientRect();
  const frameRect = frame.getBoundingClientRect();
  const pad = 1;
  const controls = [...pill.querySelectorAll('.bubble-btn')];
  const overflowHost = pill.querySelector('.bubble-overflow');
  const insidePill = controls.every((el) => {
    const r = el.getBoundingClientRect();
    return (
      r.left >= pillRect.left - pad
      && r.right <= pillRect.right + pad
      && r.top >= pillRect.top - pad
      && r.bottom <= pillRect.bottom + pad
    );
  }) || overflowHost !== null;
  const tolerance = 2;
  const above = pillRect.bottom <= frameRect.top + tolerance;
  const below = pillRect.top >= frameRect.bottom - tolerance;
  const clearOfImage = docked || above || below;
  const compactPill = pillRect.width <= frameRect.width + tolerance;
  return {
    ok: shown && caretHidden && (docked || clearOfImage) && (insidePill || overflowHost !== null || compactPill),
    docked,
    shown,
    insidePill,
    clearOfImage,
    caretHidden,
    pillWidth: pillRect.width,
    frameWidth: frameRect.width,
    pillBottom: pillRect.bottom,
    frameTop: frameRect.top,
  };
})()`;

const FRAME_LEFT_ALIGN = `(() => {
  const frame = document.querySelector('.image-block-frame');
  const paragraph = document.querySelector('.ProseMirror p');
  if (!frame || !paragraph) {
    return { ok: false, reason: 'frame or paragraph missing' };
  }
  const frameLeft = frame.getBoundingClientRect().left;
  const paragraphLeft = paragraph.getBoundingClientRect().left;
  return {
    ok: Math.abs(frameLeft - paragraphLeft) <= 1,
    frameLeft,
    paragraphLeft,
    delta: frameLeft - paragraphLeft,
  };
})()`;

async function deselectImage(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const index = editor.editorCommands.blockSnapshot().findIndex((block) => block.type !== 'image');
    if (index >= 0) {
      editor.editorCommands.focusBlock(index, 0);
    }
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 100));
}

async function dragImageWidth(client, targetWidthIn) {
  await evaluate(client, `(() => {
    const targetWidth = ${JSON.stringify(targetWidthIn)};
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    let width = targetWidth;
    view.state.doc.forEach((node) => {
      if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
        try {
          width = JSON.parse(node.attrs.payload).width;
        } catch (error) {
          width = targetWidth;
        }
      }
    });
    const handle = document.querySelector('.image-resize-se');
    if (!handle) {
      throw new Error('resize handle missing');
    }
    const rect = handle.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    const deltaPx = (width - targetWidth) * 96;
    handle.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, button: 0, clientX: startX, clientY: startY, pointerId: 8, pointerType: 'mouse',
    }));
    handle.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, clientX: startX - deltaPx, clientY: startY, pointerId: 8, pointerType: 'mouse',
    }));
    handle.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, clientX: startX - deltaPx, clientY: startY, pointerId: 8, pointerType: 'mouse',
    }));
    return { from: width, to: targetWidth, deltaPx };
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 200));
}

test('toolbar pill contains controls and stays off the image at half and minimum width', { timeout: 60_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-image-toolbar-'));
  const pngPath = path.join(work, 'landscape.png');
  await writeFile(pngPath, landscapeSamplePng(320, 200));
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-toolbar-app-'));
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const client = await launchEditor(session, port, { OBELISK_IMAGE_PICK_PATH: pngPath });
    await insertImage(client);
    const fullUnselected = await evaluate(client, FRAME_LEFT_ALIGN);
    assert.equal(fullUnselected.ok, true, JSON.stringify(fullUnselected));
    await selectImageBlock(client);
    const fullSelected = await evaluate(client, FRAME_LEFT_ALIGN);
    assert.equal(fullSelected.ok, true, JSON.stringify(fullSelected));
    const imageBefore = await evaluate(client, IMAGE_PAYLOAD);
    await dragImageWidth(client, Math.max(0.25, imageBefore.width * 0.5));
    await selectImageBlock(client);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const halfLayout = await evaluate(client, TOOLBAR_LAYOUT);
    assert.equal(halfLayout.ok, true, JSON.stringify(halfLayout));
    const halfSelected = await evaluate(client, FRAME_LEFT_ALIGN);
    assert.equal(halfSelected.ok, true, JSON.stringify(halfSelected));
    await deselectImage(client);
    const halfUnselected = await evaluate(client, FRAME_LEFT_ALIGN);
    assert.equal(halfUnselected.ok, true, JSON.stringify(halfUnselected));
    await dragImageWidth(client, 0.25);
    await selectImageBlock(client);
    const minLayout = await evaluate(client, TOOLBAR_LAYOUT);
    assert.equal(minLayout.ok, true, JSON.stringify(minLayout));
    const minSelected = await evaluate(client, FRAME_LEFT_ALIGN);
    assert.equal(minSelected.ok, true, JSON.stringify(minSelected));
    await deselectImage(client);
    const minUnselected = await evaluate(client, FRAME_LEFT_ALIGN);
    assert.equal(minUnselected.ok, true, JSON.stringify(minUnselected));
  } finally {
    await finish();
    await rm(work, { recursive: true, force: true });
  }
});