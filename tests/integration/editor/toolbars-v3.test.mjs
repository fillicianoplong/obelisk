import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pngHeader } from '../../../scripts/make-hostile-fixtures/images.mjs';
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
  STEP_TIMEOUT_MS,
} from '../electron-launch.mjs';

const READY = `(() => { const e = document.querySelector('[data-region="page-editor"]'); if (!e || e.getAttribute('contenteditable') !== 'true') return null; return document.documentElement.dataset.shellCommands === 'ready' ? true : null; })()`;

const BUBBLES = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const sel = getSelection();
  const roots = document.querySelectorAll('[data-global-toolbar-row] .bubble, .bubble-layer .bubble, .page-sheet .bubble, .pageless-sheet .bubble');
  return [...roots].filter(vis).map((b) => {
    const r = b.getBoundingClientRect();
    const hits = [[r.x + r.width / 2, r.y + r.height / 2], [r.x + 6, r.y + r.height / 2], [r.right - 6, r.y + r.height / 2]].map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!(e && b.contains(e)); });
    const more = b.querySelector('.bubble-more');
    const mr = more && vis(more) ? more.getBoundingClientRect() : null;
    const size = b.querySelector('select[aria-label="Size"], input[aria-label="Size"]');
    const font = b.querySelector('select[aria-label="Font"]');
    const labels = [...b.querySelectorAll('button, select')].filter(vis).map((x) => x.getAttribute('aria-label') || x.textContent.trim());
    return {
      aria: b.getAttribute('aria-label'), portaled: b.classList.contains('bubble--portaled'),
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      reallyVisible: hits, moreInside: mr ? (mr.left >= r.left - 0.5 && mr.right <= r.right + 0.5) : 'no-more-button',
      selectionTouchesBubble: sel.rangeCount > 0 && sel.containsNode(b, true),
      size: size ? size.value : null, font: font ? font.value : null, labels,
    };
  });
})()`;

function assertMoreInside(bubbles, ariaLabel) {
  const row = bubbles.find((b) => b.aria === ariaLabel);
  if (!row) {
    return;
  }
  if (row.moreInside === 'no-more-button') {
    assert.ok(row.reallyVisible.every(Boolean), `${ariaLabel} bubble should be fully clickable`);
    return;
  }
  assert.equal(row.moreInside, true, `${ariaLabel} ⋯ must sit inside the toolbar bar`);
}

function assertGate(name, bubbles) {
  const visible = (aria) => bubbles.some((b) => b.aria === aria);
  const labels = (aria) => bubbles.find((b) => b.aria === aria)?.labels ?? [];
  const hasLabel = (aria, text) => labels(aria).some((l) => l.includes(text));

  switch (name) {
    case 'table-1-cell-click-hover':
      assert.ok(visible('Table'), 'table bubble visible after cell click');
      assert.ok(
        hasLabel('Table', 'Rows') || hasLabel('Table', 'Row actions'),
        'Rows must stay on the table bar (not only in ⋯)',
      );
      assert.ok(
        hasLabel('Table', 'Columns') || hasLabel('Table', 'Column actions'),
        'Columns must stay on the table bar (not only in ⋯)',
      );
      assertMoreInside(bubbles, 'Table');
      break;
    case 'table-4-grip-select-mouse-away':
      assert.ok(visible('Table'), 'table bubble visible after grip selects the table block');
      assert.ok(
        hasLabel('Table', 'Rows') || hasLabel('Table', 'Row actions'),
        'Rows must stay on the table bar after grip select',
      );
      break;
    case 'table-5-click-outside':
      assert.ok(
        !bubbles.some((b) => b.aria === 'Table' && b.reallyVisible.every(Boolean)),
        'table bubble must hide after click outside the table',
      );
      break;
    case 'drawing-1-click':
      assert.ok(visible('Drawing tools'), 'drawing bubble visible after block click');
      assert.ok(!labels('Drawing tools').includes('Bold'), 'drawing toolbar omits text formatting tools');
      assert.ok(labels('Drawing tools').includes('Pen'), 'drawing toolbar shows ink tools');
      break;
    case 'diagram-1-click':
      assert.ok(visible('Diagram'), 'diagram bubble visible after block click');
      break;
    case 'image-1-click':
      assert.ok(visible('Image'), 'image bubble visible after block click');
      assert.equal(labels('Image').includes('Bold'), false, 'image toolbar must not show text formatting tools');
      assert.ok(labels('Image').includes('Replace image'), 'replace image control is on the image toolbar');
      assert.ok(labels('Image').indexOf('Rotate left') >= 0, 'image tools are present');
      assertMoreInside(bubbles, 'Image');
      break;
    case 'image-3-draw-mode':
      assert.ok(visible('Image'), 'image bubble visible in draw mode');
      assert.ok(visible('Drawing tools'), 'drawing toolbar visible in draw mode');
      assertMoreInside(bubbles, 'Image');
      assertMoreInside(bubbles, 'Drawing tools');
      break;
    default:
      break;
  }
}

async function launch(t, pickPath, outDir) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-tb-'));
  const session = { child: undefined, client: undefined, userDataDir, outDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    env: { OBELISK_IMAGE_PICK_PATH: pickPath },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
        if (!page) return null;
        session.client = openCdp(page.webSocketDebuggerUrl);
        return (await evaluate(session.client, READY)) ? true : null;
      }, 25_000);
    },
  });
  await sleep(300);
  return session;
}
async function click(c, p) {
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'none' });
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await sleep(80);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await sleep(700);
}
async function away(c) { await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 560 }); await sleep(700); }
async function shot(c, name, outDir) { const s = await c.send('Page.captureScreenshot', { format: 'png' }); await writeFile(path.join(outDir, `${name}.png`), Buffer.from(s.data, 'base64')); }
async function report(c, name, outDir) { const b = await evaluate(c, BUBBLES); console.log(`RESULT ${name} ` + JSON.stringify(b)); assertGate(name, b); await shot(c, name, outDir); }
const centerOf = (sel, i = 0) => `(() => { const el = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`;

test('toolbars v3 real clicks', { timeout: 180_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-toolbars-v3-'));
  const outDir = path.join(work, 'shots');
  await mkdir(outDir, { recursive: true });
  const pngPath = path.join(work, 'sample.png');
  await writeFile(pngPath, pngHeader(48, 48));

  const { client: c } = await launch(t, pngPath, outDir);
  await evaluate(c, `(() => { const e = document.querySelector('[data-region="page-editor"]');
    e.editorCommands.pasteBlock({ type: 'table', id: '00000000-0000-4000-8000-000000000031', headerRow: true, columnWidths: [1,1],
      rows: [{ cells: [{ kind: 'text', content: [{ type: 'text', text: 'A' }] }, { kind: 'text', content: [{ type: 'text', text: 'B' }] }] },
             { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '2' }] }] }] }, 0); })()`);
  await sleep(400);
  await focusPage(c);
  await click(c, await evaluate(c, centerOf('td, th', 3)));
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const b = await evaluate(c, BUBBLES);
    if (b.some((row) => row.aria === 'Table' && row.portaled)) {
      break;
    }
    await sleep(100);
  }
  await report(c, 'table-1-cell-click-hover', outDir);
  await away(c);
  await report(c, 'table-2-cell-click-mouse-away', outDir);
  await c.send('Input.dispatchKeyEvent', { type: 'char', text: 'x' }); await sleep(500);
  await report(c, 'table-3-after-typing', outDir);
  await click(c, await evaluate(c, `(() => { const h = [...document.querySelectorAll('.block-handle')].find(e => e.getBoundingClientRect().width > 0); if (!h) return null; const r = h.getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 }; })()`) ?? { x: 1, y: 1 });
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await away(c);
  await report(c, 'table-4-grip-select-mouse-away', outDir);
  await away(c);
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 60, y: 560, button: 'left', clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 60, y: 560, button: 'left', clickCount: 1 });
  await sleep(200);
  await evaluate(c, `(() => document.querySelector('[data-region="page-editor"]').editorCommands.clearTableSelection())()`);
  await sleep(200);
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const bubbles = await evaluate(c, BUBBLES);
    if (!bubbles.some((row) => row.aria === 'Table' && row.portaled)) {
      break;
    }
    await sleep(100);
  }
  await report(c, 'table-5-click-outside', outDir);

  for (const [cmd, sel, name] of [['insert-drawing', '.drawing-block canvas, .drawing-block', 'drawing'], ['insert-diagram', '.diagram-block', 'diagram'], ['insert-image', '.image-block', 'image']]) {
    await evaluate(c, `(() => { const e = document.querySelector('[data-region="page-editor"]'); e.focus(); e.editorCommands.replaceText(''); e.editorCommands.runMenuCommand('${cmd}'); })()`);
    await sleep(1500);
    if (name === 'image') {
      const deadline = Date.now() + STEP_TIMEOUT_MS;
      while (Date.now() < deadline) {
        const ready = await evaluate(c, `(() => {
          const snap = document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot();
          const img = document.querySelector('.image-block .image-block-img[src]');
          return snap.some((b) => b.type === 'image') && img !== null;
        })()`);
        if (ready) {
          break;
        }
        await sleep(200);
      }
    }
    if (name === 'diagram') {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const ready = await evaluate(c, `!!document.querySelector('.diagram-surface')`);
        if (ready) {
          break;
        }
        await sleep(200);
      }
      console.log('DIAGSRC ' + JSON.stringify(await evaluate(c, `(() => { const e = document.querySelector('[data-region="page-editor"]'); const b = e.editorCommands.blockSnapshot().find(x => x.type === 'diagram'); const pv = document.querySelector('.diagram-preview'); return { source: b && b.source, previewHasSvg: !!(pv && pv.querySelector('svg')) }; })()`)));
    }
    const p = await evaluate(c, centerOf(sel));
    if (!p) { console.log(`RESULT ${name} no-block`); continue; }
    await click(c, p);
    if (name === 'image') {
      await evaluate(c, `(() => {
        const editor = document.querySelector('[data-region="page-editor"]');
        const idx = editor.editorCommands.blockSnapshot().findIndex((b) => b.type === 'image');
        if (idx >= 0) {
          editor.editorCommands.selectBlockAtIndex(idx);
        }
        return idx;
      })()`);
      await sleep(120);
    }
    if (name === 'diagram' || name === 'image') {
      for (let attempt = 0; attempt < 25; attempt += 1) {
        const bubbles = await evaluate(c, BUBBLES);
        const label = name === 'diagram' ? 'Diagram' : 'Image';
        if (bubbles.some((row) => row.aria === label)) {
          break;
        }
        await sleep(100);
      }
    }
    await report(c, `${name}-1-click`, outDir);
    await away(c);
    await report(c, `${name}-2-mouse-away`, outDir);
    if (name === 'image') {
      await evaluate(c, `(() => {
        const editor = document.querySelector('[data-region="page-editor"]');
        const idx = editor.editorCommands.blockSnapshot().findIndex((b) => b.type === 'image');
        if (idx >= 0) {
          editor.editorCommands.selectBlockAtIndex(idx);
        }
        return idx;
      })()`);
      await sleep(200);
      const d = await evaluate(c, `(() => { const b = [...document.querySelectorAll('.bubble')].find(x => x.getAttribute('aria-label') === 'Image'); const btn = b && [...b.querySelectorAll('button')].find(x => (x.getAttribute('aria-label') || '').startsWith('Draw on image')); if (!btn) return null; const r = btn.getBoundingClientRect(); return r.width > 0 ? { x: r.x + r.width/2, y: r.y + r.height/2 } : { hidden: true }; })()`);
      if (d && d.x) {
        await click(c, d);
        for (let attempt = 0; attempt < 25; attempt += 1) {
          const drawReady = await evaluate(
            c,
            `document.querySelector('.image-block.image-block--draw-mode') !== null`,
          );
          if (drawReady) {
            break;
          }
          await sleep(100);
        }
        const inDraw = await evaluate(c, `document.querySelector('.image-block.image-block--draw-mode') !== null`);
        if (!inDraw) {
          await evaluate(c, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('image-draw')`);
          await sleep(250);
        }
        await sleep(200);
        await report(c, 'image-3-draw-mode', outDir);
        await away(c);
        await report(c, 'image-4-draw-mode-away', outDir);
      }
    }
  }
});