import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { blockId, emptyManifest, minimalDocument } from '../../../scripts/make-hostile-fixtures/documents.mjs';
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

const PNG = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
), (char) => char.charCodeAt(0));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fullTestObk = path.join(root, 'assets', 'sample-document', 'full-test.obk');

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

const PAINTED = `(async () => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor?.editorView) return null;
  const imageWidths = [];
  for (const img of editor.querySelectorAll('.image-block-img')) {
    if (img.getAttribute('src') && !img.complete) {
      await img.decode().catch(() => {});
    }
    imageWidths.push(img.naturalWidth);
  }
  const canvasWidths = [];
  for (const node of editor.querySelectorAll('.canvas-block svg image')) {
    const href = node.getAttribute('href') || '';
    if (!href.startsWith('blob:') && !href.startsWith('data:')) {
      canvasWidths.push(0);
      continue;
    }
    canvasWidths.push(await new Promise((resolve) => {
      const probe = new Image();
      probe.onload = () => resolve(probe.naturalWidth);
      probe.onerror = () => resolve(0);
      probe.src = href;
    }));
  }
  return { imageWidths, canvasWidths };
})()`;

async function launchFile(t, file) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-bytes-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', file, `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (!page || page.title !== 'Obelisk') return null;
        const client = openCdp(page.webSocketDebuggerUrl);
        const ready = await evaluate(client, READY);
        if (ready !== true) return null;
        session.client = client;
        return true;
      }, 25_000);
    },
  });
  await focusPage(session.client);
  return { session, finish };
}

async function waitForPaint(client, predicate) {
  const deadline = Date.now() + 15_000;
  let painted = null;
  while (Date.now() < deadline) {
    painted = await evaluate(client, PAINTED);
    if (painted && predicate(painted)) {
      return painted;
    }
    await sleep(200);
  }
  return painted;
}

test('image blocks and canvas images keep their bytes and paint after reopen', { timeout: 120_000 }, async (t) => {
  const hash = createHash('sha256').update(PNG).digest('hex');
  const document = minimalDocument([
    {
      type: 'image',
      id: blockId(4),
      sha256: hash,
      width: 1,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'mark',
    },
    {
      type: 'canvas',
      id: blockId(5),
      width: 240,
      height: 160,
      grid: { size: 8, visible: false, snap: true },
      objects: [{
        kind: 'image',
        id: blockId(6),
        x: 8,
        y: 8,
        width: 64,
        height: 64,
        sha256: hash,
        alt: 'mark',
      }],
    },
  ]);
  const manifest = {
    ...emptyManifest('0.1.93.0'),
    images: [{ sha256: hash, type: 'png', bytes: PNG.length, width: 1, height: 1, frames: 1 }],
  };
  const encoded = await encodeObk(document, manifest, [{ sha256: hash, bytes: PNG }]);
  assert.equal(encoded.ok, true, JSON.stringify(encoded));
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-image-bytes-obk-'));
  const file = path.join(dir, 'pictures.obk');
  await writeFile(file, encoded.bytes);

  const first = await launchFile(t, file);
  const opened = await waitForPaint(
    first.session.client,
    (painted) => painted.imageWidths.some((width) => width > 0) && painted.canvasWidths.some((width) => width > 0),
  );
  assert.ok(opened.imageWidths.some((width) => width > 0), `image block did not paint ${JSON.stringify(opened)}`);
  assert.ok(opened.canvasWidths.some((width) => width > 0), `canvas image did not paint ${JSON.stringify(opened)}`);

  await evaluate(first.session.client, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))`);
  await sleep(800);
  const saved = await decodeObk(file);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const packed = saved.packedImages.find((image) => image.sha256 === hash);
  assert.ok(packed, 'image hash was saved without bytes');
  assert.equal(packed.bytes.byteLength, PNG.length, 'saved package kept the hash without the image bytes');
  assert.equal(Buffer.compare(Buffer.from(packed.bytes), Buffer.from(PNG)), 0);
  await first.finish();

  const second = await launchFile(t, file);
  const reopened = await waitForPaint(
    second.session.client,
    (painted) => painted.imageWidths.some((width) => width > 0) && painted.canvasWidths.some((width) => width > 0),
  );
  assert.ok(reopened.imageWidths.some((width) => width > 0), `image block blank after reopen ${JSON.stringify(reopened)}`);
  assert.ok(reopened.canvasWidths.some((width) => width > 0), `canvas image blank after reopen ${JSON.stringify(reopened)}`);
  await second.finish();
});

test('full-test.obk image blocks paint their packaged pictures', { timeout: 120_000 }, async (t) => {
  const launched = await launchFile(t, fullTestObk);
  const painted = await waitForPaint(
    launched.session.client,
    (state) => state.imageWidths.filter((width) => width > 0).length >= 2,
  );
  assert.ok(
    painted.imageWidths.filter((width) => width > 0).length >= 2,
    `full-test pictures did not paint ${JSON.stringify(painted)}`,
  );
  await launched.finish();
});
