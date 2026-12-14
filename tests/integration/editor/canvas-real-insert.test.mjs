import assert from 'node:assert/strict';
import { deflateSync, crc32 } from 'node:zlib';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluate,
  focusPage,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fullTestObk = path.join(root, 'tests', 'fixtures', 'layered-sample.obk');

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0);
  return Buffer.concat([length, name, data, crc]);
}

function rgbPng(width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3, 40);
    row[0] = 0;
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(Buffer.concat(rows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function launchEditor(t, { args = [], env = {} } = {}) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-canvas-real-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', ...args, `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ELECTRON_DISABLE_GPU: '1', ...env },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (!page || page.title !== 'Obelisk') return null;
        const client = openCdp(page.webSocketDebuggerUrl);
        const ready = await evaluate(client, READY);
        if (ready !== true) return null;
        session.client = client;
        return true;
      }, 30_000);
    },
  });
  await focusPage(session.client);
  await evaluate(session.client, 'window.resizeTo(1440, 900)');
  await sleep(200);
  return session;
}

async function click(client, point, { clickCount = 1 } = {}) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount,
  });
}

async function drag(client, from, to) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: to.x, y: to.y, button: 'left', buttons: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1,
  });
}

async function toolbarPoint(client, label) {
  return evaluate(client, `(() => {
    const toolbar = document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown');
    const visible = [...(toolbar?.querySelectorAll('button') ?? [])].find((button) => {
      if (button.getAttribute('aria-label') !== ${JSON.stringify(label)}) return false;
      if (button.closest('.overflow-menu, .bubble-slot--hidden')) return false;
      const rect = button.getBoundingClientRect();
      return rect.width > 4 && rect.height > 4;
    });
    if (visible) {
      const rect = visible.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    }
    const more = toolbar?.querySelector('button[aria-label="More"]');
    const rect = more?.getBoundingClientRect();
    if (!rect || rect.width < 4 || more.closest('.bubble-slot--hidden')) return null;
    return { more: true, x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
}

async function clickToolbar(client, label) {
  const point = await toolbarPoint(client, label);
  assert.ok(point, `${label} is not on the graphics toolbar`);
  if (point.more === true) {
    await click(client, point);
    await sleep(150);
    const item = await evaluate(client, `(() => {
      const menu = document.querySelector('.overflow-menu[aria-label="Graphics overflow"]');
      const button = [...(menu?.querySelectorAll('button') ?? [])].find((node) => (node.textContent || '').includes(${JSON.stringify(label)}));
      const rect = button?.getBoundingClientRect();
      if (!rect || rect.width < 4) return null;
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`);
    assert.ok(item, `${label} is missing from the graphics overflow menu`);
    await click(client, item);
    return;
  }
  await click(client, point);
}

function stageScript(ordinal) {
  return `(() => {
    const stage = document.querySelectorAll('.canvas-block .canvas-objects-stage')[${ordinal}];
    if (!stage) return null;
    stage.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = stage.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  })()`;
}

async function stageBox(client, ordinal = 0) {
  const box = await evaluate(client, stageScript(ordinal));
  assert.ok(box && box.width > 40, 'canvas stage is not on screen');
  return box;
}

function ratioPoint(box, xRatio, yRatio) {
  return {
    x: Math.round(box.x + box.width * xRatio),
    y: Math.round(box.y + box.height * yRatio),
  };
}

const CANVASES = `(() => {
  const view = document.querySelector('[data-region="page-editor"]')?.editorView;
  if (!view) return null;
  const canvases = [];
  for (let index = 0; index < view.state.doc.childCount; index += 1) {
    const node = view.state.doc.child(index);
    if (node.attrs.blockType !== 'canvas') continue;
    const payload = JSON.parse(node.attrs.payload);
    canvases.push({
      kinds: payload.objects.map((object) => object.kind),
      objects: payload.objects,
      width: payload.width,
      height: payload.height,
    });
  }
  return canvases;
})()`;

test('toolbar image insert avoids the pen, rectangle, and signature', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-canvas-png-'));
  const pngPath = path.join(dir, 'wide.png');
  await writeFile(pngPath, rgbPng(640, 400));
  const session = await launchEditor(t, { env: { OBELISK_IMAGE_PICK_PATH: pngPath } });
  const client = session.client;
  const inserted = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('');
    editor.editorCommands.runMenuCommand('insert-canvas');
    return document.querySelector('.canvas-block .canvas-objects-stage') !== null;
  })()`);
  assert.equal(inserted, true);
  await sleep(300);
  let box = await stageBox(client);
  await click(client, ratioPoint(box, 0.5, 0.5));
  await sleep(200);
  await clickToolbar(client, 'Pen');
  await sleep(100);
  box = await stageBox(client);
  await drag(client, ratioPoint(box, 0.38, 0.42), ratioPoint(box, 0.62, 0.62));
  await sleep(200);
  await clickToolbar(client, 'Rectangle');
  await sleep(100);
  box = await stageBox(client);
  await drag(client, ratioPoint(box, 0.12, 0.12), ratioPoint(box, 0.42, 0.38));
  await sleep(200);
  await clickToolbar(client, 'Signature');
  await sleep(300);
  const typeTab = await evaluate(client, `(() => {
    const button = [...document.querySelectorAll('.signature-dialog button')].find((node) => node.textContent?.trim() === 'Type');
    const rect = button?.getBoundingClientRect();
    if (!rect) return null;
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(typeTab, 'Signature toolbar button did not open the signature dialog');
  await click(client, typeTab);
  await sleep(100);
  const field = await evaluate(client, `(() => {
    const input = document.querySelector('#signature-type-text');
    const rect = input?.getBoundingClientRect();
    if (!rect) return null;
    return { x: Math.round(rect.left + 12), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(field, 'signature type field missing');
  await click(client, field);
  await client.send('Input.insertText', { text: 'Ada' });
  await sleep(100);
  const ok = await evaluate(client, `(() => {
    const button = document.querySelector('.signature-dialog-button-primary');
    const rect = button?.getBoundingClientRect();
    if (!rect || button.textContent?.trim() !== 'OK') return null;
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(ok, 'signature dialog has no OK button');
  await click(client, ok);
  await sleep(400);
  const before = await evaluate(client, CANVASES);
  assert.equal(before[0].kinds.filter((kind) => kind === 'stroke').length, 1, JSON.stringify(before[0].kinds));
  assert.equal(before[0].kinds.filter((kind) => kind === 'shape').length, 1, JSON.stringify(before[0].kinds));
  assert.equal(before[0].kinds.filter((kind) => kind === 'signature').length, 1, JSON.stringify(before[0].kinds));
  await clickToolbar(client, 'Image');
  const after = await waitFor(session.child, async () => {
    const canvases = await evaluate(client, CANVASES);
    const image = canvases?.[0]?.objects?.find((object) => object.kind === 'image');
    return image ? canvases[0] : null;
  }, 8_000);
  const image = after.objects.find((object) => object.kind === 'image');
  const others = after.objects.filter((object) => object !== image);
  for (const object of others) {
    const bounds = boundsOf(object);
    const overlaps = image.x < bounds.x + bounds.width
      && image.x + image.width > bounds.x
      && image.y < bounds.y + bounds.height
      && image.y + image.height > bounds.y;
    assert.equal(overlaps, false, JSON.stringify({ image, object: object.kind, bounds }));
  }
});

test('migrated sample canvas inserts from the toolbar and lightens default connector ink', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-canvas-png-'));
  const pngPath = path.join(dir, 'wide.png');
  await writeFile(pngPath, rgbPng(80, 40));
  const session = await launchEditor(t, {
    args: [fullTestObk],
    env: { OBELISK_IMAGE_PICK_PATH: pngPath },
  });
  const client = session.client;
  let opened = null;
  try {
    opened = await waitFor(session.child, async () => evaluate(client, `(() => {
      const tab = document.querySelector('[role="tablist"] [role="tab"]');
      if (tab?.getAttribute('data-title') !== 'layered-sample.obk') return null;
      const canvases = (${CANVASES});
      return canvases && canvases.length >= 2 ? canvases.map((canvas) => canvas.kinds) : null;
    })()`), 20_000);
  } catch (error) {
    const probe = await evaluate(client, `(() => {
      const tab = document.querySelector('[role="tablist"] [role="tab"]');
      return {
        title: tab?.getAttribute('data-title') ?? null,
        text: tab?.textContent?.trim() ?? null,
        editor: document.querySelector('[data-region="page-editor"]') !== null,
        canvases: document.querySelectorAll('.canvas-block').length,
        blockTypes: (() => {
          const view = document.querySelector('[data-region="page-editor"]')?.editorView;
          if (!view) return null;
          return Array.from({ length: view.state.doc.childCount }, (_, index) => view.state.doc.child(index).attrs.blockType || view.state.doc.child(index).type.name);
        })(),
      };
    })()`);
    throw new Error(`${error instanceof Error ? error.message : error}\n${JSON.stringify(probe)}`);
  }
  assert.ok(opened.length >= 2, JSON.stringify(opened));
  await evaluate(client, `document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(200);
  const emptyAt = opened.findIndex((kinds) => kinds.length === 0);
  assert.ok(emptyAt >= 0, `expected an empty migrated diagram canvas, got ${JSON.stringify(opened)}`);
  const box = await stageBox(client, emptyAt);
  await click(client, ratioPoint(box, 0.2, 0.2));
  await sleep(250);
  const toolbar = await evaluate(client, `document.querySelector('[data-global-toolbar-row] .bubble[aria-label="Graphics"].bubble--shown') !== null`);
  assert.equal(toolbar, true, 'migrated canvas did not show the graphics toolbar');
  await clickToolbar(client, 'Connector');
  await sleep(100);
  const live = await stageBox(client, emptyAt);
  await drag(client, ratioPoint(live, 0.2, 0.3), ratioPoint(live, 0.7, 0.55));
  await sleep(250);
  const painted = await evaluate(client, `(() => {
    const surface = document.querySelectorAll('.canvas-block .canvas-surface')[${emptyAt}];
    const line = surface?.querySelector('line');
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    let stored = null;
    let seen = 0;
    for (let index = 0; index < view.state.doc.childCount; index += 1) {
      const node = view.state.doc.child(index);
      if (node.attrs.blockType !== 'canvas') continue;
      if (seen === ${emptyAt}) {
        stored = JSON.parse(node.attrs.payload).objects.find((object) => object.kind === 'connector')?.stroke ?? null;
        break;
      }
      seen += 1;
    }
    return {
      shown: line?.getAttribute('stroke') ?? null,
      stored,
    };
  })()`);
  assert.equal(painted.stored, '#1F2630', JSON.stringify(painted));
  assert.equal(painted.shown?.toLowerCase(), '#dadada', JSON.stringify(painted));
  await evaluate(client, `(() => {
    const menu = document.querySelector('.diagram-arrow-menu');
    if (menu) menu.hidden = true;
  })()`);
  const before = await evaluate(client, CANVASES);
  await clickToolbar(client, 'Image');
  const withImage = await waitFor(session.child, async () => {
    const canvases = await evaluate(client, CANVASES);
    const count = canvases?.[emptyAt]?.objects?.filter((object) => object.kind === 'image').length ?? 0;
    const previous = before[emptyAt].objects.filter((object) => object.kind === 'image').length;
    return count > previous ? canvases : null;
  }, 8_000);
  assert.ok(withImage[emptyAt].objects.some((object) => object.kind === 'image'), 'Image toolbar button added nothing');
  await clickToolbar(client, 'Signature');
  let dialog = null;
  try {
    dialog = await waitFor(session.child, async () => evaluate(client, `(() => {
      const title = [...document.querySelectorAll('h2')].find((node) => (node.textContent || '').trim() === 'Signature');
      return title ? true : null;
    })()`), 8_000);
  } catch (error) {
    const probe = await evaluate(client, `(() => {
      const toolbar = document.querySelector('[data-global-toolbar-row] .bubble.bubble--shown');
      return {
        toolbar: toolbar?.getAttribute('aria-label') ?? null,
        titles: [...document.querySelectorAll('h2')].map((node) => node.textContent?.trim()).slice(0, 6),
        dialogs: document.querySelectorAll('[role="dialog"]').length,
      };
    })()`);
    throw new Error(`Signature dialog missing ${JSON.stringify(probe)}`);
  }
  assert.equal(dialog, true, 'Signature toolbar button did not open the signature dialog');
  const typeTab = await evaluate(client, `(() => {
    const button = [...document.querySelectorAll('.signature-dialog button')].find((node) => node.textContent?.trim() === 'Type');
    const rect = button?.getBoundingClientRect();
    if (!rect) return null;
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(typeTab, 'signature dialog has no Type tab');
  await click(client, typeTab);
  await sleep(100);
  const field = await evaluate(client, `(() => {
    const input = document.querySelector('#signature-type-text');
    const rect = input?.getBoundingClientRect();
    if (!rect) return null;
    return { x: Math.round(rect.left + 12), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(field, 'signature type field missing');
  await click(client, field);
  await client.send('Input.insertText', { text: 'Ada' });
  await sleep(100);
  const ok = await evaluate(client, `(() => {
    const button = document.querySelector('.signature-dialog-button-primary');
    const rect = button?.getBoundingClientRect();
    if (!rect || button.textContent?.trim() !== 'OK') return null;
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(ok, 'signature dialog has no OK button');
  await click(client, ok);
  const placed = await waitFor(session.child, async () => {
    const canvases = await evaluate(client, CANVASES);
    const signature = canvases?.[emptyAt]?.objects?.find((object) => object.kind === 'signature');
    return signature ? canvases[emptyAt] : null;
  }, 8_000);
  const image = placed.objects.find((object) => object.kind === 'image');
  const signature = placed.objects.find((object) => object.kind === 'signature');
  assert.ok(image && signature, JSON.stringify(placed.kinds));
  const overlaps = signature.x < image.x + image.width
    && signature.x + signature.width > image.x
    && signature.y < image.y + image.height
    && signature.y + signature.height > image.y;
  assert.equal(overlaps, false, JSON.stringify({ image, signature }));
});

function boundsOf(object) {
  if (object.kind === 'stroke') {
    let minX = object.points[0].x;
    let minY = object.points[0].y;
    let maxX = minX;
    let maxY = minY;
    for (const point of object.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    const pad = object.width;
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(8, maxX - minX + pad * 2),
      height: Math.max(8, maxY - minY + pad * 2),
    };
  }
  if (object.kind === 'connector') {
    return {
      x: Math.min(object.x1, object.x2),
      y: Math.min(object.y1, object.y2),
      width: Math.max(8, Math.abs(object.x2 - object.x1)),
      height: Math.max(8, Math.abs(object.y2 - object.y1)),
    };
  }
  return { x: object.x, y: object.y, width: object.width, height: object.height };
}
