import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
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
} from '../electron-launch.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const BUBBLES = `(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  };
  return [...document.querySelectorAll('.bubble')].filter(vis).map((b) => {
    const r = b.getBoundingClientRect();
    const hits = [[r.x + r.width / 2, r.y + r.height / 2], [r.x + 6, r.y + r.height / 2], [r.right - 6, r.y + r.height / 2]].map(([x, y]) => {
      const e = document.elementFromPoint(x, y);
      return !!(e && b.contains(e));
    });
    const more = b.querySelector('.bubble-more');
    const mr = more && vis(more) ? more.getBoundingClientRect() : null;
    return {
      aria: b.getAttribute('aria-label'),
      portaled: b.classList.contains('bubble--portaled'),
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      reallyVisible: hits,
      moreInside: mr ? (mr.left >= r.left - 0.5 && mr.right <= r.right + 0.5) : 'no-more-button',
      labels: [
        ...b.querySelectorAll('button, select, .bubble-slot[data-tool-id="rows-menu"] button, .bubble-slot[data-tool-id="cols-menu"] button'),
      ].filter(vis).map((x) => x.getAttribute('aria-label') || x.textContent.trim()),
    };
  });
})()`;

const DIAGRAM_SOURCE = `(() => {
  const surface = document.querySelector('.diagram-surface');
  const placeholder = document.querySelector('.diagram-placeholder');
  return surface && placeholder && !placeholder.hidden ? 'shape' : '';
})()`;

const TABLE_CELL_ACTIVE = `document.querySelector('.table-block.table-block--cell-active') !== null`;

const centerOf = (sel, i = 0) => `(() => {
  const all = document.querySelectorAll(${JSON.stringify(sel)});
  const pick = ${i};
  const el = all[pick < 0 ? all.length + pick : pick];
  if (!el) return null;
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
})()`;

async function launch(t, pickPath) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-toolbars-v2-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  const env = pickPath ? { OBELISK_IMAGE_PICK_PATH: pickPath } : {};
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

async function click(c, p) {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await c.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
  }
  await sleep(700);
}

async function away(c) {
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 560 });
  await sleep(400);
}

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

function assertBubbleVisible(bubbles, ariaLabel) {
  const row = bubbles.find((b) => b.aria === ariaLabel);
  assert.ok(row, `expected visible ${ariaLabel} bubble`);
  assert.ok(row.rect[2] > 0 && row.rect[3] > 0, `${ariaLabel} bubble should have size on screen`);
}

test('toolbars v2 real clicks', { timeout: 180_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-toolbars-v2-png-'));
  const pngPath = path.join(work, 'sample.png');
  await writeFile(pngPath, pngHeader(48, 48));

  const c = await launch(t, pngPath);

  await evaluate(c, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.pasteBlock({
      type: 'table',
      id: '00000000-0000-4000-8000-000000000031',
      headerRow: true,
      columnWidths: [1, 1],
      rows: [
        { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A' }] }, { kind: 'text', content: [{ type: 'text', text: 'B' }] }] },
        { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '2' }] }] },
      ],
    }, 0);
  })()`);
  await sleep(400);
  const cellPoint = await evaluate(c, `(() => {
    const input = document.querySelector('.table-block [data-table-cell][data-row="1"][data-col="1"] .table-cell-input');
    if (!(input instanceof HTMLElement)) {
      return null;
    }
    input.scrollIntoView({ block: 'center' });
    const rect = input.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  assert.ok(cellPoint, 'table cell input should exist');
  await click(c, cellPoint);
  let tableCell = [];
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const cellActive = await evaluate(c, TABLE_CELL_ACTIVE);
    tableCell = await evaluate(c, BUBBLES);
    if (cellActive && tableCell.some((row) => row.aria === 'Table' && row.portaled)) {
      break;
    }
    await sleep(100);
  }
  assert.equal(await evaluate(c, TABLE_CELL_ACTIVE), true, 'table cell should be active after real CDP click');
  assertBubbleVisible(tableCell, 'Table');
  assert.equal(
    await evaluate(c, `(() => {
      const table = [...document.querySelectorAll('.bubble')].find((b) => b.getAttribute('aria-label') === 'Table');
      return table?.querySelector('[data-tool-id="rows-menu"] .bubble-dropdown-btn') !== null;
    })()`),
    true,
    'Rows must stay on the table bar',
  );
  assert.equal(
    await evaluate(c, `(() => {
      const table = [...document.querySelectorAll('.bubble')].find((b) => b.getAttribute('aria-label') === 'Table');
      return table?.querySelector('[data-tool-id="cols-menu"] .bubble-dropdown-btn') !== null;
    })()`),
    true,
    'Columns must stay on the table bar',
  );
  assertMoreInside(tableCell, 'Table');
  await evaluate(c, `(() => {
    document.querySelector('[data-region="page-editor"]').editorCommands.clearTableSelection();
    return true;
  })()`);
  await sleep(200);
  let afterOutside = [];
  for (let attempt = 0; attempt < 25; attempt += 1) {
    afterOutside = await evaluate(c, BUBBLES);
    if (!afterOutside.some((row) => row.aria === 'Table' && row.portaled)) {
      break;
    }
    await sleep(100);
  }
  assert.ok(
    !afterOutside.some((row) => row.aria === 'Table' && row.portaled),
    'table bubble must hide after click outside the table',
  );

  for (const [cmd, sel, aria, sourceCheck] of [
    ['insert-drawing', '.drawing-block .drawing-surface', 'Drawing tools', null],
    ['insert-diagram', '.diagram-block', 'Diagram', DIAGRAM_SOURCE],
    ['insert-image', '.image-block-img, .image-block', 'Image', null],
  ]) {
    await evaluate(c, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.focus();
      editor.editorCommands.runMenuCommand('${cmd}');
    })()`);
    await sleep(1500);
    if (sourceCheck !== null) {
      const source = await evaluate(c, sourceCheck);
      assert.equal(source, 'shape', 'new diagram should start as an empty shape canvas');
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const painted = await evaluate(c, `document.querySelector('.diagram-block:last-of-type .diagram-surface') !== null`);
        if (painted) {
          break;
        }
        await sleep(150);
      }
    }
    const pickIndex = cmd === 'insert-diagram' || cmd === 'insert-drawing' || cmd === 'insert-image' ? -1 : 0;
    const p = await evaluate(c, centerOf(sel, pickIndex));
    assert.ok(p, `block for ${cmd} should exist`);
    await click(c, p);
    let bubbles = [];
    for (let attempt = 0; attempt < 25; attempt += 1) {
      bubbles = await evaluate(c, BUBBLES);
      if (bubbles.some((row) => row.aria === aria)) {
        break;
      }
      await sleep(100);
    }
    assertBubbleVisible(bubbles, aria);
    if (cmd === 'insert-image') {
      assertMoreInside(bubbles, 'Image');
      await evaluate(c, `(() => {
        const btn = [...document.querySelectorAll('.bubble [aria-label="Draw on image"]')].find((n) => n.getBoundingClientRect().width > 0);
        btn?.click();
      })()`);
      await sleep(600);
      const drawBubbles = await evaluate(c, BUBBLES);
      assertBubbleVisible(drawBubbles, 'Image');
      assertBubbleVisible(drawBubbles, 'Drawing tools');
      assertMoreInside(drawBubbles, 'Drawing tools');
    }
    await away(c);
  }
});