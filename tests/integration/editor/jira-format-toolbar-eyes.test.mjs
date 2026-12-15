import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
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
  sleep,
  waitFor,
  focusPage,
} from '../electron-launch.mjs';
import { focusEditorSurface, typeText } from './cdp-editor.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

async function launchSession(t, env = {}) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-eyes-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    env,
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
        if (!page) {
          return null;
        }
        session.client = openCdp(page.webSocketDebuggerUrl);
        return (await evaluate(session.client, READY)) ? true : null;
      }, 25_000);
    },
  });
  await sleep(300);
  return session.client;
}

async function clickAt(client, point) {
  await focusPage(client);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await client.send('Input.dispatchMouseEvent', {
      type,
      x: point.x,
      y: point.y,
      button: 'left',
      clickCount: 1,
    });
  }
  await sleep(400);
}

test('OBL-296: normal theme code blocks use distinct token colors', { timeout: 90_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.documentElement.removeAttribute('data-forced-colors')`);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('block-turn-into-code')`);
  await sleep(300);
  await focusEditorSurface(client);
  await typeText(client, 'const answer = 42; // note');
  await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    view.state.doc.descendants((node, pos) => {
      if (node.type.name === 'code_block') {
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: 'javascript' }));
        return false;
      }
      return undefined;
    });
    return true;
  })()`);
  await sleep(300);
  const colors = await evaluate(client, `(() => {
    const pre = document.querySelector('pre[data-code-block]');
    if (!pre) return null;
    const keyword = pre.querySelector('.code-token-keyword');
    const comment = pre.querySelector('.code-token-comment');
    if (!keyword || !comment) return { missing: true };
    const kw = getComputedStyle(keyword).color;
    const cm = getComputedStyle(comment).color;
    return { kw, cm, same: kw === cm };
  })()`);
  assert.ok(colors && !colors.missing, JSON.stringify(colors));
  assert.equal(colors.same, false);
});

test('OBL-278: selected highlight swatch keeps its fill colour', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await focusEditorSurface(client);
  await typeText(client, 'Highlight me');
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor.querySelector('p'));
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    return true;
  })()`);
  await sleep(200);
  const btnPoint = await evaluate(client, `(() => {
    const row = document.querySelector('[data-global-toolbar-row]');
    const bubble = row && [...row.querySelectorAll('.bubble')].find((b) => b.getBoundingClientRect().width > 0);
    const btn = bubble && [...bubble.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').includes('Highlight'));
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(btnPoint);
  await clickAt(client, btnPoint);
  await sleep(300);
  const swatchStyle = await evaluate(client, `(() => {
    const menu = document.querySelector('.bubble-color-menu:not([hidden])');
    if (!menu) return null;
    const swatch = menu.querySelector('.bubble-color-swatch.is-selected, .bubble-color-swatch[aria-selected="true"]')
      ?? menu.querySelector('.bubble-color-swatch');
    if (!swatch) return null;
    const bg = getComputedStyle(swatch).backgroundColor;
    const selected = swatch.classList.contains('is-selected') || swatch.getAttribute('aria-selected') === 'true';
    return { bg, selected, boxShadow: getComputedStyle(swatch).boxShadow };
  })()`);
  assert.ok(swatchStyle?.bg, 'highlight swatch menu');
  assert.notEqual(swatchStyle.bg, 'rgba(0, 0, 0, 0)');
});

test('OBL-332: drawing toolbar exposes one pen-size control, not duplicate chevrons', { timeout: 90_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-drawing')`);
  await sleep(600);
  const point = await evaluate(client, `(() => {
    const pad = document.querySelector('.drawing-block .drawing-pad-host');
    if (!pad) return null;
    const r = pad.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(point, 'drawing pad host');
  await clickAt(client, point);
  const counts = await evaluate(client, `(() => {
    const row = document.querySelector('[data-global-toolbar-row]');
    const bubble = row && [...row.querySelectorAll('.bubble')].find((b) => b.getAttribute('aria-label') === 'Drawing tools');
    if (!bubble) return null;
  const penMenus = [...bubble.querySelectorAll('button')].filter((b) => /pen/i.test(b.getAttribute('aria-label') || ''));
    const chevrons = [...bubble.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || '').includes('Pen size'));
    return { penMenus: penMenus.length, penSizeButtons: chevrons.length };
  })()`);
  assert.ok(counts);
  assert.ok(counts.penSizeButtons <= 1, JSON.stringify(counts));
});

test('OBL-291/286: docked image toolbar is a single bubble in the global row', { timeout: 120_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-img-row-'));
  const pngPath = path.join(work, 'img.png');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(pngPath, landscapeSamplePng(180, 100));
  const client = await launchSession(t, { OBELISK_IMAGE_PICK_PATH: pngPath });
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-image')`);
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const ready = await evaluate(client, `document.querySelector('.image-block .image-block-img[src]') !== null`);
    if (ready) break;
    await sleep(200);
  }
  const imgPoint = await evaluate(client, `(() => {
    const img = document.querySelector('.image-block-img');
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(imgPoint);
  await clickAt(client, imgPoint);
  const row = await evaluate(client, `(() => {
    const bar = document.querySelector('[data-global-toolbar-row]');
    if (!bar) return null;
    const imageBubbles = [...bar.querySelectorAll('.bubble')].filter((b) => b.getAttribute('aria-label') === 'Image'
      && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0);
    return { count: imageBubbles.length, hasFont: [...bar.querySelectorAll('.bubble')].some((b) => [...b.querySelectorAll('button')].some((btn) => btn.getAttribute('aria-label') === 'Font')) };
  })()`);
  assert.equal(row.count, 1);
  assert.equal(row.hasFont, false);
});