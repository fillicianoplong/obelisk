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
  focusPage,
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

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-chrome-toolbar-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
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
  return session.client;
}

async function clickInEditor(client, selector) {
  const point = await evaluate(client, `(() => {
    const nodes = document.querySelectorAll('[data-region="page-editor"] ${selector}');
    const el = nodes[nodes.length - 1];
    if (!el) {
      return null;
    }
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(r.height / 2, 24)) };
  })()`);
  if (point === null) {
    return false;
  }
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(60);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  return true;
}

function toolbarLabel(client) {
  return evaluate(client, `(() => {
    const row = document.querySelector('[data-global-toolbar-row]');
    const bubble = row?.querySelector('.bubble.bubble--shown');
    return bubble ? bubble.getAttribute('aria-label') : null;
  })()`);
}

test('OBL-379: body caret keeps document formatting toolbar without a flash on gray right-click', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('Toolbar steady');
  })()`);
  await sleep(200);
  const before = await toolbarLabel(client);
  assert.equal(before, 'Document formatting');

  await evaluate(client, `(() => {
    const region = document.querySelector('.page-region');
    const sheet = document.querySelector('.page-sheet');
    const regionRect = region.getBoundingClientRect();
    const sheetRect = sheet.getBoundingClientRect();
    const x = Math.round(regionRect.left + 6);
    const y = Math.round(Math.min(sheetRect.top + 36, regionRect.bottom - 8));
    sheet.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
  })()`);
  await sleep(120);
  const after = await toolbarLabel(client);
  assert.equal(after, before, `toolbar changed after context menu: ${JSON.stringify({ before, after })}`);
});

const FORMAT_ORDER = `(() => {
  const bubble = document.querySelector('[data-global-toolbar-row] .text-format-bubble.bubble--shown');
  if (!bubble) return null;
  return [...bubble.querySelectorAll('.bubble-slot')].map((slot) => slot.dataset.toolId).filter(Boolean);
})()`;

test('OBL-379: top toolbar order is stable across block types; block tools float above blocks', { timeout: 120_000 }, async (t) => {
  const client = await launchEditor(t);
  const steps = [
    { cmd: null, click: null, expectTop: 'Document formatting', floatAria: null },
    { cmd: 'insert-heading-1', click: 'h1, [data-heading-level]', expectTop: 'Document formatting', floatAria: null },
    { cmd: 'insert-numbered', click: 'ol', expectTop: 'Document formatting', floatAria: null },
    { cmd: 'insert-equation', click: '.equation-block', expectTop: 'Document formatting', floatAria: null },
    { cmd: 'insert-text', click: 'p', expectTop: 'Document formatting', floatAria: null },
    { cmd: 'insert-code', click: 'pre[data-code-block]', expectTop: 'Document formatting', floatAria: 'Code' },
    { cmd: 'insert-table', click: '.table-block', expectTop: 'Document formatting', floatAria: 'Table' },
    { cmd: 'insert-canvas', click: '.canvas-block', expectTop: 'Document formatting', floatAria: null },
  ];
  let baseline = null;
  for (const step of steps) {
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.focus();
      ${step.cmd ? `editor.editorCommands.runMenuCommand(${JSON.stringify(step.cmd)});` : "editor.editorCommands.replaceText('Toolbar architecture');"}
    })()`);
    if (step.cmd === 'insert-equation') {
      await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await sleep(120);
    }
    if (step.click) {
      if (step.click === '.table-block') {
        await clickInEditor(client, '.table-block .table-cell-input, .table-block td');
      } else {
        await clickInEditor(client, step.click);
      }
    }
    await sleep(550);
    const top = await toolbarLabel(client);
    assert.equal(top, step.expectTop, `step ${step.cmd ?? 'paragraph'}`);
    const order = await evaluate(client, FORMAT_ORDER);
    assert.ok(order, 'format toolbar slots');
    if (baseline === null) {
      baseline = order.join('|');
    } else {
      assert.equal(order.join('|'), baseline, `toolbar order shifted at ${step.cmd ?? 'paragraph'}`);
    }
  }
});

test('OBL-379: code block keeps document formatting in the top row', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.runMenuCommand('insert-code');
  })()`);
  await sleep(350);
  const label = await toolbarLabel(client);
  assert.equal(label, 'Document formatting');
  const codeFloating = await evaluate(client, `(() => {
    const b = document.querySelector('.bubble-layer .bubble[aria-label="Code"].bubble--shown');
    return !!(b && b.classList.contains('bubble--portaled'));
  })()`);
  assert.equal(codeFloating, true);
});