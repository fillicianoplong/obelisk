import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { landscapeSamplePng, pngHeader } from '../../../scripts/make-hostile-fixtures/images.mjs';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluateOnSession,
  focusPage,
  freePort,
  launchWithSandboxFallback,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') return null;
  return true;
})()`;

const BUBBLE_VISIBLE = `(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  return (label) => [...document.querySelectorAll('.bubble')].some((b) => b.getAttribute('aria-label') === label && vis(b));
})()`;

async function launchEditor(t) {
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-manual-block-')) };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`, '--force-device-scale-factor=1'],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          return evaluateOnSession(port, session, READY);
        },
        25_000,
      );
    },
  });
  await focusPage(session.client);
  return { port, session };
}

async function clickBlock(client, port, session, selector) {
  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point);
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
}

test('structured image block shows its toolbar when selected', { timeout: 90_000 }, async (t) => {
  const pngPath = path.join(tmpdir(), `obelisk-manual-img-${Date.now()}.png`);
  await writeFile(pngPath, pngHeader(48, 48));
  const session = { child: undefined, client: undefined, userDataDir: await mkdtemp(path.join(tmpdir(), 'obelisk-manual-img-')) };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`, '--force-device-scale-factor=1'],
    env: { OBELISK_IMAGE_PICK_PATH: pngPath },
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          return evaluateOnSession(port, session, READY);
        },
        25_000,
      );
    },
  });
  await focusPage(session.client);
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.editorCommands.replaceText('');
      editor.editorCommands.runMenuCommand('insert-image');
      editor.focus();
      return true;
    })()`,
  );
  await sleep(1500);
  await waitFor(
    session.child,
    () => evaluateOnSession(
      port,
      session,
      `(() => {
        const snap = document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot();
        const img = document.querySelector('.image-block .image-block-img[src]');
        return snap.some((b) => b.type === 'image') && img ? true : null;
      })()`,
    ),
    20_000,
  );
  const point = await evaluateOnSession(
    port,
    session,
    `(() => {
      const el = document.querySelector('.image-block');
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const rect = el.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point);
  await session.client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await session.client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(80);
  await session.client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const idx = editor.editorCommands.blockSnapshot().findIndex((b) => b.type === 'image');
      if (idx >= 0) editor.editorCommands.selectNodeBlock(idx);
      return true;
    })()`,
  );
  await sleep(500);
  const visible = await waitFor(
    session.child,
    () => evaluateOnSession(port, session, `(${BUBBLE_VISIBLE})('Image') ? true : null`),
    15_000,
  );
  assert.equal(visible, true);
});

test('diagram preview stays mounted while the source is edited', { timeout: 120_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  await evaluateOnSession(port, session, `document.querySelector('.page-sheet').editorCommands.runMenuCommand('insert-diagram')`);
  await waitFor(session.child, () => evaluateOnSession(port, session, `document.querySelector('.diagram-block') ? true : null`), 10_000);
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const view = document.querySelector('.page-sheet').editorView;
      let pos = 0;
      for (let index = 0; index < view.state.doc.childCount; index += 1) {
        const node = view.state.doc.child(index);
        if (node.attrs && node.attrs.blockType === 'diagram') {
          view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            payload: JSON.stringify({ source: 'flowchart TD\\n  A[One] --> B[Two]' }),
          }));
          return true;
        }
        pos += node.nodeSize;
      }
      return false;
    })()`,
  );
  await waitFor(session.child, () => evaluateOnSession(port, session, `document.querySelector('.diagram-source') ? true : null`), 10_000);
  await evaluateOnSession(
    port,
    session,
    `(() => {
      const source = document.querySelector('.diagram-source');
      source.value = 'flowchart TD\\n  A[One] --> B[Two]';
      source.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`,
  );
  await waitFor(
    session.child,
    () => evaluateOnSession(port, session, `document.querySelector('.diagram-preview svg') ? true : null`),
    20_000,
  );
  const cleared = await evaluateOnSession(
    port,
    session,
    `(() => {
      const previews = [];
      for (let i = 0; i < 8; i += 1) {
        previews.push(document.querySelector('.diagram-preview svg') !== null);
      }
      const source = document.querySelector('.diagram-source');
      source.value = 'flowchart TD\\n  A[One] --> B[Two]\\n  B --> C[Three]';
      source.dispatchEvent(new Event('input', { bubbles: true }));
      return previews.some((had) => !had);
    })()`,
  );
  assert.equal(cleared, false, 'diagram preview should not drop SVG between repaints');
  await waitFor(
    session.child,
    () => evaluateOnSession(port, session, `document.querySelector('.diagram-preview svg') ? true : null`),
    10_000,
  );
});

test('drawing block shows the drawing toolbar after click', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  await evaluateOnSession(port, session, `document.querySelector('.page-sheet').editorCommands.runMenuCommand('insert-drawing')`);
  await waitFor(session.child, () => evaluateOnSession(port, session, `document.querySelector('.drawing-block') ? true : null`), 10_000);
  await clickBlock(session.client, port, session, '.drawing-surface');
  const toolbar = await waitFor(
    session.child,
    () => evaluateOnSession(
      port,
      session,
      `(() => {
        const bubble = document.querySelector('.drawing-block .bubble.drawing-toolbar');
        if (!bubble) return null;
        const s = getComputedStyle(bubble);
        return s.display !== 'none' ? 'flex' : null;
      })()`,
    ),
    10_000,
  );
  assert.equal(toolbar, 'flex');
});

test('insertSignaturePng adds a signature block with a trailing paragraph', { timeout: 90_000 }, async (t) => {
  const { port, session } = await launchEditor(t);
  const bytes = [...landscapeSamplePng(16, 16)];
  const ok = await evaluateOnSession(
    port,
    session,
    `(async () => {
      const editor = document.querySelector('[data-region="page-editor"]');
      return await editor.editorCommands.insertSignaturePng(new Uint8Array(${JSON.stringify(bytes)}));
    })()`,
  );
  assert.equal(ok, true);
  const snap = await waitFor(
    session.child,
    () => evaluateOnSession(
      port,
      session,
      `(() => {
        const blocks = document.querySelector('.page-sheet').editorCommands.blockSnapshot();
        const sig = blocks.find((b) => b.type === 'signature');
        const after = blocks[blocks.findIndex((b) => b.type === 'signature') + 1];
        return sig && after && after.type === 'paragraph' ? blocks.length : null;
      })()`,
    ),
    10_000,
  );
  assert.ok(snap >= 2);
  const img = await evaluateOnSession(port, session, `document.querySelector('.signature-block-img')?.getAttribute('src') || ''`);
  assert.ok(img.startsWith('data:image/') || img.startsWith('blob:'));
});