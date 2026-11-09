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

const FORMAT_TOOLBAR = `(() => {
  const shellOn = document.querySelector('.shell[data-global-toolbar="on"]') !== null;
  const row = document.querySelector('[data-global-toolbar-row]');
  const bubbles = row ? [...row.querySelectorAll('.bubble')] : [];
  const visible = bubbles.filter((bubble) => {
    const style = getComputedStyle(bubble);
    return style.display !== 'none' && style.visibility !== 'hidden' && bubble.getBoundingClientRect().width > 0;
  });
  const bubble = visible.find((node) => node.querySelector('[aria-label="Font"], [aria-label="Language"]')) ?? visible[0];
  if (!bubble) {
    return { ok: false, reason: 'no docked bubble', shellOn, rowChildren: bubbles.length };
  }
  const labels = [...bubble.querySelectorAll('button, select')].map((el) => el.getAttribute('aria-label') || '');
  return {
    ok: true,
    shellOn,
    aria: bubble.getAttribute('aria-label'),
    labels,
    hasFont: labels.includes('Font'),
    hasBold: labels.includes('Bold'),
    hasAlignCenter: labels.includes('Align center'),
  };
})()`;

const SELECTION_STATE = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const sel = window.getSelection();
  const active = document.activeElement === editor || (editor && editor.contains(document.activeElement));
  return {
    active,
    empty: sel ? sel.isCollapsed : true,
    selected: sel ? sel.toString() : '',
    align: editor?.querySelector('p')?.getAttribute('data-align') || 'left',
  };
})()`;

async function launchSession(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-format-toolbar-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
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

async function clickFirstParagraph(client) {
  const point = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p');
    if (!p) {
      return null;
    }
    p.scrollIntoView({ block: 'center' });
    const r = p.getBoundingClientRect();
    return { x: r.x + 24, y: r.y + r.height / 2 };
  })()`);
  assert.ok(point, 'paragraph to click');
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

async function selectParagraphText(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const p = editor?.querySelector(':scope > p');
    if (!p || !editor) {
      return false;
    }
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(p);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    return sel ? sel.toString().length > 0 : false;
  })()`);
  await sleep(200);
}

async function waitForToolbar(client, predicate, label) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const state = await evaluate(client, FORMAT_TOOLBAR);
    if (state.ok && predicate(state)) {
      return state;
    }
    await sleep(150);
  }
  const last = await evaluate(client, FORMAT_TOOLBAR);
  assert.fail(`toolbar wait (${label}): ${JSON.stringify(last)}`);
}

async function clickToolbarButton(client, label) {
  await waitForToolbar(client, (state) => state.labels.includes(label), label);
  const point = await evaluate(client, `(() => {
    const row = document.querySelector('[data-global-toolbar-row]');
    const bubble = row && [...row.querySelectorAll('.bubble')].find((node) => {
      const style = getComputedStyle(node);
      return style.display !== 'none' && node.getBoundingClientRect().width > 0;
    });
    const btn = bubble && [...bubble.querySelectorAll('button, select')].find((el) => el.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!btn) {
      return null;
    }
    const r = btn.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) {
      return null;
    }
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, tag: btn.tagName };
  })()`);
  assert.ok(point, `toolbar control ${label}`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  if (point.tag === 'SELECT') {
    await evaluate(client, `(() => {
      const row = document.querySelector('[data-global-toolbar-row]');
      const bubble = row?.querySelector('.bubble.bubble--shown');
      const sel = bubble && bubble.querySelector('select[aria-label="Font"]');
      if (!(sel instanceof HTMLSelectElement) || sel.options.length < 2) {
        return false;
      }
      sel.selectedIndex = 1;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(300);
    return;
  }
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(400);
}

test('OBL-249/254/258: docked format toolbar follows a text caret in the page', { timeout: 90_000 }, async (t) => {
  const client = await launchSession(t);
  await focusEditorSurface(client);
  await typeText(client, 'Format me');
  await clickFirstParagraph(client);
  const toolbar = await waitForToolbar(client, (state) => state.hasFont && state.hasBold, 'text format row');
  assert.equal(toolbar.shellOn, true);
});

test('OBL-238: Align center updates paragraph alignment from the docked toolbar', { timeout: 90_000 }, async (t) => {
  const client = await launchSession(t);
  await focusEditorSurface(client);
  await typeText(client, 'Center line');
  await clickFirstParagraph(client);
  await waitForToolbar(client, (state) => state.hasAlignCenter, 'align controls');
  await clickToolbarButton(client, 'Align center');
  const state = await evaluate(client, SELECTION_STATE);
  assert.equal(state.align, 'center');
});

test('OBL-275/276: font change keeps the editor focused with the selection intact', { timeout: 90_000 }, async (t) => {
  const client = await launchSession(t);
  await focusEditorSurface(client);
  await typeText(client, 'Keep selection');
  await clickFirstParagraph(client);
  await selectParagraphText(client);
  await waitForToolbar(client, (state) => state.hasFont, 'font control');
  await clickToolbarButton(client, 'Font');
  const state = await evaluate(client, SELECTION_STATE);
  assert.equal(state.active, true);
  assert.equal(state.selected, 'Keep selection');
});

test('OBL-297: switching blocks updates the docked toolbar on the first click', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.runMenuCommand('block-turn-into-code');
    return true;
  })()`);
  await sleep(300);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const pos = editor.editorCommands.blockSnapshot().length;
    editor.editorCommands.pasteBlock({
      type: 'paragraph',
      id: '00000000-0000-4000-8000-000000000011',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [{ type: 'text', text: 'After code' }],
    }, pos);
    return true;
  })()`);
  await sleep(400);
  const codePoint = await evaluate(client, `(() => {
    const pre = document.querySelector('[data-region="page-editor"] pre[data-code-block]');
    if (!pre) return null;
    pre.scrollIntoView({ block: 'center' });
    const r = pre.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(codePoint);
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: codePoint.x, y: codePoint.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: codePoint.x, y: codePoint.y, button: 'left', clickCount: 1 });
  await sleep(500);
  const codeToolbar = await waitForToolbar(
    client,
    (state) => state.aria === 'Code' || state.labels.includes('Language'),
    'code toolbar',
  );
  const paraPoint = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p:last-of-type');
    if (!p) return null;
    const r = p.getBoundingClientRect();
    return { x: r.x + 24, y: r.y + r.height / 2 };
  })()`);
  assert.ok(paraPoint);
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: paraPoint.x, y: paraPoint.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: paraPoint.x, y: paraPoint.y, button: 'left', clickCount: 1 });
  await sleep(500);
  const textToolbar = await waitForToolbar(
    client,
    (state) => state.aria === 'Document formatting' && state.hasFont,
    'text toolbar after block switch',
  );
  assert.equal(textToolbar.aria, 'Document formatting');
});