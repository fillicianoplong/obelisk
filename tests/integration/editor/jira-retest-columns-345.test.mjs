import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

test.afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 2000));
});
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { blockId, emptyManifest, minimalDocument } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluate,
  evaluateOnSession,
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

async function launchEditor(t) {
  const port = await freePort();
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obk-columns-345-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((p) => p.type === 'page' && p.webSocketDebuggerUrl);
          if (pages.length !== 1) return null;
          session.client = openCdp(pages[0].webSocketDebuggerUrl);
          return evaluate(session.client, READY);
        },
        20_000,
      );
    },
  });
  return { port, session };
}

async function readColumnsPayload(client) {
  return evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    for (let index = 0; index < view.state.doc.childCount; index += 1) {
      const node = view.state.doc.child(index);
      if (node.attrs.blockType === 'columns') {
        return JSON.parse(node.attrs.payload);
      }
    }
    return null;
  })()`);
}

async function columnLayout(client) {
  return evaluate(client, `(() => {
    const shells = [...document.querySelectorAll('.column-shell')].map((shell) => ({
      flex: shell.style.flex,
      texts: [...shell.querySelectorAll('[data-nested-editable]')].map((field) => field.textContent),
    }));
    return shells;
  })()`);
}

test('OBL-345: columns support typing, resize, caret moves, and save-reopen layout', { timeout: 180_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obk-columns-345-work-'));
  const obkPath = path.join(work, 'columns-layout.obk');
  const { port, session } = await launchEditor(t);
  const client = session.client;

  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-columns')`);
  await sleep(400);

  const fieldPoints = await evaluate(client, `(() => [...document.querySelectorAll('.columns-block [data-nested-editable]')].map((field) => {
    const rect = field.getBoundingClientRect();
    return { x: Math.round(rect.left + 12), y: Math.round(rect.top + rect.height / 2) };
  }))()`);
  assert.ok(fieldPoints.length >= 2);
  for (let index = 0; index < fieldPoints.length; index += 1) {
    const point = fieldPoints[index];
    await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await sleep(80);
    await client.send('Input.insertText', { text: 'Col' + (index + 1) });
    await sleep(80);
  }
  const typed = await evaluate(client, `(() => [...document.querySelectorAll('.columns-block [data-nested-editable]')].map((field) => field.textContent))()`);
  typed.forEach((text, index) => assert.equal(text, 'Col' + (index + 1)));

  const caretKeys = await evaluate(client, `(() => {
    const fields = [...document.querySelectorAll('.columns-block [data-nested-editable]')];
    const col0 = fields[0];
    const col1 = fields[1];
    if (!(col0 instanceof HTMLElement) || !(col1 instanceof HTMLElement)) {
      return { ok: false, reason: 'fields missing' };
    }
    const doc = col0.ownerDocument;
    const placeEnd = (field) => {
      field.focus();
      const range = doc.createRange();
      range.selectNodeContents(field);
      range.collapse(false);
      const sel = doc.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    };
    const placeStart = (field) => {
      field.focus();
      const range = doc.createRange();
      range.setStart(field.firstChild ?? field, 0);
      range.collapse(true);
      const sel = doc.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    };
    const activeFieldIndex = () => fields.findIndex((field) => field === doc.activeElement);
    placeEnd(col0);
    col0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
    const afterRight = activeFieldIndex();
    placeStart(col1);
    col1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true, cancelable: true }));
    const afterLeftBetween = activeFieldIndex();
    placeEnd(col0);
    const len = (col0.textContent ?? '').length;
    if (col0.firstChild?.nodeType === 3 && len > 1) {
      const range = doc.createRange();
      range.setStart(col0.firstChild, len - 1);
      range.collapse(true);
      const sel = doc.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    col0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true, cancelable: true }));
    const afterLeftWithin = activeFieldIndex();
    return {
      ok: afterRight === 1 && afterLeftBetween === 0 && afterLeftWithin === 0,
      afterRight,
      afterLeftBetween,
      afterLeftWithin,
    };
  })()`);
  assert.equal(caretKeys.ok, true, JSON.stringify(caretKeys));

  const gutter = await evaluate(client, `(() => {
    const gutter = document.querySelector('.column-resize-gutter');
    if (!gutter) return null;
    const rect = gutter.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  assert.ok(gutter, 'resize gutter missing');
  const beforeShares = (await readColumnsPayload(client)).columns.map((c) => c.share);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: gutter.x, y: gutter.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: gutter.x, y: gutter.y, button: 'left' });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: gutter.x + 80, y: gutter.y, button: 'left' });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: gutter.x + 80, y: gutter.y, button: 'left' });
  await sleep(400);
  const afterShares = (await readColumnsPayload(client)).columns.map((c) => c.share);
  assert.notDeepEqual(afterShares, beforeShares, 'dragging the gutter should change column shares');

  await evaluate(client, `(() => {
    document.querySelector('[data-region="page-editor"]')?.blur();
    document.body.focus();
    return true;
  })()`);
  await sleep(300);
  const payload = await readColumnsPayload(client);
  assert.ok(payload);
  const document = minimalDocument([{
    type: 'columns',
    id: blockId(3),
    columns: payload.columns,
  }]);
  const encoded = await encodeObk(document, emptyManifest('0.1.91.0'));
  assert.equal(encoded.ok, true, encoded.message);
  await writeFile(obkPath, encoded.bytes);

  await session.child.kill();
  await sleep(300);

  const reopenDir = await mkdtemp(path.join(tmpdir(), 'obk-columns-345-reopen-'));
  const reopenSession = { child: undefined, client: undefined, userDataDir: reopenDir };
  bindLaunchedApp(t, reopenSession);
  const reopenPort = await freePort();
  reopenSession.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', obkPath, `--remote-debugging-port=${reopenPort}`, `--user-data-dir=${reopenDir}`],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(reopenPort)).filter((p) => p.type === 'page' && p.webSocketDebuggerUrl);
          if (pages.length !== 1) return null;
          reopenSession.client = openCdp(pages[0].webSocketDebuggerUrl);
          return evaluateOnSession(reopenPort, reopenSession, READY);
        },
        30_000,
      );
    },
  });

  const reopened = await columnLayout(reopenSession.client);
  assert.equal(reopened.length, typed.length);
  reopened.forEach((shell, index) => assert.equal(shell.texts?.[0], 'Col' + (index + 1)));
  const reopenedPayload = await readColumnsPayload(reopenSession.client);
  assert.deepEqual(
    reopenedPayload.columns.map((c) => c.share),
    afterShares,
  );
});