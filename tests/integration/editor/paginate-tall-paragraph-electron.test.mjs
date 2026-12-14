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

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  if (document.querySelector('[data-page="start"]') && !document.querySelector('[data-region="page-editor"]')) {
    document.querySelector('.start-action-primary')?.click();
  }
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

const PHASE1 = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const viewMode = document.querySelector('.page-region')?.getAttribute('data-page-view');
  if (viewMode !== 'pages') return { ok: false, reason: 'not-pages-view', viewMode };
  const short = [];
  for (let i = 0; i < 20; i += 1) short.push(\`Short line \${i}.\`);
  short.push('placeholder');
  editor.editorCommands.replaceText(short.join('\\n'));
  return {
    ok: true,
    blocks: editor.editorView.state.doc.childCount,
    snap: editor.editorCommands.pageSnapshot(),
  };
})()`;

const PHASE2 = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor.editorView;
  const words = [];
  for (let w = 0; w < 1540; w += 1) words.push(\`word\${w}\`);
  const longText = words.join(' ');
  const lastIndex = view.state.doc.childCount - 1;
  let blockPos = 0;
  view.state.doc.forEach((child, offset, index) => {
    if (index === lastIndex) blockPos = offset;
  });
  const block = view.state.doc.child(lastIndex);
  view.dispatch(view.state.tr.replaceWith(blockPos + 1, blockPos + block.nodeSize - 1, view.state.schema.text(longText)));
  return { ok: true, longChars: longText.length };
})()`;

const SNAPSHOT = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor.editorView;
  const report = editor.editorCommands.pageSnapshot();
  const frames = document.querySelectorAll('.page-frame[data-page]').length;
  const status = document.querySelector('[data-status-item="page"]')?.textContent || '';
  const lastIndex = view.state.doc.childCount - 1;
  let lastPos = 0;
  view.state.doc.forEach((child, offset, index) => {
    if (index === lastIndex) lastPos = offset;
  });
  const lastDom = view.nodeDOM(lastPos);
  const lastRect = lastDom instanceof HTMLElement ? lastDom.getBoundingClientRect() : null;
  return {
    report,
    frames,
    status,
    sheetPageCount: editor.dataset.pageCount,
    spacerCount: view.dom.querySelectorAll('.page-flow-spacer').length,
    lastParagraphHeight: lastRect ? Math.round(lastRect.height) : 0,
  };
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-paginate-tall-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
        if (!page) return null;
        const client = openCdp(page.webSocketDebuggerUrl);
        const ready = await evaluate(client, READY);
        if (ready !== true) return null;
        session.client = client;
        return true;
      }, 120_000);
    },
  });
  return session.client;
}

async function waitForMultiPage(client, maxAttempts = 40) {
  let snap = await evaluate(client, SNAPSHOT);
  for (let attempt = 0; attempt < maxAttempts && (snap.report.pageCount < 2 || snap.frames < 2); attempt += 1) {
    await sleep(100);
    snap = await evaluate(client, SNAPSHOT);
  }
  return snap;
}

test('twenty short lines and a tall paragraph paginate in the live editor', { timeout: 120_000 }, async (t) => {
  const client = await launchEditor(t);
  const phase1 = await evaluate(client, PHASE1);
  assert.equal(phase1.ok, true, JSON.stringify(phase1));
  assert.equal(phase1.blocks, 21);
  await sleep(300);
  const phase2 = await evaluate(client, PHASE2);
  assert.equal(phase2.ok, true);
  await evaluate(
    client,
    `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`,
  );
  let snap = await evaluate(client, SNAPSHOT);
  t.diagnostic(JSON.stringify(snap));
  assert.ok(
    snap.report.pageCount > 1,
    `expected pageCount > 1, got ${JSON.stringify(snap)}`,
  );
  await sleep(200);
  snap = await evaluate(client, SNAPSHOT);
  const status = await evaluate(client, `document.querySelector('[data-status-item="page"]')?.textContent || ''`);
  assert.ok(snap.frames >= 2, JSON.stringify(snap));
  assert.match(status, /of [2-9]/, `status bar: ${status}`);
  assert.ok(snap.lastParagraphHeight > 400, JSON.stringify(snap));
});

test('growing the last block paginates on the async layout pass', { timeout: 120_000 }, async (t) => {
  const client = await launchEditor(t);
  const phase1 = await evaluate(client, PHASE1);
  assert.equal(phase1.ok, true);
  await sleep(300);
  await evaluate(client, PHASE2);
  const snap = await waitForMultiPage(client, 50);
  t.diagnostic(JSON.stringify(snap));
  assert.ok(snap.report.pageCount > 1, JSON.stringify(snap));
  assert.ok(Number(snap.sheetPageCount) > 1, JSON.stringify(snap));
  assert.ok(snap.frames >= 2, JSON.stringify(snap));
  assert.match(snap.status, /of [2-9]/, JSON.stringify(snap));
});